import {readFileSync} from 'node:fs';
import {randomUUID} from 'node:crypto';
import assert from 'node:assert/strict';
import test from 'node:test';
import {pgFixture} from './pg-fixture.js';

const HOUR = 3600000;

async function consolidated(t) {
  const f = await pgFixture(t, {extra: []});
  await f.adminExec(readFileSync(new URL('../../supabase/006_consolidated_rules.sql', import.meta.url), 'utf8'));
  await f.adminExec(readFileSync(new URL('../../supabase/012_admin_capabilities.sql', import.meta.url), 'utf8'));
  await f.adminExec(readFileSync(new URL('../../supabase/014_cycles_freeze.sql', import.meta.url), 'utf8'));
  const admin = await f.user('admin@cycles.invalid', 'admin');
  const act = (id, action, payload = {}) => f.engine.execute(id, action, {requestId: randomUUID(), ...payload});
  return {f, admin, act};
}

test('PostgreSQL 014: ciclo de 144 h, pausa, retomada e conciliacao', async t => {
  const {f, admin: _admin, act} = await consolidated(t);
  const admin = _admin;
  const sponsor = await f.user('sponsor@cycles.invalid');
  const member = await f.user('member@cycles.invalid', 'user', sponsor.referralCode);
  const version = await f.adminQuery('SELECT version FROM f1w.schema_migrations ORDER BY version DESC LIMIT 1');
  assert.equal(version.rows[0].version, 14);

  const start = Date.parse('2026-11-05T15:00:00Z');
  const move = async hours => { f.setTime(new Date(start + hours * HOUR).toISOString()); await f.engine.processDue(); };
  const wallets = async id => (await f.engine.state(id)).wallets;

  // Compra confirmada: 24 h por credito, bloqueio ate 144 h.
  await f.engine.execute(admin.id, 'admin_adjust', {targetUserId: sponsor.id, wallet: 'purchase', amountCents: 4000, reason: 'Credito sintetico do teste'});
  await act(sponsor.id, 'purchase', {productId: 'f1w-alpine', wallet: 'purchase'});
  await f.engine.execute(admin.id, 'admin_adjust', {targetUserId: member.id, wallet: 'purchase', amountCents: 4000, reason: 'Credito sintetico do teste'});
  await act(member.id, 'purchase', {productId: 'f1w-alpine', wallet: 'purchase'});
  await move(143);
  let state = await f.engine.state(member.id);
  assert.equal(state.wallets.dividends, 0);
  assert.equal(state.wallets.blocked, 1400, 'cinco creditos de 280 bloqueados');
  assert.equal(state.packages[0].blockedCents, 1400);
  await move(144);
  state = await f.engine.state(member.id);
  assert.equal(state.wallets.dividends, 1680, 'sexto credito liberado com o ciclo');
  assert.equal(state.packages[0].nextReleaseAt, new Date(start + 12 * 24 * HOUR).toISOString());

  // Pausa administrativa de 24 h congela o relogio; retomada automatica no fim.
  const pause = await act(admin.id, 'admin_freeze_cycles', {scope: 'all', hours: 24, reason: 'Auditoria do ciclo'});
  assert.equal(pause.scope, 'all');
  state = await f.engine.state(member.id);
  assert.equal(state.cyclePause.active, true);
  assert.equal(state.packages[0].nextReleaseAt, new Date(start + 12 * 24 * HOUR + 24 * HOUR).toISOString());
  await move(12 * 24 + 23);
  assert.equal((await f.engine.state(member.id)).wallets.blocked, 1400, 'pausa segura a liberacao');
  await move(12 * 24 + 24);
  state = await f.engine.state(member.id);
  assert.equal(state.wallets.blocked, 0);
  assert.equal(state.wallets.dividends, 1680 + 1680, 'dois ciclos liberados');

  // Ajuste de liberacao antecipada volta ao bloqueio com a data do ciclo.
  const pack = state.packages[0];
  const reblock = await act(admin.id, 'admin_reblock', {targetUserId: member.id, packageId: pack.id, amountCents: 300, reason: 'Parcela liberada antes do prazo'});
  assert.equal(reblock.amountCents, 300);
  assert.ok(Date.parse(reblock.releaseAt) > start);
  state = await f.engine.state(member.id);
  assert.equal(state.wallets.dividends, 1680 + 1680 - 300);
  assert.equal(state.wallets.blocked, 300);

  // Saque pendente: exige cancelamento do Pix; devolve ao bloqueio quando o prazo nao fechou.
  const request = await act(member.id, 'withdraw', {wallet: 'dividends', amountCents: 1000, cpf: '52998224725'});
  assert.equal(request.status, 'pending');
  await assert.rejects(act(admin.id, 'admin_withdrawal_cancel', {withdrawalId: request.id, reason: 'sem confirmacao'}), /cancelamento do Pix/);
  const cancelled = await act(admin.id, 'admin_withdrawal_cancel', {withdrawalId: request.id, pixCancelled: true, destination: 'blocked', packageId: pack.id, reason: 'Pix cancelado no provedor'});
  assert.equal(cancelled.status, 'rejected');
  state = await f.engine.state(member.id);
  assert.equal(state.wallets.reserved, 0);
  assert.equal(state.wallets.blocked, 1300, '300 do ajuste + 1000 devolvidos ao bloqueio');

  // Saque pago: compensacao apenas da parcela indevida, aplicada na liberacao correta.
  await move(12 * 24 + 24 + 6 * 24); // intervalo de seis dias entre solicitacoes
  const paid = await act(member.id, 'withdraw', {wallet: 'dividends', amountCents: 1000, cpf: '52998224725'});
  await act(admin.id, 'admin_withdrawal', {withdrawalId: paid.id, status: 'approved'});
  await act(admin.id, 'admin_withdrawal', {withdrawalId: paid.id, status: 'paid'});
  const compensation = await act(admin.id, 'admin_compensation', {targetUserId: member.id, withdrawalId: paid.id, amountCents: 200, reason: 'Rendimento antecipado conferido'});
  assert.equal(compensation.status, 'open');
  assert.equal(compensation.remainingCents, 200);
  await move(12 * 24 + 24 + 6 * 24 + 6 * 24); // fecha a janela de 144 h vinculada (pausa desloca um ciclo)
  await f.engine.processDue();
  const settled = (await f.engine.state(member.id)).compensations[0];
  assert.equal(settled.status, 'settled', 'compensacao quitada na liberacao vinculada');
  assert.equal(settled.remainingCents, 0);

  // Comissao unica por compra e estorno auditado no painel.
  const commissions = (await f.engine.state(admin.id)).admin.commissions.filter(c => c.receiverId === sponsor.id);
  assert.equal(commissions.length, 1, 'uma comissao por compra confirmada');
  assert.equal(commissions[0].paidCents, 400);
  await act(admin.id, 'admin_reverse_commission', {commissionId: commissions[0].id, reason: 'Comissao gerada sobre evento indevido'});
  const after = (await f.engine.state(admin.id)).admin.commissions.find(c => c.id === commissions[0].id);
  assert.equal(after.reversed, true);
});
