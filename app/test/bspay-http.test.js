import test from 'node:test';
import assert from 'node:assert/strict';
import { once } from 'node:events';
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { createApp } from '../server.js';
import { createBSPayClient } from '../lib/pix-provider.js';
import { hashPassword } from '../lib/auth.js';

const WEBHOOK_IP = '185.193.127.186';

const jsonResponse = (status, body) => ({ ok: status >= 200 && status < 300, status, headers: { get: () => null }, json: async () => body });

// Transporte simulado: nenhuma chamada real a BSPay nestes testes.
async function fixture(t) {
  const dataDir = mkdtempSync(join(tmpdir(), 'f1w-bspay-http-'));
  const calls = [];
  const fetchImpl = async (url, init) => {
    const path = new URL(String(url)).pathname;
    const body = init.body ? JSON.parse(init.body) : null;
    calls.push({ path, headers: init.headers, body });
    if (path === '/v2/oauth/token') return jsonResponse(200, { access_token: 'tok-' + 'x'.repeat(30), expires_in: 3600 });
    if (path === '/v2/transactions/cashin') {
      return jsonResponse(200, { success: true, data: { transaction_id: 'bs-' + calls.length, status: 'pending', amount: body.amount, payment_info: { qrcode: '000201PIXQA', expires_at: '2026-11-05T16:00:00-03:00' } } });
    }
    throw new Error('chamada inesperada: ' + path);
  };
  const pixClient = createBSPayClient({ clientId: 'merchant_id', clientSecret: 'merchant_secret', fetchImpl, now: () => Date.now() });
  const options = { dataDir, now: () => new Date('2026-11-05T15:00:00Z'), sandbox: false, pixClient, webhookSecret: null, publicBaseUrl: 'https://app.example.test', resetLogger() {} };
  const app = createApp(options);
  app.server.listen(0, '127.0.0.1');
  await once(app.server, 'listening');
  const base = `http://127.0.0.1:${app.server.address().port}`;
  t.after(async () => { await new Promise(resolve => app.server.close(resolve)); rmSync(dataDir, { recursive: true, force: true }); });
  async function request(path, { method = 'GET', body, cookie, headers = {} } = {}) {
    const raw = body === undefined ? undefined : JSON.stringify(body);
    const response = await fetch(base + path, { method, headers: { ...(raw === undefined ? {} : { 'content-type': 'application/json' }), ...(cookie ? { cookie } : {}), ...headers }, body: raw });
    return { status: response.status, data: await response.json(), cookie: response.headers.get('set-cookie')?.split(';')[0] };
  }
  app.engine.bootstrapAdmin({ name: 'BSPay Admin', email: 'admin@bspay.example', phone: '11912345678', passwordHash: hashPassword('BSPay-password-2026') });
  const login = await request('/api/login', { method: 'POST', body: { email: 'admin@bspay.example', password: 'BSPay-password-2026' } });
  assert.equal(login.status, 200);
  const registration = await request('/api/register', { method: 'POST', body: { name: 'BSPay User', email: 'user@bspay.example', phone: '11912345678', password: 'BSPay-password-2026' } });
  const action = payload => request('/api/action', { method: 'POST', body: payload, cookie: registration.cookie });
  const chargeCall = index => calls.filter(call => call.path === '/v2/transactions/cashin')[index];
  const postback = call => new URL(call.body.postback_url).pathname;
  const notify = (call, body, headers = {}) => request(postback(call), { method: 'POST', body, headers: { 'x-real-ip': WEBHOOK_IP, ...headers } });
  return { request, action, calls, chargeCall, notify, postback, cookie: registration.cookie };
}

test('BSPay HTTP: cobrança PIX sai com postback por operação e só o webhook do IP autorizado credita', async t => {
  const f = await fixture(t);
  const issued = await f.action({ action: 'deposit', amountCents: 4025, cpf: '52998224725', requestId: 'bspay-deposit-1' });
  assert.equal(issued.status, 200, JSON.stringify(issued.data));
  const call = f.chargeCall(0);
  assert.equal(call.body.amount, 40.25);
  assert.equal(call.body.currency, 'BRL');
  assert.deepEqual(call.body.payer, { name: 'BSPay User', document: '52998224725', email: 'user@bspay.example' });
  assert.match(call.body.postback_url, /^https:\/\/app\.example\.test\/api\/webhooks\/pix\/payment\/[0-9a-f-]{36}\/[a-f0-9]{64}$/);
  assert.equal(issued.data.result.paymentUrl, null, 'BSPay devolve apenas o codigo copia e cola');
  assert.equal(issued.data.result.providerState, 'submitted');
  assert.equal(issued.data.result.providerStatus, 'PENDING');
  assert.equal(issued.data.result.qrCode, '000201PIXQA');
  assert.equal(issued.data.state.wallets.purchase, 0, 'cobrança criada não credita nada');
  assert.ok(!JSON.stringify(issued.data).includes(call.body.postback_url.split('/').pop()), 'token de callback nunca volta ao cliente');

  const txId = issued.data.result.providerTransactionId;
  const confirmed = { event: 'cashin.confirmed', timestamp: '2026-11-05T15:00:05-03:00', transaction_id: txId, data: { transaction_id: txId, amount: '40.25', status: 'confirmed', currency: 'BRL', type: 'cashin' } };
  const other = await f.request(f.postback(call), { method: 'POST', body: confirmed, headers: { 'x-real-ip': '2804:28d0:2c6:6900:e4fa:adf7:dee8:8bc3' } });
  assert.equal(other.status, 401, 'origem fora da lista da BSPay e recusada antes de qualquer crédito');
  const wrongToken = await f.request(f.postback(call).replace(/[a-f0-9]{64}$/, 'b'.repeat(64)), { method: 'POST', body: confirmed, headers: { 'x-real-ip': WEBHOOK_IP } });
  assert.equal(wrongToken.status, 403, 'IP autorizado sem o token da operacao nao aplica evento');

  const applied = await f.notify(call, confirmed, { 'x-webhook-id': 'evt_1' });
  assert.equal(applied.status, 200); assert.equal(applied.data.applied, true);
  const repeated = await f.notify(call, confirmed, { 'x-webhook-id': 'evt_1' });
  assert.equal(repeated.status, 200); assert.equal(repeated.data.applied, false);

  const state = await f.request('/api/state', { cookie: f.cookie });
  assert.equal(state.data.wallets.purchase, 4025);
  assert.equal(state.data.charges[0].status, 'confirmed');
});

test('BSPay HTTP: expiracao libera a cobrança e estorno pede conciliação manual', async t => {
  const f = await fixture(t);
  const first = await f.action({ action: 'deposit', amountCents: 4000, cpf: '52998224725', requestId: 'bspay-deposit-2' });
  const firstCall = f.chargeCall(0);
  const firstTx = first.data.result.providerTransactionId;
  const expired = await f.notify(firstCall, { event: 'cashin.expired', transaction_id: firstTx, data: { transaction_id: firstTx, amount: '40.00', status: 'expired', reason: 'qr_code_ttl_exceeded' } });
  assert.equal(expired.status, 200); assert.equal(expired.data.applied, true);
  let state = await f.request('/api/state', { cookie: f.cookie });
  assert.equal(state.data.charges[0].status, 'failed');
  assert.equal(state.data.wallets.purchase, 0);

  const second = await f.action({ action: 'deposit', amountCents: 5000, cpf: '52998224725', requestId: 'bspay-deposit-3' });
  const secondCall = f.chargeCall(1);
  const secondTx = second.data.result.providerTransactionId;
  const paid = await f.notify(secondCall, { event: 'cashin.confirmed', transaction_id: secondTx, data: { transaction_id: secondTx, amount: '50.00', status: 'confirmed' } }, { 'x-webhook-id': 'evt_2' });
  assert.equal(paid.status, 200); assert.equal(paid.data.applied, true);
  const refunded = await f.notify(secondCall, { event: 'cashin.refunded', transaction_id: secondTx, data: { transaction_id: secondTx, original_transaction_id: secondTx, amount: '50.00', amount_refunded: '50.00', status: 'refunded' } });
  assert.equal(refunded.status, 202);
  assert.equal(refunded.data.review, true, 'estorno depois de confirmado nao reverte sozinho o saldo');
  state = await f.request('/api/state', { cookie: f.cookie });
  assert.equal(state.data.wallets.purchase, 5000, 'saldo permanece para conciliação manual');
});

test('BSPay HTTP: valor divergente no webhook pede conciliação e não aplica o crédito', async t => {
  const f = await fixture(t);
  const issued = await f.action({ action: 'deposit', amountCents: 4000, cpf: '52998224725', requestId: 'bspay-deposit-4' });
  const call = f.chargeCall(0);
  const txId = issued.data.result.providerTransactionId;
  const divergent = await f.notify(call, { event: 'cashin.confirmed', transaction_id: txId, data: { transaction_id: txId, amount: '40.01', status: 'confirmed' } });
  assert.equal(divergent.status, 200);
  assert.equal(divergent.data.applied, false);
  assert.equal(divergent.data.review, true, 'divergencia fica para conciliacao manual sem retentativa infinita');
  const state = await f.request('/api/state', { cookie: f.cookie });
  assert.equal(state.data.wallets.purchase, 0);
});
