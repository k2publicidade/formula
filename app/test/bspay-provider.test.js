import test from 'node:test';
import assert from 'node:assert/strict';
import { createBSPayClient, parseBSPayEvent, verifyBSPayWebhook, BSPAY_WEBHOOK_IPS, PixProviderError } from '../lib/pix-provider.js';

const WEBHOOK = 'https://app.example.test/api/webhooks/pix/payment/11111111-2222-3333-4444-555555555555/' + 'a'.repeat(64);

const jsonResponse = (status, body, headers = {}) => ({
  ok: status >= 200 && status < 300,
  status,
  headers: { get: name => headers[name.toLowerCase()] ?? null },
  json: async () => body,
});

const tokenBody = { access_token: 'eyJhbGciOiJIUzI1NiIsInR5cCI6IkpXVCJ9.mock.token', expires_in: 3600 };

function fakeFetch(handler) {
  const calls = [];
  const fetchImpl = async (url, init) => {
    const entry = { url: String(url), method: init.method, headers: init.headers, body: JSON.parse(init.body) };
    calls.push(entry);
    return handler(entry, calls);
  };
  return { calls, fetchImpl };
}

test('BSPay: token OAuth2 e reaproveitado entre cobranças e o payload PIX e o documentado', async () => {
  const { calls, fetchImpl } = fakeFetch((call) => {
    if (call.url.endsWith('/v2/oauth/token')) return jsonResponse(200, tokenBody);
    return jsonResponse(200, {
      success: true,
      data: {
        transaction_id: 'bc29f8989cc0ab75a9c4a691e716bbf4',
        external_id: '11111111-2222-3333-4444-555555555555',
        currency: 'BRL', amount: 40.25, fee: 0.8,
        payment_method: 'pix',
        payment_info: { qrcode: '00020101021226640014br.gov.bcb.pix', expiration: 3600, expires_at: '2026-11-05T16:00:00-03:00' },
        status: 'pending',
      },
    });
  });
  const client = createBSPayClient({ clientId: 'merchant_id', clientSecret: 'merchant_secret', fetchImpl, now: () => 1_700_000_000_000 });
  const input = { amountCents: 4025, customerName: 'Ana Souza', customerEmail: 'ana@example.test', customerDocument: '52998224725', webhookUrl: WEBHOOK };
  const first = await client.createCharge(input);
  const second = await client.createCharge({ ...input, customerName: 'Bruno Lima' });

  assert.equal(client.provider, 'bspay');
  assert.equal(client.feeModel, 'added');
  assert.equal(first.transactionId, 'bc29f8989cc0ab75a9c4a691e716bbf4');
  assert.equal(first.status, 'PENDING');
  assert.equal(first.qrCode, '00020101021226640014br.gov.bcb.pix');
  assert.equal(first.paymentUrl, null);
  assert.equal(second.status, 'PENDING');

  const tokenCalls = calls.filter(call => call.url.endsWith('/v2/oauth/token'));
  assert.equal(tokenCalls.length, 1, 'token de 1 hora deve ser reaproveitado');
  assert.equal(tokenCalls[0].headers.Authorization, 'Basic ' + Buffer.from('merchant_id:merchant_secret').toString('base64'));
  assert.deepEqual(tokenCalls[0].body, { grant_type: 'client_credentials' });

  const charge = calls.find(call => call.url.endsWith('/v2/transactions/cashin'));
  assert.equal(charge.headers.Authorization, 'Bearer ' + tokenBody.access_token);
  assert.equal(charge.body.amount, 40.25);
  assert.equal(charge.body.currency, 'BRL');
  assert.equal(charge.body.external_id, '11111111-2222-3333-4444-555555555555');
  assert.equal(charge.body.postback_url, WEBHOOK);
  assert.deepEqual(charge.body.payer, { name: 'Ana Souza', document: '52998224725', email: 'ana@example.test' });
  assert.equal(charge.body.webhookUrl, undefined, 'campo do 2PP nao pode vazar para a BSPay');
});

test('BSPay: token expirado renova uma vez e 401 no token nao entra em laco', async () => {
  let tokens = 0;
  const { calls, fetchImpl } = fakeFetch((call) => {
    if (call.url.endsWith('/v2/oauth/token')) { tokens++; return jsonResponse(200, { ...tokenBody, access_token: 'token-' + tokens + '-' + 'x'.repeat(24) }); }
    if (call.headers.Authorization.endsWith('token-1-' + 'x'.repeat(24))) return jsonResponse(401, { success: false, error: { code: 'UNAUTHORIZED' } });
    return jsonResponse(202, { success: true, data: { transaction_id: 'out-1', status: 'pending', amount: 25 } });
  });
  const client = createBSPayClient({ clientId: 'id', clientSecret: 'secret', fetchImpl });
  const result = await client.createPayout({ amountCents: 2500, pixKey: '52998224725', customerDocument: '52998224725', webhookUrl: WEBHOOK.replace('/payment/', '/withdraw/') });
  assert.equal(result.transactionId, 'out-1');
  assert.equal(result.status, 'PENDING');
  assert.equal(tokens, 2);

  const failFetch = fakeFetch(() => jsonResponse(401, { success: false, error: { code: 'INVALID_CREDENTIALS' } }));
  const failing = createBSPayClient({ clientId: 'id', clientSecret: 'secret', fetchImpl: failFetch.fetchImpl });
  await assert.rejects(failing.createCharge({ amountCents: 1000, customerName: 'Ana', customerEmail: 'ana@example.test', customerDocument: '52998224725', webhookUrl: WEBHOOK }),
    error => error instanceof PixProviderError && error.kind === 'definitive' && error.code === 'INVALID_CREDENTIALS');
  assert.equal(failFetch.calls.length, 1, 'credencial invalida nao pode repetir e bloquear o IP');
});

test('BSPay: erros do provedor viram categorias seguras (IP nao autorizado, saldo, limite)', async () => {
  const base = { amountCents: 1000, customerName: 'Ana', customerEmail: 'ana@example.test', customerDocument: '52998224725', webhookUrl: WEBHOOK };
  const scenarios = [
    [403, { success: false, error: { code: 'UNAUTHORIZED_IP' } }, {}, { kind: 'definitive', code: 'UNAUTHORIZED_IP', pattern: /IP do servidor nao autorizado/ }],
    [409, { success: false, error: { code: 'INSUFFICIENT_FUNDS' } }, {}, { kind: 'definitive', code: 'INSUFFICIENT_FUNDS', pattern: /Saldo insuficiente/ }],
    [429, { success: false, error: { code: 'RATE_LIMIT_EXCEEDED' } }, { 'retry-after': '30' }, { kind: 'rate_limited', code: 'RATE_LIMIT_EXCEEDED', retryAfter: 30, pattern: /Limite/ }],
    [502, { success: false, error: { code: 'PROVIDER_ERROR' } }, {}, { kind: 'unknown', code: 'PROVIDER_ERROR', pattern: /desconhecido/ }],
  ];
  for (const [status, body, headers, expected] of scenarios) {
    const client = createBSPayClient({ clientId: 'id', clientSecret: 'secret', fetchImpl: async (url) => {
      if (String(url).endsWith('/v2/oauth/token')) return jsonResponse(200, tokenBody);
      return jsonResponse(status, body, headers);
    } });
    await assert.rejects(client.createCharge(base), error => {
      assert.equal(error.kind, expected.kind, expected.code);
      assert.equal(error.code, expected.code);
      assert.match(error.message, expected.pattern);
      if (expected.retryAfter) assert.equal(error.retryAfter, expected.retryAfter);
      return true;
    });
  }
});

test('BSPay: falha de rede e timeout nunca vazam o erro original e ficam como desconhecidas', async () => {
  const client = createBSPayClient({ clientId: 'id', clientSecret: 'secret', fetchImpl: async () => { throw new Error('connect ECONNREFUSED secret-token'); } });
  await assert.rejects(client.createCharge({ amountCents: 1000, customerName: 'Ana', customerEmail: 'ana@example.test', customerDocument: '52998224725', webhookUrl: WEBHOOK }),
    error => error.kind === 'unknown' && !error.message.includes('secret-token') && !error.message.includes('ECONNREFUSED'));
});

test('BSPay: webhook valida IP de origem publicado e recusa o resto', () => {
  assert.ok(BSPAY_WEBHOOK_IPS.includes('185.193.127.186'));
  assert.equal(verifyBSPayWebhook({ headers: { 'x-real-ip': '185.193.127.186' } }), true);
  assert.equal(verifyBSPayWebhook({ headers: { 'x-forwarded-for': '185.193.127.186, 10.0.0.1' } }), true);
  assert.equal(verifyBSPayWebhook({ headers: { 'x-forwarded-for': '2a0a:3840:1337:127::b9c1:7fba:1337' } }), true);
  assert.equal(verifyBSPayWebhook({ headers: { 'x-forwarded-for': '2804:28d0:2c6:6900:e4fa:adf7:dee8:8bc3' } }), false);
  assert.equal(verifyBSPayWebhook({ headers: {}, remoteAddress: '127.0.0.1' }), false);
  assert.equal(verifyBSPayWebhook({ headers: {}, remoteAddress: '185.193.127.186' }), true);
  assert.equal(verifyBSPayWebhook({}), false);
});

test('BSPay: eventos do envelope V2 sao traduzidos para o motor', () => {
  assert.deepEqual(parseBSPayEvent({ event: 'cashin.confirmed', transaction_id: 'tx1', data: { transaction_id: 'tx1', amount: '100.00', status: 'confirmed' } }),
    { kind: 'payment', status: 'COMPLETED', transactionId: 'tx1', amountCents: 10000 });
  const expired = parseBSPayEvent({ event: 'cashin.expired', transaction_id: 'tx2', data: { transaction_id: 'tx2', amount: '40.00', status: 'expired' } });
  assert.equal(expired.kind, 'payment'); assert.equal(expired.status, 'FAILED'); assert.equal(expired.amountCents, 4000);
  const paid = parseBSPayEvent({ event: 'cashout.confirmed', transaction_id: 'tx3', data: { transaction_id: 'tx3', amount: '50.00', fee: '0.50', status: 'confirmed' } });
  assert.deepEqual(paid, { kind: 'withdraw', status: 'COMPLETED', transactionId: 'tx3', amountCents: 5000, grossCents: 5000 });
  const failed = parseBSPayEvent({ event: 'cashout.failed', transaction_id: 'tx4', data: { transaction_id: 'tx4', amount: '50.00', net_amount: '50.00', status: 'failed', failure_reason: 'Chave invalida' } });
  assert.equal(failed.status, 'FAILED'); assert.equal(failed.amountCents, 5000); assert.equal(failed.grossCents, 5000); assert.equal(failed.failureReason, 'Chave invalida');
  assert.deepEqual(parseBSPayEvent({ event: 'cashin.refunded', transaction_id: 'tx5', data: { transaction_id: 'tx5', amount: '100.00' } }), { kind: null, event: 'cashin.refunded' });
  assert.deepEqual(parseBSPayEvent({ event: 'chargeback.opened', transaction_id: 'tx6', data: { transaction_id: 'tx6' } }), { kind: null, event: 'chargeback.opened' });
  assert.throws(() => parseBSPayEvent({ event: 'cashout.failed', data: { transaction_id: 'tx7', amount: '50.00', net_amount: '60.00' } }), /Valores de saque invalidos/);
  assert.throws(() => parseBSPayEvent({ event: 'cashin.confirmed', data: { amount: '10.00' } }), /invalida/);
  assert.throws(() => parseBSPayEvent({}), /invalida/);
});

test('BSPay: cliente expoe verificacao e leitura do webhook para o servidor', () => {
  const client = createBSPayClient({ clientId: 'id', clientSecret: 'secret', fetchImpl: async () => jsonResponse(200, {}) });
  assert.equal(client.verifyWebhook({ headers: { 'x-real-ip': '185.193.127.186' } }), true);
  assert.equal(client.verifyWebhook({ headers: { 'x-real-ip': '1.2.3.4' } }), false);
  assert.equal(client.parseWebhookEvent({ event: 'cashin.confirmed', transaction_id: 'tx9', data: { transaction_id: 'tx9', amount: '10.00' } }).amountCents, 1000);
});

test('BSPay: runtime escolhe a BSPay pelas variaveis BSPAY_* e exige PUBLIC_BASE_URL', async () => {
  const { pixFromEnv } = await import('../lib/runtime.js');
  const off = pixFromEnv({ LIVE_PIX_ENABLED: 'false', BSPAY_CLIENT_ID: 'id', BSPAY_CLIENT_SECRET: 'secret', PUBLIC_BASE_URL: 'https://app.example.test' });
  assert.equal(off.pixClient, null);
  const env = { LIVE_PIX_ENABLED: 'true', BSPAY_CLIENT_ID: 'id', BSPAY_CLIENT_SECRET: 'secret', PUBLIC_BASE_URL: 'https://app.example.test' };
  const bspay = pixFromEnv(env);
  assert.equal(bspay.pixClient.provider, 'bspay');
  assert.equal(bspay.webhookSecret, null);
  assert.equal(bspay.publicBaseUrl, 'https://app.example.test');
  assert.throws(() => pixFromEnv({ LIVE_PIX_ENABLED: 'true', BSPAY_CLIENT_ID: 'id', PUBLIC_BASE_URL: 'https://app.example.test' }), /BSPAY_CLIENT_SECRET/);
  assert.throws(() => pixFromEnv({ LIVE_PIX_ENABLED: 'true', BSPAY_CLIENT_ID: 'id', BSPAY_CLIENT_SECRET: 'secret' }), /PUBLIC_BASE_URL/);
  const legacy = pixFromEnv({ LIVE_PIX_ENABLED: 'true', TWOPP_BASE_URL: 'https://api.2pp.online', TWOPP_API_KEY: 'k', TWOPP_API_SECRET: 's', TWOPP_WEBHOOK_SECRET: 'w', PUBLIC_BASE_URL: 'https://app.example.test' });
  assert.equal(legacy.pixClient.provider, '2pp');
});
