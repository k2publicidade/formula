import test from 'node:test';
import assert from 'node:assert/strict';
import { createTwoPPClient, PixProviderError, publicHttpsUrl, parseCents } from '../lib/pix-provider.js';

// Fixture credentials are deliberately fake. All fetches below are in-memory mocks.
const API_KEY = 'qa-fake-api-key-not-a-secret';
const API_SECRET = 'qa-fake-api-secret-not-a-secret';
const WEBHOOK = 'https://callback.example/api/pix/incoming/qa-token';
const chargeInput = { amountCents: 4025, customerName: 'QA Participant', customerEmail: 'qa@example.test', customerDocument: '529.982.247-25', webhookUrl: WEBHOOK };
const valid = data => new Response(JSON.stringify({ data: { transactionId: 'qa-tx-1', status: 'PENDING', ...data } }), { status: 200, headers: { 'content-type': 'application/json' } });
const client = (fetchImpl, options = {}) => createTwoPPClient({ baseUrl: 'https://fixture.2pp.online', apiKey: API_KEY, apiSecret: API_SECRET, fetchImpl, ...options });
const capture = async fn => { try { await fn(); assert.fail('Expected a provider error'); } catch (error) { assert.ok(error instanceof PixProviderError); return error; } };

test('2PP charge uses documented endpoint, headers and cents-to-reais conversion', async () => {
  const requests = [];
  const api = client(async (url, options) => {
    requests.push({ url: String(url), ...options, body: JSON.parse(options.body) });
    return valid({ qrCode: 'QA-NOT-A-PAYABLE-PIX', paymentUrl: 'https://fixture.2pp.online/pay/1', amount: '40.25' });
  });
  const result = await api.createCharge(chargeInput);
  assert.equal(requests.length, 1);
  assert.equal(requests[0].url, 'https://fixture.2pp.online/api/v1/transactions/pix');
  assert.equal(requests[0].method, 'POST');
  assert.equal(requests[0].redirect, 'error');
  assert.deepEqual(requests[0].headers, { 'X-API-Key': API_KEY, 'X-API-Secret': API_SECRET, 'Content-Type': 'application/json' });
  assert.deepEqual(requests[0].body, { amount: 40.25, customerName: 'QA Participant', customerEmail: 'qa@example.test', customerDocument: '52998224725', webhookUrl: WEBHOOK });
  assert.equal(result.transactionId, 'qa-tx-1');
  assert.equal(result.amountCents, 4025);
  assert.equal(result.status, 'PENDING');
  assert.equal(result.qrCode, 'QA-NOT-A-PAYABLE-PIX');
});

test('2PP payout sends CPF and preserves actual net and provider fee amounts', async () => {
  let request;
  const api = client(async (url, options) => {
    request = { url: String(url), body: JSON.parse(options.body) };
    return valid({ amount: '25.00', netAmount: '22.15', systemFee: '1.25', gatewayFee: '1.60' });
  });
  const result = await api.createPayout({ amountCents: 2500, pixKey: '529.982.247-25', customerDocument: '52998224725', webhookUrl: WEBHOOK });
  assert.equal(request.url, 'https://fixture.2pp.online/api/v1/withdrawals/pix');
  assert.deepEqual(request.body, { amount: 25, pixKey: '52998224725', pixKeyType: 'cpf', customerDocument: '52998224725', webhookUrl: WEBHOOK });
  assert.equal(result.amountCents, 2500);
  assert.equal(result.netAmountCents, 2215);
  assert.equal(result.systemFeeCents, 125);
  assert.equal(result.gatewayFeeCents, 160);
});

test('monetary response parsing accepts only exact nonnegative amounts with at most two decimals', () => {
  assert.equal(parseCents('0.01'), 1);
  assert.equal(parseCents('25.5'), 2550);
  assert.equal(parseCents(25), 2500);
  for (const value of [-1, '1.001', '1e3', '1,00', 'NaN', Infinity, '999999999999999999999']) assert.throws(() => parseCents(value));
});

test('private or insecure callbacks are rejected before any provider request', async () => {
  let calls = 0;
  const api = client(async () => { calls++; return valid(); });
  for (const webhookUrl of ['http://public.example/callback', 'https://localhost/callback', 'https://127.0.0.1/callback', 'https://192.168.0.20/callback', 'https://10.0.0.3/callback', 'https://172.16.0.1/callback', 'https://169.254.169.254/callback', 'https://[::1]/callback', 'https://[::ffff:127.0.0.1]/callback', 'https://user:pass@public.example/callback']) {
    const error = await capture(() => api.createCharge({ ...chargeInput, webhookUrl }));
    assert.equal(error.kind, 'definitive');
  }
  assert.equal(calls, 0);
  assert.equal(publicHttpsUrl(WEBHOOK).href, WEBHOOK);
});

test('invalid base, missing credentials and invalid amounts/customers never initiate a network request', async () => {
  assert.throws(() => client(async () => valid(), { baseUrl: 'https://fixture.2pp.online/path' }));
  assert.throws(() => client(async () => valid(), { apiKey: '' }));
  assert.throws(() => client(async () => valid(), { apiSecret: '  ' }));
  let calls = 0;
  const api = client(async () => { calls++; return valid(); });
  for (const amountCents of [0, -1, 1.2, '100', NaN, Infinity]) await capture(() => api.createCharge({ ...chargeInput, amountCents }));
  await capture(() => api.createCharge({ ...chargeInput, customerEmail: 'invalid' }));
  await capture(() => api.createCharge({ ...chargeInput, customerDocument: '11111111111' }));
  assert.equal(calls, 0);
});

test('provider 4xx rejection is definitive, rate limits expose retryAfter, and 500 remains unknown without retry', async () => {
  for (const [status, kind] of [[400, 'definitive'], [401, 'definitive'], [403, 'definitive'], [409, 'definitive'], [422, 'definitive'], [429, 'rate_limited'], [500, 'unknown'], [503, 'unknown']]) {
    let calls = 0;
    const api = client(async () => { calls++; return new Response('do not echo raw provider body', { status, headers: { 'Retry-After': '45' } }); });
    const error = await capture(() => api.createCharge(chargeInput));
    assert.equal(error.kind, kind, `HTTP ${status}`);
    assert.equal(error.status, status);
    assert.equal(error.code, `HTTP_${status}`);
    assert.equal(error.retryAfter, status === 429 ? 45 : null);
    assert.equal(calls, 1, 'no automatic retries');
  }
});

test('network failure and timeout never leak raw errors or perform an automatic retry', async () => {
  let calls = 0;
  const api = client(async () => { calls++; throw new Error(`raw network details ${API_KEY} ${API_SECRET} ${WEBHOOK}`); });
  const error = await capture(() => api.createCharge(chargeInput));
  assert.equal(error.kind, 'unknown');
  assert.equal(calls, 1);
  for (const secret of [API_KEY, API_SECRET, WEBHOOK]) assert.ok(!String(error.stack).includes(secret));
  const timeoutApi = client(async (_url, { signal }) => new Promise((_resolve, reject) => {
    signal.addEventListener('abort', () => reject(new Error('mock abort')), { once: true });
  }), { timeoutMs: 10 });
  const timeout = await capture(() => timeoutApi.createCharge(chargeInput));
  assert.equal(timeout.kind, 'unknown');
  assert.equal(timeout.code, 'TIMEOUT');
});

test('response schema and JSON parsing failures remain unknown after POST and never trigger retry', async () => {
  for (const response of [new Response('invalid-json', { status: 200 }), new Response(JSON.stringify({ success: true }), { status: 200 }), valid({ transactionId: null }), valid({ status: 'UNKNOWN' }), valid({ amount: '25.333' })]) {
    let calls = 0;
    const api = client(async () => { calls++; return response; });
    const error = await capture(() => api.createCharge(chargeInput));
    assert.equal(error.kind, 'unknown');
    assert.equal(calls, 1);
  }
});

test('unsafe payment URL in a successful POST response is uncertain, never a definitive rejection', async () => {
  const api = client(async () => valid({ paymentUrl: 'http://localhost/unsafe' }));
  const error = await capture(() => api.createCharge(chargeInput));
  assert.equal(error.kind, 'unknown', 'the POST may already have created the charge, despite malformed response data');
});

test('timeout also bounds delayed response-body parsing', async () => {
  const api = client(async (_url, { signal }) => ({ ok: true, json: () => new Promise((_resolve, reject) => signal.addEventListener('abort', () => reject(new Error('mock body abort')), { once: true })) }), { timeoutMs: 10 });
  const error = await capture(() => api.createCharge(chargeInput));
  assert.equal(error.kind, 'unknown');
  assert.equal(error.code, 'TIMEOUT');
});
