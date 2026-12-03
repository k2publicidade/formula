import test from 'node:test';
import assert from 'node:assert/strict';
import { once } from 'node:events';
import { createHmac } from 'node:crypto';
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { createApp } from '../server.js';
import { PixProviderError } from '../lib/pix-provider.js';
import { hashPassword } from '../lib/auth.js';

// The live transport is injected. None of these tests uses a real API/account.
async function fixture(t, behavior) {
  const dataDir = mkdtempSync(join(tmpdir(), 'f1w-pix-http-'));
  const calls = [];
  const webhookSecret = 'fixture-webhook-secret';
  let payoutCalls = 0;
  const pixClient = {
    async createCharge(input) {
      calls.push(input);
      return behavior ? behavior(input) : { transactionId: `qa-http-${calls.length}`, status: 'PENDING', qrCode: 'QA-NOT-PAYABLE', paymentUrl: 'https://mock.example/pay' };
    },
    async createPayout() { payoutCalls++; throw new Error('Payout must remain disabled'); },
  };
  const options = { dataDir, now: () => new Date('2026-11-05T15:00:00Z'), sandbox: false, pixClient, webhookSecret, publicBaseUrl: 'https://app.example.test', resetLogger() {} };
  let app, base;
  async function start() {
    app = createApp(options);
    app.server.listen(0, '127.0.0.1');
    await once(app.server, 'listening');
    base = `http://127.0.0.1:${app.server.address().port}`;
  }
  async function stop() { await new Promise((resolve, reject) => app.server.close(error => error ? reject(error) : resolve())); }
  await start();
  t.after(async () => { await stop(); rmSync(dataDir, { recursive: true, force: true }); });
  async function request(path, { method = 'GET', body, cookie, headers = {} } = {}) {
    const raw = body === undefined ? undefined : JSON.stringify(body);
    const webhookHeaders = {};
    if (path.startsWith('/api/webhooks/pix/') && raw !== undefined) {
      const timestamp = String(Math.floor(Date.now() / 1000));
      webhookHeaders['x-timestamp'] = timestamp;
      webhookHeaders['x-signature'] = 'sha256=' + createHmac('sha256', webhookSecret).update(timestamp + '.' + raw).digest('hex');
    }
    const response = await fetch(base + path, { method, headers: { ...(raw === undefined ? {} : { 'content-type': 'application/json' }), ...(cookie ? { cookie } : {}), ...webhookHeaders, ...headers }, body: raw });
    return { status: response.status, data: await response.json(), cookie: response.headers.get('set-cookie')?.split(';')[0], headers: response.headers };
  }
  const publicSetup = await request('/api/setup', { method: 'POST', body: { name: 'Pix HTTP Admin', email: 'admin@pix-http.example', phone: '11912345678', password: 'Pix-HTTP-password-2026' } });
  assert.equal(publicSetup.status, 403, 'public live setup cannot claim the admin role');
  app.engine.bootstrapAdmin({ name: 'Pix HTTP Admin', email: 'admin@pix-http.example', phone: '11912345678', passwordHash: hashPassword('Pix-HTTP-password-2026') });
  const setup = await request('/api/login', { method: 'POST', body: { email: 'admin@pix-http.example', password: 'Pix-HTTP-password-2026' } });
  assert.equal(setup.status, 200);
  const registration = await request('/api/register', { method: 'POST', body: { name: 'Pix HTTP User', email: 'user@pix-http.example', phone: '11912345678', password: 'Pix-HTTP-password-2026' } });
  assert.equal(registration.status, 201);
  const cookie = registration.cookie;
  const action = payload => request('/api/action', { method: 'POST', body: payload, cookie });
  const notify = (index, data, headers = {}) => request(new URL(calls[index].webhookUrl).pathname, { method: 'POST', body: { status: 'success', data }, headers });
  return { request, action, notify, calls, cookie, setup, registration, dataDir, get payoutCalls() { return payoutCalls; }, restart: async () => { await stop(); await start(); } };
}

test('configured Pix HTTP creates a single charge and only authenticated exact-amount callback credits it', async t => {
  const f = await fixture(t);
  assert.ok(f.registration.headers.get('set-cookie').includes('Secure'));
  const issued = await f.action({ action: 'deposit', amountCents: 4025, cpf: '52998224725', requestId: 'live-deposit-1' });
  assert.equal(issued.status, 200, JSON.stringify(issued.data));
  assert.equal(f.calls.length, 1);
  assert.equal(f.calls[0].amountCents, 4025);
  assert.equal(f.calls[0].customerDocument, '52998224725');
  assert.equal(issued.data.state.wallets.purchase, 0);
  assert.equal(issued.data.state.pixConfigured, true);
  const callbackToken = new URL(f.calls[0].webhookUrl).pathname.split('/').pop();
  assert.match(callbackToken, /^[a-f0-9]{64}$/);
  assert.ok(!JSON.stringify(issued.data).includes(callbackToken));
  const wrongPath = new URL(f.calls[0].webhookUrl).pathname.replace(callbackToken, 'a'.repeat(64));
  assert.equal((await f.request(wrongPath, { method: 'POST', body: {}, headers: { 'x-signature': '' } })).status, 401);
  assert.equal((await f.request(wrongPath, { method: 'POST', body: {} })).status, 403);
  assert.equal((await f.notify(0, { paymentMethod: 'pix', transactionId: 'qa-http-1', amount: '40.25', status: 'PENDING' })).status, 202);
  assert.equal((await f.notify(0, { paymentMethod: 'pix', transactionId: 'qa-http-1', amount: '40.24', status: 'COMPLETED' })).status, 409);
  assert.equal((await f.notify(0, { paymentMethod: 'crypto', transactionId: 'qa-http-1', amount: '40.25', status: 'COMPLETED' })).status, 400);
  const correct = await f.notify(0, { paymentMethod: 'pix', transactionId: 'qa-http-1', amount: '40.25', status: 'COMPLETED' }, { 'x-event-id': 'qa-first-delivery' });
  assert.equal(correct.status, 200); assert.equal(correct.data.applied, true);
  const repeated = await f.notify(0, { paymentMethod: 'pix', transactionId: 'qa-http-1', amount: '40.25', status: 'COMPLETED' }, { 'x-event-id': 'qa-repeated-delivery' });
  assert.equal(repeated.status, 200); assert.equal(repeated.data.applied, false);
  const state = await f.request('/api/state', { cookie: f.cookie });
  assert.equal(state.data.wallets.purchase, 4025);
  assert.equal(state.data.payoutsEnabled, false);
  assert.equal(f.payoutCalls, 0);
  assert.ok(!JSON.stringify(state.data).includes(callbackToken));
  assert.equal(state.data.user.passwordHash, undefined);
});

test('missing CPF/request ID is rejected before a live call', async t => {
  const f = await fixture(t);
  assert.equal((await f.action({ action: 'deposit', amountCents: 4000, requestId: 'missing-cpf' })).status, 400);
  assert.equal((await f.action({ action: 'deposit', amountCents: 4000, cpf: '52998224725' })).status, 400);
  assert.equal(f.calls.length, 0);
  assert.equal((await f.request('/api/state', { cookie: f.cookie })).data.charges.length, 0);
});

test('unknown POST outcome is durable across restart and same request retry never resends', async t => {
  const f = await fixture(t, async () => { throw new PixProviderError('Mock timeout', { kind: 'unknown', code: 'TIMEOUT' }); });
  const payload = { action: 'deposit', amountCents: 4000, cpf: '52998224725', requestId: 'persisted-unknown' };
  const issued = await f.action(payload);
  assert.equal(issued.status, 200);
  assert.equal(issued.data.result.providerState, 'unknown');
  assert.equal(f.calls.length, 1);
  await f.restart();
  const retried = await f.action(payload);
  assert.equal(retried.status, 200);
  assert.equal(retried.data.result.id, issued.data.result.id);
  assert.equal(retried.data.result.providerState, 'unknown');
  assert.equal(f.calls.length, 1, 'a restart must not cause uncertain calls to be resent');
  assert.equal(retried.data.state.charges.length, 1);
  const completion = await f.notify(0, { transactionId: 'qa-late-after-timeout', paymentMethod: 'pix', amount: '40.00', status: 'COMPLETED' });
  assert.equal(completion.status, 200);
  assert.equal((await f.request('/api/state', { cookie: f.cookie })).data.wallets.purchase, 4000);
});

test('HTTP early callback may arrive before the mocked POST charge response', async t => {
  let f;
  f = await fixture(t, async input => {
    const early = await f.request(new URL(input.webhookUrl).pathname, { method: 'POST', body: { status: 'success', data: { transactionId: 'qa-http-early', paymentMethod: 'pix', amount: '40.00', status: 'COMPLETED' } } });
    assert.equal(early.status, 200);
    return { transactionId: 'qa-http-early', status: 'PENDING', qrCode: 'QA-NOT-PAYABLE' };
  });
  const result = await f.action({ action: 'deposit', amountCents: 4000, cpf: '52998224725', requestId: 'early-callback' });
  assert.equal(result.status, 200);
  assert.equal(result.data.result.status, 'confirmed');
  assert.equal(result.data.state.wallets.purchase, 4000);
  assert.equal(f.calls.length, 1);
});

test('HTTP rate-limited submission stores a future retry timestamp without automatic retry', async t => {
  const f = await fixture(t, async () => { throw new PixProviderError('Mock rate limit', { kind: 'rate_limited', status: 429, code: 'HTTP_429', retryAfter: 45 }); });
  const before = Date.now();
  const payload = { action: 'deposit', amountCents: 4000, cpf: '52998224725', requestId: 'rate-limited-operation' };
  const result = await f.action(payload);
  assert.equal(result.status, 200);
  assert.equal(result.data.result.providerState, 'failed');
  assert.equal(result.data.result.providerErrorCode, 'HTTP_429');
  const retryAt = Date.parse(result.data.result.retryAfter);
  assert.ok(retryAt >= before + 44000 && retryAt <= Date.now() + 46000, 'Retry-After seconds must become an absolute future timestamp');
  await f.action(payload);
  assert.equal(f.calls.length, 1);
  assert.equal((await f.request('/api/state', { cookie: f.cookie })).data.wallets.purchase, 0);
});

test('simulated balances cannot be carried into configured live server mode', async t => {
  const dataDir = mkdtempSync(join(tmpdir(), 'f1w-mode-isolation-'));
  t.after(() => rmSync(dataDir, { recursive: true, force: true }));
  const sandbox = createApp({ dataDir });
  sandbox.server.listen(0, '127.0.0.1');
  await once(sandbox.server, 'listening');
  await new Promise(resolve => sandbox.server.close(resolve));
  let live;
  try {
    assert.throws(() => { live = createApp({ dataDir, sandbox: false, pixClient: { createCharge() { throw new Error('must not call'); } }, publicBaseUrl: 'https://app.example.test' }); }, /modo|simula|homologa|dados|ambiente/i);
  } finally {
    if (live) { live.auth.close(); live.engine.close(); }
  }
});
