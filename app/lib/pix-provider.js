import { isIP } from 'node:net';
import { createHmac, timingSafeEqual } from 'node:crypto';

export class PixProviderError extends Error {
  constructor(message, { kind = 'unknown', status = 0, code = 'PROVIDER_UNKNOWN', retryAfter = null } = {}) {
    super(message);
    Object.assign(this, { name: 'PixProviderError', kind, status, code, retryAfter });
  }
}

export function publicHttpsUrl(value) {
  let url;
  try { url = new URL(value); } catch { throw new PixProviderError('URL publica HTTPS invalida.', { kind: 'definitive', code: 'INVALID_URL' }); }
  const host = url.hostname.toLowerCase().replace(/^\[|\]$/g, '');
  const blocked = host === 'localhost' || host.endsWith('.localhost') || host.endsWith('.local') || host === '::1' || /^f[cd]/i.test(host) && isIP(host) === 6 || /^fe[89ab]/i.test(host) && isIP(host) === 6 || /^(0|10|127)\./.test(host) || /^169\.254\./.test(host) || /^192\.168\./.test(host) || /^172\.(1[6-9]|2\d|3[01])\./.test(host);
  if (url.protocol !== 'https:' || url.username || url.password || blocked || !host.includes('.') || host === '0.0.0.0') throw new PixProviderError('Use uma URL HTTPS publica, sem credenciais.', { kind: 'definitive', code: 'INVALID_URL' });
  return url;
}

export function parseCents(value) {
  const text = String(value);
  if (!/^\d+(?:\.\d{1,2})?$/.test(text)) throw new PixProviderError('Valor monetario do provedor invalido.', { code: 'INVALID_AMOUNT' });
  const [whole, fraction = ''] = text.split('.');
  const amount = Number(whole) * 100 + Number(fraction.padEnd(2, '0'));
  if (!Number.isSafeInteger(amount) || amount < 0 || amount > 10000000000) throw new PixProviderError('Valor monetario fora do limite.', { code: 'INVALID_AMOUNT' });
  return amount;
}

// O provedor desconta a tarifa do valor enviado no saque; para o participante
// receber exatamente `netCents`, o valor enviado precisa incluir a estimativa
// da tarifa (percentual sobre o enviado, mais parcela fixa).
export function payoutAmountCents(netCents, { bps = 0, fixedCents = 0 } = {}) {
  if (!Number.isSafeInteger(netCents) || netCents <= 0) return netCents;
  const rate = Number.isInteger(bps) && bps > 0 && bps < 10000 ? bps : 0;
  const fixed = Number.isInteger(fixedCents) && fixedCents > 0 ? fixedCents : 0;
  const grossedUp = rate ? Math.ceil((netCents * 10000) / (10000 - rate)) : netCents;
  const total = grossedUp + fixed;
  return total > 10000000000 ? netCents : total;
}

export function providerOrigin(value) {
  let url;
  try { url = new URL(value); } catch { throw new PixProviderError('Endereco da API 2PP invalido.', { kind: 'definitive', code: 'INVALID_BASE_URL' }); }
  const host = url.hostname.toLowerCase();
  if (url.protocol !== 'https:' || !(host === '2pp.online' || host.endsWith('.2pp.online')) ||
      url.username || url.password || url.port || url.pathname !== '/' || url.search || url.hash) {
    throw new PixProviderError('Endereco da API 2PP precisa ser a origem HTTPS da conta.', { kind: 'definitive', code: 'INVALID_BASE_URL' });
  }
  return url.origin;
}

const signaturePattern = /^sha256=([a-f0-9]{64})$/;

// HMAC-SHA256 sobre `${timestamp}.${corpoBruto}`; janela de 5 minutos; tempo constante.
export function verifyWebhookSignature({ headers, rawBody, secret, now = Date.now(), toleranceSeconds = 300 } = {}) {
  const get = name => typeof headers?.get === 'function' ? headers.get(name) : headers?.[name] ?? headers?.[name.toLowerCase()];
  const timestamp = String(get('x-timestamp') ?? '');
  const match = signaturePattern.exec(String(get('x-signature') ?? ''));
  if (!secret || !match || !/^\d{10,11}$/.test(timestamp)) return false;
  if (Math.abs(now / 1000 - Number(timestamp)) > toleranceSeconds) return false;
  if (!Buffer.isBuffer(rawBody)) return false;
  const supplied = Buffer.from(match[1], 'hex');
  const expected = createHmac('sha256', secret).update(Buffer.concat([Buffer.from(timestamp + '.'), rawBody])).digest();
  return supplied.length === expected.length && timingSafeEqual(supplied, expected);
}

export function parseProviderEvent(payload) {
  const data = payload?.data;
  const status = data?.status;
  if (!data || data.paymentMethod !== 'pix' || !['PENDING', 'COMPLETED', 'FAILED'].includes(status) ||
      typeof data.transactionId !== 'string' || !/^[a-z0-9][a-z0-9_-]{0,127}$/i.test(data.transactionId)) {
    throw new PixProviderError('Notificacao Pix invalida.', { kind: 'definitive', code: 'INVALID_EVENT' });
  }
  if (status === 'PENDING') return null;
  const kind = data.type === 'PAY_OUT' ? 'withdraw' : 'payment';
  if ((data.type !== undefined && !['PAY_OUT', 'PAY_IN'].includes(data.type)) ||
      payload.status !== (status === 'COMPLETED' ? 'success' : 'failed')) {
    throw new PixProviderError('Status Pix inconsistente.', { kind: 'definitive', code: 'INVALID_EVENT' });
  }
  const amountCents = parseCents(data.amount);
  const netCents = data.netAmount === undefined ? null : parseCents(data.netAmount);
  if (kind === 'withdraw' && (netCents === null || netCents > amountCents || (status === 'COMPLETED' && netCents === 0))) {
    throw new PixProviderError('Valores de saque invalidos.', { kind: 'definitive', code: 'INVALID_EVENT' });
  }
  return { kind, status, transactionId: data.transactionId, amountCents, netCents };
}

export function createTwoPPClient({ baseUrl, apiKey, apiSecret, fetchImpl = globalThis.fetch, timeoutMs = 15000 } = {}) {
  const base = new URL(providerOrigin(baseUrl));
  if (!apiKey?.trim() || !apiSecret?.trim()) throw new PixProviderError('Credenciais 2PP ausentes.', { kind: 'definitive', code: 'MISSING_CREDENTIALS' });
  const apiAmount = cents => {
    if (!Number.isSafeInteger(cents) || cents <= 0 || cents > 10000000000) throw new PixProviderError('Informe valor positivo em centavos.', { kind: 'definitive', code: 'INVALID_AMOUNT' });
    return Number((cents / 100).toFixed(2));
  };
  async function post(path, input) {
    const webhook = publicHttpsUrl(input.webhookUrl);
    const controller = new AbortController();
    const timeout = setTimeout(() => controller.abort(), timeoutMs);
    let response;
    try {
      response = await fetchImpl(new URL(path, base), { method: 'POST', redirect: 'error', signal: controller.signal, headers: { 'X-API-Key': apiKey.trim(), 'X-API-Secret': apiSecret.trim(), 'Content-Type': 'application/json' }, body: JSON.stringify({ ...input, webhookUrl: webhook.href }) });
      if (!response.ok) {
        const status = response.status;
        const seconds = Number(response.headers?.get('Retry-After'));
        const kind = status === 429 ? 'rate_limited' : [400,401,403,404,409,422].includes(status) ? 'definitive' : 'unknown';
        throw new PixProviderError(status === 429 ? 'Limite do provedor atingido. Aguarde antes de nova solicitacao.' : kind === 'unknown' ? 'Resultado do envio desconhecido. Nao reenvie; concilie a operacao.' : 'Solicitacao recusada pelo provedor.', { kind, status, code: `HTTP_${status}`, retryAfter: status === 429 && Number.isFinite(seconds) && seconds > 0 ? seconds : null });
      }
      const json = await response.json();
      const data = json?.data;
      if (!data || typeof data.transactionId !== 'string' || !data.transactionId || data.transactionId.length > 200 || !['PENDING','COMPLETED','FAILED'].includes(data.status)) throw new PixProviderError('Resposta incompleta; concilie antes de novo envio.', { code: 'INVALID_RESPONSE' });
      let paymentUrl = null;
      if (data.paymentUrl) {
        try { paymentUrl = publicHttpsUrl(data.paymentUrl).href; }
        catch { throw new PixProviderError('Resposta de pagamento invalida; concilie antes de novo envio.', { code: 'INVALID_RESPONSE' }); }
      }
      return { transactionId: data.transactionId, status: data.status, qrCode: typeof data.qrCode === 'string' ? data.qrCode.slice(0,30000) : null, paymentUrl, ...(data.amount !== undefined ? { amountCents: parseCents(data.amount) } : {}), ...(data.netAmount !== undefined ? { netAmountCents: parseCents(data.netAmount) } : {}), ...(data.systemFee !== undefined ? { systemFeeCents: parseCents(data.systemFee) } : {}), ...(data.gatewayFee !== undefined ? { gatewayFeeCents: parseCents(data.gatewayFee) } : {}) };
    } catch (error) {
      if (error instanceof PixProviderError) throw error;
      // Do not forward raw fetch errors: they may contain URLs/headers or caller secrets.
      throw new PixProviderError('Resultado do envio desconhecido. Nao reenvie; concilie a operacao.', { code: controller.signal.aborted ? 'TIMEOUT' : 'NETWORK_OR_RESPONSE' });
    } finally { clearTimeout(timeout); }
  }
  const cpf = value => {
    const result = String(value || '').replace(/\D/g, '');
    if (!/^\d{11}$/.test(result) || /^(\d)\1{10}$/.test(result)) throw new PixProviderError('CPF do cliente necessario para Pix.', { kind: 'definitive', code: 'INVALID_CPF' });
    return result;
  };
  return {
    createCharge({ amountCents, customerName, customerEmail, customerDocument, webhookUrl }) {
      if (typeof customerName !== 'string' || !customerName.trim() || !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(customerEmail || '')) throw new PixProviderError('Dados do cliente invalidos.', { kind: 'definitive', code: 'INVALID_CUSTOMER' });
      return post('/api/v1/transactions/pix', { amount: apiAmount(amountCents), customerName, customerEmail, customerDocument: cpf(customerDocument), webhookUrl });
    },
    createPayout({ amountCents, pixKey, customerDocument, webhookUrl }) {
      return post('/api/v1/withdrawals/pix', { amount: apiAmount(amountCents), pixKey: cpf(pixKey), pixKeyType: 'cpf', customerDocument: cpf(customerDocument || pixKey), webhookUrl });
    }
  };
}
