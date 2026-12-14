import test from 'node:test';
import assert from 'node:assert/strict';
import {randomUUID} from 'node:crypto';
import {readFileSync} from 'node:fs';
import {createEngine} from '../lib/engine.js';
import {pgFixture} from './pg-fixture.js';

const cpf = '52998224725';

test('SQLite: voucher credita o diario, nao comissiona e o painel salva os grupos', t => {
  let current = Date.parse('2026-11-05T15:00:00.000Z');
  const engine = createEngine({filename: ':memory:', now: () => new Date(current), sandbox: true});
  t.after(() => engine.close());
  const admin = engine.bootstrapAdmin({name: 'Admin QA', email: 'admin@voucher.example', phone: '11912345678', passwordHash: 'qa-only-hash'});
  const sponsor = engine.register({name: 'Sponsor QA', email: 'sponsor@voucher.example', phone: '11912345678', passwordHash: 'qa-only-hash'});
  const member = engine.register({name: 'Member QA', email: 'member@voucher.example', phone: '11912345678', passwordHash: 'qa-only-hash', referralCode: sponsor.referralCode});
  const act = (who, action, payload = {}) => engine.execute(who.id, action, {requestId: randomUUID(), ...payload});

  const pkg = act(admin, 'admin_voucher', {targetUserId: member.id, productId: 'alpine', reason: 'Acao promocional do operador'});
  assert.equal(pkg.voucher, true);
  assert.equal(pkg.paidCents, 1);
  assert.equal(pkg.discountBps, 10000);
  assert.equal(pkg.paymentSource, 'purchase');
  assert.equal(engine.state(sponsor.id).wallets.team, 0);

  current += 86400000;
  engine.processDue();
  const state = engine.state(member.id);
  assert.equal(state.packages[0].voucher, true);
  assert.equal(state.wallets.blocked, 104);
  assert.equal(engine.state(sponsor.id).wallets.team, 0);
  assert.ok(engine.state(admin.id).admin.audit.some(a => a.action === 'voucher_activated'));

  const links = act(admin, 'admin_community', {whatsapp: 'https://chat.whatsapp.com/ABCDEF', telegram: 'https://t.me/+abcdef'});
  assert.deepEqual(links, {whatsapp: 'https://chat.whatsapp.com/ABCDEF', telegram: 'https://t.me/+abcdef'});
  assert.deepEqual(engine.state(member.id).communityLinks, links);
  assert.throws(() => act(admin, 'admin_community', {whatsapp: 'http://chat.whatsapp.com/x'}), /HTTPS/);
  assert.throws(() => act(admin, 'admin_community', {whatsapp: 'https://example.com/grupo'}), /WhatsApp/);
  assert.throws(() => act(member, 'admin_community', {whatsapp: 'https://chat.whatsapp.com/x'}), /administrativo/);

  engine.registerCpf(member.id, cpf);
  assert.throws(() => engine.registerCpf(sponsor.id, cpf), /CPF já cadastrado/);
  assert.throws(() => act(admin, 'admin_user', {targetUserId: sponsor.id, cpf}), /CPF já cadastrado/);
  act(admin, 'admin_user', {targetUserId: member.id, cpf: ''});
  assert.equal(engine.getUser(member.id).cpf, null);
  engine.registerCpf(sponsor.id, cpf);
  assert.equal(engine.getUser(sponsor.id).cpf, cpf);
});

test('PostgreSQL consolidado: voucher sem comissao, grupos no settings e um CPF por conta', async t => {
  const f = await pgFixture(t, {extra: []});
  await f.adminExec(readFileSync(new URL('../../supabase/006_consolidated_rules.sql', import.meta.url), 'utf8'));
  await f.adminExec(readFileSync(new URL('../../supabase/012_admin_capabilities.sql', import.meta.url), 'utf8'));
  const admin = await f.user('admin@voucher.invalid', 'admin');
  const sponsor = await f.user('sponsor@voucher.invalid');
  const member = await f.user('member@voucher.invalid', 'user', sponsor.referralCode);
  const act = (id, action, payload = {}) => f.engine.execute(id, action, {requestId: randomUUID(), ...payload});

  const pkg = await act(admin.id, 'admin_voucher', {targetUserId: member.id, productId: 'f1w-alpine', reason: 'Acao promocional do operador'});
  assert.equal(pkg.voucher, true);
  assert.equal(pkg.paidCents, 1);
  assert.equal(pkg.discountBps, 10000);
  let dashboard = await f.engine.state(admin.id);
  assert.equal(dashboard.admin.commissions.filter(c => c.sourcePackageId === pkg.id).length, 0);
  assert.equal(dashboard.admin.metrics.purchasesCents, 1);
  assert.equal((await f.engine.state(sponsor.id)).wallets.team, 0);

  f.setTime('2026-11-06T15:00:00Z');
  await f.engine.processDue();
  const memberState = await f.engine.state(member.id);
  assert.equal(memberState.packages[0].voucher, true);
  assert.equal(memberState.wallets.dividends, 0);
  assert.equal(memberState.wallets.blocked, 280);
  assert.equal((await f.engine.state(sponsor.id)).wallets.team, 0);

  const links = await act(admin.id, 'admin_community', {whatsapp: 'https://chat.whatsapp.com/ABCDEF', telegram: 'https://t.me/+abcdef'});
  assert.deepEqual(links, {whatsapp: 'https://chat.whatsapp.com/ABCDEF', telegram: 'https://t.me/+abcdef'});
  assert.deepEqual((await f.engine.state(member.id)).communityLinks, links);
  await assert.rejects(act(admin.id, 'admin_community', {whatsapp: 'https://chat.whatsapp.com/x', telegram: 'https://evil.example/x'}), /Telegram/);
  await assert.rejects(act(member.id, 'admin_community', {whatsapp: 'https://chat.whatsapp.com/x'}), /administrativo/);

  await f.engine.registerCpf(member.id, cpf);
  await assert.rejects(f.engine.registerCpf(sponsor.id, cpf), /CPF já cadastrado/);
  await assert.rejects(act(admin.id, 'admin_user', {targetUserId: sponsor.id, cpf}), /CPF já cadastrado/);

  const authId = randomUUID();
  await f.adminQuery('INSERT INTO auth.users(id,email,email_confirmed_at) VALUES($1,$2,now())', [authId, 'duplicado@voucher.invalid']);
  await assert.rejects(f.engine.provisionUser({
    id: authId,
    email: 'duplicado@voucher.invalid',
    email_confirmed_at: new Date().toISOString(),
    user_metadata: {name: 'Duplicado', phone: '11912345678', cpf}
  }), /CPF já cadastrado/);

  await f.adminExec(readFileSync(new URL('../../supabase/013_unique_cpf.sql', import.meta.url), 'utf8'));
  assert.equal((await f.adminQuery('SELECT count(*)::int AS n FROM f1w.schema_migrations WHERE version=13')).rows[0].n, 1);
  const another = await f.user('outro@voucher.invalid');
  await assert.rejects(f.adminQuery('UPDATE f1w.users SET cpf=$1 WHERE id=$2', [cpf, another.id]), /CPF ja cadastrado/);
});
