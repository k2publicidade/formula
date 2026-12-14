import { readFileSync } from 'node:fs';
import { createTwoPPClient, createBSPayClient } from './pix-provider.js';

// Segredos podem vir de arquivo protegido (servidor local) ou da variavel
// direta (Vercel/Edge). O valor nunca e registrado em log.
const secret = (env, name) => {
  const file = env[name + '_FILE'];
  if (file) return readFileSync(file, 'utf8').trim();
  return String(env[name] || '').trim();
};

export function payoutFromEnv(env = process.env) {
  const bps = Number.parseInt(String(env.F1W_PAYOUT_FEE_BPS ?? '0'), 10);
  const fixedCents = Number.parseInt(String(env.F1W_PAYOUT_FEE_FIXED_CENTS ?? '0'), 10);
  return {
    bps: Number.isInteger(bps) && bps >= 0 && bps < 10000 ? bps : 0,
    fixedCents: Number.isInteger(fixedCents) && fixedCents >= 0 ? fixedCents : 0,
  };
}

export function pixFromEnv(env = process.env) {
  if (env.LIVE_PIX_ENABLED !== 'true') return { pixClient: null, webhookSecret: null, publicBaseUrl: null };
  const publicBaseUrl = String(env.PUBLIC_BASE_URL || '').trim();
  // BSPay tem prioridade quando as credenciais dela estao presentes. A 2PP
  // continua suportada para nao derrubar ambientes que ainda usam TWOPP_*.
  const bspayId = secret(env, 'BSPAY_CLIENT_ID');
  const bspaySecret = secret(env, 'BSPAY_CLIENT_SECRET');
  if (bspayId || bspaySecret) {
    const missing = [
      !bspayId && 'BSPAY_CLIENT_ID', !bspaySecret && 'BSPAY_CLIENT_SECRET', !publicBaseUrl && 'PUBLIC_BASE_URL',
    ].filter(Boolean);
    if (missing.length) throw new Error('Configuracao Pix incompleta: ' + missing.join(', '));
    const baseUrl = String(env.BSPAY_BASE_URL || 'https://api.bspay.co').trim();
    // Webhook da BSPay e autenticado por IP fixo do provedor, nao por segredo HMAC.
    return { pixClient: createBSPayClient({ baseUrl, clientId: bspayId, clientSecret: bspaySecret }), webhookSecret: null, publicBaseUrl };
  }
  const baseUrl = String(env.TWOPP_BASE_URL || '').trim();
  const apiKey = secret(env, 'TWOPP_API_KEY');
  const apiSecret = secret(env, 'TWOPP_API_SECRET');
  const webhookSecret = secret(env, 'TWOPP_WEBHOOK_SECRET');
  const missing = [
    !baseUrl && 'TWOPP_BASE_URL', !apiKey && 'TWOPP_API_KEY', !apiSecret && 'TWOPP_API_SECRET',
    !webhookSecret && 'TWOPP_WEBHOOK_SECRET', !publicBaseUrl && 'PUBLIC_BASE_URL',
  ].filter(Boolean);
  if (missing.length) throw new Error('Configuracao Pix incompleta: ' + missing.join(', '));
  return { pixClient: createTwoPPClient({ baseUrl, apiKey, apiSecret }), webhookSecret, publicBaseUrl };
}

export async function createRuntimeApp(env = process.env, factory, { jobs = true, hosted = false } = {}) {
  if (typeof factory !== 'function') throw new Error('Fabrica HTTP necessaria.');
  const live = env.LIVE_PIX_ENABLED === 'true';
  // Hospedagem publica: Supabase com TLS e origem HTTPS. O Pix real nao e
  // proibido por definicao; depende das credenciais completas do provedor
  // (pixFromEnv) e do marcador supabase_live no banco.
  if (hosted && (env.F1W_BACKEND !== 'supabase' || env.F1W_DATABASE_LOCAL === 'true' ||
      !env.PUBLIC_BASE_URL?.startsWith('https://'))) {
    throw new Error('A hospedagem exige Supabase com origem HTTPS.');
  }
  if (hosted && live && !env.F1W_DATABASE_CA && !env.F1W_DATABASE_CA_FILE) {
    throw new Error('Pix real hospedado exige F1W_DATABASE_CA para verificar o TLS do banco.');
  }
  const backend = env.F1W_BACKEND || 'sqlite';
  if (!['sqlite', 'supabase'].includes(backend)) throw new Error('F1W_BACKEND invalido.');
  const pix = pixFromEnv(env);
  // F1W_PIX_IN_SANDBOX permite cobrar Pix real mantendo o saldo simulado
  // (estudo/demonstracao). Saques reais continuam exigindo banco supabase_live.
  const sandbox = !pix.pixClient || env.F1W_PIX_IN_SANDBOX === 'true';
  const allowAutomaticPayouts = env.F1W_AUTOMATIC_PAYOUTS === 'true';
  const payoutFee = payoutFromEnv(env);
  if (backend === 'supabase') {
    const { createSupabaseAppFromEnv } = await import('./supabase-app.js');
    return createSupabaseAppFromEnv(env, factory, { ...pix, sandbox, jobs, allowAutomaticPayouts, payoutFee });
  }
  return factory({
    dataDir: env.F1W_DATA_DIR || undefined,
    sandbox, jobs, payoutFee,
    pixClient: pix.pixClient,
    webhookSecret: pix.webhookSecret,
    publicBaseUrl: pix.publicBaseUrl,
    allowAutomaticPayouts,
  });
}
