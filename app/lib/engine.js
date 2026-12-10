import { DatabaseSync } from 'node:sqlite';
import { randomUUID, createHash, timingSafeEqual } from 'node:crypto';
import { mkdirSync } from 'node:fs';
import { dirname } from 'node:path';
import { isComingSoon } from './catalog.js';

const DAY = 86400000;
const iso = value => new Date(value).toISOString();
const error = (message, status = 400) => { throw Object.assign(new Error(message), { status }); };
const integer = (value, min = 0, max = 100000000000) => {
  if (!Number.isSafeInteger(value) || value < min || value > max) error('Valor inteiro fora do limite permitido.');
  return value;
};
const text = (value, min = 1, max = 200) => {
  if (typeof value !== 'string' || value.trim().length < min || value.trim().length > max) error('Texto inválido.');
  return value.trim();
};
const redact = value => {
  if(Array.isArray(value)) return value.map(redact);
  if(value && typeof value==='object') return Object.fromEntries(Object.entries(value).sort(([a],[b])=>a.localeCompare(b)).map(([key,v])=>[key,/password|token|secret|credential|authorization/i.test(key)?'[REDACTED]':redact(v)]));
  return value;
};
const cpfValid = value => {
  if (!/^\d{11}$/.test(value) || /^(\d)\1{10}$/.test(value)) return false;
  for (let size = 9; size <= 10; size++) {
    let sum = 0;
    for (let i = 0; i < size; i++) sum += Number(value[i]) * (size + 1 - i);
    let check = (sum * 10) % 11;
    if (check === 10) check = 0;
    if (check !== Number(value[size])) return false;
  }
  return true;
};

// Ativacao por voucher: o schema exige paid_cents>0, entao o pacote entra como
// compra com desconto integral (100%) e um centavo simbolico; o flag identifica
// o voucher na interface e bloqueia comissoes para a rede.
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
  try { url = new URL(raw); } catch { error('Link do grupo inválido.'); }
  if (url.protocol !== 'https:' || url.username || url.password) error('O link do grupo deve usar HTTPS.');
  const host = url.hostname.toLowerCase();
  if (!GROUP_LINK_HOSTS[kind].some(domain => host === domain || host.endsWith('.' + domain))) error(kind === 'whatsapp' ? 'Use um link do WhatsApp (chat.whatsapp.com).' : 'Use um link do Telegram (t.me).');
  return url.toString();
};

export function createEngine({ filename = ':memory:', now = () => new Date(), sandbox = true, maxDueEvents = 10000 } = {}) {
  integer(maxDueEvents,1,10000);
  if (filename !== ':memory:') mkdirSync(dirname(filename), { recursive: true });
  const db = new DatabaseSync(filename);
  db.exec(`PRAGMA foreign_keys=ON; PRAGMA busy_timeout=10000;
    CREATE TABLE IF NOT EXISTS settings (key TEXT PRIMARY KEY,value TEXT NOT NULL);
    CREATE TABLE IF NOT EXISTS users (id TEXT PRIMARY KEY,name TEXT NOT NULL,email TEXT UNIQUE NOT NULL,phone TEXT NOT NULL,passwordHash TEXT NOT NULL,role TEXT NOT NULL DEFAULT 'user',referralCode TEXT UNIQUE NOT NULL,parentId TEXT REFERENCES users(id),cpf TEXT,createdAt TEXT NOT NULL);
    CREATE TABLE IF NOT EXISTS products (id TEXT PRIMARY KEY,name TEXT NOT NULL,priceCents INTEGER NOT NULL CHECK(priceCents>0),dailyRateBps INTEGER NOT NULL,discountBps INTEGER NOT NULL DEFAULT 0,available INTEGER NOT NULL DEFAULT 1);
    CREATE TABLE IF NOT EXISTS packages (id TEXT PRIMARY KEY,userId TEXT NOT NULL REFERENCES users(id),productId TEXT NOT NULL,productName TEXT NOT NULL,priceCents INTEGER NOT NULL,paidCents INTEGER NOT NULL,dailyRateBps INTEGER NOT NULL,discountBps INTEGER NOT NULL,capCents INTEGER NOT NULL,earnedCents INTEGER NOT NULL DEFAULT 0 CHECK(earnedCents>=0 AND earnedCents<=capCents),status TEXT NOT NULL,activatedAt TEXT NOT NULL,nextAccrualAt TEXT NOT NULL,nextReleaseAt TEXT NOT NULL,paymentSource TEXT NOT NULL);
    CREATE TABLE IF NOT EXISTS ledger (id TEXT PRIMARY KEY,userId TEXT NOT NULL REFERENCES users(id),kind TEXT NOT NULL,wallet TEXT NOT NULL,amountCents INTEGER NOT NULL,createdAt TEXT NOT NULL,description TEXT NOT NULL,eventKey TEXT NOT NULL,counterAccount TEXT NOT NULL,counterAmountCents INTEGER NOT NULL,CHECK(amountCents+counterAmountCents=0));
    CREATE TABLE IF NOT EXISTS cap_allocations (id TEXT PRIMARY KEY,packageId TEXT NOT NULL REFERENCES packages(id),kind TEXT NOT NULL,amountCents INTEGER NOT NULL,eventKey TEXT NOT NULL,createdAt TEXT NOT NULL);
    CREATE TABLE IF NOT EXISTS accruals (id TEXT PRIMARY KEY,packageId TEXT NOT NULL REFERENCES packages(id),userId TEXT NOT NULL,amountCents INTEGER NOT NULL,releaseAt TEXT NOT NULL,released INTEGER NOT NULL DEFAULT 0,eventKey TEXT UNIQUE NOT NULL,createdAt TEXT NOT NULL);
    CREATE TABLE IF NOT EXISTS commissions (id TEXT PRIMARY KEY,receiverId TEXT NOT NULL,sourcePackageId TEXT NOT NULL,kind TEXT NOT NULL,level INTEGER NOT NULL,requestedCents INTEGER NOT NULL,paidCents INTEGER NOT NULL,lostCents INTEGER NOT NULL,fractionNumerator INTEGER NOT NULL,reason TEXT NOT NULL,eventKey TEXT UNIQUE NOT NULL,createdAt TEXT NOT NULL);
    CREATE TABLE IF NOT EXISTS charges (id TEXT PRIMARY KEY,userId TEXT NOT NULL REFERENCES users(id),purpose TEXT NOT NULL,amountCents INTEGER NOT NULL,status TEXT NOT NULL,productSnapshot TEXT,createdAt TEXT NOT NULL,expiresAt TEXT NOT NULL,confirmedAt TEXT);
    CREATE TABLE IF NOT EXISTS withdrawals (id TEXT PRIMARY KEY,userId TEXT NOT NULL REFERENCES users(id),wallet TEXT NOT NULL,grossCents INTEGER NOT NULL,feeCents INTEGER NOT NULL,netCents INTEGER NOT NULL,cpf TEXT NOT NULL,status TEXT NOT NULL,createdAt TEXT NOT NULL,dueAt TEXT NOT NULL,updatedAt TEXT NOT NULL);
    CREATE TABLE IF NOT EXISTS codes (id TEXT PRIMARY KEY,code TEXT UNIQUE NOT NULL,amountCents INTEGER NOT NULL,maxUses INTEGER NOT NULL,expiresAt TEXT NOT NULL,enabled INTEGER NOT NULL,createdAt TEXT NOT NULL);
    CREATE TABLE IF NOT EXISTS redemptions (id TEXT PRIMARY KEY,codeId TEXT NOT NULL REFERENCES codes(id),userId TEXT NOT NULL REFERENCES users(id),createdAt TEXT NOT NULL,UNIQUE(codeId,userId));
    CREATE TABLE IF NOT EXISTS tickets (id TEXT PRIMARY KEY,userId TEXT NOT NULL REFERENCES users(id),subject TEXT NOT NULL,message TEXT NOT NULL,status TEXT NOT NULL,reply TEXT,createdAt TEXT NOT NULL,updatedAt TEXT NOT NULL);
    CREATE TABLE IF NOT EXISTS audit (id TEXT PRIMARY KEY,actorId TEXT,action TEXT NOT NULL,payload TEXT NOT NULL,createdAt TEXT NOT NULL);
    CREATE TABLE IF NOT EXISTS requests (userId TEXT NOT NULL,requestId TEXT NOT NULL,action TEXT NOT NULL,payload TEXT NOT NULL,result TEXT NOT NULL,PRIMARY KEY(userId,requestId));
    CREATE TABLE IF NOT EXISTS provider_events (eventKey TEXT PRIMARY KEY,kind TEXT NOT NULL,transactionId TEXT NOT NULL,amountCents INTEGER NOT NULL,status TEXT NOT NULL,createdAt TEXT NOT NULL);
    CREATE INDEX IF NOT EXISTS ledger_user ON ledger(userId,wallet);
    CREATE INDEX IF NOT EXISTS packages_due ON packages(status,nextAccrualAt);
    CREATE INDEX IF NOT EXISTS packages_user ON packages(userId,status);
    CREATE INDEX IF NOT EXISTS users_parent ON users(parentId);
    CREATE INDEX IF NOT EXISTS accruals_due ON accruals(released,releaseAt);
    CREATE TRIGGER IF NOT EXISTS ledger_no_update BEFORE UPDATE ON ledger BEGIN SELECT RAISE(ABORT,'immutable ledger'); END;
    CREATE TRIGGER IF NOT EXISTS ledger_no_delete BEFORE DELETE ON ledger BEGIN SELECT RAISE(ABORT,'immutable ledger'); END;
    CREATE TRIGGER IF NOT EXISTS audit_no_update BEFORE UPDATE ON audit BEGIN SELECT RAISE(ABORT,'immutable audit'); END;
    CREATE TRIGGER IF NOT EXISTS audit_no_delete BEFORE DELETE ON audit BEGIN SELECT RAISE(ABORT,'immutable audit'); END;
  `);
  // Additive migration: existing local installations keep all balances and events.
  db.exec('BEGIN IMMEDIATE');
  try {
    for(const table of ['charges','withdrawals']) {
      const columns=new Set(db.prepare(`PRAGMA table_info(${table})`).all().map(c=>c.name));
      for(const [name,definition] of Object.entries({providerState:"TEXT NOT NULL DEFAULT 'new'",providerTransactionId:'TEXT',callbackTokenHash:'TEXT',providerErrorCode:'TEXT',providerUpdatedAt:'TEXT',providerStatus:'TEXT',retryAfter:'TEXT',qrCode:'TEXT',paymentUrl:'TEXT'})) {
        if(!columns.has(name)) db.exec(`ALTER TABLE ${table} ADD COLUMN ${name} ${definition}`);
      }
      db.exec(`CREATE UNIQUE INDEX IF NOT EXISTS ${table}_provider_transaction ON ${table}(providerTransactionId) WHERE providerTransactionId IS NOT NULL`);
    }
    db.exec('COMMIT');
  } catch(e) {db.exec('ROLLBACK');db.close();throw e;}
  // CPF unico no ambiente local; bancos antigos com repeticao mantem a
  // verificacao da aplicacao como barreira.
  try { db.exec('CREATE UNIQUE INDEX IF NOT EXISTS users_cpf_unique ON users(cpf) WHERE cpf IS NOT NULL'); } catch {}
  const run = (sql, ...args) => db.prepare(sql).run(...args);
  const one = (sql, ...args) => db.prepare(sql).get(...args);
  const all = (sql, ...args) => db.prepare(sql).all(...args);
  const transaction = fn => {
    db.exec('BEGIN IMMEDIATE');
    try { const result = fn(); db.exec('COMMIT'); return result; }
    catch (e) { db.exec('ROLLBACK'); throw e; }
  };
  const clock = () => new Date(Number(new Date(now())) + Number(one("SELECT value FROM settings WHERE key='offset'")?.value || 0));
  const safeUser = u => u ? { id:u.id,name:u.name,email:u.email,phone:u.phone,role:u.role,referralCode:u.referralCode,parentId:u.parentId,cpf:u.cpf,createdAt:u.createdAt } : null;
  const getRaw = id => one('SELECT * FROM users WHERE id=?', id);
  const getUser = id => safeUser(getRaw(id));
  const requireUser = id => getRaw(id) || error('Usuário não encontrado.', 404);
  // Um CPF pertence a uma única conta: primeiro saque e painel passam por aqui.
  const assertCpfAvailable = (cpf, exceptId = null) => {
    if (!cpf) return;
    const other = exceptId ? one('SELECT id FROM users WHERE cpf=? AND id<>?', cpf, exceptId) : one('SELECT id FROM users WHERE cpf=?', cpf);
    if (other) error('CPF já cadastrado em outra conta.', 409);
  };
  const communityLinks = () => {
    let stored = {};
    try { stored = JSON.parse(one("SELECT value FROM settings WHERE key='community_links'")?.value || '{}'); } catch { stored = {}; }
    const read = kind => typeof stored?.[kind] === 'string' ? stored[kind] : '';
    return { whatsapp: read('whatsapp'), telegram: read('telegram') };
  };
  const safeRecord = record => {
    if(!record) return null;
    const {callbackTokenHash,...safe}=record;
    return safe;
  };
  const audit = (actorId, action, payload = {}, at = clock()) => run('INSERT INTO audit VALUES (?,?,?,?,?)',randomUUID(),actorId || null,action,JSON.stringify(redact(payload)),iso(at));
  const balance = (userId,wallet) => Number(one('SELECT COALESCE(SUM(amountCents),0) AS n FROM ledger WHERE userId=? AND wallet=?',userId,wallet).n);
  const entry = (userId,kind,wallet,amountCents,eventKey,description,at=clock(),counter='system') => {
    integer(amountCents,-100000000000,100000000000);
    run('INSERT INTO ledger VALUES (?,?,?,?,?,?,?,?,?,?)',randomUUID(),userId,kind,wallet,amountCents,iso(at),description,eventKey,counter,-amountCents);
  };
  const debit = (userId,wallet,amount,key,kind,description,at=clock()) => {
    if (balance(userId,wallet) < amount) error('Saldo disponível insuficiente.');
    entry(userId,kind,wallet,-amount,key,description,at);
  };
  const productSeeds = [['alpine','Alpine',4000,260],['audi','Audi',8000,280],['williams','Williams',16000,300],['aston-martin','Aston Martin',32000,320],['red-bull','Red Bull Racing',64000,340],['mercedes','Mercedes',128000,360],['mclaren','McLaren',256000,380],['ferrari','Ferrari',512000,400]];
  for(const p of productSeeds) run('INSERT OR IGNORE INTO products(id,name,priceCents,dailyRateBps) VALUES (?,?,?,?)',...p);

  function register(input) {
    return transaction(() => registerInternal(input));
  }
  function registerInternal(input) {
      const name = text(input.name,2,100), email = text(input.email,3,200).toLowerCase(), phone=text(input.phone,8,30), passwordHash=text(input.passwordHash,1,1000);
      if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) error('E-mail inválido.');
      if(one('SELECT id FROM users WHERE email=?',email)) error('E-mail já cadastrado.',409);
      let parentId=null;
      if(input.referralCode) {
        parentId=one('SELECT id FROM users WHERE referralCode=?',String(input.referralCode).trim())?.id;
        if(!parentId) error('Código de indicação inexistente.');
      }
      const id=randomUUID();
      run('INSERT INTO users(id,name,email,phone,passwordHash,referralCode,parentId,createdAt) VALUES (?,?,?,?,?,?,?,?)',id,name,email,phone,passwordHash,randomUUID().replaceAll('-','').slice(0,12),parentId,iso(clock()));
      audit(id,'register',{parentId});
      return getUser(id);
  }
  function bootstrapAdmin(input) {
    return transaction(() => {
    const existing=one("SELECT * FROM users WHERE role='admin' ORDER BY createdAt LIMIT 1");
    if(existing) return safeUser(existing);
    if(one('SELECT id FROM users WHERE email=?',String(input.email).toLowerCase())) error('E-mail de administrador já pertence a uma conta comum.');
    const user=registerInternal(input);
    run("UPDATE users SET role='admin' WHERE id=?",user.id);audit(null,'bootstrap_admin',{userId:user.id});
    return getUser(user.id);
    });
  }
  const registerCpf = (userId,value) => transaction(() => {
    requireUser(userId);
    const cpf=String(value||'').replace(/\D/g,'');
    if(!/^\d{11}$/.test(cpf)) error('CPF inválido.');
    const current=one('SELECT cpf FROM users WHERE id=?',userId);
    if(current?.cpf) return getUser(userId);
    assertCpfAvailable(cpf,userId);
    run('UPDATE users SET cpf=? WHERE id=?',cpf,userId);
    audit(userId,'cpf_registered_on_charge');
    return getUser(userId);
  });
  const setPasswordHash = (userId,passwordHash) => transaction(() => {requireUser(userId);run('UPDATE users SET passwordHash=? WHERE id=?',text(passwordHash,1,1000),userId);audit(userId,'password_reset');});

  function consumeCap(pkg,amount,kind,key,at) {
    const accepted=Math.min(amount,pkg.capCents-pkg.earnedCents);
    if(accepted<=0) return 0;
    run("UPDATE packages SET earnedCents=earnedCents+?,status=CASE WHEN earnedCents+?>=capCents THEN 'closed' ELSE 'active' END WHERE id=?",accepted,accepted,pkg.id);
    run('INSERT INTO cap_allocations VALUES (?,?,?,?,?,?)',randomUUID(),pkg.id,kind,accepted,key,iso(at));
    return accepted;
  }
  function commission(receiverId,source,baseCents,bps,kind,level,key,at) {
    if(one('SELECT id FROM commissions WHERE eventKey=?',key)) return;
    const raw=baseCents*bps, requested=Math.floor(raw/10000), fraction=raw%10000;
    const qualified=one("SELECT id FROM packages WHERE userId=? AND status='active' AND priceCents>=? LIMIT 1",receiverId,source.priceCents);
    let paid=0;
    if(qualified) {
      const targets=all("SELECT * FROM packages WHERE userId=? AND status='active' ORDER BY priceCents,activatedAt,id",receiverId);
      for(const pkg of targets) {
        paid+=consumeCap(pkg,requested-paid,kind,key,at);
        if(paid===requested) break;
      }
    }
    const reason=!qualified?'unqualified':paid<requested?'cap_exhausted':'paid';
    run('INSERT INTO commissions VALUES (?,?,?,?,?,?,?,?,?,?,?,?)',randomUUID(),receiverId,source.id,kind,level,requested,paid,requested-paid,fraction,reason,key,iso(at));
    if(paid) entry(receiverId,kind,'team',paid,key,kind==='direct'?'Bônus de indicação direta':'Comissão unilevel nível '+level,at);
  }
  function activate(userId,snapshot,paymentSource,at,key) {
    const id=randomUUID(), time=Number(new Date(at));
    const voucher=paymentSource==='voucher';
    const storedSource=voucher?'purchase':paymentSource;
    const paidCents=voucher?1:snapshot.paidCents;
    const discountBps=voucher?VOUCHER_DISCOUNT_BPS:snapshot.discountBps;
    run('INSERT INTO packages VALUES (?,?,?,?,?,?,?,?,?,?,?,?,?,?,?)',id,userId,snapshot.id,snapshot.name,snapshot.priceCents,paidCents,snapshot.dailyRateBps,discountBps,snapshot.priceCents*2,0,'active',iso(time),iso(time+DAY),iso(time+5*DAY),storedSource);
    const pkg=one('SELECT * FROM packages WHERE id=?',id);
    const parent=requireUser(userId).parentId;
    if(parent && !voucher) commission(parent,pkg,pkg.priceCents,1000,'direct',1,'direct:'+id,at);
    audit(userId,'package_activated',{packageId:id,paymentSource:voucher?'voucher':storedSource,request:key},at);
    return {...pkg,voucher};
  }
  function releaseDue(at) {
    const accruals=all('SELECT * FROM accruals WHERE released=0 AND releaseAt<=? ORDER BY releaseAt,id',iso(at));
    for(const a of accruals) {
      entry(a.userId,'release','blocked',-a.amountCents,'release:'+a.id,'Liberação do ciclo de cinco dias',a.releaseAt,'dividends');
      entry(a.userId,'release','dividends',a.amountCents,'release:'+a.id,'Dividendo liberado para uso',a.releaseAt,'blocked');
      run('UPDATE accruals SET released=1 WHERE id=?',a.id);
    }
  }
  // Conservative upper bound: commissions can close packages earlier, never later.
  // Include existing releases and reserve one release for every new accrual.
  function validateDueWork(end) {
    let work=Number(one('SELECT COUNT(*) AS n FROM accruals WHERE released=0 AND releaseAt<=?',iso(end)).n);
    if(work>maxDueEvents) error('Limite de processamento atingido; diminua o avanço de tempo.',409);
    for(const pkg of db.prepare("SELECT * FROM packages WHERE status='active' AND nextAccrualAt<=?").iterate(iso(end))) {
      const days=Math.floor((Number(end)-Date.parse(pkg.nextAccrualAt))/DAY)+1;
      const nominal=Math.floor(pkg.priceCents*pkg.dailyRateBps/10000);
      const events=nominal>0?Math.min(days,Math.ceil((pkg.capCents-pkg.earnedCents)/nominal)):days;
      work+=events*2;
      if(work>maxDueEvents) error('Limite de processamento atingido; diminua o avanço de tempo.',409);
    }
  }
  function processDue() {
    return transaction(() => {
      const end=clock(); let count=0;
      validateDueWork(end);
      while(true) {
        const pkg=one("SELECT * FROM packages WHERE status='active' AND nextAccrualAt<=? ORDER BY nextAccrualAt,id LIMIT 1",iso(end));
        if(!pkg) break;
        const due=Number(new Date(pkg.nextAccrualAt)), key='dividend:'+pkg.id+':'+pkg.nextAccrualAt;
        const nominal=Math.floor(pkg.priceCents*pkg.dailyRateBps/10000);
        const paid=consumeCap(pkg,nominal,'dividend',key,due);
        const activation=Number(new Date(pkg.activatedAt));
        const cycle=Math.ceil((due-activation)/(5*DAY));
        const releaseAt=iso(activation+cycle*5*DAY);
        run('INSERT INTO accruals VALUES (?,?,?,?,?,?,?,?)',randomUUID(),pkg.id,pkg.userId,paid,releaseAt,0,key,iso(due));
        if(paid) entry(pkg.userId,'dividend','blocked',paid,key,'Dividendo diário de '+pkg.productName,due);
        if(nominal>paid || (pkg.priceCents*pkg.dailyRateBps)%10000) audit(null,'dividend_remainder',{packageId:pkg.id,lostCents:nominal-paid,fractionNumerator:(pkg.priceCents*pkg.dailyRateBps)%10000},due);
        let ancestor=isVoucherPackage(pkg)?null:requireUser(pkg.userId).parentId;
        for(let level=1;ancestor && level<=6;level++) {
          commission(ancestor,pkg,paid,[1000,800,600,400,200,100][level-1],'unilevel',level,key+':'+level,due);
          ancestor=requireUser(ancestor).parentId;
        }
        run('UPDATE packages SET nextAccrualAt=?,nextReleaseAt=? WHERE id=?',iso(due+DAY),iso(activation+(Math.floor((due-activation)/(5*DAY))+1)*5*DAY),pkg.id);
        count++;
      }
      releaseDue(end);
      // Closed packages still retain an accurate pending release date.
      for(const pkg of all('SELECT id,activatedAt FROM packages')) {
        const pending=one('SELECT MIN(releaseAt) AS t FROM accruals WHERE packageId=? AND released=0',pkg.id)?.t;
        const next=Number(new Date(pkg.activatedAt))+(Math.floor((Number(end)-Number(new Date(pkg.activatedAt)))/(5*DAY))+1)*5*DAY;
        run('UPDATE packages SET nextReleaseAt=? WHERE id=?',pending || iso(next),pkg.id);
      }
      return {processed:count,now:iso(end)};
    });
  }

  function execute(userId,action,payload={}) {
    requireUser(userId);
    processDue();
    const operationResult=transaction(() => {
      const actor=requireUser(userId), at=clock();
      if(action.startsWith('admin_') && actor.role!=='admin') error('Acesso administrativo necessário.',403);
      const requestId=payload.requestId;
      const serialized=JSON.stringify(redact(payload));
      if(requestId!==undefined) {
        text(requestId,1,100);
        const previous=one('SELECT * FROM requests WHERE userId=? AND requestId=?',userId,requestId);
        if(previous) {
          if(previous.action!==action || previous.payload!==serialized) error('Identificador já utilizado em outra operação.',409);
          return safeRecord(JSON.parse(previous.result));
        }
      }
      let result;
      switch(action) {
        case 'purchase': {
          const product=one('SELECT * FROM products WHERE id=?',String(payload.productId));
          if(!product?.available) error('Produto indisponível.');
          if(isComingSoon(product.id)) error('Este pacote será liberado em breve e ainda não está à venda.',409);
          const wallet=payload.wallet;
          if(!['purchase','dividends','team','pix'].includes(wallet)) error('Escolha uma única carteira ou Pix.');
          const snapshot={...product,paidCents:Math.floor(product.priceCents*(10000-product.discountBps)/10000)};
          if(wallet==='pix') {
            const id=randomUUID();
            run('INSERT INTO charges(id,userId,purpose,amountCents,status,productSnapshot,createdAt,expiresAt,confirmedAt) VALUES (?,?,?,?,?,?,?,?,?)',id,userId,'purchase',snapshot.paidCents,'pending',JSON.stringify(snapshot),iso(at),iso(Number(at)+3600000),null);
            result={...one('SELECT * FROM charges WHERE id=?',id)};
          } else {
            const key='purchase:'+randomUUID();
            debit(userId,wallet,snapshot.paidCents,key,'purchase','Compra de '+product.name,at);
            result=activate(userId,snapshot,wallet,at,key);
          }
          break;
        }
        case 'deposit': {
          const amount=integer(payload.amountCents,100,100000000);
          const id=randomUUID();
          run('INSERT INTO charges(id,userId,purpose,amountCents,status,productSnapshot,createdAt,expiresAt,confirmedAt) VALUES (?,?,?,?,?,?,?,?,?)',id,userId,'deposit',amount,'pending',null,iso(at),iso(Number(at)+3600000),null);
          result={...one('SELECT * FROM charges WHERE id=?',id)}; break;
        }
        case 'sandbox_confirm': {
          if(!sandbox) error('Confirmação manual indisponível.',403);
          const charge=one('SELECT * FROM charges WHERE id=?',String(payload.chargeId));
          if(!charge || (charge.userId!==userId && actor.role!=='admin')) error('Cobrança não encontrada.',404);
          if(charge.status==='confirmed') {result=charge;break;}
          if(charge.status!=='pending' || charge.expiresAt<=iso(at)) error('Cobrança expirada ou encerrada.');
          run("UPDATE charges SET status='confirmed',confirmedAt=? WHERE id=?",iso(at),charge.id);
          if(charge.purpose==='deposit') entry(charge.userId,'deposit','purchase',charge.amountCents,'charge:'+charge.id,'Depósito via Pix',at);
          else {
            entry(charge.userId,'purchase_pix','external_pix',-charge.amountCents,'charge:'+charge.id,'Compra direta com Pix',at,'package_revenue');
            activate(charge.userId,JSON.parse(charge.productSnapshot),'pix',at,'charge:'+charge.id);
          }
          result=one('SELECT * FROM charges WHERE id=?',charge.id); break;
        }
        case 'withdraw': {
          const wallet=payload.wallet;
          if(!['dividends','team'].includes(wallet)) error('Carteira não permite saque.');
          const amount=integer(payload.amountCents,2500,100000000);
          const hour=Number(new Intl.DateTimeFormat('en-US',{timeZone:'America/Sao_Paulo',hour:'numeric',hourCycle:'h23'}).format(at));
          if(hour<12 || hour>=18) error('Solicite saques entre 12h e 18h de Brasília.');
          let cpf=actor.cpf;
          if(!cpf) {cpf=String(payload.cpf || '').replace(/\D/g,'');if(!cpfValid(cpf)) error('CPF inválido.');assertCpfAvailable(cpf,userId);run('UPDATE users SET cpf=? WHERE id=?',cpf,userId);}
          else if(payload.cpf && String(payload.cpf).replace(/\D/g,'')!==cpf) error('Alteração de CPF somente por suporte.');
          const id=randomUUID(), fee=Math.floor(amount*(wallet==='dividends'?700:500)/10000);
          debit(userId,wallet,amount,'withdraw:'+id,'withdraw_reserve','Reserva de saque',at);
          entry(userId,'withdraw_reserve','reserved',amount,'withdraw:'+id,'Saldo reservado para saque',at,wallet);
          run('INSERT INTO withdrawals(id,userId,wallet,grossCents,feeCents,netCents,cpf,status,createdAt,dueAt,updatedAt) VALUES (?,?,?,?,?,?,?,?,?,?,?)',id,userId,wallet,amount,fee,amount-fee,cpf,'pending',iso(at),iso(Number(at)+36*3600000),iso(at));
          result=one('SELECT * FROM withdrawals WHERE id=?',id);break;
        }
        case 'redeem': {
          const code=one('SELECT * FROM codes WHERE code=?',text(payload.code,1,50).toUpperCase());
          if(!code || !code.enabled || code.expiresAt<=iso(at)) error('Código indisponível ou expirado.');
          if(one('SELECT id FROM redemptions WHERE codeId=? AND userId=?',code.id,userId)) error('Código já utilizado por esta conta.',409);
          if(one('SELECT COUNT(*) AS n FROM redemptions WHERE codeId=?',code.id).n>=code.maxUses) error('Código esgotado.');
          const id=randomUUID();run('INSERT INTO redemptions VALUES (?,?,?,?)',id,code.id,userId,iso(at));
          entry(userId,'code','purchase',code.amountCents,'code:'+id,'Resgate do código '+code.code,at);
          result={amountCents:code.amountCents};break;
        }
        case 'ticket': {
          const id=randomUUID();run('INSERT INTO tickets VALUES (?,?,?,?,?,?,?,?)',id,userId,text(payload.subject,3,150),text(payload.message,3,5000),'open',null,iso(at),iso(at));
          result=one('SELECT * FROM tickets WHERE id=?',id);break;
        }
        case 'admin_community': {
          const links={whatsapp:groupLink(payload.whatsapp,'whatsapp'),telegram:groupLink(payload.telegram,'telegram')};
          run("INSERT INTO settings VALUES ('community_links',?) ON CONFLICT(key) DO UPDATE SET value=excluded.value",JSON.stringify(links));
          audit(userId,'community_links_updated',links,at);
          result=links;break;
        }
        case 'admin_product': {
          const product=one('SELECT * FROM products WHERE id=?',String(payload.productId));if(!product) error('Produto não encontrado.',404);
          const name=payload.name===undefined?product.name:text(payload.name,2,100);
          const price=payload.priceCents===undefined?product.priceCents:integer(payload.priceCents,1,100000000);
          const rate=payload.dailyRateBps===undefined?product.dailyRateBps:integer(payload.dailyRateBps,1,10000);
          const discount=payload.discountBps===undefined?product.discountBps:integer(payload.discountBps,0,10000);
          if(payload.available!==undefined && typeof payload.available!=='boolean') error('Disponibilidade inválida.');
          run('UPDATE products SET name=?,priceCents=?,dailyRateBps=?,discountBps=?,available=? WHERE id=?',name,price,rate,discount,payload.available===undefined?product.available:Number(payload.available),product.id);
          result=one('SELECT * FROM products WHERE id=?',product.id);break;
        }
        case 'admin_code': {
          const code=text(payload.code,1,50).toUpperCase();
          const amount=integer(payload.amountCents,1,100000000), maxUses=integer(payload.maxUses,1,1000000);
          const expiresAt=iso(payload.expiresAt);
          if(expiresAt<=iso(at)) error('Validade deve estar no futuro.');
          if(typeof payload.enabled!=='boolean') error('Defina a liberação do código.');
          const previous=one('SELECT * FROM codes WHERE code=?',code);
          if(previous && maxUses<one('SELECT COUNT(*) AS n FROM redemptions WHERE codeId=?',previous.id).n) error('Limite inferior aos resgates realizados.');
          if(previous) run('UPDATE codes SET amountCents=?,maxUses=?,expiresAt=?,enabled=? WHERE id=?',amount,maxUses,expiresAt,Number(payload.enabled),previous.id);
          else run('INSERT INTO codes VALUES (?,?,?,?,?,?,?)',randomUUID(),code,amount,maxUses,expiresAt,Number(payload.enabled),iso(at));
          result=one('SELECT * FROM codes WHERE code=?',code);break;
        }
        case 'admin_confirm_charge': {
          const charge=one('SELECT * FROM charges WHERE id=?',String(payload.chargeId));
          if(!charge) error('Cobrança não encontrada.',404);
          if(charge.status==='confirmed') {result=charge;break;}
          if(charge.status!=='pending') error('Cobrança já encerrada com status '+charge.status+'.',409);
          if(charge.expiresAt<=iso(at)) error('Cobrança expirada; gere uma nova para o participante.',409);
          const reason=text(payload.reason,3,300);
          run("UPDATE charges SET status='confirmed',confirmedAt=? WHERE id=?",iso(at),charge.id);
          if(charge.purpose==='deposit') entry(charge.userId,'deposit','purchase',charge.amountCents,'charge:'+charge.id,'Depósito via Pix',at);
          else {
            entry(charge.userId,'purchase_pix','external_pix',-charge.amountCents,'charge:'+charge.id,'Compra direta com Pix',at,'package_revenue');
            activate(charge.userId,JSON.parse(charge.productSnapshot),'pix',at,'charge:'+charge.id);
          }
          audit(userId,'admin_charge_confirmed',{chargeId:charge.id,subject_user_id:charge.userId,amountCents:charge.amountCents,purpose:charge.purpose,reason},at);
          result=one('SELECT * FROM charges WHERE id=?',charge.id);break;
        }
        case 'admin_withdrawal': {
          if(!sandbox) error('Liquidação manual indisponível neste ambiente.',403);
          const w=one('SELECT * FROM withdrawals WHERE id=?',String(payload.withdrawalId));if(!w) error('Saque não encontrado.',404);
          if(!['paid','rejected'].includes(payload.status)) error('Status inválido.');
          if(w.status===payload.status) {result=w;break;}
          if(w.status!=='pending') error('Saque já encerrado.',409);
          debit(w.userId,'reserved',w.grossCents,'settle:'+w.id,'withdraw_'+payload.status,'Encerramento de reserva',at);
          if(payload.status==='rejected') entry(w.userId,'withdraw_rejected',w.wallet,w.grossCents,'refund:'+w.id,'Devolução de saque rejeitado',at,'reserved');
          else audit(userId,'sandbox_payout',{withdrawalId:w.id,netCents:w.netCents,feeCents:w.feeCents},at);
          run('UPDATE withdrawals SET status=?,updatedAt=? WHERE id=?',payload.status,iso(at),w.id);result=one('SELECT * FROM withdrawals WHERE id=?',w.id);break;
        }
        case 'admin_ticket': {
          const t=one('SELECT * FROM tickets WHERE id=?',String(payload.ticketId));if(!t) error('Ticket não encontrado.',404);
          if(!['open','closed'].includes(payload.status)) error('Status inválido.');
          run('UPDATE tickets SET reply=?,status=?,updatedAt=? WHERE id=?',text(payload.reply,1,5000),payload.status,iso(at),t.id);result=one('SELECT * FROM tickets WHERE id=?',t.id);break;
        }
        case 'admin_user': {
          const target=requireUser(String(payload.targetUserId));
          const name=payload.name===undefined?target.name:text(payload.name,2,100), phone=payload.phone===undefined?target.phone:text(payload.phone,8,30);
          const email=payload.email===undefined?target.email:text(payload.email,3,200).toLowerCase();
          if(!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) error('E-mail inválido.');
          if(one('SELECT id FROM users WHERE email=? AND id<>?',email,target.id)) error('E-mail já cadastrado.',409);
          let cpf=target.cpf;
          if(payload.cpf!==undefined) {const cleared=payload.cpf===null||String(payload.cpf).replace(/\D/g,'')==='';cpf=cleared?null:String(payload.cpf).replace(/\D/g,'');if(!cleared && !cpfValid(cpf)) error('CPF inválido.');if(cpf && cpf!==target.cpf) assertCpfAvailable(cpf,target.id);}
          let parentId=target.parentId;
          if(payload.parentId!==undefined) {
            const next=payload.parentId===null||payload.parentId===''?null:String(payload.parentId);
            if(next!==target.parentId) {
              if(!next) parentId=null;
              else {
                const parent=one('SELECT id FROM users WHERE id=?',next);if(!parent) error('Indicador inexistente.',404);
                let cursor=parent.id,guard=0;
                while(cursor&&guard++<100){if(cursor===target.id) error('Este vínculo criaria um ciclo na rede.',409);cursor=one('SELECT parentId FROM users WHERE id=?',cursor)?.parentId||null;}
                parentId=parent.id;
              }
            }
          }
          run('UPDATE users SET name=?,email=?,phone=?,cpf=? WHERE id=?',name,email,phone,cpf,target.id);
          if(parentId!==target.parentId){run('UPDATE users SET parentId=? WHERE id=?',parentId,target.id);audit(userId,'user_sponsor_changed',{subject_user_id:target.id,before:target.parentId,after:parentId},at);}
          result=getUser(target.id);break;
        }
        case 'admin_voucher': {
          const target=requireUser(String(payload.targetUserId));
          const product=one('SELECT * FROM products WHERE id=?',String(payload.productId));
          if(!product) error('Produto não encontrado.',404);
          if(!product.available) error('Produto indisponível.');
          const reason=text(payload.reason,3,300);
          const pkg=activate(target.id,{...product,paidCents:0},'voucher',at,'voucher:'+randomUUID());
          audit(userId,'voucher_activated',{subject_user_id:target.id,packageId:pkg.id,productId:product.id,priceCents:product.priceCents,reason},at);
          result=pkg;break;
        }
        case 'admin_audit_view': {
          const target=requireUser(String(payload.targetUserId));result={ok:true,targetUserId:target.id};break;
        }
        case 'admin_adjust': {
          if(!sandbox) error('Ajuste indisponível neste ambiente.',403);
          const target=requireUser(String(payload.targetUserId));
          if(!['purchase','dividends','team'].includes(payload.wallet)) error('Carteira inválida.');
          const amount=integer(payload.amountCents,-100000000,100000000),reason=text(payload.reason,3,500);
          if(balance(target.id,payload.wallet)+amount<0) error('Ajuste produziria saldo negativo.');
          entry(target.id,'admin_adjust',payload.wallet,amount,'adjust:'+randomUUID(),reason,at);result={ok:true};break;
        }
        case 'admin_tick': {
          if(!sandbox) error('Avanço do relógio indisponível neste ambiente.',403);
          const hours=integer(payload.advanceHours,1,8760);
          const offset=Number(one("SELECT value FROM settings WHERE key='offset'")?.value || 0)+hours*3600000;
          run("INSERT INTO settings VALUES ('offset',?) ON CONFLICT(key) DO UPDATE SET value=excluded.value",String(offset));
          validateDueWork(clock());
          result={now:iso(clock()),advanceHours:hours};break;
        }
        default:error('Ação desconhecida.',404);
      }
      // Audit never contains password hashes or session credentials.
      const {requestId:ignored,...audited}=payload;
      audit(userId,action,audited,at);
      if(requestId!==undefined) run('INSERT INTO requests VALUES (?,?,?,?,?)',userId,requestId,action,serialized,JSON.stringify(safeRecord(result)));
      return safeRecord(result);
    });
    if(action==='admin_tick') processDue();
    return operationResult;
  }

  // Provider methods are internal backend capabilities, never execute() actions.
  const providerRow = (table,id) => one(`SELECT * FROM ${table} WHERE id=?`,String(id)) || error('Operação Pix não encontrada.',404);
  const callbackHash = token => createHash('sha256').update(token).digest('hex');
  function verifyProviderWebhook(table,id,token) {
    if(typeof token!=='string' || token.length<32 || token.length>1000) return false;
    const row=one(`SELECT callbackTokenHash FROM ${table} WHERE id=?`,String(id));
    if(!row?.callbackTokenHash) return false;
    return timingSafeEqual(Buffer.from(row.callbackTokenHash,'hex'),Buffer.from(callbackHash(token),'hex'));
  }
  function claimProviderSubmission(table,id,{callbackToken}={}) {
    text(callbackToken,32,1000);
    return transaction(() => {
      const row=providerRow(table,id);
      if(row.providerState!=='new') return {claimed:false,[table==='charges'?'charge':'withdrawal']:safeRecord(row)};
      if(row.status!=='pending') error('Operação Pix já encerrada.',409);
      if(table==='charges' && row.expiresAt<=iso(clock())) error('Cobrança expirada.');
      run(`UPDATE ${table} SET providerState='submitting',callbackTokenHash=?,providerUpdatedAt=? WHERE id=?`,callbackHash(callbackToken),iso(clock()),row.id);
      audit(null,'provider_submission_claimed',{kind:table,id:row.id});
      return {claimed:true,[table==='charges'?'charge':'withdrawal']:safeRecord(providerRow(table,row.id))};
    });
  }
  function attachProviderTransaction(table,row,transactionId) {
    transactionId=text(transactionId,1,200);
    if(row.providerState==='new') error('Operação Pix ainda não foi reivindicada para envio.',409);
    if(row.providerTransactionId && row.providerTransactionId!==transactionId) error('Transação Pix não corresponde à operação.',409);
    const other=one(`SELECT id FROM ${table} WHERE providerTransactionId=? AND id<>?`,transactionId,row.id);
    if(other) error('Transação Pix já vinculada a outra operação.',409);
    run(`UPDATE ${table} SET providerTransactionId=? WHERE id=?`,transactionId,row.id);
    return transactionId;
  }
  function recordProvider(table,id,data={}) {
    return transaction(() => {
      const row=providerRow(table,id), transactionId=attachProviderTransaction(table,row,data.transactionId);
      const qr=data.qrCode===undefined?row.qrCode:text(data.qrCode,1,100000);
      let paymentUrl=row.paymentUrl;
      if(data.paymentUrl!==undefined) {
        paymentUrl=text(data.paymentUrl,1,4000);
        let parsed;try{parsed=new URL(paymentUrl);}catch{error('URL de pagamento inválida.');}
        if(parsed.protocol!=='https:' || parsed.username || parsed.password) error('URL de pagamento deve usar HTTPS.');
      }
      const status=data.status===undefined?row.providerStatus:text(data.status,1,50);
      const terminal=['completed','failed'].includes(row.providerState);
      run(`UPDATE ${table} SET providerState=?,providerStatus=?,providerUpdatedAt=?,providerErrorCode=NULL,qrCode=?,paymentUrl=? WHERE id=?`,terminal?row.providerState:'submitted',terminal?(row.providerStatus || status):status,iso(clock()),qr,paymentUrl,row.id);
      audit(null,'provider_transaction_recorded',{kind:table,id:row.id,transactionId});
      return safeRecord(providerRow(table,row.id));
    });
  }
  function markProviderSubmission(table,id,{state,errorCode,retryAfter}={}) {
    if(!['unknown','failed'].includes(state)) error('Estado de envio Pix inválido.');
    if(errorCode!==undefined && (typeof errorCode!=='string' || !/^[a-zA-Z0-9_.:-]{1,100}$/.test(errorCode))) error('Código de erro Pix inválido.');
    return transaction(() => {
      const row=providerRow(table,id);
      if(['completed','failed'].includes(row.providerState)) return safeRecord(row);
      if(!['submitting','submitted','unknown'].includes(row.providerState)) error('Operação Pix não foi enviada.',409);
      // Unknown is intentionally not retryable: a timeout can hide a successful POST.
      run(`UPDATE ${table} SET providerState=?,providerErrorCode=?,retryAfter=?,providerUpdatedAt=? WHERE id=?`,state,errorCode || null,retryAfter?iso(retryAfter):null,iso(clock()),row.id);
      audit(null,'provider_submission_'+state,{kind:table,id:row.id,errorCode:errorCode || null});
      return safeRecord(providerRow(table,row.id));
    });
  }
  function applyProviderResult(table,input={}) {
    const kind=table==='charges'?'payment':'payout', idField=table==='charges'?'chargeId':'withdrawalId';
    const transactionId=text(input.transactionId,1,200), amount=integer(input.amountCents,0,100000000000);
    if(!['COMPLETED','FAILED'].includes(input.status)) error('Status de liquidação Pix inválido.');
    const eventKey=kind+':'+(input.eventId?text(input.eventId,1,200):transactionId+':'+input.status);
    processDue();
    return transaction(() => {
      const row=input[idField]?providerRow(table,input[idField]):one(`SELECT * FROM ${table} WHERE providerTransactionId=?`,transactionId);
      if(!row) error('Transação Pix desconhecida.',404);
      const expected=table==='charges'?row.amountCents:row.netCents;
      if(amount!==expected) error('Valor Pix divergente; conciliação necessária.',409);
      attachProviderTransaction(table,row,transactionId);
      const prior=one('SELECT * FROM provider_events WHERE eventKey=?',eventKey);
      if(prior && (prior.transactionId!==transactionId || prior.amountCents!==amount || prior.status!==input.status)) error('Evento Pix conflitante.',409);
      if(prior) return {applied:false,[table==='charges'?'charge':'withdrawal']:safeRecord(providerRow(table,row.id))};
      let applied=false;
      const at=clock(), successful=table==='charges'?row.status==='confirmed':row.status==='paid';
      const repeatedFailure=input.status==='FAILED' && (table==='charges'?row.status==='failed':row.status==='rejected');
      if(!successful && !repeatedFailure) {
        if(row.status!=='pending') error('Resultado Pix conflitante exige conciliação manual.',409);
        if(row.providerState==='failed' && input.status==='COMPLETED') error('Envio anteriormente rejeitado exige conciliação manual.',409);
        if(table==='charges') {
          if(input.status==='COMPLETED') {
            if(row.purpose==='deposit') entry(row.userId,'deposit','purchase',row.amountCents,'provider:'+transactionId,'Depósito Pix confirmado',at);
            else {
              entry(row.userId,'purchase_pix','external_pix',-row.amountCents,'provider:'+transactionId,'Compra direta com Pix confirmado',at,'package_revenue');
              activate(row.userId,JSON.parse(row.productSnapshot),'pix',at,'provider:'+transactionId);
            }
            run("UPDATE charges SET status='confirmed',confirmedAt=?,providerState='completed',providerStatus='COMPLETED',providerUpdatedAt=? WHERE id=?",iso(at),iso(at),row.id);
          } else run("UPDATE charges SET status='failed',providerState='failed',providerStatus='FAILED',providerUpdatedAt=? WHERE id=?",iso(at),row.id);
        } else {
          // Only a definitive failure releases the full gross reservation.
          debit(row.userId,'reserved',row.grossCents,'provider_payout:'+transactionId,'withdraw_'+(input.status==='COMPLETED'?'paid':'rejected'),'Resultado de pagamento Pix',at);
          if(input.status==='FAILED') entry(row.userId,'withdraw_rejected',row.wallet,row.grossCents,'provider_refund:'+transactionId,'Devolução de saque não pago',at,'reserved');
          run('UPDATE withdrawals SET status=?,providerState=?,providerStatus=?,providerUpdatedAt=?,updatedAt=? WHERE id=?',input.status==='COMPLETED'?'paid':'rejected',input.status==='COMPLETED'?'completed':'failed',input.status,iso(at),iso(at),row.id);
        }
        applied=true;
      }
      run('INSERT INTO provider_events VALUES (?,?,?,?,?,?)',eventKey,kind,transactionId,amount,input.status,iso(at));
      audit(null,'provider_'+kind+'_result',{id:row.id,transactionId,amountCents:amount,status:input.status,applied});
      return {applied,[table==='charges'?'charge':'withdrawal']:safeRecord(providerRow(table,row.id))};
    });
  }
  const claimChargeSubmission=(id,data)=>claimProviderSubmission('charges',id,data);
  const recordChargeProvider=(id,data)=>recordProvider('charges',id,data);
  const markChargeSubmission=(id,data)=>markProviderSubmission('charges',id,data);
  const verifyChargeWebhook=(id,token)=>verifyProviderWebhook('charges',id,token);
  const findChargeByProviderTransaction=transactionId=>safeRecord(one('SELECT * FROM charges WHERE providerTransactionId=?',String(transactionId)));
  const applyPixPayment=input=>applyProviderResult('charges',input);
  const claimWithdrawalSubmission=(id,data)=>claimProviderSubmission('withdrawals',id,data);
  const recordWithdrawalProvider=(id,data)=>recordProvider('withdrawals',id,data);
  const markWithdrawalSubmission=(id,data)=>markProviderSubmission('withdrawals',id,data);
  const verifyWithdrawalWebhook=(id,token)=>verifyProviderWebhook('withdrawals',id,token);
  const applyPixPayout=input=>applyProviderResult('withdrawals',input);

  function state(userId) {
    const user=requireUser(userId), at=clock();
    const chargeView = c => ({...safeRecord(c),status:c.status==='pending'&&c.expiresAt<=iso(at)?'expired':c.status});
    const packageView = p => {const pending=Number(one('SELECT COALESCE(SUM(amountCents),0) AS n FROM accruals WHERE packageId=? AND released=0',p.id).n);return {...p,voucher:isVoucherPackage(p),releasePending:pending>0,pendingReleaseCents:pending};};
    const members=all(`WITH RECURSIVE tree(id,depth) AS (SELECT id,1 FROM users WHERE parentId=? UNION ALL SELECT u.id,t.depth+1 FROM users u JOIN tree t ON u.parentId=t.id) SELECT u.id,u.name,u.phone,u.parentId,t.depth,EXISTS(SELECT 1 FROM packages p WHERE p.userId=u.id AND p.status='active') AS active FROM tree t JOIN users u ON u.id=t.id ORDER BY t.depth,u.createdAt`,userId).map(m=>({...m,active:Boolean(m.active)}));
    const dateKey = d => new Intl.DateTimeFormat('en-CA',{timeZone:'America/Sao_Paulo',year:'numeric',month:'2-digit',day:'2-digit'}).format(new Date(d));
    const today=dateKey(at), yesterday=dateKey(Number(at)-DAY), memberIds=new Set(members.map(m=>m.id));
    let todayCents=0,yesterdayCents=0;
    for(const p of all('SELECT userId,paidCents,activatedAt FROM packages')) if(memberIds.has(p.userId)) {const day=dateKey(p.activatedAt);if(day===today)todayCents+=p.paidCents;if(day===yesterday)yesterdayCents+=p.paidCents;}
    const result={user:safeUser(user),sandbox,now:iso(at),communityLinks:communityLinks(),wallets:Object.fromEntries(['purchase','dividends','blocked','team','reserved'].map(w=>[w,balance(userId,w)])),products:all('SELECT * FROM products ORDER BY priceCents').map(p=>({...p,available:Boolean(p.available),comingSoon:isComingSoon(p.id)})),packages:all('SELECT * FROM packages WHERE userId=? ORDER BY activatedAt DESC,id',userId).map(packageView),ledger:all('SELECT * FROM ledger WHERE userId=? ORDER BY createdAt DESC,rowid DESC LIMIT 1000',userId),withdrawals:all('SELECT * FROM withdrawals WHERE userId=? ORDER BY createdAt DESC',userId).map(safeRecord),charges:all('SELECT * FROM charges WHERE userId=? ORDER BY createdAt DESC',userId).map(chargeView),tickets:all('SELECT * FROM tickets WHERE userId=? ORDER BY createdAt DESC',userId),network:{total:members.length,active:members.filter(m=>m.active).length,todayCents,yesterdayCents,members},commissions:all('SELECT * FROM commissions WHERE receiverId=? ORDER BY createdAt DESC LIMIT 1000',userId),provisionalRules:true};
    if(user.role==='admin') {
      const users=all('SELECT * FROM users ORDER BY createdAt').map(u=>({...safeUser(u),wallets:Object.fromEntries(['purchase','dividends','blocked','team','reserved'].map(w=>[w,balance(u.id,w)]))}));
      const packages=all('SELECT * FROM packages ORDER BY activatedAt DESC').map(packageView);
      const adminWithdrawals=all('SELECT w.*,u.name AS userName FROM withdrawals w JOIN users u ON u.id=w.userId ORDER BY w.createdAt DESC').map(safeRecord);
      const adminCharges=all('SELECT * FROM charges ORDER BY createdAt DESC').map(chargeView);
      const todayPackages=packages.filter(p=>dateKey(p.activatedAt)===today);
      const todayWithdrawals=adminWithdrawals.filter(w=>dateKey(w.createdAt)===today);
      const pendingCharges=adminCharges.filter(c=>c.status==='pending');
      result.admin={users,withdrawals:adminWithdrawals,tickets:all('SELECT t.*,u.name AS userName FROM tickets t JOIN users u ON u.id=t.userId ORDER BY t.createdAt DESC'),codes:all('SELECT c.*,(SELECT COUNT(*) FROM redemptions r WHERE r.codeId=c.id) AS uses FROM codes c ORDER BY createdAt DESC').map(c=>({...c,enabled:Boolean(c.enabled)})),audit:all('SELECT * FROM audit ORDER BY createdAt DESC,rowid DESC LIMIT 1000').map(a=>({...a,payload:JSON.parse(a.payload)})),metrics:{users:users.length,activeUsers:users.filter(u=>packages.some(p=>p.userId===u.id && p.status==='active')).length,packages:packages.length,purchasesCents:packages.reduce((s,p)=>s+p.paidCents,0),todayPurchasesCents:todayPackages.reduce((s,p)=>s+p.paidCents,0),todayPurchases:todayPackages.length,todayWithdrawalsCents:todayWithdrawals.reduce((s,w)=>s+w.grossCents,0),todayWithdrawals:todayWithdrawals.length,pendingCharges:pendingCharges.length,pendingChargesCents:pendingCharges.reduce((s,c)=>s+c.amountCents,0),pendingWithdrawals:one("SELECT COUNT(*) AS n FROM withdrawals WHERE status='pending'").n,paymentSources:all('SELECT paymentSource,SUM(paidCents) AS amountCents,COUNT(*) AS count FROM packages GROUP BY paymentSource')},packages,charges:adminCharges,commissions:all('SELECT * FROM commissions ORDER BY createdAt DESC LIMIT 1000'),capAllocations:all('SELECT * FROM cap_allocations ORDER BY createdAt DESC LIMIT 1000'),redemptions:all('SELECT * FROM redemptions ORDER BY createdAt DESC'),ledger:all('SELECT * FROM ledger ORDER BY createdAt DESC,rowid DESC LIMIT 1000')};
    }
    return result;
  }
  return {register,bootstrapAdmin,hasAdmin:()=>Boolean(one("SELECT id FROM users WHERE role='admin' LIMIT 1")),findUserByEmail:email=>one('SELECT * FROM users WHERE email=?',String(email).trim().toLowerCase()),getUser,setPasswordHash,registerCpf,state,execute,processDue,claimChargeSubmission,recordChargeProvider,markChargeSubmission,verifyChargeWebhook,findChargeByProviderTransaction,applyPixPayment,claimWithdrawalSubmission,recordWithdrawalProvider,markWithdrawalSubmission,verifyWithdrawalWebhook,applyPixPayout,close:()=>db.close()};
}
