// Port async revisavel do motor 0.2.1. Consulte tools/port-postgres-engine.mjs.
import {randomUUID, createHash, timingSafeEqual} from 'node:crypto';
import {isComingSoon} from './catalog.js';
const DAY = 86400000;
// Ciclo de liberacao: 24 h de ciclo ativo por credito e 144 h (seis creditos)
// por liberacao. O sexto credito integra o acumulado liberado na mesma hora.
const CYCLE = 6 * DAY;
const iso = value => new Date(value).toISOString();
const error = (message, status = 400) => {
  throw Object.assign(new Error(message), {
    status
  });
};
const integer = (value, min = 0, max = 100000000000) => {
  if (!Number.isSafeInteger(value) || value < min || value > max) error('Valor inteiro fora do limite permitido.');
  return value;
};
const text = (value, min = 1, max = 200) => {
  if (typeof value !== 'string' || value.trim().length < min || value.trim().length > max) error('Texto inválido.');
  return value.trim();
};
const redact = value => {
  if (Array.isArray(value)) return value.map(redact);
  if (value && typeof value === 'object') return Object.fromEntries(Object.entries(value).sort(([a], [b]) => a.localeCompare(b)).map(([key, v]) => [key, (/password|token|secret|credential|authorization|cpf|email|phone/i).test(key) ? '[REDACTED]' : redact(v)]));
  return value;
};
const cpfValid = value => {
  if (!(/^\d{11}$/).test(value) || (/^(\d)\1{10}$/).test(value)) return false;
  for (let size = 9; size <= 10; size++) {
    let sum = 0;
    for (let i = 0; i < size; i++) sum += Number(value[i]) * (size + 1 - i);
    let check = sum * 10 % 11;
    if (check === 10) check = 0;
    if (check !== Number(value[size])) return false;
  }
  return true;
};
// Ativacao por voucher: o schema 001 exige paid_cents>0 e aceita apenas
// payment_source em (purchase,dividends,team,pix). O voucher entra como compra
// com desconto integral e um centavo simbolico; o flag abaixo o identifica na
// interface e bloqueia qualquer comissao para a rede.
const VOUCHER_DISCOUNT_BPS = 10000;
const isVoucherPackage = p => Boolean(p) && p.paymentSource === 'purchase' && Number(p.discountBps) === VOUCHER_DISCOUNT_BPS && Number(p.paidCents) <= 1;
const GROUP_LINK_HOSTS = {
  whatsapp: ['whatsapp.com', 'wa.me', 'whatsapp.net'],
  telegram: ['t.me', 'telegram.me', 'telegram.dog', 'telegram.org', 'telegram.com']
};
const groupLink = (value, kind) => {
  const raw = String(value ?? '').trim();
  if (!raw) return '';
  if (raw.length > 300) error('Link do grupo muito longo.');
  let url;
  try { url = new URL(raw); } catch { error('Link do grupo invalido.'); }
  if (url.protocol !== 'https:' || url.username || url.password) error('O link do grupo deve usar HTTPS.');
  const host = url.hostname.toLowerCase();
  if (!GROUP_LINK_HOSTS[kind].some(domain => host === domain || host.endsWith('.' + domain))) error(kind === 'whatsapp' ? 'Use um link do WhatsApp (chat.whatsapp.com).' : 'Use um link do Telegram (t.me).');
  return url.toString();
};
export function createPostgresEngine({db, now = () => new Date(), sandbox = true, maxDueEvents = 10000} = {}) {
  const {one, all, run, transaction} = db;
  integer(maxDueEvents, 1, 10000);
  const clock = async () => new Date(Number(new Date(now())) + Number((await one("SELECT value FROM settings WHERE key='offset'"))?.value || 0));
  const consolidatedRules = async () => (await one("SELECT value FROM settings WHERE key='ruleset'"))?.value === 'consolidated';
  const unilevelRates = async () => (await one("SELECT value FROM settings WHERE key='unilevel_bps'")).value;
  const consolidatedPackage = p => p.productId.startsWith('f1w-');
  const safeUser = u => u ? {
    id: u.id,
    name: u.name,
    email: u.email,
    phone: u.phone,
    role: u.role,
    referralCode: u.referralCode,
    parentId: u.parentId,
    cpf: u.cpf,
    createdAt: u.createdAt
  } : null;
  const getRaw = async id => await one('SELECT * FROM users WHERE id=?', id);
  const getUser = async id => safeUser(await getRaw(id));
  const registerCpf = async (userId, value) => await transaction(async () => {
    const cpf = String(value || '').replace(/\D/g, '');
    if (!/^\d{11}$/.test(cpf)) error('CPF invalido.');
    const row = await getRaw(userId);
    if (!row) error('Conta nao encontrada.', 404);
    if (row.cpf) return getUser(userId);
    await assertCpfAvailable(cpf, userId);
    await run('UPDATE f1w.users SET cpf=? WHERE id=?', cpf, userId);
    await audit(userId, 'cpf_registered_on_charge');
    return getUser(userId);
  });
  const requireUser = async id => await getRaw(id) || error('Usuário não encontrado.', 404);
  // Um CPF pertence a uma única conta: cadastro, primeiro saque e painel passam
  // por aqui antes de gravar a coluna.
  const assertCpfAvailable = async (cpf, exceptId = null) => {
    if (!cpf) return;
    const other = exceptId
      ? await one('SELECT id FROM users WHERE cpf=? AND id<>?', cpf, exceptId)
      : await one('SELECT id FROM users WHERE cpf=?', cpf);
    if (other) error('CPF já cadastrado em outra conta.', 409);
  };
  const communityLinks = async () => {
    const stored = (await one("SELECT value FROM settings WHERE key='community_links'"))?.value;
    const read = kind => typeof stored?.[kind] === 'string' ? stored[kind] : '';
    return {whatsapp: read('whatsapp'), telegram: read('telegram')};
  };
  const safeRecord = record => {
    if (!record) return null;
    const {callbackTokenHash, ...safe} = record;
    return safe;
  };
  const audit = async (actorId, action, payload = {}, at = null) => {
    at ??= await clock();
    return await run('INSERT INTO audit(id,actorId,action,payload,createdAt) VALUES (?,?,?,?,?)', randomUUID(), actorId || null, action, JSON.stringify(redact(payload)), iso(at));
  };
  const balance = async (userId, wallet) => Number((await one('SELECT COALESCE(SUM(amountCents),0) AS n FROM ledger WHERE userId=? AND wallet=?', userId, wallet)).n);
  const entry = async (userId, kind, wallet, amountCents, eventKey, description, at = null, counter = 'system') => {
    at ??= await clock();
    integer(amountCents, -100000000000, 100000000000);
    if (amountCents === 0) return;
    await run('INSERT INTO ledger(id,userId,kind,wallet,amountCents,createdAt,description,eventKey,counterAccount,counterAmountCents) VALUES (?,?,?,?,?,?,?,?,?,?)', randomUUID(), userId, kind, wallet, amountCents, iso(at), description, eventKey, counter, -amountCents);
  };
  const debit = async (userId, wallet, amount, key, kind, description, at = null) => {
    at ??= await clock();
    if (await balance(userId, wallet) < amount) error('Saldo disponível insuficiente.');
    await entry(userId, kind, wallet, -amount, key, description, at);
  };
  // ---- Ciclo ativo, pausas e conciliacao -----------------------------------
  // O ciclo e gravado em "tempo ativo" (ativacao + 24 h / + 144 h de ciclo
  // corrido) e o horario real soma as pausas aplicaveis. Pausas sobrepostas
  // sao unidas antes da soma (tempo em comum contado uma unica vez).
  let cycleSupport = null;
  async function ensureCycleSupport() {
    if (cycleSupport !== null) return cycleSupport;
    try {
      await db.query('SELECT 1 FROM f1w.cycle_pauses LIMIT 1');
      await db.query('SELECT 1 FROM f1w.compensations LIMIT 1');
      cycleSupport = true;
    } catch { cycleSupport = false; }
    return cycleSupport;
  }
  // Sem a migration 014 o registro (pausas e compensacoes) fica em settings,
  // gravado dentro da mesma transacao sob o advisory lock do dominio. Com as
  // tabelas instaladas o motor passa a usa-las automaticamente.
  const settingJson = async key => {
    const row = await one('SELECT value FROM settings WHERE key=?', key);
    const value = row?.value;
    return Array.isArray(value) ? value : null;
  };
  const saveSettingJson = async (key, list) => {
    await run('INSERT INTO settings(key,value) VALUES (?,?::jsonb) ON CONFLICT(key) DO UPDATE SET value=excluded.value', key, JSON.stringify(list));
  };
  const pauseRows = async () => {
    if (cycleSupport) return await all('SELECT * FROM cycle_pauses ORDER BY startsAt,id');
    const list = (await settingJson('cycle_pauses')) || [];
    return list.filter(row => row && typeof row === 'object').sort((a, b) => String(a.startsAt).localeCompare(String(b.startsAt)));
  };
  const compensationRows = async (userId = null) => {
    if (cycleSupport) {
      return userId
        ? await all('SELECT * FROM compensations WHERE userId=? ORDER BY createdAt DESC,id LIMIT 200', userId)
        : await all('SELECT * FROM compensations ORDER BY createdAt DESC,id LIMIT 200');
    }
    const list = (await settingJson('compensations')) || [];
    const filtered = userId ? list.filter(row => row?.userId === userId) : list;
    return [...filtered].sort((a, b) => String(b.createdAt).localeCompare(String(a.createdAt))).slice(0, 200);
  };
  const saveCompensations = async list => {
    if (cycleSupport) return;
    await saveSettingJson('compensations', list);
  };
  const requireCycleSupport = () => {};
  const canonical = value => Array.isArray(value) ? value.map(canonical) : value && typeof value === 'object' ? Object.fromEntries(Object.keys(value).sort().map(k => [k, canonical(value[k])])) : value;
  async function provisionUser(authUser, input = {}) {
    if (!authUser?.id || !authUser.email_confirmed_at) error('Confirme seu email para acessar.', 403);
    return await transaction(async () => {
      const existing = await getUser(authUser.id);
      const email = text(authUser.email, 3, 200).toLowerCase();
      if (existing) {
        if (existing.email !== email) {
          await run('UPDATE users SET email=? WHERE id=?', email, existing.id);
          await audit(existing.id, 'auth_email_synced');
        }
        return await getUser(existing.id);
      }
      const data = {
        ...authUser.user_metadata,
        ...input
      };
      const name = text(data.name, 2, 100), phone = text(data.phone, 8, 30);
      const cpf = data.cpf ? String(data.cpf).replace(/\D/g, '') : null;
      if (cpf !== null && !/^\d{11}$/.test(cpf)) error('CPF invalido.');
      if (cpf) await assertCpfAvailable(cpf, authUser.id);
      let parentId = null;
      if (data.referralCode) {
        parentId = (await one('SELECT id FROM users WHERE referralCode=?', text(data.referralCode, 1, 50)))?.id;
        if (!parentId) error('Indicador inexistente.', 409);
      }
      await run('INSERT INTO users(id,name,email,phone,referralCode,parentId,createdAt) VALUES (?,?,?,?,?,?,?)', authUser.id, name, email, phone, randomUUID().replaceAll('-', '').slice(0, 12), parentId, iso(await clock()));
      // O CPF entra por UPDATE: o papel f1w_app tem UPDATE(cpf) desde a 004, e o
      // grant de INSERT com cpf so existe onde a 011 foi aplicada.
      if (cpf) await run('UPDATE users SET cpf=? WHERE id=?', cpf, authUser.id);
      await audit(authUser.id, 'auth_profile_created', {
        parentId
      });
      return await getUser(authUser.id);
    });
  }
  async function consumeCap(pkg, amount, kind, key, at) {
    const accepted = Math.min(amount, pkg.capCents - pkg.earnedCents);
    if (accepted <= 0) return 0;
    await run("UPDATE packages SET earnedCents=earnedCents+?,status=CASE WHEN earnedCents+?>=capCents THEN 'closed' ELSE 'active' END WHERE id=?", accepted, accepted, pkg.id);
    await run('INSERT INTO cap_allocations(id,packageId,kind,amountCents,eventKey,createdAt) VALUES (?,?,?,?,?,?)', randomUUID(), pkg.id, kind, accepted, key, iso(at));
    return accepted;
  }
  async function commission(receiverId, source, baseCents, bps, kind, level, key, at) {
    if (await one('SELECT id FROM commissions WHERE eventKey=?', key)) return;
    const raw = baseCents * bps, requested = Math.floor(raw / 10000), fraction = raw % 10000;
    const qualified = await one("SELECT id FROM packages WHERE userId=? AND status='active' AND priceCents>=? LIMIT 1", receiverId, source.priceCents);
    let paid = 0;
    if (qualified) {
      const targets = await all("SELECT * FROM packages WHERE userId=? AND status='active' ORDER BY priceCents,activatedAt,id", receiverId);
      for (const pkg of targets) {
        paid += await consumeCap(pkg, requested - paid, kind, key, at);
        if (paid === requested) break;
      }
    }
    const reason = !qualified ? 'unqualified' : paid < requested ? 'cap_exhausted' : 'paid';
    await run('INSERT INTO commissions(id,receiverId,sourcePackageId,kind,level,requestedCents,paidCents,lostCents,fractionNumerator,reason,eventKey,createdAt) VALUES (?,?,?,?,?,?,?,?,?,?,?,?)', randomUUID(), receiverId, source.id, kind, level, requested, paid, requested - paid, fraction, reason, key, iso(at));
    if (paid) await entry(receiverId, kind, 'team', paid, key, kind === 'direct' ? 'Bônus de indicação direta' : 'Comissão unilevel nível ' + level, at);
  }
  function pauseWindows(rows, userId) {
    const intervals = rows
      .filter(row => (row.scope === 'all' || row.userId === userId) && Number(new Date(row.endsAt)) > Number(new Date(row.startsAt)))
      .map(row => [Number(new Date(row.startsAt)), Number(new Date(row.endsAt))])
      .sort((a, b) => a[0] - b[0]);
    const merged = [];
    for (const [start, end] of intervals) {
      const last = merged[merged.length - 1];
      if (last && start <= last[1]) last[1] = Math.max(last[1], end);
      else merged.push([start, end]);
    }
    return merged;
  }
  function wallForActive(activation, activeMs, windows) {
    let paused = 0, cursor = activation;
    for (const [start, end] of windows) {
      if (end <= cursor) continue;
      const from = Math.max(start, cursor);
      if ((from - activation) - paused >= activeMs) break;
      paused += end - from;
      cursor = end;
    }
    return activation + activeMs + paused;
  }
  const windowAt = (windows, at) => windows.find(([start, end]) => start <= at && at < end) || null;
  const cycleFor = (activation, nominal) => Math.max(1, Math.ceil((nominal - activation) / CYCLE));
  const cycleRelease = (activation, nominal) => activation + cycleFor(activation, nominal) * CYCLE;
  const nextCycleRelease = (activation, windows, at) => {
    let cycle = Math.max(1, Math.floor((at - activation) / CYCLE) + 1);
    while (wallForActive(activation, cycle * CYCLE, windows) <= at && cycle < 100000) cycle++;
    return activation + cycle * CYCLE;
  };
  const displayedRelease = (activation, nominal, windows) => iso(wallForActive(activation, nominal - activation, windows));
  async function nextReleaseFor(userId, at) {
    const pauses = await pauseRows();
    let best = null;
    for (const pkg of await all('SELECT * FROM packages WHERE userId=?', userId)) {
      const activation = Number(new Date(pkg.activatedAt)), windows = pauseWindows(pauses, pkg.userId);
      const first = await one('SELECT createdAt FROM accruals WHERE packageId=? AND released=0 ORDER BY createdAt,id LIMIT 1', pkg.id);
      const nominal = first ? cycleRelease(activation, Number(new Date(first.createdAt))) : nextCycleRelease(activation, windows, Number(at));
      const wall = wallForActive(activation, nominal - activation, windows);
      if (wall > Number(at) && (!best || wall < best)) best = wall;
    }
    return best;
  }
  async function applyDueCompensations(userId, at) {
    const due = row => row?.userId === userId && row.status === 'open' && row.kind === 'early_income' && (!row.releaseAt || row.releaseAt <= iso(at));
    if (cycleSupport) {
      const rows = await all("SELECT * FROM compensations WHERE userId=? AND status='open' AND kind='early_income' AND (releaseAt IS NULL OR releaseAt<=?) ORDER BY createdAt,id", userId, iso(at));
      let applied = 0;
      for (const row of rows) {
        const available = await balance(userId, 'dividends');
        const amount = Math.min(Number(row.remainingCents), Math.max(0, available));
        if (amount <= 0) continue;
        await entry(userId, 'compensation', 'dividends', -amount, 'compensation:' + row.id + ':' + row.remainingCents, 'Compensação de saque pago · Pix ' + String(row.withdrawalId || '').slice(0, 8), at);
        const remaining = Number(row.remainingCents) - amount;
        await run('UPDATE compensations SET remainingCents=?,status=?,settledAt=? WHERE id=?', remaining, remaining === 0 ? 'settled' : 'open', remaining === 0 ? iso(at) : null, row.id);
        await audit(null, 'compensation_applied', {compensationId: row.id, userId, amountCents: amount, remainingCents: remaining}, at);
        applied += amount;
      }
      return applied;
    }
    const list = (await settingJson('compensations')) || [];
    const targets = list.filter(due).sort((a, b) => String(a.createdAt).localeCompare(String(b.createdAt)));
    let applied = 0, changed = false;
    for (const row of targets) {
      const available = await balance(userId, 'dividends');
      const amount = Math.min(Number(row.remainingCents), Math.max(0, available));
      if (amount <= 0) continue;
      await entry(userId, 'compensation', 'dividends', -amount, 'compensation:' + row.id + ':' + row.remainingCents, 'Compensação de saque pago · Pix ' + String(row.withdrawalId || '').slice(0, 8), at);
      const remaining = Number(row.remainingCents) - amount;
      row.remainingCents = remaining;
      row.status = remaining === 0 ? 'settled' : 'open';
      row.settledAt = remaining === 0 ? iso(at) : null;
      await audit(null, 'compensation_applied', {compensationId: row.id, userId, amountCents: amount, remainingCents: remaining}, at);
      applied += amount;
      changed = true;
    }
    if (changed) await saveCompensations(list);
    return applied;
  }
  async function purchaseCommissions(source, receiverId, at) {
    const rates = await unilevelRates();
    for (const [index, bps] of rates.entries()) {
      if (!receiverId) break;
      const level = index + 1;
      const key = 'unilevel-purchase:' + source.id + ':' + level;
      const eligible = Boolean(await one("SELECT id FROM packages WHERE userId=? AND status='active' LIMIT 1", receiverId));
      const raw = source.paidCents * bps;
      const requested = Math.floor(raw / 10000), paid = eligible ? requested : 0;
      await run('INSERT INTO commissions(id,receiverId,sourcePackageId,kind,level,requestedCents,paidCents,lostCents,fractionNumerator,reason,eventKey,createdAt,rateBps) VALUES (?,?,?,?,?,?,?,?,?,?,?,?,?)',
        randomUUID(), receiverId, source.id, 'unilevel', level, requested, paid, requested - paid, raw % 10000, eligible ? 'paid' : 'unqualified', key, iso(at), bps);
      if (paid) await entry(receiverId, 'unilevel', 'team', paid, key, 'Comissão Unilevel · nível ' + level, at);
      receiverId = (await requireUser(receiverId)).parentId;
    }
  }
  async function legacyPurchaseCommissions(source, receiverId, at) {
    const rates = [1000, 800, 600, 400, 200, 100];
    for (const [index, bps] of rates.entries()) {
      if (!receiverId) break;
      const level = index + 1;
      await commission(receiverId, source, source.paidCents, bps, level === 1 ? 'direct' : 'unilevel', level, 'purchase:' + source.id + ':' + level, at);
      receiverId = (await requireUser(receiverId)).parentId;
    }
  }
  async function activate(userId, snapshot, paymentSource, at, key, chargeId = null) {
    const id = randomUUID(), time = Number(new Date(at));
    const voucher = paymentSource === 'voucher';
    const storedSource = voucher ? 'purchase' : paymentSource;
    const paidCents = voucher ? 1 : snapshot.paidCents;
    const discountBps = voucher ? VOUCHER_DISCOUNT_BPS : snapshot.discountBps;
    await run('INSERT INTO packages(id,userId,productId,productName,priceCents,paidCents,dailyRateBps,discountBps,capCents,earnedCents,status,activatedAt,nextAccrualAt,nextReleaseAt,paymentSource,chargeId) VALUES (?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?)', id, userId, snapshot.id, snapshot.name, snapshot.priceCents, paidCents, snapshot.dailyRateBps, discountBps, snapshot.priceCents * 2, 0, 'active', iso(time), iso(time + DAY), iso(time + CYCLE), storedSource, chargeId);
    const pkg = await one('SELECT * FROM packages WHERE id=?', id);
    const parent = (await requireUser(userId)).parentId;
    if (!voucher && parent) {
      if (consolidatedPackage(pkg)) await purchaseCommissions(pkg, parent, at);
      else await legacyPurchaseCommissions(pkg, parent, at);
    }
    await audit(userId, 'package_activated', {
      packageId: id,
      paymentSource: voucher ? 'voucher' : storedSource,
      request: key
    }, at);
    return {...pkg, voucher};
  }
  async function releaseDue(at, pauses) {
    const limit = Number(at);
    const touched = new Set();
    for (const a of await all('SELECT * FROM accruals WHERE released=0 ORDER BY releaseAt,id')) {
      const pkg = await one('SELECT activatedAt FROM packages WHERE id=?', a.packageId);
      if (!pkg) continue;
      const activation = Number(new Date(pkg.activatedAt)), windows = pauseWindows(pauses, a.userId);
      const nominal = cycleRelease(activation, Number(new Date(a.createdAt)));
      const effective = wallForActive(activation, nominal - activation, windows);
      if (effective > limit) continue;
      if (Number(a.amountCents) > 0) {
        await entry(a.userId, 'release', 'blocked', -a.amountCents, 'release:' + a.id, 'Libera\u00e7\u00e3o do ciclo de seis dias', new Date(effective), 'dividends');
        await entry(a.userId, 'release', 'dividends', a.amountCents, 'release:' + a.id, 'Rendimento liberado para uso', new Date(effective), 'blocked');
      }
      await run('UPDATE accruals SET released=? WHERE id=?', true, a.id);
      touched.add(a.userId);
    }
    for (const userId of touched) await applyDueCompensations(userId, at);
  }
  async function validateDueWork(end) {
    let work = Number((await one('SELECT COUNT(*) AS n FROM accruals WHERE released=0 AND releaseAt<=?', iso(end))).n);
    if (work > maxDueEvents) error('Limite de processamento atingido; diminua o avanço de tempo.', 409);
    for (const pkg of await all("SELECT * FROM packages WHERE status='active' AND nextAccrualAt<=?", iso(end))) {
      const days = Math.floor((Number(end) - Date.parse(pkg.nextAccrualAt)) / DAY) + 1;
      const nominal = Math.floor(pkg.priceCents * pkg.dailyRateBps / 10000);
      const events = nominal > 0 ? Math.min(days, Math.ceil((pkg.capCents - pkg.earnedCents) / nominal)) : days;
      work += events * 2;
      if (work > maxDueEvents) error('Limite de processamento atingido; diminua o avanço de tempo.', 409);
    }
  }
  async function processDue(asOf = null) {
    await ensureCycleSupport();
    return await transaction(async () => {
      const end = asOf ?? await clock();
      const limit = Number(end);
      const pauses = await pauseRows();
      let count = 0;
      await validateDueWork(end);
      for (const pkg of await all("SELECT * FROM packages WHERE status='active' AND nextAccrualAt<=? ORDER BY nextAccrualAt,id", iso(end))) {
        const activation = Number(new Date(pkg.activatedAt));
        const windows = pauseWindows(pauses, pkg.userId);
        while (true) {
          const current = await one('SELECT * FROM packages WHERE id=?', pkg.id);
          if (!current || current.status !== 'active') break;
          const due = Number(new Date(current.nextAccrualAt));
          if (wallForActive(activation, due - activation, windows) > limit) break;
          const key = 'dividend:' + pkg.id + ':' + current.nextAccrualAt;
          if (!await one('SELECT id FROM accruals WHERE eventKey=?', key)) {
            const nominal = Math.floor(current.priceCents * current.dailyRateBps / 10000);
            const paid = await consumeCap(current, nominal, 'dividend', key, new Date(due));
            await run('INSERT INTO accruals(id,packageId,userId,amountCents,releaseAt,released,eventKey,createdAt) VALUES (?,?,?,?,?,?,?,?)', randomUUID(), pkg.id, pkg.userId, paid, iso(cycleRelease(activation, due)), false, key, iso(due));
            if (paid) await entry(pkg.userId, 'dividend', 'blocked', paid, key, 'Rendimento di\u00e1rio de ' + current.productName, new Date(due));
            if (nominal > paid || current.priceCents * current.dailyRateBps % 10000) await audit(null, 'dividend_remainder', {
              packageId: pkg.id,
              lostCents: nominal - paid,
              fractionNumerator: current.priceCents * current.dailyRateBps % 10000
            }, new Date(due));
            count++;
          }
          await run('UPDATE packages SET nextAccrualAt=? WHERE id=?', iso(due + DAY), pkg.id);
        }
      }
      await releaseDue(end, pauses);
      for (const pkg of await all('SELECT * FROM packages')) {
        const activation = Number(new Date(pkg.activatedAt)), windows = pauseWindows(pauses, pkg.userId);
        const first = await one('SELECT createdAt FROM accruals WHERE packageId=? AND released=0 ORDER BY createdAt,id LIMIT 1', pkg.id);
        const nominal = first ? cycleRelease(activation, Number(new Date(first.createdAt))) : nextCycleRelease(activation, windows, limit);
        await run('UPDATE packages SET nextReleaseAt=? WHERE id=?', iso(wallForActive(activation, nominal - activation, windows)), pkg.id);
      }
      return {
        processed: count,
        now: iso(end)
      };
    });
  }
  async function execute(userId, action, payload = {}) {
    if (['purchase', 'deposit', 'withdraw', 'redeem'].includes(action)) text(payload.requestId, 1, 100);
    await requireUser(userId);
    await ensureCycleSupport();
    const consolidated = await consolidatedRules();
    if (!consolidated) await processDue();
    const operationResult = await transaction(async () => {
      const actor = await requireUser(userId), at = await clock();
      if (action.startsWith('admin_') && actor.role !== 'admin') error('Acesso administrativo necessário.', 403);
      const requestId = payload.requestId;
      const serialized = createHash('sha256').update(JSON.stringify(canonical(payload))).digest('hex');
      if (requestId !== undefined) {
        text(requestId, 1, 100);
        const previous = await one('SELECT * FROM requests WHERE userId=? AND requestId=?', userId, requestId);
        if (previous) {
          if (previous.action !== action || previous.payloadHash !== serialized) error('Identificador já utilizado em outra operação.', 409);
          return safeRecord(JSON.parse(previous.result));
        }
      }
      if (consolidated && ['purchase','withdraw'].includes(action)) await processDue(at);
      let result;
      switch (action) {
        case 'purchase':
          {
            const product = await one('SELECT * FROM products WHERE id=?', String(payload.productId));
            if (!product?.available) error('Produto indisponível.');
            if (isComingSoon(product.id)) error('Este pacote será liberado em breve e ainda não está à venda.', 409);
            const wallet = payload.wallet;
            if (consolidated && (wallet !== 'purchase' || !product.id.startsWith('f1w-'))) error('A compra exige saldo na Carteira Compra e um pacote do catálogo atual.');
            if (!['purchase', 'dividends', 'team', 'pix'].includes(wallet)) error('Escolha uma única carteira ou Pix.');
            const snapshot = {
              ...product,
              paidCents: Math.floor(product.priceCents * (10000 - product.discountBps) / 10000)
            };
            if (wallet === 'pix') {
              const id = randomUUID();
              await run('INSERT INTO charges(id,userId,purpose,amountCents,status,productSnapshot,createdAt,expiresAt,confirmedAt,productId) VALUES (?,?,?,?,?,?,?,?,?,?)', id, userId, 'purchase', snapshot.paidCents, 'pending', JSON.stringify(snapshot), iso(at), iso(Number(at) + 3600000), null, snapshot.id);
              result = {
                ...await one('SELECT * FROM charges WHERE id=?', id)
              };
            } else {
              const key = 'purchase:' + randomUUID();
              await debit(userId, wallet, snapshot.paidCents, key, 'purchase', 'Compra de ' + product.name, at);
              result = await activate(userId, snapshot, wallet, at, key);
            }
            break;
          }
        case 'deposit':
          {
            const amount = integer(payload.amountCents, consolidated ? 1000 : 100, 100000000);
            const id = randomUUID();
            await run('INSERT INTO charges(id,userId,purpose,amountCents,status,productSnapshot,createdAt,expiresAt,confirmedAt,productId) VALUES (?,?,?,?,?,?,?,?,?,?)', id, userId, 'deposit', amount, 'pending', null, iso(at), iso(Number(at) + 3600000), null, null);
            result = {
              ...await one('SELECT * FROM charges WHERE id=?', id)
            };
            break;
          }
        case 'sandbox_confirm':
          {
            if (!sandbox) error('Confirmação manual indisponível.', 403);
            const charge = await one('SELECT * FROM charges WHERE id=?', String(payload.chargeId));
            if (!charge || charge.userId !== userId && actor.role !== 'admin') error('Cobrança não encontrada.', 404);
            if (charge.status === 'confirmed') {
              result = charge;
              break;
            }
            if (consolidated && (charge.purpose !== 'deposit' || charge.amountCents < 1000)) error('Cobrança antiga indisponível para confirmação.');
            if (charge.status !== 'pending' || charge.expiresAt <= iso(at)) error('Cobrança expirada ou encerrada.');
            await run("UPDATE charges SET status='confirmed',confirmedAt=? WHERE id=?", iso(at), charge.id);
            if (charge.purpose === 'deposit') await entry(charge.userId, 'deposit', 'purchase', charge.amountCents, 'charge:' + charge.id, 'Depósito via Pix', at); else {
              await entry(charge.userId, 'purchase_pix', 'external_pix', -charge.amountCents, 'charge:' + charge.id, 'Compra direta com Pix', at, 'package_revenue');
              await activate(charge.userId, JSON.parse(charge.productSnapshot), 'pix', at, 'charge:' + charge.id, charge.id);
            }
            result = await one('SELECT * FROM charges WHERE id=?', charge.id);
            break;
          }
        case 'withdraw':
          {
            const wallet = payload.wallet;
            if (!['dividends', 'team'].includes(wallet)) error('Carteira não permite saque.');
            const amount = integer(payload.amountCents, consolidated ? 1000 : 2500, 100000000);
            const hour = Number(new Intl.DateTimeFormat('en-US', {
              timeZone: 'America/Sao_Paulo',
              hour: 'numeric',
              hourCycle: 'h23'
            }).format(at));
            if (consolidated) {
              if (hour < 10 || hour >= 17) error('Solicite saques todos os dias, das 10h às 17h de Brasília.');
              const last = await one('SELECT createdAt FROM withdrawals WHERE userId=? ORDER BY createdAt DESC LIMIT 1', userId);
              if (last && Number(at) - Date.parse(last.createdAt) < 6 * DAY) error('Aguarde seis dias desde a última solicitação, em qualquer carteira.');
            } else if (hour < 12 || hour >= 18) error('Solicite saques entre 12h e 18h de Brasília.');
            let cpf = actor.cpf;
            if (!cpf) {
              cpf = String(payload.cpf || '').replace(/\D/g, '');
              if (!cpfValid(cpf)) error('CPF inválido.');
              await assertCpfAvailable(cpf, userId);
              await run('UPDATE users SET cpf=? WHERE id=?', cpf, userId);
            } else if (payload.cpf && String(payload.cpf).replace(/\D/g, '') !== cpf) error('Alteração de CPF somente por suporte.');
            const id = randomUUID(), fee = consolidated ? 0 : Math.floor(amount * (wallet === 'dividends' ? 700 : 500) / 10000);
            await debit(userId, wallet, amount, 'withdraw:' + id, 'withdraw_reserve', 'Reserva de saque', at);
            await entry(userId, 'withdraw_reserve', 'reserved', amount, 'withdraw:' + id, 'Saldo reservado para saque', at, wallet);
            await run('INSERT INTO withdrawals(id,userId,wallet,grossCents,feeCents,netCents,cpf,status,createdAt,dueAt,updatedAt) VALUES (?,?,?,?,?,?,?,?,?,?,?)', id, userId, wallet, amount, fee, amount - fee, cpf, 'pending', iso(at), consolidated ? null : iso(Number(at) + 36 * 3600000), iso(at));
            result = await one('SELECT * FROM withdrawals WHERE id=?', id);
            break;
          }
        case 'redeem':
          {
            const code = await one('SELECT * FROM codes WHERE code=?', text(payload.code, 1, 50).toUpperCase());
            if (!code || !code.enabled || code.expiresAt <= iso(at)) error('Código indisponível ou expirado.');
            if (await one('SELECT id FROM redemptions WHERE codeId=? AND userId=?', code.id, userId)) error('Código já utilizado por esta conta.', 409);
            if ((await one('SELECT COUNT(*) AS n FROM redemptions WHERE codeId=?', code.id)).n >= code.maxUses) error('Código esgotado.');
            const id = randomUUID();
            await run('INSERT INTO redemptions(id,codeId,userId,createdAt,amountCents) VALUES (?,?,?,?,?)', id, code.id, userId, iso(at), code.amountCents);
            await entry(userId, 'code', 'purchase', code.amountCents, 'code:' + id, 'Resgate do código ' + code.code, at);
            result = {
              amountCents: code.amountCents
            };
            break;
          }
        case 'ticket':
          {
            const id = randomUUID();
            await run('INSERT INTO tickets(id,userId,subject,message,status,reply,createdAt,updatedAt) VALUES (?,?,?,?,?,?,?,?)', id, userId, text(payload.subject, 3, 150), text(payload.message, 3, 5000), 'open', null, iso(at), iso(at));
            result = await one('SELECT * FROM tickets WHERE id=?', id);
            break;
          }
        case 'admin_community':
          {
            const links = {
              whatsapp: groupLink(payload.whatsapp, 'whatsapp'),
              telegram: groupLink(payload.telegram, 'telegram')
            };
            await run("INSERT INTO settings(key,value) VALUES ('community_links',?::jsonb) ON CONFLICT(key) DO UPDATE SET value=excluded.value", JSON.stringify(links));
            await audit(userId, 'community_links_updated', links, at);
            result = links;
            break;
          }
        case 'admin_product':
          {
            const product = await one('SELECT * FROM products WHERE id=?', String(payload.productId));
            if (!product) error('Produto não encontrado.', 404);
            if (consolidated && !product.id.startsWith('f1w-')) error('Pacote do catálogo anterior.');
            if (consolidated && payload.discountBps) error('O catálogo atual opera pelo valor integral.');
            const name = payload.name === undefined ? product.name : text(payload.name, 2, 100);
            const price = payload.priceCents === undefined ? product.priceCents : integer(payload.priceCents, 1, 100000000);
            const rate = payload.dailyRateBps === undefined ? product.dailyRateBps : integer(payload.dailyRateBps, 1, 10000);
            const discount = payload.discountBps === undefined ? product.discountBps : integer(payload.discountBps, 0, 10000);
            if (payload.available !== undefined && typeof payload.available !== 'boolean') error('Disponibilidade inválida.');
            await run('UPDATE products SET name=?,priceCents=?,dailyRateBps=?,discountBps=?,available=? WHERE id=?', name, price, rate, discount, payload.available === undefined ? product.available : payload.available, product.id);
            result = await one('SELECT * FROM products WHERE id=?', product.id);
            if (consolidated) await audit(userId, 'product_configuration_changed', {before: product, after: result}, at);
            break;
          }
        case 'admin_unilevel_rates':
          {
            if (!consolidated || !Array.isArray(payload.rates) || payload.rates.length !== 10) error('Informe os percentuais dos dez níveis.');
            const rates = Array.from(payload.rates, rate => integer(rate, 0, 10000));
            if (rates.reduce((total, rate) => total + rate, 0) > 10000) error('O total de comissões não pode exceder 100%.');
            const before = await unilevelRates();
            await run("UPDATE settings SET value=? WHERE key='unilevel_bps'", JSON.stringify(rates));
            await audit(userId, 'unilevel_configuration_changed', {before, after: rates}, at);
            result = {rates};
            break;
          }
        case 'admin_code':
          {
            const code = text(payload.code, 1, 50).toUpperCase();
            const amount = integer(payload.amountCents, 1, 100000000), maxUses = integer(payload.maxUses, 1, 1000000);
            const expiresAt = iso(payload.expiresAt);
            if (expiresAt <= iso(at)) error('Validade deve estar no futuro.');
            if (typeof payload.enabled !== 'boolean') error('Defina a liberação do código.');
            const previous = await one('SELECT * FROM codes WHERE code=?', code);
            if (previous && maxUses < (await one('SELECT COUNT(*) AS n FROM redemptions WHERE codeId=?', previous.id)).n) error('Limite inferior aos resgates realizados.');
            if (previous) await run('UPDATE codes SET amountCents=?,maxUses=?,expiresAt=?,enabled=? WHERE id=?', amount, maxUses, expiresAt, payload.enabled, previous.id); else await run('INSERT INTO codes(id,code,amountCents,maxUses,expiresAt,enabled,createdAt) VALUES (?,?,?,?,?,?,?)', randomUUID(), code, amount, maxUses, expiresAt, payload.enabled, iso(at));
            result = await one('SELECT * FROM codes WHERE code=?', code);
            break;
          }
        case 'admin_confirm_charge':
          {
            const charge = await one('SELECT * FROM charges WHERE id=?', String(payload.chargeId));
            if (!charge) error('Cobrança não encontrada.', 404);
            if (charge.status === 'confirmed') {
              result = await one('SELECT * FROM charge_details WHERE id=?', charge.id);
              break;
            }
            if (charge.status !== 'pending') error('Cobrança já encerrada com status ' + charge.status + '.', 409);
            if (charge.expiresAt <= iso(at)) error('Cobrança expirada; gere uma nova para o participante.', 409);
            const reason = text(payload.reason, 3, 300);
            await run("UPDATE charges SET status='confirmed',confirmedAt=? WHERE id=?", iso(at), charge.id);
            if (charge.purpose === 'deposit') await entry(charge.userId, 'deposit', 'purchase', charge.amountCents, 'charge:' + charge.id, 'Depósito via Pix', at);
            else {
              await entry(charge.userId, 'purchase_pix', 'external_pix', -charge.amountCents, 'charge:' + charge.id, 'Compra direta com Pix', at, 'package_revenue');
              await activate(charge.userId, JSON.parse(charge.productSnapshot), 'pix', at, 'charge:' + charge.id, charge.id);
            }
            await audit(userId, 'admin_charge_confirmed', {
              chargeId: charge.id,
              subject_user_id: charge.userId,
              amountCents: charge.amountCents,
              purpose: charge.purpose,
              reason
            }, at);
            result = await one('SELECT * FROM charge_details WHERE id=?', charge.id);
            break;
          }
        case 'admin_withdrawal':
          {
            if (!sandbox) error('Liquidação manual indisponível neste ambiente.', 403);
            const w = await one('SELECT * FROM withdrawals WHERE id=?', String(payload.withdrawalId));
            if (!w) error('Saque não encontrado.', 404);
            if (!(consolidated ? ['approved','paid','rejected'] : ['paid','rejected']).includes(payload.status)) error('Status inválido.');
            if (w.status === payload.status) {
              result = w;
              break;
            }
            if (!['pending','approved'].includes(w.status)) error('Saque já encerrado.', 409);
            if (consolidated && payload.status === 'paid' && w.status !== 'approved') error('Aprove a solicitação antes de registrar o pagamento.', 409);
            if (payload.status === 'approved') {
              await run('UPDATE withdrawals SET status=?,updatedAt=? WHERE id=?', 'approved', iso(at), w.id);
              result = await one('SELECT * FROM withdrawals WHERE id=?', w.id);
              await audit(userId, 'withdrawal_status_changed', {withdrawalId: w.id, subject_user_id: w.userId, before: w.status, after: result.status}, at);
              break;
            }
            await debit(w.userId, 'reserved', w.grossCents, 'settle:' + w.id, 'withdraw_' + payload.status, payload.status === 'paid' ? 'Saque pago' : 'Saque rejeitado', at);
            if (payload.status === 'rejected') await entry(w.userId, 'withdraw_rejected', w.wallet, w.grossCents, 'refund:' + w.id, 'Devolução de saque rejeitado', at, 'reserved'); else await audit(userId, 'sandbox_payout', {
              withdrawalId: w.id,
              netCents: w.netCents,
              feeCents: w.feeCents
            }, at);
            await run('UPDATE withdrawals SET status=?,updatedAt=? WHERE id=?', payload.status, iso(at), w.id);
            result = await one('SELECT * FROM withdrawals WHERE id=?', w.id);
            if (consolidated) await audit(userId, 'withdrawal_status_changed', {withdrawalId: w.id, subject_user_id: w.userId, before: w.status, after: result.status}, at);
            break;
          }
        case 'admin_ticket':
          {
            const t = await one('SELECT * FROM tickets WHERE id=?', String(payload.ticketId));
            if (!t) error('Ticket não encontrado.', 404);
            if (!['open', 'closed'].includes(payload.status)) error('Status inválido.');
            await run('UPDATE tickets SET reply=?,status=?,updatedAt=? WHERE id=?', text(payload.reply, 1, 5000), payload.status, iso(at), t.id);
            result = await one('SELECT * FROM tickets WHERE id=?', t.id);
            break;
          }
        case 'admin_user':
          {
            const target = await requireUser(String(payload.targetUserId));
            const name = payload.name === undefined ? target.name : text(payload.name, 2, 100), phone = payload.phone === undefined ? target.phone : text(payload.phone, 8, 30);
            if (payload.email !== undefined && payload.email !== target.email) error('Altere e confirme o email pelo Supabase Auth; o perfil sincroniza no login.', 409);
            const email = target.email;
            if (!(/^[^\s@]+@[^\s@]+\.[^\s@]+$/).test(email)) error('E-mail inválido.');
            if (await one('SELECT id FROM users WHERE email=? AND id<>?', email, target.id)) error('E-mail já cadastrado.', 409);
            let cpf = target.cpf;
            if (payload.cpf !== undefined) {
              const cleared = payload.cpf === null || String(payload.cpf).replace(/\D/g, '') === '';
              cpf = cleared ? null : String(payload.cpf).replace(/\D/g, '');
              if (!cleared && !cpfValid(cpf)) error('CPF inválido.');
              if (cpf !== target.cpf && cpf) await assertCpfAvailable(cpf, target.id);
            }
            let parentId = target.parentId;
            if (payload.parentId !== undefined) {
              const next = payload.parentId === null || payload.parentId === '' ? null : String(payload.parentId);
              if (next !== target.parentId) {
                if (!next) parentId = null;
                else {
                  const parent = await one('SELECT id FROM users WHERE id=?', next);
                  if (!parent) error('Indicador inexistente.', 404);
                  let cursor = parent.id, guard = 0;
                  while (cursor && guard++ < 100) {
                    if (cursor === target.id) error('Este vínculo criaria um ciclo na rede.', 409);
                    cursor = (await one('SELECT parentId FROM users WHERE id=?', cursor))?.parentId || null;
                  }
                  parentId = parent.id;
                }
              }
            }
            await run('UPDATE users SET name=?,email=?,phone=?,cpf=? WHERE id=?', name, email, phone, cpf, target.id);
            if (parentId !== target.parentId) {
              try {
                await db.query('SELECT f1w.admin_change_sponsor($1,$2,$3,$4)', [target.id, parentId, userId, text(payload.reason || 'Troca de indicador pelo painel administrativo', 3, 300)]);
              } catch (sponsorError) {
                if (sponsorError.code === '23514') error('Este vínculo criaria um ciclo na rede.', 409);
                if (sponsorError.code === '42883' || sponsorError.code === '42501') error('Troca de indicador indisponível: aplique a migration 012 no banco.', 503);
                throw sponsorError;
              }
            }
            result = await getUser(target.id);
            if (consolidated) await audit(userId, 'user_configuration_changed', {before: safeUser(target), after: result}, at);
            break;
          }
        case 'admin_voucher':
          {
            const target = await requireUser(String(payload.targetUserId));
            const product = await one('SELECT * FROM products WHERE id=?', String(payload.productId));
            if (!product) error('Produto não encontrado.', 404);
            if (!product.available) error('Produto indisponível.');
            const reason = text(payload.reason, 3, 300);
            const snapshot = {
              ...product,
              paidCents: 0
            };
            const pkg = await activate(target.id, snapshot, 'voucher', at, 'voucher:' + randomUUID());
            await audit(userId, 'voucher_activated', {
              subject_user_id: target.id,
              packageId: pkg.id,
              productId: product.id,
              priceCents: product.priceCents,
              reason
            }, at);
            result = pkg;
            break;
          }
        case 'admin_audit_view':
          {
            const target = await requireUser(String(payload.targetUserId));
            result = {
              ok: true,
              targetUserId: target.id
            };
            break;
          }
        case 'admin_adjust':
          {
            if (!sandbox) error('Ajuste indisponível neste ambiente.', 403);
            const target = await requireUser(String(payload.targetUserId));
            if (!['purchase', 'dividends', 'team'].includes(payload.wallet)) error('Carteira inválida.');
            const amount = integer(payload.amountCents, -100000000, 100000000), reason = text(payload.reason, 3, 500);
            if (await balance(target.id, payload.wallet) + amount < 0) error('Ajuste produziria saldo negativo.');
            await entry(target.id, 'admin_adjust', payload.wallet, amount, 'adjust:' + randomUUID(), reason, at);
            result = {
              ok: true
            };
            break;
          }
        case 'admin_freeze_cycles':
          {
            requireCycleSupport();
            const scope = payload.scope === 'all' ? 'all' : payload.scope === 'user' ? 'user' : error('Escolha todos os usuários ou um usuário específico.');
            const hours = integer(payload.hours, 1, 8760), reason = text(payload.reason, 3, 300);
            let targetId = null;
            if (scope === 'user') {
              const target = await requireUser(String(payload.userId || ''));
              targetId = target.id;
            }
            const id = randomUUID(), endsAt = new Date(Number(at) + hours * 3600000);
            const pause = {id, scope, userId: targetId, startsAt: iso(at), endsAt: iso(endsAt), reason, createdBy: userId, createdAt: iso(at), resumedAt: null, resumedBy: null};
            if (cycleSupport) {
              await run('INSERT INTO cycle_pauses(id,scope,userId,startsAt,endsAt,reason,createdBy,createdAt,resumedAt,resumedBy) VALUES (?,?,?,?,?,?,?,?,?,?)', id, scope, targetId, iso(at), iso(endsAt), reason, userId, iso(at), null, null);
            } else {
              const list = (await settingJson('cycle_pauses')) || [];
              list.push(pause);
              await saveSettingJson('cycle_pauses', list);
            }
            await audit(userId, 'cycles_frozen', {pauseId: id, scope, subject_user_id: targetId, hours, endsAt: iso(endsAt), reason}, at);
            result = {...pause, now: iso(at)};
            break;
          }
        case 'admin_resume_cycles':
          {
            requireCycleSupport();
            const now = Number(at);
            const rows = await pauseRows();
            const resume = rows.filter(row => Number(new Date(row.endsAt)) > now && (payload.pauseId ? row.id === String(payload.pauseId) : payload.scope ? (payload.scope === 'all' ? row.scope === 'all' : row.scope === 'user' && row.userId === String(payload.userId)) : false));
            if (!resume.length) error('Nenhuma pausa ativa para retomar.', 404);
            if (cycleSupport) {
              for (const row of resume) {
                await run('UPDATE cycle_pauses SET endsAt=?,resumedAt=?,resumedBy=? WHERE id=?', iso(at), iso(at), userId, row.id);
              }
            } else {
              const list = (await settingJson('cycle_pauses')) || [];
              const ids = new Set(resume.map(row => row.id));
              for (const row of list) {
                if (ids.has(row?.id)) { row.endsAt = iso(at); row.resumedAt = iso(at); row.resumedBy = userId; }
              }
              await saveSettingJson('cycle_pauses', list);
            }
            for (const row of resume) {
              await audit(userId, 'cycles_resumed', {pauseId: row.id, scope: row.scope, subject_user_id: row.userId, reason: payload.reason ? text(payload.reason, 3, 300) : null}, at);
            }
            result = {resumed: resume.length, now: iso(at)};
            break;
          }
        case 'admin_reblock':
          {
            requireCycleSupport();
            const target = await requireUser(String(payload.targetUserId));
            const pkg = await one('SELECT * FROM packages WHERE id=? AND userId=?', String(payload.packageId), target.id);
            if (!pkg) error('Pacote não encontrado para esta conta.', 404);
            const amount = integer(payload.amountCents, 1, 100000000), reason = text(payload.reason, 3, 300);
            if (await balance(target.id, 'dividends') < amount) error('Saldo liberado insuficiente para voltar ao bloqueio.');
            const activation = Number(new Date(pkg.activatedAt)), windows = pauseWindows(await pauseRows(), target.id);
            let cycle = Math.max(1, Math.floor((Number(at) - activation) / CYCLE) + 1);
            while (wallForActive(activation, cycle * CYCLE, windows) <= Number(at) && cycle < 100000) cycle++;
            const nominal = activation + cycle * CYCLE, key = 'reblock:' + randomUUID();
            await entry(target.id, 'reblock', 'dividends', -amount, key, reason, at);
            await entry(target.id, 'reblock', 'blocked', amount, key, reason, at);
            await run('INSERT INTO accruals(id,packageId,userId,amountCents,releaseAt,released,eventKey,createdAt) VALUES (?,?,?,?,?,?,?,?)', randomUUID(), pkg.id, target.id, amount, iso(nominal), false, key, iso(nominal));
            await audit(userId, 'early_release_reblocked', {subject_user_id: target.id, packageId: pkg.id, amountCents: amount, releaseAt: displayedRelease(activation, nominal, windows), reason}, at);
            result = {amountCents: amount, packageId: pkg.id, releaseAt: displayedRelease(activation, nominal, windows)};
            break;
          }
        case 'admin_withdrawal_cancel':
          {
            const w = await one('SELECT * FROM withdrawals WHERE id=?', String(payload.withdrawalId));
            if (!w) error('Saque não encontrado.', 404);
            if (!['pending', 'approved'].includes(w.status)) error('Somente saque em aberto pode ser cancelado e devolvido.', 409);
            if (['submitting', 'unknown'].includes(w.providerState)) error('Status do Pix incerto: mantenha a reserva até conciliar.', 409);
            if (payload.pixCancelled !== true) error('Confirme o cancelamento do Pix no provedor antes de devolver o valor.');
            const reason = text(payload.reason, 3, 300), key = 'cancel:' + w.id;
            await debit(w.userId, 'reserved', w.grossCents, key, 'withdraw_cancelled', 'Cancelamento de saque', at);
            let releaseAt = null, packageId = null;
            if (payload.destination === 'blocked') {
              requireCycleSupport();
              const target = await requireUser(w.userId);
              const pkg = await one('SELECT * FROM packages WHERE id=? AND userId=?', String(payload.packageId), target.id);
              if (!pkg) error('Escolha o pacote que sustenta a liberação.');
              const activation = Number(new Date(pkg.activatedAt)), windows = pauseWindows(await pauseRows(), target.id);
              let cycle = Math.max(1, Math.floor((Number(at) - activation) / CYCLE) + 1);
              while (wallForActive(activation, cycle * CYCLE, windows) <= Number(at) && cycle < 100000) cycle++;
              const nominal = activation + cycle * CYCLE;
              packageId = pkg.id; releaseAt = displayedRelease(activation, nominal, windows);
              await entry(w.userId, 'withdraw_cancelled', 'blocked', w.grossCents, key, 'Devolução de saque cancelado ao bloqueio', at, 'reserved');
              await run('INSERT INTO accruals(id,packageId,userId,amountCents,releaseAt,released,eventKey,createdAt) VALUES (?,?,?,?,?,?,?,?)', randomUUID(), pkg.id, w.userId, w.grossCents, iso(nominal), false, key, iso(nominal));
            } else await entry(w.userId, 'withdraw_cancelled', w.wallet, w.grossCents, key, 'Devolução de saque cancelado', at, 'reserved');
            await run("UPDATE withdrawals SET status='rejected',updatedAt=? WHERE id=?", iso(at), w.id);
            await audit(userId, 'withdrawal_cancelled_manual', {withdrawalId: w.id, subject_user_id: w.userId, grossCents: w.grossCents, destination: payload.destination === 'blocked' ? 'blocked' : w.wallet, releaseAt, packageId, reason}, at);
            result = await one('SELECT * FROM withdrawals WHERE id=?', w.id);
            break;
          }
        case 'admin_compensation':
          {
            requireCycleSupport();
            const target = await requireUser(String(payload.targetUserId));
            const w = await one('SELECT * FROM withdrawals WHERE id=? AND userId=?', String(payload.withdrawalId), target.id);
            if (!w) error('Saque pago não encontrado para esta conta.', 404);
            if (w.status !== 'paid') error('A compensação exige saque já pago.', 409);
            const amount = integer(payload.amountCents, 1, w.grossCents), reason = text(payload.reason, 3, 300);
            const kind = payload.kind === 'commission' ? 'commission' : 'early_income';
            let releaseAt = payload.releaseAt ? iso(payload.releaseAt) : null;
            if (!releaseAt) {
              const best = await nextReleaseFor(target.id, at);
              if (kind === 'early_income' && !best) error('Sem liberação futura para vincular a compensação.');
              releaseAt = best ? iso(best) : null;
            }
            const id = randomUUID();
            const row = {id, userId: target.id, withdrawalId: w.id, packageId: payload.packageId ? String(payload.packageId) : null, kind, amountCents: amount, remainingCents: amount, releaseAt, status: 'open', reason, createdBy: userId, createdAt: iso(at), settledAt: null};
            if (cycleSupport) {
              await run('INSERT INTO compensations(id,userId,withdrawalId,packageId,kind,amountCents,remainingCents,releaseAt,status,reason,createdBy,createdAt,settledAt) VALUES (?,?,?,?,?,?,?,?,?,?,?,?,?)', id, target.id, w.id, row.packageId, kind, amount, amount, releaseAt, 'open', reason, userId, iso(at), null);
              result = await one('SELECT * FROM compensations WHERE id=?', id);
            } else {
              const list = (await settingJson('compensations')) || [];
              list.push(row);
              await saveSettingJson('compensations', list);
              result = row;
            }
            await audit(userId, 'compensation_registered', {compensationId: id, subject_user_id: target.id, withdrawalId: w.id, amountCents: amount, kind, releaseAt, reason}, at);
            break;
          }
        case 'admin_compensation_settle':
          {
            requireCycleSupport();
            let row;
            let list = null;
            if (cycleSupport) {
              row = await one('SELECT * FROM compensations WHERE id=?', String(payload.compensationId));
            } else {
              list = (await settingJson('compensations')) || [];
              row = list.find(item => item?.id === String(payload.compensationId));
            }
            if (!row) error('Compensação não encontrada.', 404);
            if (row.status === 'settled') {
              result = row;
              break;
            }
            const reason = text(payload.reason, 3, 300);
            const pendingCents = Number(row.remainingCents);
            if (cycleSupport) {
              await run("UPDATE compensations SET status='reconciled',remainingCents=0,settledAt=? WHERE id=?", iso(at), row.id);
              result = await one('SELECT * FROM compensations WHERE id=?', row.id);
            } else {
              row.status = 'reconciled'; row.remainingCents = 0; row.settledAt = iso(at);
              await saveCompensations(list);
              result = row;
            }
            await audit(userId, 'compensation_reconciled', {compensationId: row.id, subject_user_id: row.userId, amountCents: pendingCents, reason}, at);
            break;
          }
        case 'admin_reverse_commission':
          {
            const c = await one('SELECT * FROM commissions WHERE id=?', String(payload.commissionId));
            if (!c) error('Comissão não encontrada.', 404);
            if (Number(c.paidCents) <= 0) error('Comissão sem valor creditado.');
            const key = 'reversal:' + c.id;
            if (await one("SELECT id FROM ledger WHERE kind='commission_reversal' AND eventKey=?", key)) error('Comissão já estornada.', 409);
            if (await balance(c.receiverId, 'team') < Number(c.paidCents)) error('Saldo da Carteira Equipe insuficiente para estornar; registre a parcela como compensação.');
            const reason = text(payload.reason, 3, 300);
            await entry(c.receiverId, 'commission_reversal', 'team', -Number(c.paidCents), key, 'Estorno de comissão · ' + reason, at);
            await audit(userId, 'commission_reversed', {commissionId: c.id, sourcePackageId: c.sourcePackageId, receiverId: c.receiverId, level: c.level, amountCents: Number(c.paidCents), reason}, at);
            result = {ok: true, commissionId: c.id, amountCents: Number(c.paidCents)};
            break;
          }
        case 'admin_tick':
          {
            if (!sandbox) error('Avanço do relógio indisponível neste ambiente.', 403);
            const hours = integer(payload.advanceHours, 1, 8760);
            const offset = Number((await one("SELECT value FROM settings WHERE key='offset'"))?.value || 0) + hours * 3600000;
            await run("INSERT INTO settings(key,value) VALUES ('offset',?::jsonb) ON CONFLICT(key) DO UPDATE SET value=excluded.value", String(offset));
            await validateDueWork(await clock());
            result = {
              now: iso(await clock()),
              advanceHours: hours
            };
            break;
          }
        default:
          error('Ação desconhecida.', 404);
      }
      const {requestId: ignored, ...audited} = payload;
      await audit(userId, action, audited, at);
      if (requestId !== undefined) await run('INSERT INTO requests(userId,requestId,action,payloadHash,result) VALUES (?,?,?,?,?)', userId, requestId, action, serialized, JSON.stringify(safeRecord(result)));
      return safeRecord(result);
    });
    if (action === 'admin_tick') await processDue();
    return operationResult;
  }
  const providerRow = async (table, id) => {
    if (!['charges', 'withdrawals'].includes(table)) error('Tipo Pix invalido.');
    const field = table === 'charges' ? 'charge_id' : 'withdrawal_id';
    const rows = await db.query(`SELECT t.*,p.id AS operation_id,p.provider_state,p.transaction_id AS provider_transaction_id,p.callback_token_hash,p.provider_status,p.provider_error_code,p.retry_after,p.qr_code,p.payment_url,p.updated_at AS provider_updated_at FROM f1w.${table} t LEFT JOIN f1w.pix_operations p ON p.${field}=t.id WHERE t.id=$1`, [id]);
    return rows.rows[0] || error('Operacao Pix nao encontrada.', 404);
  };
  const callbackHash = token => createHash('sha256').update(token).digest('hex');
  async function verifyProviderWebhook(table, id, token) {
    if (typeof token !== 'string' || token.length < 32 || token.length > 1000) return false;
    const row = await providerRow(table, id);
    return Boolean(row.callbackTokenHash && timingSafeEqual(Buffer.from(row.callbackTokenHash, 'hex'), Buffer.from(callbackHash(token), 'hex')));
  }
  async function claimProviderSubmission(table, id, {callbackToken} = {}) {
    text(callbackToken, 32, 1000);
    return await transaction(async () => {
      let row = await providerRow(table, id);
      if (row.operationId) return {
        claimed: false,
        [table === 'charges' ? 'charge' : 'withdrawal']: safeRecord(row)
      };
      if (row.status !== 'pending' || table === 'charges' && row.expiresAt <= iso(await clock())) error('Operacao encerrada ou expirada.', 409);
      const field = table === 'charges' ? 'charge_id' : 'withdrawal_id';
      const op = randomUUID();
      await db.query(`INSERT INTO f1w.pix_operations(id,${field}) VALUES($1,$2)`, [op, id]);
      await db.query("UPDATE f1w.pix_operations SET provider_state='submitting',callback_token_hash=$1,updated_at=$2 WHERE id=$3", [callbackHash(callbackToken), iso(await clock()), op]);
      await audit(null, 'provider_submission_claimed', {
        kind: table,
        id
      });
      return {
        claimed: true,
        [table === 'charges' ? 'charge' : 'withdrawal']: safeRecord(await providerRow(table, id))
      };
    });
  }
  async function attachProviderTransaction(table, row, transactionId) {
    text(transactionId, 1, 200);
    if (!row.operationId || row.providerState === 'new') error('Operacao nao reivindicada.', 409);
    if (row.providerTransactionId && row.providerTransactionId !== transactionId) error('Transacao divergente.', 409);
    if (!row.providerTransactionId) await db.query('UPDATE f1w.pix_operations SET transaction_id=$1 WHERE id=$2', [transactionId, row.operationId]);
    return transactionId;
  }
  async function recordProvider(table, id, data = {}) {
    return await transaction(async () => {
      const row = await providerRow(table, id);
      const transactionId = await attachProviderTransaction(table, row, data.transactionId);
      if (['completed', 'failed'].includes(row.providerState)) return safeRecord(row);
      let paymentUrl = data.paymentUrl ?? row.paymentUrl;
      if (paymentUrl) {
        const u = new URL(paymentUrl);
        if (u.protocol !== 'https:' || u.username || u.password) error('URL de pagamento invalida.');
      }
      await db.query("UPDATE f1w.pix_operations SET provider_state='submitted',provider_status=$1,qr_code=$2,payment_url=$3,updated_at=$4 WHERE id=$5", [data.status ?? row.providerStatus, data.qrCode ?? row.qrCode, paymentUrl, iso(await clock()), row.operationId]);
      await audit(null, 'provider_transaction_recorded', {
        kind: table,
        id,
        transactionId
      });
      return safeRecord(await providerRow(table, id));
    });
  }
  async function markProviderSubmission(table, id, {state, errorCode, retryAfter} = {}) {
    if (!['unknown', 'failed'].includes(state)) error('Estado de envio invalido.');
    if (errorCode && !(/^[a-zA-Z0-9_.:-]{1,100}$/).test(errorCode)) error('Codigo de erro invalido.');
    return await transaction(async () => {
      const row = await providerRow(table, id);
      if (['completed', 'failed'].includes(row.providerState)) return safeRecord(row);
      if (!row.operationId || row.providerState === 'new') error('Operacao nao enviada.', 409);
      await db.query('UPDATE f1w.pix_operations SET provider_state=$1,provider_error_code=$2,retry_after=$3,updated_at=$4 WHERE id=$5', [state, errorCode || null, retryAfter || null, iso(await clock()), row.operationId]);
      await audit(null, 'provider_submission_' + state, {
        kind: table,
        id,
        errorCode
      });
      return safeRecord(await providerRow(table, id));
    });
  }
  async function applyProviderResult(table, input = {}) {
    const kind = table === 'charges' ? 'payment' : 'payout', idField = table === 'charges' ? 'chargeId' : 'withdrawalId';
    text(input.transactionId, 1, 200);
    integer(input.amountCents);
    if (!['COMPLETED', 'FAILED'].includes(input.status)) error('Status final invalido.');
    const eventKey = kind + ':' + (input.eventId ? text(input.eventId, 1, 200) : input.transactionId + ':' + input.status);
    return await transaction(async () => {
      let id = input[idField];
      if (!id) {
        const r = await db.query("SELECT charge_id,withdrawal_id FROM f1w.pix_operations WHERE provider IN ('2pp','bspay') AND transaction_id=$2", [input.transactionId]);
        id = table === 'charges' ? r.rows[0]?.chargeId : r.rows[0]?.withdrawalId;
      }
      const row = await providerRow(table, id);
      if (table === 'charges') {
        if (input.amountCents !== row.amountCents) error('Valor Pix divergente.', 409);
      } else {
        // amountCents = liquido que o destinatario recebeu (netAmount).
        // grossCents = valor efetivamente enviado ao provedor: pode ser maior
        // que o bruto do ledger quando a tarifa da 2PP e repassada no envio.
        if (!Number.isSafeInteger(input.amountCents) || input.amountCents < 0) error('Valor Pix divergente.', 409);
        if (input.status === 'COMPLETED' && input.amountCents <= 0) error('Valor Pix divergente.', 409);
        if (input.grossCents !== undefined && (!Number.isSafeInteger(input.grossCents) ||
            input.grossCents < input.amountCents || input.grossCents < row.netCents)) error('Valor Pix divergente.', 409);
      }
      await attachProviderTransaction(table, row, input.transactionId);
      const prior = await one('SELECT * FROM provider_events WHERE eventKey=?', eventKey);
      if (prior) {
        if (prior.transactionId !== input.transactionId || prior.amountCents !== input.amountCents || prior.status !== input.status) error('Evento Pix conflitante.', 409);
        return {
          applied: false,
          [table === 'charges' ? 'charge' : 'withdrawal']: safeRecord(row)
        };
      }
      const target = table === 'charges' ? input.status === 'COMPLETED' ? 'confirmed' : 'failed' : input.status === 'COMPLETED' ? 'paid' : 'rejected';
      let applied = false;
      if (row.status !== target) {
        if (row.status !== 'pending' || ['completed', 'failed'].includes(row.providerState)) error('Resultado conflitante exige conciliacao.', 409);
        const at = await clock();
        if (table === 'charges') {
          if (input.status === 'COMPLETED') {
            if (row.purpose === 'deposit') await entry(row.userId, 'deposit', 'purchase', row.amountCents, 'provider:' + input.transactionId, 'Deposito Pix confirmado', at); else {
              await entry(row.userId, 'purchase_pix', 'external_pix', -row.amountCents, 'provider:' + input.transactionId, 'Compra Pix confirmada', at, 'package_revenue');
              await activate(row.userId, JSON.parse(row.productSnapshot), 'pix', at, 'provider:' + input.transactionId, row.id);
            }
          }
          await run('UPDATE charges SET status=?,confirmedAt=? WHERE id=?', target, input.status === 'COMPLETED' ? iso(at) : null, row.id);
        } else {
          await debit(row.userId, 'reserved', row.grossCents, 'provider_payout:' + input.transactionId, 'withdraw_' + target, 'Resultado Pix', at);
          if (input.status === 'FAILED') await entry(row.userId, 'withdraw_rejected', row.wallet, row.grossCents, 'provider_refund:' + input.transactionId, 'Devolucao de reserva', at, 'reserved');
          const sentCents = Number.isSafeInteger(input.grossCents) ? input.grossCents : row.netCents;
          const gatewayFee = input.status === 'COMPLETED' ? Math.max(0, sentCents - input.amountCents) : 0;
          await run('UPDATE withdrawals SET status=?,updatedAt=?,gatewayFee=? WHERE id=?', target, iso(at), gatewayFee, row.id);
          if (input.status === 'COMPLETED' && input.amountCents < row.netCents) {
            await audit(null, 'payout_net_shortfall', {
              withdrawalId: row.id,
              transactionId: input.transactionId,
              promisedCents: row.netCents,
              receivedCents: input.amountCents,
              shortfallCents: row.netCents - input.amountCents
            }, at);
          }
        }
        await db.query('UPDATE f1w.pix_operations SET provider_state=$1,provider_status=$2,updated_at=$3 WHERE id=$4', [input.status === 'COMPLETED' ? 'completed' : 'failed', input.status, iso(at), row.operationId]);
        applied = true;
      }
      await db.query('INSERT INTO f1w.provider_events(event_key,operation_id,transaction_id,amount_cents,status) VALUES($1,$2,$3,$4,$5)', [eventKey, row.operationId, input.transactionId, input.amountCents, input.status]);
      await audit(null, 'provider_' + kind + '_result', {
        id: row.id,
        transactionId: input.transactionId,
        status: input.status,
        applied
      });
      return {
        applied,
        [table === 'charges' ? 'charge' : 'withdrawal']: safeRecord(await providerRow(table, row.id))
      };
    });
  }
  const providerMethods = {
    claimChargeSubmission: async (id, data) => await claimProviderSubmission('charges', id, data),
    recordChargeProvider: async (id, data) => await recordProvider('charges', id, data),
    markChargeSubmission: async (id, data) => await markProviderSubmission('charges', id, data),
    verifyChargeWebhook: async (id, token) => await verifyProviderWebhook('charges', id, token),
    applyPixPayment: async input => await applyProviderResult('charges', input),
    claimWithdrawalSubmission: async (id, data) => await claimProviderSubmission('withdrawals', id, data),
    recordWithdrawalProvider: async (id, data) => await recordProvider('withdrawals', id, data),
    markWithdrawalSubmission: async (id, data) => await markProviderSubmission('withdrawals', id, data),
    verifyWithdrawalWebhook: async (id, token) => await verifyProviderWebhook('withdrawals', id, token),
    applyPixPayout: async input => await applyProviderResult('withdrawals', input)
  };
  async function state(userId) {
    const user = await requireUser(userId), at = await clock();
    const limit = Number(at);
    const pauses = await pauseRows();
    const consolidated = await consolidatedRules();
    const chargeView = c => ({
      ...safeRecord(c),
      status: c.status === 'pending' && c.expiresAt <= iso(at) ? 'expired' : c.status
    });
    const packageView = async p => {
      const activation = Number(new Date(p.activatedAt)), windows = pauseWindows(pauses, p.userId);
      const pending = Number((await one('SELECT COALESCE(SUM(amountCents),0) AS n FROM accruals WHERE packageId=? AND released=0', p.id)).n);
      const first = await one('SELECT createdAt FROM accruals WHERE packageId=? AND released=0 ORDER BY createdAt,id LIMIT 1', p.id);
      const nominal = first ? cycleRelease(activation, Number(new Date(first.createdAt))) : nextCycleRelease(activation, windows, limit);
      const activeWindow = windowAt(windows, limit);
      return {
        ...p,
        voucher: isVoucherPackage(p),
        releasePending: pending > 0,
        pendingReleaseCents: pending,
        blockedCents: pending,
        nextAccrualAt: p.status === 'active' ? iso(wallForActive(activation, Number(new Date(p.nextAccrualAt)) - activation, windows)) : p.nextAccrualAt,
        nextReleaseAt: iso(wallForActive(activation, nominal - activation, windows)),
        cyclePaused: Boolean(activeWindow),
        cycleResumeAt: activeWindow ? iso(activeWindow[1]) : null,
        cycleHours: CYCLE / 3600000
      };
    };
    const userWindow = windowAt(pauseWindows(pauses, userId), limit);
    const members = (await all(`WITH RECURSIVE tree(id,depth) AS (SELECT id,1 FROM users WHERE parentId=? UNION ALL SELECT u.id,t.depth+1 FROM users u JOIN tree t ON u.parentId=t.id) SELECT u.id,u.parentId,t.depth,EXISTS(SELECT 1 FROM packages p WHERE p.userId=u.id AND p.status='active') AS active FROM tree t JOIN users u ON u.id=t.id ORDER BY t.depth,u.createdAt`, userId)).map(m => ({
      ...m,
      name: 'Participante',
      phone: '',
      active: Boolean(m.active)
    }));
    const dateKey = d => new Intl.DateTimeFormat('en-CA', {
      timeZone: 'America/Sao_Paulo',
      year: 'numeric',
      month: '2-digit',
      day: '2-digit'
    }).format(new Date(d));
    const today = dateKey(at), yesterday = dateKey(Number(at) - DAY), memberIds = new Set(members.map(m => m.id));
    let todayCents = 0, yesterdayCents = 0;
    for (const p of await all('SELECT userId,paidCents,activatedAt FROM packages')) if (memberIds.has(p.userId)) {
      const day = dateKey(p.activatedAt);
      if (day === today) todayCents += p.paidCents;
      if (day === yesterday) yesterdayCents += p.paidCents;
    }
    const result = {
      user: safeUser(user),
      sandbox,
      now: iso(at),
      cyclePause: {active: Boolean(userWindow), resumedAt: userWindow ? iso(userWindow[1]) : null, cycleHours: CYCLE / 3600000},
      wallets: Object.fromEntries(await Promise.all(['purchase', 'dividends', 'blocked', 'team', 'reserved'].map(async w => [w, await balance(userId, w)]))),
      ruleset: consolidated ? 'consolidated' : 'legacy',
      unilevelRates: consolidated ? await unilevelRates() : undefined,
      communityLinks: await communityLinks(),
      products: (await all(consolidated ? "SELECT * FROM products WHERE id LIKE 'f1w-%' ORDER BY priceCents" : 'SELECT * FROM products ORDER BY priceCents')).map(p => ({
        ...p,
        available: Boolean(p.available),
        comingSoon: isComingSoon(p.id)
      })),
      packages: await Promise.all((await all('SELECT * FROM packages WHERE userId=? ORDER BY activatedAt DESC,id', userId)).map(packageView)),
      ledger: await all('SELECT * FROM ledger WHERE userId=? ORDER BY createdAt DESC,rowid DESC LIMIT 1000', userId),
      withdrawals: (await all('SELECT * FROM withdrawal_details WHERE userId=? ORDER BY createdAt DESC', userId)).map(safeRecord),
      charges: (await all('SELECT * FROM charge_details WHERE userId=? ORDER BY createdAt DESC', userId)).map(chargeView),
      tickets: await all('SELECT * FROM tickets WHERE userId=? ORDER BY createdAt DESC', userId),
      network: {
        total: members.length,
        active: members.filter(m => m.active).length,
        todayCents,
        yesterdayCents,
        members
      },
      commissions: await all('SELECT * FROM commissions WHERE receiverId=? ORDER BY createdAt DESC LIMIT 1000', userId),
      compensations: await compensationRows(userId),
      notifications: consolidated ? await all(`
        SELECT id,kind,description,createdAt FROM ledger WHERE userId=? AND (wallet<>'reserved' OR kind='withdraw_paid') AND kind IN ('deposit','purchase','dividend','unilevel','withdraw_reserve','withdraw_paid','withdraw_rejected')
        UNION ALL SELECT id,'registration','Novo cadastro por sua indicação',createdAt FROM users WHERE parentId=?
        UNION ALL SELECT id,'withdraw_approved','Saque aprovado',createdAt FROM audit
          WHERE action='withdrawal_status_changed' AND payload->>'after'='approved' AND payload->>'subject_user_id'=?
        ORDER BY createdAt DESC,id DESC LIMIT 100`, userId, userId, userId) : [],
      provisionalRules: true
    };
    if (user.role === 'admin') {
      const users = await Promise.all((await all('SELECT * FROM users ORDER BY createdAt')).map(async u => ({
        ...safeUser(u),
        wallets: Object.fromEntries(await Promise.all(['purchase', 'dividends', 'blocked', 'team', 'reserved'].map(async w => [w, await balance(u.id, w)])))
      })));
      const packages = await Promise.all((await all('SELECT * FROM packages ORDER BY activatedAt DESC')).map(packageView));
      const adminWithdrawals = (await all('SELECT w.*,u.name AS userName FROM withdrawal_details w JOIN users u ON u.id=w.userId ORDER BY w.createdAt DESC')).map(safeRecord);
      const adminCharges = (await all('SELECT * FROM charge_details ORDER BY createdAt DESC')).map(chargeView);
      const todayPackages = packages.filter(p => dateKey(p.activatedAt) === today);
      const todayWithdrawals = adminWithdrawals.filter(w => dateKey(w.createdAt) === today);
      const pendingCharges = adminCharges.filter(c => c.status === 'pending');
      result.admin = {
        users,
        withdrawals: adminWithdrawals,
        tickets: await all('SELECT t.*,u.name AS userName FROM tickets t JOIN users u ON u.id=t.userId ORDER BY t.createdAt DESC'),
        codes: (await all('SELECT c.*,(SELECT COUNT(*) FROM redemptions r WHERE r.codeId=c.id) AS uses FROM codes c ORDER BY createdAt DESC')).map(c => ({
          ...c,
          enabled: Boolean(c.enabled)
        })),
        audit: (await all('SELECT * FROM audit ORDER BY createdAt DESC,rowid DESC LIMIT 1000')).map(a => ({
          ...a,
          payload: JSON.parse(a.payload)
        })),
        metrics: {
          users: users.length,
          activeUsers: users.filter(u => packages.some(p => p.userId === u.id && p.status === 'active')).length,
          packages: packages.length,
          purchasesCents: packages.reduce((s, p) => s + p.paidCents, 0),
          todayPurchasesCents: todayPackages.reduce((s, p) => s + p.paidCents, 0),
          todayPurchases: todayPackages.length,
          todayWithdrawalsCents: todayWithdrawals.reduce((s, w) => s + w.grossCents, 0),
          todayWithdrawals: todayWithdrawals.length,
          pendingCharges: pendingCharges.length,
          pendingChargesCents: pendingCharges.reduce((s, c) => s + c.amountCents, 0),
          pendingWithdrawals: (await one("SELECT COUNT(*) AS n FROM withdrawals WHERE status IN ('pending','approved')")).n,
          paymentSources: await all('SELECT paymentSource,SUM(paidCents) AS amountCents,COUNT(*) AS count FROM packages GROUP BY paymentSource')
        },
        packages,
        charges: adminCharges,
        commissions: (await all(`SELECT c.*,p.userId AS buyerId,p.productName,p.paidCents AS purchasePaidCents,u.parentId AS directReferrerId,
          EXISTS(SELECT 1 FROM ledger l WHERE l.kind='commission_reversal' AND l.eventKey='reversal:'||c.id) AS reversed
          FROM commissions c JOIN packages p ON p.id=c.sourcePackageId JOIN users u ON u.id=p.userId ORDER BY c.createdAt DESC LIMIT 1000`)).map(c => ({...c, reversed: Boolean(c.reversed)})),
        capAllocations: await all('SELECT * FROM cap_allocations ORDER BY createdAt DESC LIMIT 1000'),
        redemptions: await all('SELECT * FROM redemptions ORDER BY createdAt DESC'),
        ledger: await all('SELECT * FROM ledger ORDER BY createdAt DESC,rowid DESC LIMIT 1000'),
        cyclePauses: (await pauseRows()).slice().sort((a, b) => String(b.startsAt).localeCompare(String(a.startsAt))).slice(0, 100).map(p => ({...p, active: Number(new Date(p.endsAt)) > limit})),
        compensations: cycleSupport
          ? await all("SELECT c.*,u.name AS targetName,COALESCE(w.cpf,'') AS withdrawalCpf FROM compensations c JOIN users u ON u.id=c.userId LEFT JOIN withdrawals w ON w.id=c.withdrawalId ORDER BY c.createdAt DESC LIMIT 200")
          : (await compensationRows()).map(c => ({
              ...c,
              targetName: users.find(u => u.id === c.userId)?.name || null,
              withdrawalCpf: adminWithdrawals.find(w => w.id === c.withdrawalId)?.cpf || ''
            })),
        cycleSupport: true,
        cycleStorage: cycleSupport ? 'tables' : 'settings'
      };
    }
    return result;
  }
  return {
    provisionUser,
    registerCpf,
    hasAdmin: async () => Boolean(await one("SELECT id FROM users WHERE role='admin' LIMIT 1")),
    getUser,
    state: async id => {
      await ensureCycleSupport();
      return await transaction(async () => await state(id));
    },
    execute,
    processDue,
    ...providerMethods,
    health: () => db.verify(),
    close: () => db.close()
  };
}
