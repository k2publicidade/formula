import {readFileSync} from 'node:fs';
import {randomUUID} from 'node:crypto';
import assert from 'node:assert/strict';
import test from 'node:test';
import {pgFixture} from './pg-fixture.js';

test('regras consolidadas: compra, dez niveis, ciclo e saque entre carteiras', async t => {
  const {engine,user,setTime,adminExec} = await pgFixture(t,{extra:[]});
  await adminExec(readFileSync(new URL('../../supabase/006_consolidated_rules.sql', import.meta.url), 'utf8'));
  await adminExec(readFileSync(new URL('../../supabase/007_verify_consolidated.sql', import.meta.url), 'utf8'));
  await adminExec(readFileSync(new URL('../../supabase/012_admin_capabilities.sql', import.meta.url), 'utf8'));
  const admin = await user('admin@test.invalid','admin');
  const chain = [];
  let referrer;
  const act = (id, action, data) => engine.execute(id, action, {...data,requestId:randomUUID()});
  const fund = async (id, amountCents) => {
    const charge = await act(id,'deposit',{amountCents});
    await act(id,'sandbox_confirm',{chargeId:charge.id});
  };
  const buy = (id, productId) => act(id,'purchase',{productId,wallet:'purchase'});
  for (let i=0;i<11;i++) {
    const account = await user('member'+i+'@test.invalid','user',referrer);
    referrer = account.referralCode;
    chain.push(account.id);
  }
  const buyer = chain.at(-1);
  await assert.rejects(act(buyer,'deposit',{amountCents:999}));
  await assert.rejects(act(buyer,'purchase',{productId:'f1w-academy',wallet:'purchase'}),/em breve/);
  for (const id of chain.slice(0,10).filter(id=>id!==chain[8])) {
    await fund(id,2000);
    await buy(id,'f1w-safety-car');
  }
  await fund(buyer,8000);
  assert.equal((await engine.state(buyer)).packages.length,0);
  await assert.rejects(act(buyer,'purchase',{productId:'f1w-alpine',wallet:'pix'}));
  const pack = await buy(buyer,'f1w-alpine');
  let dashboard = await engine.state(admin.id);
  assert.equal(dashboard.products.length,10);
  const commissions = dashboard.admin.commissions.filter(c=>c.sourcePackageId===pack.id).sort((a,b)=>a.level-b.level);
  assert.deepEqual(commissions.map(c=>c.rateBps),[1000,800,600,400,300,100,100,100,100,100]);
  assert.deepEqual(commissions.map(c=>c.paidCents),[400,0,240,160,120,40,40,40,40,40]);
  assert.equal(commissions[1].lostCents,320);
  assert.equal((await engine.state(chain[9])).packages[0].earnedCents,0);
  assert.ok((await engine.state(chain[9])).notifications.some(n=>n.kind==='registration'));
  await buy(buyer,'f1w-alpine');
  setTime('2026-11-06T15:00:00Z');
  await engine.processDue();
  const state = await engine.state(buyer);
  assert.equal(state.wallets.dividends,0,'o credito diario fica bloqueado ate 144 h de ciclo');
  assert.equal(state.wallets.blocked,560);
  assert.ok(state.packages.every(p=>p.earnedCents===280));
  dashboard = await engine.state(admin.id);
  assert.equal(dashboard.admin.commissions.filter(c=>c.sourcePackageId===pack.id).length,10);
  setTime('2026-12-10T15:00:00Z');
  await engine.processDue();
  assert.ok((await engine.state(buyer)).packages.every(p=>p.status==='closed'&&p.earnedCents===8000));
  await act(admin.id,'admin_adjust',{targetUserId:buyer,wallet:'team',amountCents:2000,reason:'Test balance'});
  const withdraw = wallet => act(buyer,'withdraw',{wallet,amountCents:1000,cpf:'52998224725'});
  const request = await withdraw('dividends');
  assert.equal(request.netCents,1000);
  assert.equal(request.dueAt,null);
  const settle = status => act(admin.id,'admin_withdrawal',{withdrawalId:request.id,status});
  await assert.rejects(settle('paid'),/Aprove/);
  assert.equal((await settle('approved')).status,'approved');
  assert.equal((await engine.state(buyer)).wallets.reserved,1000);
  assert.ok((await engine.state(buyer)).notifications.some(n=>n.kind==='withdraw_approved'));
  assert.equal((await settle('paid')).status,'paid');
  assert.equal((await engine.state(buyer)).wallets.reserved,0);
  await assert.rejects(act(buyer,'admin_unilevel_rates',{rates:Array(10).fill(100)}),/administrativo/);
  const rates = Array(10).fill(100);
  await act(admin.id,'admin_unilevel_rates',{rates});
  assert.deepEqual((await engine.state(buyer)).unilevelRates,rates);
  await assert.rejects(withdraw('team'),/seis dias/);
  setTime('2026-12-20T00:30:00Z');
  await assert.rejects(withdraw('team'),/10h às 17h/);
  setTime('2026-12-20T15:00:00Z');
  await withdraw('team');

  // Aprovação manual de fatura pelo painel e troca de indicador.
  const pending = await act(chain[0],'deposit',{amountCents:5000});
  const approved = await act(admin.id,'admin_confirm_charge',{chargeId:pending.id,reason:'Pix conferido no extrato'});
  assert.equal(approved.status,'confirmed');
  assert.equal((await engine.state(chain[0])).wallets.purchase,5000);
  await assert.rejects(act(chain[0],'admin_confirm_charge',{chargeId:pending.id,reason:'sem permissao'}),/administrativo/);
  await act(admin.id,'admin_user',{targetUserId:chain[2],parentId:chain[0]});
  assert.equal((await engine.state(admin.id)).admin.users.find(u=>u.id===chain[2]).parentId,chain[0]);
  await assert.rejects(act(admin.id,'admin_user',{targetUserId:chain[0],parentId:chain[2]}),/ciclo/);
});
