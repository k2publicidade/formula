import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {pgFixture} from './pg-fixture.js';
import {createPostgresEngine} from '../lib/engine-postgres.js';

test('PostgreSQL baseline, RLS, append-only e testes SQL locais',async t=>{
 const f=await pgFixture(t,{extra:[]});
 await f.db.verify();
 await f.adminExec(readFileSync(new URL('../../supabase/005_verify_backend.sql',import.meta.url),'utf8'));
 await f.adminExec(readFileSync(new URL('../../supabase/tests/001_security_integrity.sql',import.meta.url),'utf8'));
 assert.equal((await f.adminQuery('SELECT count(*) n FROM f1w.users')).rows[0].n,0);
 await assert.rejects(f.db.run("UPDATE users SET role='admin'"),/permission denied/i);
 await assert.rejects(f.db.query("SELECT f1w.provision_admin('11111111-1111-4111-8111-111111111111','tentativa sem autorizacao')"),/permission denied/i);
});
test('PostgreSQL rede, resgate, reabertura do adapter e limite de processamento',async t=>{
 const f=await pgFixture(t);const admin=await f.user('admin@example.invalid','admin');const parent=await f.user('parent@example.invalid');const child=await f.user('child@example.invalid','user',parent.referralCode);
 await f.engine.execute(admin.id,'admin_product',{productId:'alpine',available:true});
 for(const u of [parent,child]){
   await f.engine.execute(admin.id,'admin_adjust',{targetUserId:u.id,wallet:'purchase',amountCents:4000,reason:'fixture local'});
   await f.engine.execute(u.id,'purchase',{productId:'alpine',wallet:'purchase',requestId:'buy-'+u.id});
 }
 let state=await f.engine.state(parent.id);assert.equal(state.wallets.team,400);assert.equal(state.network.total,1);assert.equal(state.network.members[0].phone,'');
 await f.engine.execute(admin.id,'admin_code',{code:'TEST',amountCents:500,maxUses:1,expiresAt:'2026-12-01T00:00:00Z',enabled:true});
 const results=await Promise.allSettled([parent,child].map(u=>f.engine.execute(u.id,'redeem',{code:'TEST',requestId:'redeem-'+u.id})));
 assert.equal(results.filter(r=>r.status==='fulfilled').length,1);
 const reopened=createPostgresEngine({db:f.db,now:()=>new Date('2026-11-06T15:00:00Z')});
 await reopened.processDue();state=await reopened.state(parent.id);assert.equal(state.wallets.team,410);
 const before=await f.engine.state(parent.id);
 const bounded=createPostgresEngine({db:f.db,now:()=>new Date('2026-11-05T15:00:00Z'),maxDueEvents:1});
 await assert.rejects(bounded.execute(admin.id,'admin_tick',{advanceHours:8760}),/Limite/);
 assert.deepEqual((await f.engine.state(parent.id)).wallets,before.wallets);
 await assert.rejects(f.engine.execute(parent.id,'deposit',{amountCents:100}),/Texto/);
});
test('PostgreSQL Pix direto ativa uma vez; payout incerto conserva e devolve reserva uma vez',async t=>{
 const f=await pgFixture(t),admin=await f.user('admin@example.invalid','admin'),user=await f.user();
 await f.engine.execute(admin.id,'admin_product',{productId:'alpine',available:true});
 const charge=await f.engine.execute(user.id,'purchase',{productId:'alpine',wallet:'pix',requestId:'pix-buy'});
 await f.engine.claimChargeSubmission(charge.id,{callbackToken:'c'.repeat(64)});
 // Callback antecipado ao retorno da criacao no provedor.
 const payment={chargeId:charge.id,transactionId:'direct-tx',amountCents:4000,status:'COMPLETED'};
 await f.engine.applyPixPayment(payment);
 await f.engine.recordChargeProvider(charge.id,{transactionId:'direct-tx',status:'PENDING'});
 assert.equal((await f.engine.state(user.id)).packages.length,1);
 assert.equal((await f.engine.state(user.id)).wallets.purchase,0);
 await f.engine.applyPixPayment(payment);
 await f.engine.execute(admin.id,'admin_adjust',{targetUserId:user.id,wallet:'team',amountCents:2500,reason:'fixture local'});
 const w=await f.engine.execute(user.id,'withdraw',{wallet:'team',amountCents:2500,cpf:'52998224725',requestId:'payout'});
 await f.engine.claimWithdrawalSubmission(w.id,{callbackToken:'d'.repeat(64)});
 await f.engine.markWithdrawalSubmission(w.id,{state:'unknown',errorCode:'TIMEOUT'});
 assert.equal((await f.engine.state(user.id)).wallets.reserved,2500);
 const event={withdrawalId:w.id,transactionId:'payout-tx',amountCents:w.netCents,status:'FAILED'};
 await f.engine.applyPixPayout(event);await f.engine.applyPixPayout(event);
 const state=await f.engine.state(user.id);assert.equal(state.wallets.reserved,0);assert.equal(state.wallets.team,2500);
 await assert.rejects(f.engine.applyPixPayout({...event,status:'COMPLETED'}),/conflitante/);
});
test('PostgreSQL compra, dividendos, reserva, idempotencia e rollback',async t=>{
 const f=await pgFixture(t);const admin=await f.user('admin@example.invalid','admin');const user=await f.user();
 await f.engine.execute(admin.id,'admin_product',{productId:'alpine',available:true});
 await f.engine.execute(admin.id,'admin_adjust',{targetUserId:user.id,wallet:'purchase',amountCents:4000,reason:'credito sintetico'});
 const buy=()=>f.engine.execute(user.id,'purchase',{productId:'alpine',wallet:'purchase',requestId:'buy-1'});
 const results=await Promise.all([buy(),buy()]);assert.equal(results[0].id,results[1].id);
 await assert.rejects(f.engine.execute(user.id,'purchase',{productId:'audi',wallet:'purchase',requestId:'buy-1'}),/Identificador/);
 await assert.rejects(f.engine.execute(user.id,'purchase',{productId:'alpine',wallet:'purchase',requestId:'buy-2'}),/insuficiente/);
 let state=await f.engine.state(user.id);assert.equal(state.packages.length,1);assert.equal(state.wallets.purchase,0);
 f.setTime('2026-11-10T15:00:00Z');await f.engine.processDue();state=await f.engine.state(user.id);
 assert.equal(state.wallets.dividends,520);assert.equal(state.wallets.blocked,0);
 await f.engine.execute(admin.id,'admin_adjust',{targetUserId:user.id,wallet:'dividends',amountCents:2500,reason:'credito sintetico'});
 const withdrawal=await f.engine.execute(user.id,'withdraw',{wallet:'dividends',amountCents:2500,cpf:'52998224725',requestId:'withdraw-1'});
 assert.equal((await f.engine.state(user.id)).wallets.reserved,2500);
 await f.engine.execute(admin.id,'admin_withdrawal',{withdrawalId:withdrawal.id,status:'rejected'});
 assert.equal((await f.engine.state(user.id)).wallets.reserved,0);
 await assert.rejects(f.engine.execute(user.id,'admin_adjust',{targetUserId:user.id,wallet:'purchase',amountCents:1,reason:'forbidden'}),/administrativo/);
});
test('PostgreSQL provider persiste estados, valor e efeitos uma unica vez',async t=>{
 const f=await pgFixture(t);const user=await f.user();
 const charge=await f.engine.execute(user.id,'deposit',{amountCents:5000,requestId:'deposit-1'});
 const claim=await f.engine.claimChargeSubmission(charge.id,{callbackToken:'a'.repeat(64)});assert.equal(claim.claimed,true);
 await f.engine.markChargeSubmission(charge.id,{state:'unknown',errorCode:'TIMEOUT'});
 assert.equal((await f.engine.claimChargeSubmission(charge.id,{callbackToken:'b'.repeat(64)})).claimed,false);
 await f.engine.recordChargeProvider(charge.id,{transactionId:'pg-tx',status:'PENDING',qrCode:'fixture'});
 const event={chargeId:charge.id,transactionId:'pg-tx',amountCents:5000,status:'COMPLETED',eventId:'pg-e1'};
 const results=await Promise.all([f.engine.applyPixPayment(event),f.engine.applyPixPayment(event)]);
 assert.deepEqual(results.map(r=>r.applied),[true,false]);
 await assert.rejects(f.engine.applyPixPayment({...event,amountCents:5001}),/divergente/);
 const state=await f.engine.state(user.id);assert.equal(state.wallets.purchase,5000);assert.equal(state.charges[0].providerState,'completed');
 assert.equal(JSON.stringify(state).includes('callbackTokenHash'),false);
});
