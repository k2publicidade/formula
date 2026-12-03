import test from 'node:test';
import assert from 'node:assert/strict';
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { once } from 'node:events';
import { createApp } from '../server.js';

async function fixture(t) {
  const dataDir = mkdtempSync(join(tmpdir(), 'f1w-http-'));
  const recoveryMessages = [];
  const app = createApp({ dataDir, now: () => new Date('2026-11-05T15:00:00Z'), resetLogger: line => recoveryMessages.push(line) });
  app.server.listen(0, '127.0.0.1');
  await once(app.server, 'listening');
  const base = `http://127.0.0.1:${app.server.address().port}`;
  t.after(async () => {
    await new Promise((resolve, reject) => app.server.close(error => error ? reject(error) : resolve()));
    rmSync(dataDir, { recursive: true, force: true });
  });
  async function request(path, { method = 'GET', body, cookie, headers = {} } = {}) {
    const response = await fetch(base + path, { method, headers: { ...(body === undefined ? {} : { 'content-type': 'application/json' }), ...(cookie ? { cookie } : {}), ...headers }, body: body === undefined ? undefined : JSON.stringify(body) });
    const data = await response.json();
    return { status: response.status, data, headers: response.headers, cookie: response.headers.get('set-cookie')?.split(';')[0] };
  }
  async function setup() {
    const response = await request('/api/setup', { method: 'POST', body: { name: 'Admin HTTP', email: 'admin@http.example', phone: '11912345678', password: 'HTTP-test-password-2026' } });
    assert.equal(response.status, 201, JSON.stringify(response.data));
    return response;
  }
  async function register() {
    const response = await request('/api/register', { method: 'POST', body: { name: 'Participant HTTP', email: 'participant@http.example', phone: '11912345678', password: 'HTTP-test-password-2026', role: 'admin' } });
    assert.equal(response.status, 201, JSON.stringify(response.data));
    return response;
  }
  return { ...app, base, request, setup, register, recoveryMessages };
}

test('HTTP setup is explicit, cannot be repeated, and normal users cannot self-promote', async t => {
  const f = await fixture(t);
  assert.equal((await f.request('/api/session')).data.needsSetup, true);
  assert.equal((await f.request('/api/state')).status, 401);
  const premature = await f.request('/api/register', { method: 'POST', body: { name: 'Early', email: 'early@http.example', phone: '11912345678', password: 'HTTP-test-password-2026' } });
  assert.equal(premature.status, 409);
  const admin = await f.setup();
  assert.equal(admin.data.user.role, 'admin');
  assert.equal((await f.request('/api/session', { cookie: admin.cookie })).data.needsSetup, false);
  const duplicate = await f.request('/api/setup', { method: 'POST', body: { name: 'Fake', email: 'fake@http.example', phone: '11912345678', password: 'HTTP-test-password-2026' } });
  assert.equal(duplicate.status, 409);
  const user = await f.register();
  assert.equal(user.data.user.role, 'user');
  assert.ok(user.headers.get('set-cookie').includes('HttpOnly'));
  assert.ok(user.headers.get('set-cookie').includes('SameSite=Strict'));
  assert.equal(user.data.user.passwordHash, undefined);
  const state = await f.request('/api/state', { cookie: user.cookie });
  assert.equal(state.status, 200);
  assert.equal(state.data.user.passwordHash, undefined);
  assert.equal(state.data.admin, undefined);
  const noAdmin = await f.request('/api/action', { method: 'POST', cookie: user.cookie, body: { action: 'admin_code', code: 'HACK', amountCents: 4000, maxUses: 10, expiresAt: '2027-01-01T00:00:00Z', enabled: true } });
  assert.ok(noAdmin.status >= 400);
  assert.equal((await f.request(`/api/admin/user?id=${admin.data.user.id}`, { cookie: user.cookie })).status, 403);
});

test('HTTP mutating endpoints reject foreign origins and cross-site fetch', async t => {
  const f = await fixture(t), admin = await f.setup();
  const body = { action: 'admin_adjust', targetUserId: admin.data.user.id, wallet: 'purchase', amountCents: 100, reason: 'cross-origin attempt' };
  assert.equal((await f.request('/api/action', { method: 'POST', cookie: admin.cookie, body, headers: { origin: 'https://foreign.example' } })).status, 403);
  assert.equal((await f.request('/api/action', { method: 'POST', cookie: admin.cookie, body, headers: { 'sec-fetch-site': 'cross-site' } })).status, 403);
  const state = await f.request('/api/state', { cookie: admin.cookie });
  assert.equal(state.data.wallets.purchase, 0);
  assert.equal(state.headers.get('x-frame-options'), 'DENY');
  assert.equal(state.headers.get('x-content-type-options'), 'nosniff');
  assert.ok(state.headers.get('content-security-policy').includes("frame-ancestors 'none'"));
});

test('HTTP reset uses a one-time local token, revokes old sessions and changes password', async t => {
  const f = await fixture(t); await f.setup(); const user = await f.register();
  const recovery = await f.request('/api/recover', { method: 'POST', body: { email: user.data.user.email } });
  assert.equal(recovery.status, 200);
  assert.deepEqual(recovery.data, { ok: true });
  assert.equal(f.recoveryMessages.length, 1);
  const token = new URL(f.recoveryMessages[0].match(/http:\/\/\S+/)[0]).searchParams.get('reset');
  assert.ok(token);
  const password = 'HTTP-new-password-2026';
  assert.equal((await f.request('/api/reset', { method: 'POST', body: { token, password } })).status, 200);
  assert.equal((await f.request('/api/state', { cookie: user.cookie })).status, 401);
  assert.ok((await f.request('/api/reset', { method: 'POST', body: { token, password } })).status >= 400);
  assert.equal((await f.request('/api/login', { method: 'POST', body: { email: user.data.user.email, password: 'HTTP-test-password-2026' } })).status, 401);
  assert.equal((await f.request('/api/login', { method: 'POST', body: { email: user.data.user.email, password } })).status, 200);
  const unknown = await f.request('/api/recover', { method: 'POST', body: { email: 'missing@http.example' } });
  assert.deepEqual(unknown.data, recovery.data, 'recovery does not disclose account existence');
});

test('HTTP logout revokes session and payload validation bounds request size', async t => {
  const f = await fixture(t), admin = await f.setup();
  assert.equal((await f.request('/api/action', { method: 'POST', cookie: admin.cookie, body: { action: 'ticket', subject: 'x', message: 'x'.repeat(40000) } })).status, 413);
  const invalid = await fetch(f.base + '/api/action', { method: 'POST', headers: { 'content-type': 'application/json', cookie: admin.cookie }, body: '{' });
  assert.equal(invalid.status, 400);
  const wrongType = await fetch(f.base + '/api/action', { method: 'POST', headers: { 'content-type': 'text/plain', cookie: admin.cookie }, body: '{}' });
  assert.equal(wrongType.status, 415);
  assert.equal((await f.request('/api/logout', { method: 'POST', body: {}, cookie: admin.cookie })).status, 200);
  assert.equal((await f.request('/api/state', { cookie: admin.cookie })).status, 401);
});

test('server refuses to activate live financial mode without a real provider', () => {
  assert.throws(() => createApp({ sandbox: false }), /Pix real/);
});
