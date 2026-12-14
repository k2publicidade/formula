import http from 'node:http';
import { readFileSync, writeFileSync, mkdirSync, existsSync } from 'node:fs';
import { dirname, resolve, extname } from 'node:path';
import { fileURLToPath } from 'node:url';
import { createEngine } from './lib/engine.js';
import { createAuth, hashPassword, verifyPassword } from './lib/auth.js';
import { randomBytes } from 'node:crypto';
import { createTwoPPClient, publicHttpsUrl, parseCents, parseProviderEvent, payoutAmountCents, verifyWebhookSignature } from './lib/pix-provider.js';

const here = dirname(fileURLToPath(import.meta.url));
const fail = (message, status = 400) => Object.assign(new Error(message), { status });
const safe = u => {
  if (!u) return null;
  const { passwordHash, password_hash, ...rest } = u;
  return rest;
};

export function createApp({ dataDir, now, sandbox = true, pixClient = null, publicBaseUrl = null, resetLogger = console.log, backend='sqlite', engine:providedEngine, auth:providedAuth, jobs=true, webhookSecret = null, allowAutomaticPayouts = false, payoutFee = {bps:0,fixedCents:0} } = {}) {
  if (!sandbox && (!pixClient || !publicBaseUrl)) throw new Error('Integracao Pix real nao configurada. Somente homologacao local disponivel.');
  if(backend==='supabase'&&(!providedEngine||!providedAuth))throw new Error('Supabase requer adapter e Auth.');
  const publicBase = publicBaseUrl ? (backend==='supabase' && /^http:\/\/(localhost|127\.0\.0\.1)(:\d+)?\/$/.test(publicBaseUrl)?new URL(publicBaseUrl):publicHttpsUrl(publicBaseUrl)) : null;
  if (publicBase && (publicBase.pathname !== '/' || publicBase.search || publicBase.hash)) throw new Error('PUBLIC_BASE_URL deve conter somente a origem HTTPS.');
  const pixConfigured = Boolean(pixClient && publicBase);
  // Saque real continua exigindo ambiente marcado como producao (sandbox=false).
  const payoutsEnabled = !sandbox && pixConfigured && allowAutomaticPayouts;
  if(backend==='sqlite'){
  dataDir ??= resolve(here, sandbox ? 'data' : 'data-live');
  mkdirSync(dataDir, { recursive: true });
  const modePath = resolve(dataDir, 'mode.json');
  const mode = sandbox ? 'sandbox' : 'live';
  if (existsSync(modePath)) {
    if (JSON.parse(readFileSync(modePath, 'utf8')).mode !== mode) throw new Error('Banco de simulacao e banco real devem permanecer separados.');
  } else {
  if (!sandbox && existsSync(resolve(dataDir, 'domain.sqlite'))) throw new Error('Banco existente sem modo verificado. Nao reutilize dados de simulacao em operacao real.');
    writeFileSync(modePath, JSON.stringify({ mode }), { flag: 'wx', mode: 0o600 });
  }
  }
  const engine = providedEngine || createEngine({ filename: resolve(dataDir, 'domain.sqlite'), sandbox, ...(now ? { now } : {}) });
  const auth = providedAuth || createAuth(resolve(dataDir, 'auth.sqlite'));
  const rates = new Map();
  // Na Vercel req.socket pode vir nulo; o IP do cliente fica nos cabecalhos.
  const clientIp = req => req.socket?.remoteAddress || String(req.headers['x-real-ip'] || String(req.headers['x-forwarded-for'] || '').split(',')[0] || '').trim() || 'unknown';
  const attempts = (req, scope, limit = 40) => {
    const key = `${clientIp(req)}:${scope}`;
    const time = Date.now();
    let entry = rates.get(key);
    if (!entry || time - entry.at > 60_000) rates.set(key, entry = { at: time, count: 0 });
    if (++entry.count > limit) throw fail('Muitas tentativas. Aguarde um minuto.', 429);
  };
  const hasAdmin = () => engine.hasAdmin();
  const sessionToken = req => (req.headers.cookie || '').split(';').map(s => s.trim()).find(s => s.startsWith('f1w_session='))?.slice(12);
  const cookie = token => `f1w_session=${token}; HttpOnly; SameSite=Strict; Path=/; Max-Age=${token ? 43200 : 0}${!sandbox || publicBase?.protocol==='https:' ? '; Secure' : ''}`;
  const pixProvider = pixClient?.provider || null;
  const stateFor = async id => ({ ...await engine.state(id), backend, pixConfigured, payoutsEnabled, pixProvider });
  const send = (res, status, data, headers = {}) => {
    res.writeHead(status, { 'Content-Type': 'application/json; charset=utf-8', 'Cache-Control': 'no-store', ...headers });
    res.end(JSON.stringify(data));
  };
  const rawBody = async req => {
    const chunks = [];
    let size = 0;
    for await (const chunk of req) {
      size += chunk.length;
      if (size > 32768) throw fail('Requisicao muito grande.', 413);
      chunks.push(chunk);
    }
    return Buffer.concat(chunks);
  };
  const body = async req => {
    if (!req.headers['content-type']?.startsWith('application/json')) throw fail('Envie JSON.', 415);
    const data = (await rawBody(req)).toString('utf8');
    try {
      const value = JSON.parse(data || '{}');
      if (!value || typeof value !== 'object' || Array.isArray(value)) throw Error();
      return value;
    } catch { throw fail('JSON invalido.'); }
  };
  const makeReset = async (user, host) => {
    if(backend==='supabase')return auth.recover(user.email);
    const token = auth.resetToken(user.id);
    resetLogger(`Recuperacao de acesso: ${publicBase?.origin || `http://${host}`}/?reset=${token}`);
  };
  const dispatchCharge = async (charge, user, cpf) => {
    const callbackToken = randomBytes(32).toString('hex');
    const claim = await engine.claimChargeSubmission(charge.id, { callbackToken });
    if (!claim.claimed) return claim.charge;
    const webhookUrl = `${publicBase.origin}/api/webhooks/pix/payment/${encodeURIComponent(charge.id)}/${callbackToken}`;
    try {
      const result = await pixClient.createCharge({ amountCents: charge.amountCents, customerName: user.name, customerEmail: user.email, customerDocument: cpf, webhookUrl });
      return engine.recordChargeProvider(charge.id, result);
    } catch (error) {
      // An ambiguous result is never retried. Persist before returning any UI error.
      return engine.markChargeSubmission(charge.id, { state: ['definitive','rate_limited'].includes(error.kind) ? 'failed' : 'unknown', errorCode: error.code || 'UNKNOWN', retryAfter: error.retryAfter ? new Date(Date.now() + error.retryAfter * 1000).toISOString() : null });
    }
  };
  const dispatchPayout = async (withdrawal, user) => {
    const callbackToken = randomBytes(32).toString('hex');
    const claim = await engine.claimWithdrawalSubmission(withdrawal.id, { callbackToken });
    if (!claim.claimed) return claim.withdrawal;
    const webhookUrl = `${publicBase.origin}/api/webhooks/pix/withdraw/${encodeURIComponent(withdrawal.id)}/${callbackToken}`;
    const document = withdrawal.cpf || String(user.cpf || '').replace(/\D/g, '');
    try {
      // A 2PP desconta a tarifa do valor enviado e exige o envio ampliado. A
      // BSPay cobra a tarifa a parte (saldo da conta), entao o envio e o liquido.
      const sentCents = pixClient.feeModel === 'added' ? withdrawal.netCents : payoutAmountCents(withdrawal.netCents, payoutFee);
      const result = await pixClient.createPayout({ amountCents: sentCents, pixKey: document, customerDocument: document, webhookUrl });
      return engine.recordWithdrawalProvider(withdrawal.id, result);
    } catch (error) {
      return engine.markWithdrawalSubmission(withdrawal.id, { state: ['definitive','rate_limited'].includes(error.kind) ? 'failed' : 'unknown', errorCode: error.code || 'UNKNOWN', retryAfter: error.retryAfter ? new Date(Date.now() + error.retryAfter * 1000).toISOString() : null });
    }
  };
  const handle = async (req, res) => {
    res.setHeader('X-Content-Type-Options', 'nosniff');
    res.setHeader('X-Frame-Options', 'DENY');
    res.setHeader('Referrer-Policy', 'no-referrer');
    res.setHeader('Content-Security-Policy', "default-src 'self'; script-src 'self'; style-src 'self' 'unsafe-inline'; img-src 'self' data:; connect-src 'self'; object-src 'none'; base-uri 'none'; frame-ancestors 'none'; form-action 'self'");
    try {
      const host = req.headers.host || '';
      const localHost = /^(localhost|127\.0\.0\.1|\[::1\])(:\d+)?$/.test(host);
      if (!localHost && host !== publicBase?.host && !/^[a-z0-9-]+(\.[a-z0-9-]+)*\.vercel\.app(:\d+)?$/i.test(host)) throw fail('Host nao permitido.', 403);
      const origin = `${localHost ? 'http' : 'https'}://${host}`;
      const url = new URL(req.url, origin);
      const path = url.pathname;
      if (req.method !== 'GET' && req.method !== 'HEAD') {
        const requestOrigin = req.headers.origin;
        if (requestOrigin && requestOrigin !== origin && requestOrigin !== publicBase?.origin) throw fail('Origem nao permitida.', 403);
        if (req.headers['sec-fetch-site'] === 'cross-site') throw fail('Origem nao permitida.', 403);
      }
      if (path === '/api/health') {if(backend==='supabase')await engine.health();return send(res, 200, { ok: true, backend, sandbox, pixConfigured, payoutsEnabled, pixProvider });}
      if (path === '/api/cron' && (req.method === 'POST' || req.method === 'GET')) {
        const secret = process.env.CRON_SECRET || '';
        if (!secret || req.headers.authorization !== `Bearer ${secret}`) throw fail('Nao autorizado.', 401);
        await engine.processDue();
        await auth.prune();
        return send(res, 200, { ok: true });
      }
      const webhook = path.match(/^\/api\/webhooks\/pix\/(payment|withdraw)\/([a-zA-Z0-9-]{1,100})\/([a-f0-9]{64})$/);
      if (webhook && req.method === 'POST') {
        if (!pixConfigured) throw fail('Webhook nao habilitado.', 404);
        const [, kind, localId, callbackToken] = webhook;
        const raw = await rawBody(req);
        // Cada provedor valida a origem do seu jeito: HMAC do 2PP ou IP fixo da BSPay.
        const verified = typeof pixClient.verifyWebhook === 'function'
          ? pixClient.verifyWebhook({ headers: req.headers, rawBody: raw, remoteAddress: req.socket?.remoteAddress || '' })
          : (Boolean(webhookSecret) && verifyWebhookSignature({ headers: req.headers, rawBody: raw, secret: webhookSecret }));
        if (!verified) throw fail('Assinatura Pix invalida.', 401);
        const valid = kind === 'payment' ? await engine.verifyChargeWebhook(localId, callbackToken) : await engine.verifyWithdrawalWebhook(localId, callbackToken);
        if (!valid) throw fail('Webhook nao autorizado.', 403);
        let payload;
        try { payload = JSON.parse(raw.toString('utf8')); } catch { throw fail('Notificacao invalida.', 400); }
        if (!sandbox && String(req.headers['x-sandbox'] || '') === '1') {
          console.error('[pix] webhook de sandbox recusado em modo real: ' + String(kind) + ' ' + String(localId).slice(0, 12));
          return send(res, 202, { accepted: true, applied: false, sandbox: true });
        }
        let event;
        if (typeof pixClient.parseWebhookEvent === 'function') {
          try { event = pixClient.parseWebhookEvent(payload, { headers: req.headers }); }
          catch (error) { console.error('[pix] notificacao invalida: ' + String(error.code || error.message || 'INVALID_EVENT').slice(0, 60)); return send(res, 200, { accepted: true, applied: false, ignored: true }); }
        } else {
          event = parseProviderEvent(payload);
        }
        if (!event) return send(res, 202, { accepted: true, applied: false });
        if (!event.kind) {
          // Estornos, chargeback e conversoes: registra para conciliacao manual sem
          // manter a fila de retentativas do provedor ativa.
          console.error('[pix] evento sem tratamento automatico: ' + String(event.event || 'desconhecido').slice(0, 40) + ' ' + String(localId).slice(0, 12));
          return send(res, 202, { accepted: true, applied: false, review: true });
        }
        if (event.kind !== (kind === 'withdraw' ? 'withdraw' : 'payment')) throw fail('Notificacao incompativel.', 400);
        const eventId = String(req.headers['x-event-id'] || req.headers['x-webhook-id'] || '').slice(0, 200) || undefined;
        try {
          const result = kind === 'payment'
            ? await engine.applyPixPayment({ chargeId: localId, transactionId: event.transactionId, amountCents: event.amountCents, status: event.status, eventId })
            : await engine.applyPixPayout({ withdrawalId: localId, transactionId: event.transactionId, amountCents: event.netCents ?? event.amountCents, grossCents: event.grossCents ?? event.amountCents, status: event.status, eventId });
          return send(res, 200, { accepted: true, applied: Boolean(result.applied) });
        } catch (error) {
          if (error.status === 409 && typeof pixClient.parseWebhookEvent === 'function') {
            // BSPay reenvia por ate 30 h o que nao receber 200. Um evento
            // divergente exige conciliacao manual e nao mudara de resultado.
            console.error('[pix] evento conflitante: ' + String(event.event || kind).slice(0, 40) + ' ' + String(localId).slice(0, 12));
            return send(res, 200, { accepted: true, applied: false, review: true });
          }
          throw error;
        }
      }
      if (path.startsWith('/api/')) {
        const token = sessionToken(req);
        const publicAuth=backend==='supabase'&&['/api/login','/api/register','/api/recover','/api/reset','/api/confirm'].includes(path);
        const userId = publicAuth?null:await auth.lookup(token);
        const user = userId ? safe(await engine.getUser(userId)) : null;
        if (path === '/api/session' && req.method === 'GET') return send(res, 200, { user, backend, sandbox, pixConfigured, payoutsEnabled, pixProvider, needsSetup: backend==='sqlite' && !await hasAdmin() });
        if (req.method === 'POST') {
          attempts(req, path, path === '/api/login' ? 15 : 60);
          const payload = await body(req);
          if(backend==='supabase'){
            if(path==='/api/setup')throw fail('Administrador exige provisionamento explicito pelo operador SQL.',403);
            if(['/api/register','/api/login','/api/confirm'].includes(path)){
              const result=path==='/api/register'?await auth.signup(payload):path==='/api/confirm'?await auth.confirm(payload.token):await auth.login(payload.identifier ?? payload.email,payload.password);
              return send(res,path==='/api/register'?201:200,{user:result.user,requiresEmailConfirmation:Boolean(result.requiresEmailConfirmation)},result.token?{'Set-Cookie':cookie(result.token)}:{});
            }
            if(path==='/api/recover'){attempts(req,'recovery',5);await auth.recover(payload.email);return send(res,200,{ok:true});}
            if(path==='/api/reset'){await auth.reset(payload.token,payload.password);return send(res,200,{ok:true},{'Set-Cookie':cookie('')});}
          }
          if (path === '/api/setup' || path === '/api/register') {
            const passwordHash = hashPassword(payload.password);
            let created;
            if (path === '/api/setup') {
              if (!sandbox) throw fail('Administrador real deve ser provisionado localmente antes de publicar.', 403);
              if (await hasAdmin()) throw fail('Administracao ja configurada.', 409);
              created = engine.bootstrapAdmin({ ...payload, passwordHash });
            } else {
              if (!await hasAdmin()) throw fail('Configure primeiro a administracao local.', 409);
              created = engine.register({ ...payload, passwordHash });
            }
            return send(res, 201, { user: safe(created) }, { 'Set-Cookie': cookie(auth.issue(created.id)) });
          }
          if (path === '/api/login') {
            const found = engine.findUserByEmail(String(payload.identifier || payload.email || '').trim().toLowerCase());
            if (!verifyPassword(payload.password, found?.passwordHash)) throw fail('E-mail ou senha invalidos.', 401);
            return send(res, 200, { user: safe(engine.getUser(found.id)) }, { 'Set-Cookie': cookie(auth.issue(found.id)) });
          }
          if (path === '/api/logout') {
            await auth.revoke(token);
            return send(res, 200, { ok: true }, { 'Set-Cookie': cookie('') });
          }
          if (path === '/api/recover') {
            attempts(req, 'recovery', 5);
            const found = engine.findUserByEmail(String(payload.email || '').trim().toLowerCase());
            if (found) await makeReset(found, host);
            return send(res, 200, { ok: true });
          }
          if (path === '/api/reset') {
            const encoded = hashPassword(payload.password);
            auth.consumeReset(payload.token, id => engine.setPasswordHash(id, encoded));
            return send(res, 200, { ok: true });
          }
          if (!user) throw fail('Entre na sua conta.', 401);
          if (path === '/api/action') {
            const { action, ...params } = payload;
            if (typeof action !== 'string') throw fail('Acao invalida.');
            const createsPix = pixConfigured && (action === 'deposit' || action === 'purchase' && params.wallet === 'pix');
            const paysOut = !sandbox && payoutsEnabled && action === 'withdraw';
            if (action === 'sandbox_confirm' && pixConfigured) throw fail('Confirmacao manual indisponivel com provedor conectado.', 403);
            const cpf = String(params.cpf || user.cpf || '').replace(/\D/g, '');
            if (createsPix && !/^\d{11}$/.test(cpf)) throw fail('Informe o CPF para emitir a cobranca Pix.', 400);
            if (createsPix && (typeof params.requestId !== 'string' || !params.requestId)) throw fail('Identificador de operacao obrigatorio.', 400);
            if (createsPix && !user.cpf && typeof engine.registerCpf === 'function') await engine.registerCpf(user.id, cpf);
            let result = await engine.execute(user.id, action, params);
            if (createsPix) result = await dispatchCharge(result, user, cpf);
            if (paysOut) result = await dispatchPayout(result, user);
            return send(res, 200, { result, state: await stateFor(user.id) });
          }
          if (path === '/api/admin/recover') {
            if (user.role !== 'admin') throw fail('Acesso restrito.', 403);
            const target = await engine.getUser(payload.targetUserId);
            if (!target) throw fail('Usuario nao encontrado.', 404);
            await engine.execute(user.id, 'admin_audit_view', { targetUserId: target.id, reason: 'recovery' });
            await makeReset(target, host);
            return send(res, 200, { ok: true });
          }
        }
        if (!user) throw fail('Entre na sua conta.', 401);
        if (path === '/api/state' && req.method === 'GET') return send(res, 200, await stateFor(user.id));
        if (path === '/api/admin/user' && req.method === 'GET') {
          if (user.role !== 'admin') throw fail('Acesso restrito.', 403);
          const target = url.searchParams.get('id');
          if (!await engine.getUser(target)) throw fail('Usuario nao encontrado.', 404);
          await engine.execute(user.id, 'admin_audit_view', { targetUserId: target });
          const state = await stateFor(target);
          delete state.admin;
          return send(res, 200, state);
        }
        throw fail('Rota nao encontrada.', 404);
      }
      if (req.method !== 'GET' && req.method !== 'HEAD') throw fail('Metodo nao permitido.', 405);
      const files = {
        '/': 'public/index.html', '/index.html': 'public/index.html', '/app.js': 'public/app.js',
        '/qr.js': 'public/qr.js',
        '/styles.css': 'public/styles.css', '/style.css': 'public/style.css', '/favicon.svg': 'public/favicon.svg',
        '/paddock.css': 'public/paddock.css', '/paddock-3d.js': 'public/paddock-3d.js', '/grid-night.webp': 'public/grid-night.webp',
        '/three.module.js': 'node_modules/three/build/three.module.js', '/three.core.js': 'node_modules/three/build/three.core.js'
      };
      const name = Object.hasOwn(files, path) ? resolve(here, files[path]) : null;
      if (!name || !existsSync(name)) throw fail('Pagina nao encontrada.', 404);
      const types = { '.html': 'text/html; charset=utf-8', '.js': 'text/javascript; charset=utf-8',
        '.css': 'text/css; charset=utf-8', '.svg': 'image/svg+xml', '.webp': 'image/webp' };
      res.writeHead(200, { 'Content-Type': types[extname(name)], 'Cache-Control': 'no-cache' });
      res.end(req.method === 'HEAD' ? undefined : readFileSync(name));
    } catch (error) {
      if (!error.status) console.error('[api] '+String(req.url||'').slice(0,80)+' '+(error.code||'')+' '+String(error.message||'').slice(0,180));
      const status = error.status && error.status >= 400 && error.status < 600 ? error.status : 400;
      send(res, backend==='supabase'&&!error.status?503:status, { error: backend==='supabase'&&!error.status?'Falha na persistencia. Confira o estado antes de repetir.':error.message || 'Falha na operacao.' });
    }
  };
  const server = http.createServer((req, res) => { void handle(req, res); });
  server.requestTimeout = 15_000;
  let running=false;
  const timer = setInterval(async () => {
    if(running||!jobs)return;running=true;
    try { await engine.processDue(); await auth.prune(); } catch (error) { console.error('Processamento pendente:',backend==='supabase'?(error.code||'JOB_FAILED'):error.message); } finally {running=false;}
    if (rates.size > 1000) rates.clear();
  }, 15_000);
  timer.unref();
  let closePromise;
  const close=()=>closePromise ||= (async()=>{clearInterval(timer);while(running)await new Promise(r=>setTimeout(r,10));await auth.close();await engine.close();})();
  server.on('close', () => { void close(); });
  return { server, engine, auth, close, handle };
}

if (process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  const port = Number(process.env.PORT || 3100);
  const live = process.env.LIVE_PIX_ENABLED === 'true';
  const { createRuntimeApp } = await import('./lib/runtime.js');
  const host = process.env.HOST || '127.0.0.1';
  const hosted = process.env.NODE_ENV === 'production' || !['127.0.0.1', '::1', 'localhost'].includes(host);
  const app = await createRuntimeApp(process.env, createApp, { jobs: true, hosted });
  const {server}=app;
  server.listen(port, host, () => console.log(`Formula 1 World - ${live ? 'PIX REAL 2PP / SAQUES HABILITADOS' : 'HOMOLOGACAO LOCAL'}: porta ${port}`));
  const stop = () => server.close(async () => {await app.close();process.exit(0);});
  process.on('SIGINT', stop);
  process.on('SIGTERM', stop);
}
