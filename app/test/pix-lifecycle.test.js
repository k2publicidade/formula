import test from 'node:test';
import assert from 'node:assert/strict';
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { Worker } from 'node:worker_threads';
import { createEngine } from '../lib/engine.js';

// These are synthetic callback tokens and provider IDs. No credentials/network.
const TOKEN = 'qa-callback-token-with-more-than-32-characters';
let serial = 0;

function fixture(t) {
  const dir = mkdtempSync(join(tmpdir(), 'f1w-pix-'));
  const filename = join(dir, 'domain.sqlite');
  const now = () => new Date('2026-11-05T15:00:00Z');
  let engine = createEngine({ filename, now, sandbox: true });
  const admin = engine.bootstrapAdmin({ name: 'Pix QA Admin', email: 'admin@pix.example', phone: '11912345678', passwordHash: 'qa-only-hash' });
  const user = engine.register({ name: 'Pix QA User', email: 'user@pix.example', phone: '11912345678', passwordHash: 'qa-only-hash' });
  engine.execute(admin.id, 'admin_adjust', { targetUserId: user.id, wallet: 'team', amountCents: 10000, reason: 'Mocked payout QA fixture' });
  engine.close();
  engine = createEngine({ filename, now, sandbox: false });
  t.after(() => { engine.close(); rmSync(dir, { recursive: true, force: true }); });
  function action(name, payload) { return engine.execute(user.id, name, { requestId: `pix-test-${++serial}`, ...payload }); }
  function deposit(amountCents = 4000) {
    return action('deposit', { amountCents, customerDocument: '52998224725' });
  }
  function withdraw() {
    return action('withdraw', { wallet: 'team', amountCents: 2500, cpf: '52998224725' });
  }
  return { engine, filename, admin, user, action, deposit, withdraw, state: () => engine.state(user.id) };
}

test('live-mode public APIs never manually confirm charge or mark payout paid', t => {
  const f = fixture(t), charge = f.deposit(), withdrawal = f.withdraw();
  assert.throws(() => f.action('sandbox_confirm', { chargeId: charge.id }));
  assert.throws(() => f.engine.execute(f.admin.id, 'admin_withdrawal', { withdrawalId: withdrawal.id, status: 'paid' }));
  assert.equal(f.state().wallets.purchase, 0);
  assert.equal(f.state().wallets.reserved, 2500);
});

test('charge submission has a durable single claim and secret-free state', t => {
  const f = fixture(t), charge = f.deposit();
  const first = f.engine.claimChargeSubmission(charge.id, { callbackToken: TOKEN });
  assert.equal(first.claimed, true);
  assert.equal(f.engine.claimChargeSubmission(charge.id, { callbackToken: TOKEN }).claimed, false);
  assert.equal(f.engine.verifyChargeWebhook(charge.id, TOKEN), true);
  assert.equal(f.engine.verifyChargeWebhook(charge.id, TOKEN + '-wrong'), false);
  assert.equal(f.engine.verifyChargeWebhook('missing', TOKEN), false);
  f.engine.recordChargeProvider(charge.id, { transactionId: 'qa-incoming-1', qrCode: 'QA-NOT-PAYABLE', paymentUrl: 'https://mock.example/payment/1', status: 'PENDING' });
  assert.equal(f.state().wallets.purchase, 0, 'provider registration alone must not credit money');
  assert.equal(f.engine.findChargeByProviderTransaction('qa-incoming-1').id, charge.id);
  assert.ok(!JSON.stringify(f.state()).includes(TOKEN));
  assert.ok(!JSON.stringify(first.charge).includes(TOKEN));
});

test('incoming completion requires exact amount and credits once across duplicate events', t => {
  const f = fixture(t), charge = f.deposit();
  f.engine.claimChargeSubmission(charge.id, { callbackToken: TOKEN });
  f.engine.recordChargeProvider(charge.id, { transactionId: 'qa-incoming-2', status: 'PENDING' });
  assert.throws(() => f.engine.applyPixPayment({ transactionId: 'qa-incoming-2', amountCents: 3999, status: 'COMPLETED', eventId: 'bad-amount' }));
  assert.equal(f.state().wallets.purchase, 0);
  assert.equal(f.engine.applyPixPayment({ transactionId: 'qa-incoming-2', amountCents: 4000, status: 'COMPLETED', eventId: 'good-amount' }).applied, true);
  assert.equal(f.engine.applyPixPayment({ transactionId: 'qa-incoming-2', amountCents: 4000, status: 'COMPLETED', eventId: 'delivery-retry' }).applied, false);
  assert.equal(f.state().wallets.purchase, 4000);
  try { f.engine.applyPixPayment({ transactionId: 'qa-incoming-2', amountCents: 4000, status: 'FAILED', eventId: 'stale-failure' }); } catch { /* reconciliation refusal is also safe */ }
  assert.equal(f.state().wallets.purchase, 4000, 'a stale failure must never reverse a completed deposit');
});

test('authenticated early incoming webhook may precede POST response without double credit', t => {
  const f = fixture(t), charge = f.deposit();
  f.engine.claimChargeSubmission(charge.id, { callbackToken: TOKEN });
  const result = f.engine.applyPixPayment({ chargeId: charge.id, transactionId: 'qa-early-incoming', amountCents: 4000, status: 'COMPLETED', eventId: 'early-delivery' });
  assert.equal(result.applied, true);
  f.engine.recordChargeProvider(charge.id, { transactionId: 'qa-early-incoming', status: 'PENDING' });
  assert.equal(f.state().wallets.purchase, 4000);
  assert.equal(f.state().charges[0].status, 'confirmed');
  assert.equal(f.engine.applyPixPayment({ transactionId: 'qa-early-incoming', amountCents: 4000, status: 'COMPLETED', eventId: 'late-retry' }).applied, false);
});

test('uncertain incoming submission is not retried and accepts a later authoritative completion', t => {
  const f = fixture(t), charge = f.deposit();
  f.engine.claimChargeSubmission(charge.id, { callbackToken: TOKEN });
  f.engine.markChargeSubmission(charge.id, { state: 'unknown', errorCode: 'TIMEOUT' });
  assert.equal(f.engine.claimChargeSubmission(charge.id, { callbackToken: TOKEN }).claimed, false);
  assert.equal(f.state().wallets.purchase, 0);
  assert.equal(f.engine.applyPixPayment({ chargeId: charge.id, transactionId: 'qa-after-timeout', amountCents: 4000, status: 'COMPLETED' }).applied, true);
  assert.equal(f.state().wallets.purchase, 4000);
});

test('direct Pix acquisition activates a package once without depositing into purchase wallet', t => {
  const f = fixture(t), product = f.state().products.find(p => p.name === 'Alpine');
  const charge = f.action('purchase', { productId: product.id, wallet: 'pix', customerDocument: '52998224725' });
  assert.equal(f.state().packages.length, 0);
  f.engine.claimChargeSubmission(charge.id, { callbackToken: TOKEN });
  f.engine.recordChargeProvider(charge.id, { transactionId: 'qa-buy-pix', status: 'PENDING' });
  f.engine.applyPixPayment({ transactionId: 'qa-buy-pix', amountCents: 4000, status: 'COMPLETED', eventId: 'buy-first' });
  f.engine.applyPixPayment({ transactionId: 'qa-buy-pix', amountCents: 4000, status: 'COMPLETED', eventId: 'buy-retry' });
  assert.equal(f.state().packages.length, 1);
  assert.equal(f.state().packages[0].capCents, 8000);
  assert.equal(f.state().wallets.purchase, 0);
});

test('one provider transaction cannot be attached to two local operations', t => {
  const f = fixture(t), first = f.deposit(), second = f.deposit();
  f.engine.claimChargeSubmission(first.id, { callbackToken: TOKEN });
  f.engine.claimChargeSubmission(second.id, { callbackToken: TOKEN + '-second' });
  f.engine.recordChargeProvider(first.id, { transactionId: 'qa-unique-provider-id', status: 'PENDING' });
  assert.throws(() => f.engine.recordChargeProvider(second.id, { transactionId: 'qa-unique-provider-id', status: 'PENDING' }));
  assert.throws(() => f.engine.applyPixPayment({ chargeId: second.id, transactionId: 'qa-unique-provider-id', amountCents: 4000, status: 'COMPLETED' }));
  assert.equal(f.state().wallets.purchase, 0);
});

test('failed incoming payment cannot later complete silently and needs reconciliation', t => {
  const f = fixture(t), charge = f.deposit();
  f.engine.claimChargeSubmission(charge.id, { callbackToken: TOKEN });
  f.engine.recordChargeProvider(charge.id, { transactionId: 'qa-incoming-failed', status: 'PENDING' });
  f.engine.applyPixPayment({ transactionId: 'qa-incoming-failed', amountCents: 4000, status: 'FAILED' });
  assert.equal(f.engine.claimChargeSubmission(charge.id, { callbackToken: TOKEN }).claimed, false);
  assert.throws(() => f.engine.applyPixPayment({ transactionId: 'qa-incoming-failed', amountCents: 4000, status: 'COMPLETED' }));
  assert.equal(f.state().wallets.purchase, 0);
});

test('unknown outgoing result holds gross reservation; completion checks net and settles once', t => {
  const f = fixture(t), withdrawal = f.withdraw();
  assert.equal(f.engine.claimWithdrawalSubmission(withdrawal.id, { callbackToken: TOKEN }).claimed, true);
  assert.equal(f.engine.claimWithdrawalSubmission(withdrawal.id, { callbackToken: TOKEN }).claimed, false);
  assert.equal(f.engine.verifyWithdrawalWebhook(withdrawal.id, TOKEN), true);
  assert.equal(f.engine.verifyWithdrawalWebhook(withdrawal.id, TOKEN + '-bad'), false);
  f.engine.markWithdrawalSubmission(withdrawal.id, { state: 'unknown', errorCode: 'TIMEOUT' });
  assert.equal(f.state().wallets.team, 7500);
  assert.equal(f.state().wallets.reserved, 2500);
  assert.equal(f.engine.claimWithdrawalSubmission(withdrawal.id, { callbackToken: TOKEN }).claimed, false);
  f.engine.recordWithdrawalProvider(withdrawal.id, { transactionId: 'qa-payout-1', status: 'PENDING' });
  assert.throws(() => f.engine.applyPixPayout({ transactionId: 'qa-payout-1', amountCents: 2500, status: 'COMPLETED' }));
  assert.equal(f.state().wallets.reserved, 2500, 'gross amount is not the net requested from provider');
  assert.equal(f.engine.applyPixPayout({ transactionId: 'qa-payout-1', amountCents: 2375, status: 'COMPLETED', eventId: 'payout-complete' }).applied, true);
  assert.equal(f.engine.applyPixPayout({ transactionId: 'qa-payout-1', amountCents: 2375, status: 'COMPLETED', eventId: 'payout-duplicate' }).applied, false);
  assert.equal(f.state().wallets.reserved, 0);
  assert.equal(f.state().wallets.team, 7500);
  try { f.engine.applyPixPayout({ transactionId: 'qa-payout-1', amountCents: 2375, status: 'FAILED' }); } catch { /* contradictory terminal status is refused */ }
  assert.equal(f.state().wallets.team, 7500);
  assert.ok(!JSON.stringify(f.state()).includes(TOKEN));
});

test('authoritative payout failure returns gross once; later completion is refused', t => {
  const f = fixture(t), withdrawal = f.withdraw();
  f.engine.claimWithdrawalSubmission(withdrawal.id, { callbackToken: TOKEN });
  f.engine.recordWithdrawalProvider(withdrawal.id, { transactionId: 'qa-payout-failed', status: 'PENDING' });
  assert.equal(f.engine.applyPixPayout({ transactionId: 'qa-payout-failed', amountCents: 2375, status: 'FAILED', eventId: 'fail' }).applied, true);
  assert.equal(f.engine.applyPixPayout({ transactionId: 'qa-payout-failed', amountCents: 2375, status: 'FAILED', eventId: 'duplicate-fail' }).applied, false);
  assert.equal(f.state().wallets.team, 10000);
  assert.equal(f.state().wallets.reserved, 0);
  assert.throws(() => f.engine.applyPixPayout({ transactionId: 'qa-payout-failed', amountCents: 2375, status: 'COMPLETED' }));
  assert.equal(f.engine.claimWithdrawalSubmission(withdrawal.id, { callbackToken: TOKEN }).claimed, false);
});

test('parallel submission claims allow only one external-send owner', { timeout: 20000 }, async t => {
  const f = fixture(t), charge = f.deposit();
  const source = `const {parentPort,workerData}=require('node:worker_threads');
    (async()=>{const {createEngine}=await import(workerData.url);
      const engine=createEngine({filename:workerData.filename,sandbox:false,now:()=>new Date('2026-11-05T15:00:00Z')});
      parentPort.postMessage({ready:true});
      parentPort.once('message',()=>{try{parentPort.postMessage(engine.claimChargeSubmission(workerData.id,{callbackToken:workerData.token}));}
        catch(e){parentPort.postMessage({failure:e.message});}finally{engine.close();}});
    })().catch(e=>parentPort.postMessage({failure:e.message}));`;
  const workers = [0, 1].map(i => new Worker(source, { eval: true, workerData: { url: new URL('../lib/engine.js', import.meta.url).href, filename: f.filename, id: charge.id, token: `${TOKEN}-${i}` } }));
  try {
    await Promise.all(workers.map(worker => new Promise((resolve, reject) => {
      worker.once('error', reject);
      worker.once('message', message => message.ready ? resolve() : reject(new Error(message.failure || 'Worker init failed')));
    })));
    const results = workers.map(worker => new Promise((resolve, reject) => { worker.once('message', resolve); worker.once('error', reject); }));
    workers.forEach(worker => worker.postMessage('claim'));
    const claims = await Promise.all(results);
    assert.equal(claims.filter(result => result.claimed).length, 1, JSON.stringify(claims));
    const winner = claims.findIndex(result => result.claimed);
    assert.equal(f.engine.verifyChargeWebhook(charge.id, `${TOKEN}-${winner}`), true);
    assert.equal(f.engine.verifyChargeWebhook(charge.id, `${TOKEN}-${1 - winner}`), false);
    assert.equal(f.state().wallets.purchase, 0);
  } finally { await Promise.all(workers.map(worker => worker.terminate())); }
});
