import test from 'node:test';
import assert from 'node:assert/strict';
import { payoutAmountCents } from '../lib/pix-provider.js';
import { createRuntimeApp, payoutFromEnv } from '../lib/runtime.js';
import { pgFixture } from './pg-fixture.js';

// Net que o participante deve receber (centavos) independentemente da tarifa
// que a 2PP desconta do valor enviado.
test('saque ampliado cobre a tarifa estimada do provedor', () => {
  assert.equal(payoutAmountCents(2500), 2500);
  assert.equal(payoutAmountCents(2500, { bps: 0, fixedCents: 0 }), 2500);
  assert.equal(payoutAmountCents(2500, { bps: 100 }), 2526); // ceil(2500/0.99)
  assert.equal(payoutAmountCents(2500, { bps: 400, fixedCents: 50 }), 2655);
  assert.equal(payoutAmountCents(2500, { bps: 20000 }), 2500); // taxa invalida e ignorada
  assert.equal(payoutAmountCents(0), 0);
});

test('configuracao de saque e leitura de ambiente Pix', async () => {
  assert.deepEqual(payoutFromEnv({ F1W_PAYOUT_FEE_BPS: '150', F1W_PAYOUT_FEE_FIXED_CENTS: '99' }), { bps: 150, fixedCents: 99 });
  assert.deepEqual(payoutFromEnv({ F1W_PAYOUT_FEE_BPS: 'xx' }), { bps: 0, fixedCents: 0 });
  const env = {
    F1W_BACKEND: 'sqlite', LIVE_PIX_ENABLED: 'true', PUBLIC_BASE_URL: 'https://app.example.test',
    TWOPP_BASE_URL: 'https://2pp.online', TWOPP_API_KEY: 'chave', TWOPP_API_SECRET: 'segredo',
    TWOPP_WEBHOOK_SECRET: 'segredo-do-webhook', F1W_AUTOMATIC_PAYOUTS: 'true', F1W_PAYOUT_FEE_BPS: '100',
  };
  const app = await createRuntimeApp(env, options => options, { hosted: false, jobs: false });
  assert.equal(app.sandbox, false);
  assert.equal(app.allowAutomaticPayouts, true);
  assert.deepEqual(app.payoutFee, { bps: 100, fixedCents: 0 });
  await assert.rejects(createRuntimeApp({ ...env, TWOPP_API_SECRET: '' }, options => options, { hosted: false }), /TWOPP_API_SECRET/);
  await assert.rejects(createRuntimeApp({ ...env, F1W_BACKEND: 'sqlite' }, options => options, { hosted: true }), /Supabase com origem HTTPS/);
  await assert.rejects(
    createRuntimeApp({ ...env, F1W_BACKEND: 'supabase', F1W_DATABASE_CA: '' }, options => options, { hosted: true }),
    /F1W_DATABASE_CA/
  );
});

test('PostgreSQL: saque automatico credita o liquido prometido e registra a tarifa do provedor', async t => {
  const f = await pgFixture(t);
  const admin = await f.user('admin@example.invalid', 'admin');
  const user = await f.user();
  await f.engine.execute(admin.id, 'admin_adjust', { targetUserId: user.id, wallet: 'team', amountCents: 2500, reason: 'credito sintetico' });
  const w = await f.engine.execute(user.id, 'withdraw', { wallet: 'team', amountCents: 2500, cpf: '52998224725', requestId: 'payout-fee' });
  await f.engine.claimWithdrawalSubmission(w.id, { callbackToken: 'e'.repeat(64) });
  await f.engine.recordWithdrawalProvider(w.id, { transactionId: 'payout-fee-tx', status: 'PENDING' });
  const sent = payoutAmountCents(w.netCents, { bps: 400 });
  assert.ok(sent > w.netCents);
  const result = await f.engine.applyPixPayout({
    withdrawalId: w.id, transactionId: 'payout-fee-tx',
    amountCents: w.netCents, grossCents: sent, status: 'COMPLETED',
  });
  assert.equal(result.withdrawal.status, 'paid');
  const row = (await f.adminQuery('SELECT gateway_fee,status FROM f1w.withdrawals WHERE id=$1', [w.id])).rows[0];
  assert.equal(Number(row.gateway_fee), sent - w.netCents);
  const state = await f.engine.state(user.id);
  assert.equal(state.wallets.reserved, 0);
  const audit = (await f.adminQuery("SELECT count(*)::int AS n FROM f1w.audit WHERE action='payout_net_shortfall'")).rows[0];
  assert.equal(Number(audit.n), 0);
});

test('PostgreSQL: provedor que paga menos que o prometido concilia e fica auditado', async t => {
  const f = await pgFixture(t);
  const admin = await f.user('admin@example.invalid', 'admin');
  const user = await f.user();
  await f.engine.execute(admin.id, 'admin_adjust', { targetUserId: user.id, wallet: 'team', amountCents: 2500, reason: 'credito sintetico' });
  const w = await f.engine.execute(user.id, 'withdraw', { wallet: 'team', amountCents: 2500, cpf: '52998224725', requestId: 'payout-short' });
  await f.engine.claimWithdrawalSubmission(w.id, { callbackToken: 'f'.repeat(64) });
  await f.engine.recordWithdrawalProvider(w.id, { transactionId: 'payout-short-tx', status: 'PENDING' });
  const result = await f.engine.applyPixPayout({
    withdrawalId: w.id, transactionId: 'payout-short-tx',
    amountCents: w.netCents - 10, grossCents: w.netCents, status: 'COMPLETED',
  });
  assert.equal(result.withdrawal.status, 'paid');
  const row = (await f.adminQuery('SELECT gateway_fee FROM f1w.withdrawals WHERE id=$1', [w.id])).rows[0];
  assert.equal(Number(row.gateway_fee), 10);
  const audit = (await f.adminQuery("SELECT payload FROM f1w.audit WHERE action='payout_net_shortfall'")).rows[0];
  assert.equal(Number(audit.payload.shortfallCents), 10);
});

test('CPF informado na cobranca fica gravado no perfil uma unica vez', async t => {
  const f = await pgFixture(t);
  const user = await f.user();
  assert.equal((await f.engine.getUser(user.id)).cpf, null);
  await f.engine.registerCpf(user.id, '529.982.247-25');
  assert.equal((await f.engine.getUser(user.id)).cpf, '52998224725');
  await f.engine.registerCpf(user.id, '11144477735');
  assert.equal((await f.engine.getUser(user.id)).cpf, '52998224725');
});
