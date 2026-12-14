import {randomUUID} from 'node:crypto';
import assert from 'node:assert/strict';
import test from 'node:test';
import {pgFixture} from './pg-fixture.js';
import {createPostgresEngine} from '../lib/engine-postgres.js';

const HOUR = 3600000;

// Sem a migration 014: pausas e compensacoes ficam no registro de configuracao.
test('PostgreSQL sem a migration 014: pausa, retomada e compensacao usam settings', async t => {
  const f = await pgFixture(t);
  const admin = await f.user('admin@fallback.invalid', 'admin');
  const sponsor = await f.user('sponsor@fallback.invalid');
  const member = await f.user('member@fallback.invalid', 'user', sponsor.referralCode);
  const act = (id, action, payload = {}) => f.engine.execute(id, action, {requestId: randomUUID(), ...payload});
  const start = Date.parse('2026-11-05T15:00:00Z');
  const move = async hours => { f.setTime(new Date(start + hours * HOUR).toISOString()); await f.engine.processDue(); };
  const wallets = async id => (await f.engine.state(id)).wallets;

  await f.engine.execute(admin.id, 'admin_product', {productId: 'alpine', available: true});
  for (const who of [sponsor, member]) {
    await f.engine.execute(admin.id, 'admin_adjust', {targetUserId: who.id, wallet: 'purchase', amountCents: 4000, reason: 'Carga sintetica do teste'});
    await act(who.id, 'purchase', {productId: 'alpine', wallet: 'purchase'});
  }
  await move(143);
  assert.equal((await wallets(member.id)).blocked, 520);
  await move(144);
  assert.equal((await wallets(member.id)).dividends, 624);

  const dashboard = await f.engine.state(admin.id);
  assert.equal(dashboard.admin.cycleStorage, 'settings');
  assert.equal(dashboard.admin.cycleSupport, true);

  const pause = await act(admin.id, 'admin_freeze_cycles', {scope: 'user', userId: member.id, hours: 24, reason: 'Auditoria do ciclo'});
  let state = await f.engine.state(member.id);
  assert.equal(state.cyclePause.active, true);
  assert.equal(state.packages[0].cyclePaused, true);
  assert.equal(state.packages[0].nextReleaseAt, new Date(start + 12 * 24 * HOUR + 24 * HOUR).toISOString());
  const adminView = await f.engine.state(admin.id);
  assert.equal(adminView.admin.cyclePauses.length, 1);
  assert.equal(adminView.admin.cyclePauses[0].active, true);
  assert.equal(adminView.admin.cyclePauses[0].reason, 'Auditoria do ciclo');

  await act(admin.id, 'admin_resume_cycles', {pauseId: pause.id, reason: 'Fim da auditoria'});
  state = await f.engine.state(member.id);
  assert.equal(state.cyclePause.active, false);
  const resumed = (await f.engine.state(admin.id)).admin.cyclePauses.find(p => p.id === pause.id);
  assert.ok(resumed.resumedAt, 'retomada registrada no historico');

  // Compensacao de saque pago, quitada na liberacao vinculada.
  await f.engine.execute(admin.id, 'admin_adjust', {targetUserId: member.id, wallet: 'dividends', amountCents: 3000, reason: 'Saldo para conferencia'});
  const request = await act(member.id, 'withdraw', {wallet: 'dividends', amountCents: 2500, cpf: '52998224725'});
  await act(admin.id, 'admin_withdrawal', {withdrawalId: request.id, status: 'paid'});
  const compensation = await act(admin.id, 'admin_compensation', {targetUserId: member.id, withdrawalId: request.id, amountCents: 200, reason: 'Rendimento antecipado conferido'});
  assert.equal(compensation.status, 'open');
  assert.equal(compensation.remainingCents, 200);
  const listed = await f.engine.state(member.id);
  assert.equal(listed.compensations.length, 1);
  assert.equal(listed.compensations[0].id, compensation.id);

  await move(12 * 24 + 24 - 1);
  await f.engine.processDue();
  await move(12 * 24 + 24);
  const settled = (await f.engine.state(member.id)).compensations[0];
  assert.equal(settled.status, 'settled', 'compensacao quitada na liberacao');
  assert.equal(settled.remainingCents, 0);
  assert.ok((await f.engine.state(member.id)).ledger.some(row => row.kind === 'compensation' && row.amountCents === -200));

  // O registro sobrevive a reabertura do adapter (esta em settings, nao em memoria).
  const reopened = createPostgresEngine({db: f.db, sandbox: true});
  const persisted = await reopened.state(member.id);
  assert.equal(persisted.compensations.length, 1);
  assert.equal(persisted.compensations[0].status, 'settled');
  const persistedAdmin = await reopened.state(admin.id);
  assert.equal(persistedAdmin.admin.cyclePauses.length, 1);
});
