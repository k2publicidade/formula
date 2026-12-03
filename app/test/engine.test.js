import test from 'node:test';
import assert from 'node:assert/strict';
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { Worker } from 'node:worker_threads';
import { createEngine } from '../lib/engine.js';

const HOUR = 3600000;
const DAY = 24 * HOUR;
let serial = 0;

function fixture(t, options = {}) {
  const directory = mkdtempSync(join(tmpdir(), 'f1w-qa-'));
  const filename = join(directory, 'test.sqlite');
  let current = Date.parse('2026-11-05T15:00:00.000Z'); // 12h Brasilia
  const engine = createEngine({ filename, now: () => new Date(current), sandbox: true, ...options });
  t.after(() => { engine.close(); rmSync(directory, { recursive: true, force: true }); });
  const admin = engine.bootstrapAdmin({ name: 'Admin QA', email: 'admin@qa.example', phone: '11912345678', passwordHash: 'qa-only-hash' });
  function user(referrer, suffix = ++serial) {
    return engine.register({ name: `User QA ${suffix}`, email: `user-${suffix}@qa.example`, phone: '11912345678', passwordHash: 'qa-only-hash', referralCode: referrer?.referralCode });
  }
  function action(who, name, payload = {}) { return engine.execute(who.id, name, { requestId: `qa-${++serial}`, ...payload }); }
  function fund(who, cents, wallet = 'purchase') { return action(admin, 'admin_adjust', { targetUserId: who.id, wallet, amountCents: cents, reason: 'Fixture QA, valor simulado' }); }
  function product(name = 'Alpine') { return engine.state(admin.id).products.find(p => p.name === name); }
  function buy(who, name = 'Alpine', wallet = 'purchase', payload = {}) { return action(who, 'purchase', { productId: product(name).id, wallet, ...payload }); }
  function state(who) { return engine.state(who.id); }
  function advance(hours) { current += hours * HOUR; engine.processDue(); }
  return { engine, filename, directory, admin, user, action, fund, product, buy, state, advance, now: () => current };
}

test('registration is not admin and public state never exposes password hashes', t => {
  const f = fixture(t);
  const user = f.user();
  assert.equal(f.state(user).user.role, 'user');
  assert.equal(f.engine.getUser(user.id).passwordHash, undefined);
  assert.equal(f.state(user).admin, undefined);
  assert.throws(() => f.action(user, 'admin_adjust', { targetUserId: user.id, wallet: 'purchase', amountCents: 100, reason: 'bad' }));
  assert.throws(() => f.action(user, 'admin_tick', { advanceHours: 24 }));
  assert.throws(() => f.action(user, 'admin_product', { productId: f.product().id, priceCents: 1 }));
});

test('catalog matches the eight specified rates, prices and daily amounts', t => {
  const f = fixture(t);
  const products = f.state(f.admin).products;
  assert.equal(products.length, 8);
  const expected = [
    ['Alpine', 4000, 260, 104], ['Audi', 8000, 280, 224],
    ['Williams', 16000, 300, 480], ['Aston Martin', 32000, 320, 1024],
    ['Red Bull Racing', 64000, 340, 2176], ['Mercedes', 128000, 360, 4608],
    ['McLaren', 256000, 380, 9728], ['Ferrari', 512000, 400, 20480],
  ];
  for (const [name, price, rate, daily] of expected) {
    const p = products.find(p => p.name === name);
    assert.ok(p, name);
    assert.equal(p.priceCents, price);
    assert.equal(p.dailyRateBps, rate);
    assert.equal(Math.floor(p.priceCents * p.dailyRateBps / 10000), daily);
  }
});

test('duplicate Pix confirmation and purchase retry do not duplicate money or activation', t => {
  const f = fixture(t), user = f.user();
  f.action(user, 'deposit', { amountCents: 8000 });
  const charge = f.state(user).charges[0];
  assert.ok(charge.id);
  f.action(user, 'sandbox_confirm', { chargeId: charge.id });
  f.action(user, 'sandbox_confirm', { chargeId: charge.id });
  assert.equal(f.state(user).wallets.purchase, 8000);
  const payload = { productId: f.product().id, wallet: 'purchase', requestId: 'stable-purchase' };
  f.engine.execute(user.id, 'purchase', payload);
  f.engine.execute(user.id, 'purchase', payload);
  assert.equal(f.state(user).wallets.purchase, 4000);
  assert.equal(f.state(user).packages.length, 1);
  const other = f.user();
  assert.throws(() => f.action(other, 'sandbox_confirm', { chargeId: charge.id }));
});

test('deposit is not a purchase and does not generate a referral commission', t => {
  const f = fixture(t), parent = f.user(), child = f.user(parent);
  f.fund(parent, 4000); f.buy(parent);
  f.action(child, 'deposit', { amountCents: 4000 });
  f.action(child, 'sandbox_confirm', { chargeId: f.state(child).charges[0].id });
  assert.equal(f.state(child).packages.length, 0);
  assert.equal(f.state(parent).wallets.team, 0);
  f.buy(child);
  assert.equal(f.state(parent).wallets.team, 400);
});

test('24-hour accrual and five-day individual unlock; blocked money cannot be spent', t => {
  const f = fixture(t), user = f.user();
  f.fund(user, 4000); f.buy(user);
  f.advance(23);
  assert.equal(f.state(user).wallets.blocked, 0);
  f.advance(1);
  assert.equal(f.state(user).wallets.blocked, 104);
  assert.equal(f.state(user).wallets.dividends, 0);
  assert.throws(() => f.buy(user, 'Alpine', 'dividends'));
  assert.throws(() => f.action(user, 'withdraw', { wallet: 'dividends', amountCents: 2500, cpf: '52998224725' }));
  f.advance(96);
  assert.equal(f.state(user).wallets.blocked, 0);
  assert.equal(f.state(user).wallets.dividends, 520);
  f.engine.processDue();
  assert.equal(f.state(user).wallets.dividends, 520, 'repeated scheduler is idempotent');
});

test('final dividend is partial, own overflow is lost and closed package still unlocks', t => {
  const f = fixture(t), user = f.user();
  f.fund(user, 8000); f.buy(user);
  const first = f.state(user).packages[0].id;
  f.advance(75 * 24);
  assert.equal(f.state(user).wallets.dividends, 7800);
  f.buy(user);
  f.advance(2 * 24);
  let state = f.state(user);
  const oldPackage = state.packages.find(p => p.id === first);
  const recentPackage = state.packages.find(p => p.id !== first);
  assert.equal(oldPackage.earnedCents, 8000);
  assert.equal(oldPackage.capCents, 8000);
  assert.notEqual(oldPackage.status, 'active');
  assert.equal(recentPackage.earnedCents, 208, 'own excess must not transfer');
  assert.equal(state.wallets.blocked, 408, '200 final cents + 208 new cents are blocked');
  f.advance(3 * 24);
  state = f.state(user);
  assert.equal(state.wallets.blocked, 0);
  assert.equal(state.wallets.dividends, 8520, '8000 total old plus 520 new');
});

test('five-day cycles are anchored to each acquisition, not a shared calendar', t => {
  const f = fixture(t), user = f.user();
  f.fund(user, 8000); f.buy(user);
  f.advance(48); f.buy(user);
  f.advance(72);
  assert.equal(f.state(user).wallets.dividends, 520);
  assert.equal(f.state(user).wallets.blocked, 312);
  f.advance(48);
  assert.equal(f.state(user).wallets.dividends, 1040);
  assert.equal(f.state(user).wallets.blocked, 208);
});

test('unilevel rejects insufficient qualification and uses a final partial dividend as its base', t => {
  const f = fixture(t), parent = f.user(), child = f.user(parent);
  f.fund(child, 4000); f.buy(child);
  f.advance(76 * 24);
  assert.equal(f.state(parent).wallets.team, 0, 'unqualified historical commissions are lost');
  assert.equal(f.state(child).packages[0].earnedCents, 7904);
  f.fund(parent, 512000); f.buy(parent, 'Ferrari');
  assert.equal(f.state(parent).wallets.team, 0, 'new qualification does not recover lost events');
  f.advance(24);
  assert.equal(f.state(child).packages[0].earnedCents, 8000);
  assert.equal(f.state(parent).wallets.team, 9, '10% of 96 cents floors to 9, not 10% of nominal 104');
});

test('network overflow without another active cap is lost and cap remains after withdrawing', t => {
  const f = fixture(t), parent = f.user(), child = f.user(parent);
  f.fund(parent, 4000); f.buy(parent); f.advance(24);
  f.fund(child, 20 * 4000);
  for (let i = 0; i < 20; i++) f.buy(child);
  const state = f.state(parent);
  assert.equal(state.packages[0].earnedCents, 8000);
  assert.equal(state.wallets.team, 7896, '104 remaining overflow is lost');
  assert.equal(state.network.active, 1);
  f.action(parent, 'withdraw', { wallet: 'team', amountCents: 2500, cpf: '52998224725' });
  assert.equal(f.state(parent).packages[0].earnedCents, 8000);
  f.action(f.admin, 'admin_withdrawal', { withdrawalId: f.state(parent).withdrawals[0].id, status: 'paid' });
  assert.equal(f.state(parent).wallets.reserved, 0);
  assert.equal(f.state(parent).wallets.team, 5396);
  assert.equal(f.state(parent).packages[0].earnedCents, 8000, 'settlement never restores cap');
});

test('direct commission qualifies by one package, never by summed smaller packages', t => {
  const f = fixture(t), parent = f.user(), child = f.user(parent);
  f.fund(parent, 16000); f.buy(parent); f.buy(parent);
  f.fund(child, 16000); f.buy(child, 'Audi');
  assert.equal(f.state(parent).wallets.team, 0);
  f.buy(parent, 'Audi');
  assert.equal(f.state(parent).wallets.team, 0, 'lost commission is never recovered');
  f.buy(child, 'Audi');
  assert.equal(f.state(parent).wallets.team, 800);
});

test('network earnings fill smaller caps and carry into next active package', t => {
  const f = fixture(t), parent = f.user(), child = f.user(parent);
  f.fund(parent, 12000); f.buy(parent); f.buy(parent, 'Audi');
  f.fund(child, 19 * 4000 + 8000);
  for (let i = 0; i < 19; i++) f.buy(child);
  assert.equal(f.state(parent).wallets.team, 7600);
  f.buy(child, 'Audi');
  const state = f.state(parent);
  assert.equal(state.wallets.team, 8400);
  assert.equal(state.packages.find(p => p.productName === 'Alpine').earnedCents, 8000);
  assert.equal(state.packages.find(p => p.productName === 'Audi').earnedCents, 400);
});

test('unilevel pays six levels, each on actual dividend, while network counts deeper levels', t => {
  const f = fixture(t), chain = [f.user()];
  for (let i = 1; i < 8; i++) chain.push(f.user(chain[i - 1]));
  for (const user of chain) { f.fund(user, 4000); f.buy(user); }
  const before = chain.map(user => f.state(user).wallets.team);
  f.advance(24);
  // Each descendant's Alpine generates 104 cents. Floor per-event cents is provisional.
  const percentages = [10, 8, 6, 4, 2, 1];
  for (let i = 0; i < chain.length; i++) {
    const count = Math.min(6, chain.length - i - 1);
    const expected = percentages.slice(0, count).reduce((sum, p) => sum + Math.floor(104 * p / 100), 0);
    assert.equal(f.state(chain[i]).wallets.team - before[i], expected, `ancestor ${i}`);
  }
  assert.equal(f.state(chain[0]).network.total, 7);
  assert.equal(f.state(chain[0]).network.active, 7);
  assert.equal(f.state(chain[0]).network.members.length, 7);
});

test('discount uses full price for caps, dividends and direct commission; later edits preserve acquisition', t => {
  const f = fixture(t), parent = f.user(), child = f.user(parent);
  f.fund(parent, 8000); f.buy(parent, 'Audi');
  const audi = f.product('Audi');
  f.action(f.admin, 'admin_product', { productId: audi.id, discountBps: 1000 });
  f.fund(child, 7200); f.buy(child, 'Audi');
  let pack = f.state(child).packages[0];
  assert.equal(pack.priceCents, 8000);
  assert.equal(pack.paidCents, 7200);
  assert.equal(pack.capCents, 16000);
  assert.equal(f.state(parent).wallets.team, 800);
  f.action(f.admin, 'admin_product', { productId: audi.id, priceCents: 16000, dailyRateBps: 400 });
  f.advance(24);
  pack = f.state(child).packages[0];
  assert.equal(pack.priceCents, 8000);
  assert.equal(pack.dailyRateBps, 280);
  assert.equal(pack.earnedCents, 224);
});

test('codes enforce one redemption, total users, expiry and purchase-only credit', t => {
  const f = fixture(t), first = f.user(), second = f.user();
  f.action(f.admin, 'admin_code', { code: 'QA-ONE', amountCents: 4000, maxUses: 1, expiresAt: new Date(f.now() + DAY).toISOString(), enabled: true });
  f.action(first, 'redeem', { code: 'QA-ONE' });
  assert.equal(f.state(first).wallets.purchase, 4000);
  assert.equal(f.state(first).packages.length, 0);
  assert.throws(() => f.action(first, 'redeem', { code: 'QA-ONE' }));
  assert.throws(() => f.action(second, 'redeem', { code: 'QA-ONE' }));
  f.action(f.admin, 'admin_code', { code: 'QA-EXPIRES', amountCents: 100, maxUses: 2, expiresAt: new Date(f.now() + HOUR).toISOString(), enabled: true });
  f.advance(2);
  assert.throws(() => f.action(second, 'redeem', { code: 'QA-EXPIRES' }));
  assert.throws(() => f.action(first, 'withdraw', { wallet: 'purchase', amountCents: 2500, cpf: '52998224725' }));
});

test('idempotency rejects conflicting payloads and invalid money never changes balances', t => {
  const f = fixture(t), user = f.user();
  f.fund(user, 16000);
  const stable = { requestId: 'one-action', productId: f.product().id, wallet: 'purchase' };
  f.engine.execute(user.id, 'purchase', stable);
  assert.throws(() => f.engine.execute(user.id, 'purchase', { ...stable, productId: f.product('Audi').id }));
  for (const amountCents of [-1, 1.5, NaN, Infinity, Number.MAX_SAFE_INTEGER + 1, '4000']) {
    assert.throws(() => f.action(user, 'deposit', { amountCents }));
  }
  assert.equal(f.state(user).wallets.purchase, 12000);
  assert.equal(f.state(user).packages.length, 1);
  assert.equal(f.state(user).charges.length, 0);
});

test('withdrawal reserves gross, computes correct fees, enforces minimum and rejects once', t => {
  const f = fixture(t), user = f.user();
  f.fund(user, 5000, 'team'); f.fund(user, 5000, 'dividends');
  assert.throws(() => f.action(user, 'withdraw', { wallet: 'team', amountCents: 2499, cpf: '52998224725' }));
  f.action(user, 'withdraw', { wallet: 'team', amountCents: 2500, cpf: '52998224725' });
  let state = f.state(user);
  const first = state.withdrawals[0];
  assert.equal(first.grossCents, 2500); assert.equal(first.feeCents, 125); assert.equal(first.netCents, 2375);
  assert.equal(state.wallets.team, 2500); assert.equal(state.wallets.reserved, 2500);
  f.action(user, 'withdraw', { wallet: 'dividends', amountCents: 2500 });
  const second = f.state(user).withdrawals.find(w => w.id !== first.id);
  assert.equal(second.feeCents, 175); assert.equal(second.netCents, 2325);
  assert.throws(() => f.action(user, 'withdraw', { wallet: 'team', amountCents: 3000 }));
  f.action(f.admin, 'admin_withdrawal', { withdrawalId: first.id, status: 'rejected' });
  try { f.action(f.admin, 'admin_withdrawal', { withdrawalId: first.id, status: 'rejected' }); } catch { /* explicit rejection also satisfies once-only restoration */ }
  state = f.state(user);
  assert.equal(state.wallets.team, 5000); assert.equal(state.wallets.reserved, 2500);
  assert.throws(() => f.action(user, 'withdraw', { wallet: 'team', amountCents: 2500, cpf: '11111111111' }));
});

test('withdrawal closes at 18h Brasilia and does not destroy available balance', t => {
  const f = fixture(t), user = f.user();
  f.fund(user, 5000, 'team');
  f.advance(6);
  assert.throws(() => f.action(user, 'withdraw', { wallet: 'team', amountCents: 2500, cpf: '52998224725' }));
  assert.equal(f.state(user).wallets.team, 5000);
});

test('SQLite persists packages, balances and idempotency across reopening', t => {
  const f = fixture(t), user = f.user();
  f.fund(user, 8000); f.buy(user, 'Alpine', 'purchase', { requestId: 'persisted-buy' });
  const second = createEngine({ filename: f.filename, now: () => new Date(f.now()), sandbox: true });
  try {
    assert.equal(second.state(user.id).packages.length, 1);
    second.execute(user.id, 'purchase', { productId: f.product().id, wallet: 'purchase', requestId: 'persisted-buy' });
    assert.equal(second.state(user.id).wallets.purchase, 4000);
    assert.equal(second.state(user.id).packages.length, 1);
  } finally { second.close(); }
});

async function race(f, actions) {
  const url = new URL('../lib/engine.js', import.meta.url).href;
  const source = `const { parentPort, workerData } = require('node:worker_threads');
    (async () => {
      const { createEngine } = await import(workerData.url);
      const engine = createEngine({filename:workerData.filename,now:()=>new Date(workerData.now),sandbox:true});
      parentPort.postMessage({ready:true});
      parentPort.once('message', () => {
        try { engine.execute(workerData.userId,workerData.action,workerData.payload); parentPort.postMessage({ok:true}); }
        catch (error) { parentPort.postMessage({ok:false,error:error.message}); }
        finally { engine.close(); }
      });
    })().catch(error => { parentPort.postMessage({failure:error.message}); });`;
  const workers = actions.map(action => new Worker(source, { eval: true, workerData: { url, filename: f.filename, now: f.now(), ...action } }));
  try {
    await Promise.all(workers.map(worker => new Promise((resolve, reject) => {
      worker.once('error', reject);
      worker.once('message', message => message.ready ? resolve() : reject(new Error(message.failure || 'Worker did not initialize')));
    })));
    const results = workers.map(worker => new Promise((resolve, reject) => { worker.once('message', resolve); worker.once('error', reject); }));
    workers.forEach(worker => worker.postMessage('go'));
    return await Promise.all(results);
  } finally { await Promise.all(workers.map(worker => worker.terminate())); }
}

test('excessive advance leaves clock and financial state unchanged', t => {
  const f=fixture(t,{maxDueEvents:4}), user=f.user();
  f.fund(user,4000); f.buy(user);
  const before=f.state(user);
  assert.throws(()=>f.action(f.admin,'admin_tick',{advanceHours:72}),/Limite de processamento/);
  assert.deepEqual(f.state(user),before);
  f.action(f.admin,'admin_tick',{advanceHours:48});
  assert.equal(f.state(user).packages[0].earnedCents,208);
});

test('parallel withdrawals reserve the available balance only once', {timeout:20000}, async t=>{
  const f=fixture(t), user=f.user(); f.fund(user,2500,'team');
  const results=await race(f,['a','b'].map(requestId=>({userId:user.id,action:'withdraw',payload:{wallet:'team',amountCents:2500,cpf:'52998224725',requestId}})));
  assert.equal(results.filter(r=>r.ok).length,1,JSON.stringify(results));
  const state=f.state(user);
  assert.equal(state.wallets.team,0); assert.equal(state.wallets.reserved,2500);
  assert.equal(state.withdrawals.length,1);
});

test('parallel identical requestId creates one purchase', {timeout:20000}, async t=>{
  const f=fixture(t), user=f.user(); f.fund(user,8000);
  const action={userId:user.id,action:'purchase',payload:{productId:f.product().id,wallet:'purchase',requestId:'parallel-identical'}};
  const results=await race(f,[action,action]);
  assert.equal(results.filter(r=>r.ok).length,2,JSON.stringify(results));
  assert.equal(f.state(user).packages.length,1);
  assert.equal(f.state(user).wallets.purchase,4000);
});

test('parallel referral credits respect the shared cap', {timeout:20000}, async t=>{
  const f=fixture(t), parent=f.user(), children=[f.user(parent),f.user(parent)];
  f.fund(parent,4000); f.buy(parent);
  const donor=f.user(parent); f.fund(donor,19*4000);
  for(let i=0;i<19;i++) f.buy(donor);
  for(const child of children) f.fund(child,4000);
  const results=await race(f,children.map((child,i)=>({userId:child.id,action:'purchase',payload:{productId:f.product().id,wallet:'purchase',requestId:'cap-race-'+i}})));
  assert.equal(results.filter(r=>r.ok).length,2,JSON.stringify(results));
  assert.equal(f.state(parent).wallets.team,8000);
  assert.equal(f.state(parent).packages[0].earnedCents,8000);
});

test('parallel database connections cannot spend one balance twice', { timeout: 20000 }, async t => {
  const f = fixture(t), user = f.user(); f.fund(user, 4000);
  const results = await race(f, ['race-buy-a', 'race-buy-b'].map(requestId => ({ userId: user.id, action: 'purchase', payload: { productId: f.product().id, wallet: 'purchase', requestId } })));
  assert.equal(results.filter(r => r.ok).length, 1, JSON.stringify(results));
  assert.equal(f.state(user).wallets.purchase, 0);
  assert.equal(f.state(user).packages.length, 1);
});

test('parallel redemption respects global coupon quantity', { timeout: 20000 }, async t => {
  const f = fixture(t), users = [f.user(), f.user()];
  f.action(f.admin, 'admin_code', { code: 'RACE-ONE', amountCents: 4000, maxUses: 1, expiresAt: new Date(f.now() + DAY).toISOString(), enabled: true });
  const results = await race(f, users.map((user, i) => ({ userId: user.id, action: 'redeem', payload: { code: 'RACE-ONE', requestId: `race-code-${i}` } })));
  assert.equal(results.filter(r => r.ok).length, 1, JSON.stringify(results));
  assert.equal(users.reduce((sum, user) => sum + f.state(user).wallets.purchase, 0), 4000);
});
