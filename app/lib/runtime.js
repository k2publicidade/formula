import { readFileSync } from 'node:fs';
import { createTwoPPClient } from './pix-provider.js';

// Segredos podem vir de arquivo protegido (servidor local) ou da variavel
// direta (Vercel/Edge). O valor nunca e registrado em log.
const secret = (env, name) => {
  const file = env[name + '_FILE'];
  if (file) return readFileSync(file, 'utf8').trim();
  return String(env[name] || '').trim();
};

export function pixFromEnv(env = process.env) {
  if (env.LIVE_PIX_ENABLED !== 'true') return { pixClient: null, webhookSecret: null, publicBaseUrl: null };
  const baseUrl = String(env.TWOPP_BASE_URL || '').trim();
  const apiKey = secret(env, 'TWOPP_API_KEY');
  const apiSecret = secret(env, 'TWOPP_API_SECRET');
  const webhookSecret = secret(env, 'TWOPP_WEBHOOK_SECRET');
  const publicBaseUrl = String(env.PUBLIC_BASE_URL || '').trim();
  const missing = [
    !baseUrl && 'TWOPP_BASE_URL', !apiKey && 'TWOPP_API_KEY', !apiSecret && 'TWOPP_API_SECRET',
    !webhookSecret && 'TWOPP_WEBHOOK_SECRET', !publicBaseUrl && 'PUBLIC_BASE_URL',
  ].filter(Boolean);
  if (missing.length) throw new Error('Configuracao Pix incompleta: ' + missing.join(', '));
  return { pixClient: createTwoPPClient({ baseUrl, apiKey, apiSecret }), webhookSecret, publicBaseUrl };
}

export async function createRuntimeApp(env = process.env, factory, { jobs = true, hosted = false } = {}) {
  if (typeof factory !== 'function') throw new Error('Fabrica HTTP necessaria.');
  if (hosted && (env.F1W_BACKEND !== 'supabase' || env.LIVE_PIX_ENABLED === 'true' ||
      env.F1W_DATABASE_LOCAL === 'true' || !env.PUBLIC_BASE_URL?.startsWith('https://'))) {
    throw new Error('A hospedagem exige Supabase de homologacao e origem HTTPS.');
  }
  const backend = env.F1W_BACKEND || 'sqlite';
  if (!['sqlite', 'supabase'].includes(backend)) throw new Error('F1W_BACKEND invalido.');
  const pix = pixFromEnv(env);
  const sandbox = !pix.pixClient;
  if (backend === 'supabase') {
    const { createSupabaseAppFromEnv } = await import('./supabase-app.js');
    return createSupabaseAppFromEnv(env, factory, { ...pix, sandbox, jobs });
  }
  return factory({
    dataDir: env.F1W_DATA_DIR || undefined,
    sandbox, jobs,
    pixClient: pix.pixClient,
    webhookSecret: pix.webhookSecret,
    publicBaseUrl: pix.publicBaseUrl,
  });
}
