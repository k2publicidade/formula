import test from 'node:test';
import assert from 'node:assert/strict';
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { createEngine } from '../lib/engine.js';

const HOUR = 3600000;
const DAY = 24 * HOUR;
let serial = 0;

function fixture(t) {
  const directory = mkdtempSync(join(tmpdir(), 'f1w-cycles-'));
  const filename = join(directory, 'test.sqlite');
  let current = Date.parse('2026-11-05T15:00:00.000Z'); // 12h de Brasília
  const engine = createEngine({ filename, now: () => new Date(current), sandbox: true });
  t.after(() => { engine.close(); rmSync(directory, { recursive: true, force: true }); });
  const admin = engine.bootstrapAdmin({ name: 'Admin Ciclos', email: 'admin@cycles.example', phone: '11912345678', passwordHash: 'qa-only-hash' });
  const user = (referrer) => engine.register({ name: `User Ciclo ${++serial}`, email: `cycle-${serial}@cycles.example`, phone: '11912345678', passwordHash: 'qa-only-hash', referralCode: referrer?.referralCode });
  const action = (who, name, payload = {}) => engine.execute(who.id, name, { requestId: `cyc-${++serial}`, ...payload });
  const fund = (who, cents, wallet = 'purchase') => action(admin, 'admin_adjust', { targetUserId: who.id, wallet, amountCents: cents, reason: 'Fixture de ciclo' });
  const buy = (who, name = 'Alpine') => action(who, 'purchase', { productId: engine.state(admin.id).products.find(p => p.name === name).id, wallet: 'purchase' });
  const state = who => engine.state(who.id);
  const advance = hours => { current += hours * HOUR; engine.processDue(); };
  return { engine, admin, user, action, fund, buy, state, advance, now: () => current };
}

test('ciclo de 144 h: credito diario bloqueado e liberacao no fim do sexto dia', t => {
  const f = fixture(t), user = f.user();
  f.fund(user, 4000); f.buy(user);
  const activation = Date.parse(f.state(user).packages[0].activatedAt);
  assert.equal(f.state(user).packages[0].nextReleaseAt, new Date(activation + 6 * DAY).toISOString(), 'compra 12h libera as 12h do sexto dia');
  f.advance(143);
  assert.equal(f.state(user).wallets.dividends, 0);
  assert.equal(f.state(user).wallets.blocked, 520);
  assert.equal(f.state(user).packages[0].blockedCents, 520, 'painel mostra o bloqueado por pacote');
  assert.equal(f.state(user).packages[0].nextReleaseAt, new Date(activation + 6 * DAY).toISOString());
  f.advance(1);
  assert.equal(f.state(user).wallets.dividends, 624, 'inclui o credito do sexto dia');
  assert.equal(f.state(user).wallets.blocked, 0);
  // Saldo liberado abaixo do minimo nao pode ser sacado; o bloqueado nunca entra.
  assert.throws(() => f.action(user, 'withdraw', { wallet: 'dividends', amountCents: 2500, cpf: '52998224725' }), /insuficiente/);
});

test('congelar todos os usuarios para o relogio do ciclo e retoma no fim do prazo', t => {
  const f = fixture(t), user = f.user();
  f.fund(user, 4000); f.buy(user);
  const activation = Date.parse(f.state(user).packages[0].activatedAt);
  f.advance(140);
  const pause = f.action(f.admin, 'admin_freeze_cycles', { scope: 'all', hours: 24, reason: 'Auditoria interna do ciclo' });
  assert.equal(pause.scope, 'all');
  const frozen = f.state(user);
  assert.equal(frozen.cyclePause.active, true);
  assert.equal(frozen.cyclePause.resumedAt, new Date(f.now() + 24 * HOUR).toISOString());
  assert.equal(frozen.packages[0].cyclePaused, true);
  assert.equal(frozen.packages[0].nextReleaseAt, new Date(activation + 6 * DAY + 24 * HOUR).toISOString());
  f.advance(4);
  assert.equal(f.state(user).wallets.blocked, 520, 'nenhum credito durante a pausa');
  assert.equal(f.state(user).wallets.dividends, 0);
  f.advance(24);
  const resumed = f.state(user);
  assert.equal(resumed.cyclePause.active, false, 'retomada automatica no fim do prazo');
  assert.equal(resumed.wallets.dividends, 624, 'libera no relogio retomado incluindo o sexto credito');
});

test('retomada manual antecipa o fim da pausa sem perder o tempo ja congelado', t => {
  const f = fixture(t), user = f.user();
  f.fund(user, 4000); f.buy(user);
  const activation = Date.parse(f.state(user).packages[0].activatedAt);
  f.advance(100);
  const pause = f.action(f.admin, 'admin_freeze_cycles', { scope: 'user', userId: user.id, hours: 48, reason: 'Conferencia de conciliacao' });
  f.advance(12);
  f.action(f.admin, 'admin_resume_cycles', { pauseId: pause.id, reason: 'Conciliacao concluida' });
  assert.equal(f.state(user).cyclePause.active, false);
  assert.equal(f.state(user).packages[0].nextReleaseAt, new Date(activation + 6 * DAY + 12 * HOUR).toISOString());
  f.advance(43);
  assert.equal(f.state(user).wallets.dividends, 0, 'faltavam 44 horas e 12 foram congeladas: libera em 156 h');
  f.advance(1);
  assert.equal(f.state(user).wallets.dividends, 624);
});

test('pausas sobrepostas contam o tempo em comum uma unica vez', t => {
  const f = fixture(t), user = f.user();
  f.fund(user, 4000); f.buy(user);
  const activation = Date.parse(f.state(user).packages[0].activatedAt);
  f.advance(140);
  f.action(f.admin, 'admin_freeze_cycles', { scope: 'all', hours: 24, reason: 'Pausa operacional um' });
  f.advance(10);
  f.action(f.admin, 'admin_freeze_cycles', { scope: 'user', userId: user.id, hours: 24, reason: 'Pausa operacional dois' });
  // União de [140h,164h] com [150h,174h] = [140h,174h] = 34 horas.
  assert.equal(f.state(user).packages[0].nextReleaseAt, new Date(activation + 6 * DAY + 34 * HOUR).toISOString());
  f.advance(27);
  assert.equal(f.state(user).wallets.dividends, 0, 'tempo comum nao pode ser somado duas vezes');
  f.advance(1);
  assert.equal(f.state(user).wallets.dividends, 624);
});

test('compra durante a pausa comeca a contar na retomada', t => {
  const f = fixture(t), user = f.user();
  f.action(f.admin, 'admin_freeze_cycles', { scope: 'all', hours: 48, reason: 'Pausa antes da compra' });
  f.fund(user, 4000); f.buy(user);
  const activation = Date.parse(f.state(user).packages[0].activatedAt);
  assert.equal(f.state(user).packages[0].nextAccrualAt, new Date(activation + 48 * HOUR + DAY).toISOString());
  f.advance(47);
  assert.equal(f.state(user).wallets.blocked, 0);
  f.advance(25);
  assert.equal(f.state(user).wallets.blocked, 104, 'primeiro credito 24 h depois da retomada');
});

test('reprocessar o mesmo periodo nao duplica creditos, comissoes nem estornos', t => {
  const f = fixture(t), parent = f.user(), child = f.user(parent);
  f.fund(parent, 4000); f.buy(parent);
  f.fund(child, 4000); f.buy(child);
  f.advance(150);
  const before = f.state(child).wallets, beforeLedger = f.state(child).ledger.length, beforeTeam = f.state(parent).wallets.team;
  for (let i = 0; i < 4; i++) f.engine.processDue();
  f.engine.processDue();
  assert.deepEqual(f.state(child).wallets, before);
  assert.equal(f.state(child).ledger.length, beforeLedger);
  assert.equal(f.state(parent).wallets.team, beforeTeam);
  assert.equal(f.engine.state(f.admin.id).admin.commissions.filter(c => c.receiverId === parent.id).length, 1, 'uma comissao por compra');
});

test('liberacao antecipada volta ao bloqueio com a data correta do ciclo', t => {
  const f = fixture(t), user = f.user();
  f.fund(user, 4000); f.buy(user);
  const pack = f.state(user).packages[0];
  const activation = Date.parse(pack.activatedAt);
  f.advance(144);
  assert.equal(f.state(user).wallets.dividends, 624);
  const reblock = f.action(f.admin, 'admin_reblock', { targetUserId: user.id, packageId: pack.id, amountCents: 300, reason: 'Parcela liberada antes do prazo' });
  assert.equal(reblock.releaseAt, new Date(activation + 12 * DAY).toISOString(), 'proxima janela de 144 h do pacote');
  assert.equal(f.state(user).wallets.dividends, 324);
  assert.equal(f.state(user).wallets.blocked, 300);
  assert.ok(f.state(user).ledger.some(l => l.kind === 'reblock' && l.amountCents === 300), 'ajuste registrado no extrato');
  f.advance(6 * 24);
  assert.equal(f.state(user).wallets.blocked, 0);
  assert.ok(f.state(user).wallets.dividends >= 300, 'a parcela volta a ser liberada na data correta');
});

test('saque pendente exige cancelamento do Pix e devolve ao bloqueio quando o prazo nao fechou', t => {
  const f = fixture(t), user = f.user();
  f.fund(user, 4000); f.buy(user);
  const pack = f.state(user).packages[0];
  f.advance(144);
  f.fund(user, 8000, 'dividends');
  const request = f.action(user, 'withdraw', { wallet: 'dividends', amountCents: 2500, cpf: '52998224725' });
  assert.throws(() => f.action(f.admin, 'admin_withdrawal_cancel', { withdrawalId: request.id, reason: 'sem confirmacao' }), /cancelamento do Pix/);
  const cancelled = f.action(f.admin, 'admin_withdrawal_cancel', {
    withdrawalId: request.id, pixCancelled: true, destination: 'blocked', packageId: pack.id, reason: 'Pix cancelado no provedor'
  });
  assert.equal(cancelled.status, 'rejected');
  assert.equal(f.state(user).wallets.reserved, 0);
  assert.equal(f.state(user).wallets.blocked, 2500, 'prazo ainda nao fechou: volta bloqueado');
  const pending = f.action(user, 'withdraw', { wallet: 'dividends', amountCents: 2500, cpf: '52998224725' });
  f.engine.claimWithdrawalSubmission(pending.id, { callbackToken: 'c'.repeat(64) });
  f.engine.markWithdrawalSubmission(pending.id, { state: 'unknown', errorCode: 'TIMEOUT' });
  assert.throws(() => f.action(f.admin, 'admin_withdrawal_cancel', { withdrawalId: pending.id, pixCancelled: true, reason: 'resultado incerto' }), /incerto/);
  assert.equal(f.state(user).wallets.reserved, 2500, 'status incerto mantem a reserva');
});

test('saque ja pago: apenas a parcela indevida fica como saldo a compensar na liberacao correta', t => {
  const f = fixture(t), user = f.user();
  f.fund(user, 4000); f.buy(user);
  f.fund(user, 3000, 'dividends');
  const request = f.action(user, 'withdraw', { wallet: 'dividends', amountCents: 2500, cpf: '52998224725' });
  f.action(f.admin, 'admin_withdrawal', { withdrawalId: request.id, status: 'paid' });
  const compensation = f.action(f.admin, 'admin_compensation', {
    targetUserId: user.id, withdrawalId: request.id, amountCents: 200, reason: 'Parcela de rendimento antecipado'
  });
  assert.equal(compensation.kind, 'early_income');
  assert.equal(compensation.remainingCents, 200);
  assert.equal(compensation.status, 'open');
  f.advance(144);
  const state = f.state(user);
  assert.equal(state.compensations[0].status, 'settled');
  assert.equal(state.compensations[0].remainingCents, 0);
  assert.equal(state.wallets.dividends, 500 + 624 - 200, 'compensa somente a parcela indevida');
  assert.ok(state.ledger.some(l => l.kind === 'compensation' && l.amountCents === -200));

  const commissionCompensation = f.action(f.admin, 'admin_compensation', {
    targetUserId: user.id, withdrawalId: request.id, amountCents: 100, kind: 'commission', reason: 'Comissao indevida paga'
  });
  assert.equal(commissionCompensation.kind, 'commission');
  const reconciled = f.action(f.admin, 'admin_compensation_settle', { compensationId: commissionCompensation.id, reason: 'Conciliado com o extrato do provedor' });
  assert.equal(reconciled.status, 'reconciled');
});

test('comissao unica por compra e estorno pelo painel, sem comissao sobre credito ou liberacao', t => {
  const f = fixture(t), parent = f.user(), child = f.user(parent);
  f.fund(parent, 4000); f.buy(parent);
  f.fund(child, 8000); f.buy(child);
  assert.equal(f.state(parent).wallets.team, 400);
  f.advance(150);
  assert.equal(f.state(parent).wallets.team, 400, 'creditos diarios e liberacao nao pagam comissao');
  const commission = f.engine.state(f.admin.id).admin.commissions.find(c => c.receiverId === parent.id);
  assert.equal(f.engine.state(f.admin.id).admin.commissions.filter(c => c.receiverId === parent.id).length, 1);
  f.action(f.admin, 'admin_reverse_commission', { commissionId: commission.id, reason: 'Comissao gerada sobre evento indevido' });
  assert.equal(f.state(parent).wallets.team, 0);
  assert.ok(f.engine.state(f.admin.id).admin.commissions.find(c => c.id === commission.id).reversed);
  assert.throws(() => f.action(f.admin, 'admin_reverse_commission', { commissionId: commission.id, reason: 'Repeticao indevida' }), /estornada/);
});
