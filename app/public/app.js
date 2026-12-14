'use strict';

const app = document.querySelector('#app');
const dialog = document.querySelector('#dialog');
const moneyFormat = new Intl.NumberFormat('pt-BR', { style: 'currency', currency: 'BRL' });
const dateFormat = new Intl.DateTimeFormat('pt-BR', { timeZone: 'America/Sao_Paulo', dateStyle: 'short', timeStyle: 'short' });
let session = null;
let state = null;
let runtime = { sandbox: true, pixConfigured: false, backend:'sqlite' };
let needsSetup = false;
const recoveryToken=new URLSearchParams(location.search).get('reset');
const confirmationToken=new URLSearchParams(location.search).get('confirm');
if(recoveryToken||confirmationToken){const clean=new URL(location.href);clean.searchParams.delete('reset');clean.searchParams.delete('confirm');history.replaceState(null,'',clean.pathname+clean.search+clean.hash);}
let authMode = Boolean(recoveryToken) ? 'reset' : new URLSearchParams(location.search).has('ref') ? 'register' : 'login';
let currentPage = location.hash.slice(1) || 'dashboard';
let adminTab = 'overview';
let ledgerFilter = 'all';
let busy = false;
let toastTimer;
let stateReceived = Date.now();
let renderedPage;
const raceCalendar = [
  { name: 'GP de Abu Dhabi', circuit: 'Yas Marina', round: 'Final · 2026', starts: '2026-12-06T13:00:00Z',
    detail: '6 de dezembro · 10h de Brasília', source: 'https://www.formula1.com/en/racing/2026/united-arab-emirates' },
  ...[
    ['Bahrein','03-14'], ['Arábia Saudita','03-21'], ['Austrália','04-04'], ['Japão','04-11'],
    ['China','04-18'], ['Miami','05-02'], ['Canadá','05-23'], ['Mônaco','06-06'],
    ['Portugal','06-20'], ['Grã-Bretanha','07-04'], ['Áustria','07-11'], ['Bélgica','07-25'],
    ['Hungria','08-01'], ['Itália','09-05'], ['Espanha','09-12'], ['Azerbaijão','09-26'],
    ['Turquia','10-03'], ['Singapura','10-10'], ['Estados Unidos','10-24'], ['México','10-31'],
    ['São Paulo','11-07'], ['Las Vegas','11-20'], ['Catar','12-05'], ['Abu Dhabi','12-12']
  ].map(([location, day], index) => ({ name: 'GP · ' + location, round: 'Etapa ' + (index + 1) + ' · 2027',
    day: '2027-' + day, source: 'https://www.formula1.com/en/racing/2027' }))
];
// Instantâneo da classificação oficial, atualizado em 3 de dezembro de 2026.
const driverStandings = [['Kimi Antonelli',427],['Max Verstappen',316],['George Russell',282],['Lewis Hamilton',275],['Lando Norris',274]];
const garageTeams = {
  'f1w-academy': ['Vertex Racing','d92b36'], 'f1w-safety-car': ['Sentinel Motorsport','e7a446'],
  'f1w-alpine': ['Apex Corse','5594ef'], 'f1w-audi': ['Argent GP','a8bccd'],
  'f1w-williams': ['Northstar Racing','4d70df'], 'f1w-aston-martin': ['Viridian Works','31af87'],
  'f1w-red-bull-racing': ['Nightfall GP','824ef0'], 'f1w-mercedes': ['Silverline Motorsport','46c3c7'],
  'f1w-mclaren': ['Ember Racing','ed763e'], 'f1w-ferrari': ['Rosso Veloce','f04a42']
};
// Grupos oficiais publicados em Administração > Comunidade. Enquanto o link
// não for salvo, o botão aparece como "em breve".
const communityLinks = () => state?.communityLinks || { whatsapp: '', telegram: '' };
const comingSoon = product => Boolean(product?.comingSoon);
const paths = {
  grid: '<rect x="3" y="3" width="7" height="7" rx="1"/><rect x="14" y="3" width="7" height="7" rx="1"/><rect x="3" y="14" width="7" height="7" rx="1"/><rect x="14" y="14" width="7" height="7" rx="1"/>',
  products: '<path d="m12 3 9 5-9 5-9-5 9-5Z"/><path d="m3 12 9 5 9-5M3 16l9 5 9-5"/>',
  wallet: '<path d="M20 8V5a1 1 0 0 0-1-1H5a2 2 0 0 0-2 2v13a1 1 0 0 0 1 1h16V8H5a2 2 0 0 1 0-4"/><path d="M20 11h-5v6h5"/><path d="M16.5 14h.1"/>',
  down: '<path d="M12 3v13m-5-5 5 5 5-5M4 16v5h16v-5"/>',
  up: '<path d="M12 16V3M7 8l5-5 5 5M4 16v5h16v-5"/>',
  people: '<circle cx="9" cy="7" r="3"/><path d="M3 21v-3a6 6 0 0 1 12 0v3M16 4a3 3 0 0 1 0 6m2 4a5 5 0 0 1 3 4v3"/>',
  code: '<path d="M3 8V4h18v4a4 4 0 0 0 0 8v4H3v-4a4 4 0 0 0 0-8ZM9 8h.01M15 16h.01M9 16l6-8"/>',
  support: '<path d="M4 12v-2a8 8 0 0 1 16 0v2M4 11H2v7h4v-7H4Zm16 0h2v7h-4v-7h2Zm0 7a4 4 0 0 1-4 4h-4"/>',
  clock: '<circle cx="12" cy="12" r="9"/><path d="M12 7v5l3 2"/>',
  arrow: '<path d="M5 12h14m-5-5 5 5-5 5"/>',
  copy: '<rect x="8" y="8" width="12" height="13" rx="2"/><path d="M16 8V3H3v13h5"/>',
  refresh: '<path d="M21 4v6h-6M3 20v-6h6M20 10a8 8 0 0 0-14-5L3 8m18 8-3 3a8 8 0 0 1-14-5"/>',
  exit: '<path d="M9 4H3v16h6m4-13 5 5-5 5m-6-5h14"/>',
  admin: '<path d="m12 2 9 4v6c0 5-9 10-9 10S3 17 3 12V6l9-4Z"/><path d="m8 12 3 3 5-6"/>',
  user: '<circle cx="12" cy="8" r="4"/><path d="M4 22v-3a8 8 0 0 1 16 0v3"/>',
  menu: '<path d="M3 6h18M3 12h18M3 18h18"/>',
  close: '<path d="m6 6 12 12M6 18 18 6"/>',
  check: '<path d="m5 12 4 4L19 6"/>',
  list: '<path d="M8 5h13M8 12h13M8 19h13M3 5h.1M3 12h.1M3 19h.1"/>',
  lock: '<rect x="4" y="10" width="16" height="11" rx="2"/><path d="M8 10V6a4 4 0 0 1 8 0v4M12 14v3"/>',
  whatsapp: '<path d="M20.5 11.7A8.5 8.5 0 0 1 7.7 19.4L3 20.7l1.4-4.5A8.5 8.5 0 1 1 20.5 11.7Z"/><path d="M8.7 8.3c.4 3.1 2.7 5.4 5.8 5.8l.9-1.5-1.9-1-.9.8c-.9-.4-1.7-1.2-2.1-2.1l.8-.9-1-1.9-1.6.8Z"/>',
  telegram: '<path d="M21 3.6 2.9 10.8l5.2 2.1 1.6 6.3 3.1-3.8 4.6 3.3L21 3.6Z"/><path d="m8.1 12.9 9-7.3-5.9 8.3"/>'
};
const icon = name => `<span class="icon" aria-hidden="true"><svg viewBox="0 0 24 24">${paths[name] || paths.grid}</svg></span>`;
const esc = value => String(value ?? '').replace(/[&<>"']/g, character => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[character]));
const money = value => moneyFormat.format((Number(value) || 0) / 100);
const date = value => { try { return value ? dateFormat.format(new Date(value)) : '—'; } catch { return '—'; } };
const consolidated = () => state?.ruleset === 'consolidated';
const pct = bps => `${((Number(bps) || 0) / 100).toLocaleString('pt-BR', { maximumFractionDigits: 2 })}%`;
const initials = name => String(name || 'Conta').split(' ').filter(Boolean).slice(0, 2).map(x => x[0]).join('').toUpperCase();
const cents = value => { const n = Number(value); if (!Number.isFinite(n) || Math.abs(n) > 9000000000000) throw new Error('Informe um valor válido.'); return Math.round(n * 100); };
const labelWallet = name => ({ purchase: 'Compra', dividends: consolidated() ? 'Rendimentos' : 'Dividendos', blocked: 'Dividendos bloqueados', team: 'Equipe', reserved: 'Reservado' }[name] || name || '—');
const kindName = kind => ({ deposit: 'Depósito', purchase: 'Compra de pacote', dividend: 'Rendimento diário bloqueado', dividend_release: 'Liberação de rendimentos', release: 'Liberação do ciclo de 144 h', direct: 'Indicação direta', direct_bonus: 'Indicação direta', unilevel: 'Comissão unilevel', withdrawal: 'Solicitação de saque', withdrawal_reserve: 'Reserva de saque', withdrawal_paid: 'Saque concluído', withdrawal_rejected: 'Saque rejeitado', withdraw_cancelled: 'Saque cancelado e devolvido', reblock: 'Ajuste de liberação antecipada', compensation: 'Compensação de saque pago', commission_reversal: 'Estorno de comissão', code: 'Código promocional', promo: 'Código promocional', admin_adjust: 'Ajuste administrativo', adjustment: 'Ajuste administrativo' }[kind] || kind || 'Movimentação');
const statusName = status => ({ active: 'Ativo', closed: 'Encerrado', completed: 'Concluído', pending: 'Pendente', approved: 'Aprovado', submitting: 'Enviando ao provedor', unknown: 'Conciliação necessária', failed: 'Falha no provedor', confirmed: 'Confirmado', paid: 'Pago', rejected: 'Rejeitado', expired: 'Expirado', open: 'Aberto', processing: 'Em processamento', reserved: 'Reservado', available: 'Disponível' }[status] || status || '—');
const statusPill = status => `<span class="pill ${['active', 'confirmed', 'paid', 'completed'].includes(status) ? 'success' : ['pending', 'submitting', 'unknown', 'open', 'processing', 'reserved'].includes(status) ? 'warning' : ['rejected', 'expired', 'failed'].includes(status) ? 'danger' : ''}">${esc(statusName(status))}</span>`;
const button = (text, action, extra = '', cls = '') => `<button type="button" class="button ${cls}" data-action="${action}" ${extra}>${text}</button>`;
const empty = (title, description, action = '') => `<div class="empty">${icon('products')}<h3>${title}</h3><p>${description}</p>${action}</div>`;
const field = (label, name, options = {}) => `<label class="field">${label}<input name="${name}" ${options.type ? `type="${options.type}"` : 'type="text"'} ${options.required === false ? '' : 'required'} ${options.attrs || ''} ${options.value !== undefined ? `value="${esc(options.value)}"` : ''}>${options.note ? `<small>${options.note}</small>` : ''}</label>`;
const formError = '<div class="form-error" role="alert"></div>';
const referralLink = () => `${location.origin}/?ref=${encodeURIComponent(state?.user?.referralCode || '')}`;
const usesSupabase = () => runtime.backend==='supabase';
const authRecoveryText=()=>usesSupabase()?'Se houver uma conta para este e-mail, o Supabase enviará as instruções de recuperação.':'Neste ambiente local, o link de recuperação fica no terminal do servidor.';
const isSandbox = () => (state?.sandbox ?? runtime.sandbox) !== false;
const pixReady = () => isSandbox() || Boolean(state?.pixConfigured ?? runtime.pixConfigured);
const uncertainCharges = () => !isSandbox() && (state?.charges || []).some(c => ['submitting','unknown'].includes(c.status) || ['submitting','unknown'].includes(c.providerState));
const canCreatePix = () => pixReady() && !uncertainCharges();
const providerActive = () => Boolean(state?.pixConfigured ?? runtime.pixConfigured);
function qrImageFor(payload) {
  try {
    if (typeof payload !== 'string' || payload.length < 20 || typeof qrcode !== 'function') return null;
    const qr = qrcode(0, 'M');
    qr.addData(payload);
    qr.make();
    const url = qr.createDataURL(6, 4);
    return typeof url === 'string' && url.startsWith('data:image/') && url.length <= 2000000 ? url : null;
  } catch { return null; }
}
function environmentBanner(auth = false) {
  if (isSandbox()) return '';
  return `<div class="sandbox-bar live-bar"><span><strong>AMBIENTE INTEGRADO</strong> · ${pixReady() ? 'Cobranças Pix conectadas ao provedor.' : 'Cobranças Pix aguardam configuração do provedor.'} Acompanhe o status de operações pendentes antes de repetir.</span>${auth ? '' : '<button class="text-link" data-action="rules">Ver regras</button>'}</div>`;
}
function cpfForCharge() {
  if (!providerActive()) return '';
  const cpf = String(state.user.cpf || '').replace(/\D/g, '');
  return `<div data-charge-cpf>${field('CPF do pagador · cobrança Pix', 'cpf', { value: cpf, attrs: 'inputmode="numeric" maxlength="14" autocomplete="off"', note: cpf ? 'CPF já cadastrado na sua conta. Para trocar, abra um ticket no Suporte.' : 'Informe o CPF do titular da conta que vai pagar o Pix.' })}</div>`;
}
function updatePurchaseCpf() {
  const form=dialog.querySelector('[data-form="purchase"]');
  if(!form)return;
  const container=form.querySelector('[data-charge-cpf]');
  if(!container)return;
  const required=form.elements.wallet.value==='pix';
  container.hidden=!required;container.querySelector('input').required=required;
}
function chargeCreationNotice() {
  if(uncertainCharges())return '<div class="info-box warning"><strong>Conciliação necessária.</strong> Há uma cobrança com resultado incerto. Não gere novamente; solicite conciliação ao administrador ou ao suporte do provedor.</div>';
  return pixReady() ? '' : '<div class="info-box warning">Provedor Pix não configurado. Aguarde a configuração antes de gerar uma cobrança.</div>';
}
function safePaymentUrl(value) {
  try { const url = new URL(String(value)); return url.protocol === 'https:' && !url.username && !url.password ? url.href : null; } catch { return null; }
}
function safeQrImage(value) {
  return typeof value === 'string' && /^data:image\/(png|jpeg|webp);base64,[a-zA-Z0-9+/=]+$/.test(value) && value.length <= 2000000 ? value : null;
}
function findCharge(id) { return [...(state.charges || []), ...(state.admin?.charges || [])].find(x => String(x.id) === String(id)); }
function chargeDetails(id) {
  const charge = findCharge(id);
  if (!charge) return toast('Cobrança não encontrada. Atualize o painel.', true);
  const uncertain = ['submitting', 'unknown'].includes(charge.status) || ['submitting', 'unknown'].includes(charge.providerState);
  const qr = typeof charge.qrCode === 'string' ? charge.qrCode : '';
  const image = safeQrImage(qr) || qrImageFor(qr);
  const url = safePaymentUrl(charge.paymentUrl);
  const instructions = uncertain ? '<div class="info-box warning"><strong>Conciliação necessária.</strong><p>Não gere novamente nem efetue novo pagamento. A confirmação da operação ainda é incerta. Atualize o painel e solicite conciliação ao administrador.</p></div>' : charge.status === 'failed' ? '<div class="info-box warning">O provedor informou falha. Confirme o resultado no extrato e com o suporte antes de criar outra cobrança.</div>' : charge.status === 'expired' ? '<div class="info-box warning">Cobrança expirada. Não efetue pagamento. Se você já pagou, solicite conciliação.</div>' : charge.status === 'completed' || charge.status === 'confirmed' ? '<div class="info-box">Pagamento confirmado. O crédito ou a aquisição está registrado no painel.</div>' : '<div class="info-box">Pague somente uma vez e aguarde a confirmação do provedor. O crédito acontece após a confirmação, sem confirmação manual.</div>';
  const payable = !uncertain && charge.status === 'pending';
  showDialog('Detalhes da cobrança Pix', `<div class="review-value">${money(charge.amountCents)}</div><div class="summary"><div><span>Referência</span><strong class="break">${esc(charge.id)}</strong></div><div><span>Status</span>${statusPill(charge.status)}</div>${charge.providerState ? `<div><span>Estado no provedor</span><strong>${esc(charge.providerState)}</strong></div>` : ''}<div><span>Finalidade</span><strong>${charge.purpose === 'purchase' ? 'Compra de pacote' : 'Depósito em Compra'}</strong></div><div><span>Validade</span><strong>${date(charge.expiresAt)}</strong></div></div><div class="space-top">${instructions}</div>${providerActive() && payable ? `${qr ? `${image ? `<img class="pix-qr" src="${esc(image)}" alt="QR Code Pix">` : ''}<label class="field">Pix copia e cola<textarea readonly class="pix-code" id="pix-copy-value">${esc(qr)}</textarea></label>${button(`${icon('copy')} Copiar código Pix`, 'copy-pix', '', 'wide space-top')}` : ''}${url ? `<a class="button primary wide space-top" href="${esc(url)}" target="_blank" rel="noopener noreferrer">Abrir pagamento no provedor ↗</a>` : ''}${!qr && !url ? '<p class="form-note">Instruções de pagamento ainda não disponibilizadas. Atualize para consultar o status.</p>' : ''}` : ''}<div class="dialog-footer">${button('Fechar', 'close-dialog', '', 'ghost')}${button('Atualizar status', 'refresh-charge', `data-id="${esc(charge.id)}"`)}${!providerActive() && charge.status === 'pending' ? button('Confirmar pagamento', 'confirm-charge', `data-id="${esc(charge.id)}"`, 'primary') : ''}</div>`, true);
  dialog.dataset.chargeId=String(charge.id);
}

async function api(path, payload) {
  let response;
  try {
    response = await fetch(path, { method: payload === undefined ? 'GET' : 'POST', credentials: 'same-origin', headers: payload === undefined ? {} : { 'Content-Type': 'application/json' }, body: payload === undefined ? undefined : JSON.stringify(payload) });
  } catch {
    throw new Error('Sem conexão com o servidor. O resultado da operação pode estar pendente; atualize o painel antes de tentar novamente.');
  }
  let data;
  try { data = await response.json(); } catch { throw new Error('O servidor enviou uma resposta inesperada. Atualize para conferir o estado da operação.'); }
  if (!response.ok) {
    if (response.status === 401 && session) { session = null; state = null; authMode='login'; renderAuth(); toast('Sua sessão expirou. Entre novamente.',true); }
    throw new Error(data.error || `Não foi possível concluir (${response.status}).`);
  }
  return data;
}

function toast(message, error = false) {
  clearTimeout(toastTimer);
  const target = document.querySelector('#toast');
  target.textContent = message;
  target.className = `visible${error ? ' error' : ''}`;
  toastTimer = setTimeout(() => target.classList.remove('visible'), error ? 8500 : 5000);
}

async function loadState(renderPage = true) {
  const previous = state;
  state = await api('/api/state');
  if (previous?.user.id === state.user.id && consolidated()) {
    const seen = new Set((previous.notifications || []).map(item => item.id));
    const fresh = (state.notifications || []).filter(item => !seen.has(item.id));
    if (fresh.length) {
      toast(fresh.length === 1 ? fresh[0].description : fresh.length + ' novos eventos no cockpit.');
      playRaceAlert();
    }
  }
  session = state.user;
  stateReceived = Date.now();
  if (renderPage) render();
}

let raceAudio;
function playRaceAlert() {
  if (raceAudio?.state !== 'running') return;
  const start = raceAudio.currentTime;
  const motor = raceAudio.createOscillator();
  const volume = raceAudio.createGain();
  motor.type = 'sawtooth';
  motor.frequency.setValueAtTime(90, start);
  motor.frequency.exponentialRampToValueAtTime(430, start + 0.48);
  motor.frequency.exponentialRampToValueAtTime(155, start + 0.72);
  volume.gain.setValueAtTime(0.001, start);
  volume.gain.linearRampToValueAtTime(0.05, start + 0.12);
  volume.gain.exponentialRampToValueAtTime(0.001, start + 0.72);
  motor.connect(volume).connect(raceAudio.destination);
  motor.start(start);
  motor.stop(start + 0.74);
}

function brand() { return '<div class="brand"><span class="brand-mark">FW</span><span>FÓRMULA 1<small>WORLD / COCKPIT</small></span></div>'; }
function authTitle() { return ({ login: 'Seu cockpit está pronto.', register: 'Comece pela sua conta.', recover: 'Recuperar acesso', reset: 'Defina sua nova senha', setup: 'Configuração inicial' })[authMode]; }

function authVisual() {
  return `<aside class="auth-visual">${sceneMarkup('grid')}${brand()}<div class="auth-copy"><h1>A largada<br>começa <span>aqui.</span></h1><p>Seu cockpit para acompanhar corridas, explorar boxes e gerenciar sua conta.</p></div><footer>Experiência independente, sem afiliação oficial.</footer></aside>`;
}

function renderAuth() {
  if(needsSetup && !isSandbox()) {
    authMode='login';
    app.innerHTML=`<div class="auth-layout">${authVisual()}<main class="auth-panel" id="main"><section class="auth-box"><div class="auth-mobile-brand">${brand()}</div><div class="eyebrow">AMBIENTE INTEGRADO</div><h2>Administração ainda não configurada.</h2><p class="muted">O responsável pelo servidor deve provisionar a conta administrativa pelo procedimento local seguro. A criação do primeiro administrador pela interface está desativada neste ambiente.</p><div class="info-box">Solicite a configuração ao responsável técnico. Depois, atualize para acessar sua conta.</div>${button('Verificar configuração novamente','retry-session','','primary wide')}${environmentBanner(true)}</section></main></div>`;
    return;
  }
  if (needsSetup) authMode = 'setup';
  const isRegister = authMode === 'register' || authMode === 'setup';
  let content = '';
  if (authMode === 'login' || isRegister) {
    content = `<form class="form-stack" data-form="${authMode}">
      ${authMode === 'setup' ? field('Nome completo', 'name', { attrs: 'autocomplete="name" minlength="2" maxlength="120"' }) : ''}
      ${authMode === 'setup' ? field('E-mail', 'email', { type: 'email', attrs: 'autocomplete="email" maxlength="254"' }) : ''}
      ${authMode === 'register' ? field('CPF', 'cpf', { attrs: 'inputmode="numeric" maxlength="14" autocomplete="off"', note: 'Um CPF por conta: cadastros repetidos são bloqueados.' }) : ''}
      ${isRegister ? field('Telefone', 'phone', { type: 'tel', attrs: 'autocomplete="tel" maxlength="30"' }) : ''}
      ${authMode === 'login' ? field('CPF ou e-mail', 'identifier', { attrs: 'autocomplete="username" maxlength="254"' }) : ''}
      ${field('Senha', 'password', { type: 'password', attrs: `autocomplete="${authMode === 'login' ? 'current-password' : 'new-password'}" minlength="${authMode === 'login' ? '1' : '6'}" maxlength="200"` + (authMode === 'login' ? '' : ' pattern="(?=.*[a-z])(?=.*[A-Z])(?=.*[^A-Za-z0-9]).{6,}"'), note: authMode === 'login' ? '' : 'Mínimo de 6 caracteres, com letra maiúscula, minúscula e caractere especial.' })}
      ${authMode === 'register' ? field('Código do indicador (opcional neste ambiente)', 'referralCode', { required: false, value: new URLSearchParams(location.search).get('ref') || '', attrs: 'maxlength="100"', note: 'Opcional. Sem indicador, a conta entra como origem da própria rede.' }) : ''}
      ${formError}<button type="submit" class="button primary wide">${authMode === 'setup' ? 'Criar administrador local' : authMode === 'register' ? 'Criar minha conta' : 'Entrar no cockpit'} ${icon('arrow')}</button>
      ${authMode === 'login' ? '<button type="button" class="text-link small" data-action="auth" data-mode="recover">Esqueci minha senha</button>' : ''}
    </form>`;
  } else if (authMode === 'recover') {
    content = `<form class="form-stack" data-form="recover">${field('E-mail cadastrado', 'email', { type: 'email', attrs: 'autocomplete="email"' })}<p class="form-note">${esc(authRecoveryText())}</p>${formError}<button class="button primary wide">Solicitar recuperação</button></form>`;
  } else {
    content = `<form class="form-stack" data-form="reset">${field('Nova senha', 'password', { type: 'password', attrs: 'autocomplete="new-password" minlength="10" maxlength="200"' })}${field('Confirme a nova senha', 'confirmPassword', { type: 'password', attrs: 'autocomplete="new-password" minlength="10" maxlength="200"' })}${formError}<button class="button primary wide">Salvar nova senha</button></form>`;
  }
  app.innerHTML = `<div class="auth-layout">${authVisual()}<main class="auth-panel" id="main"><div class="auth-box"><div class="auth-mobile-brand">${brand()}</div><div class="eyebrow">${authMode === 'setup' ? 'PRIMEIRO ACESSO / ADMIN' : 'BEM-VINDO À FÓRMULA 1 WORLD'}</div><h2>${authTitle()}</h2><p class="muted">${authMode === 'setup' ? 'Crie o administrador deste servidor local. Cadastros comuns não recebem acesso administrativo.' : isRegister ? 'Cadastre seus dados para acessar o painel.' : authMode === 'login' ? 'Entre para acompanhar suas operações.' : 'Acesso seguro à sua conta.'}</p>${['login', 'register'].includes(authMode) ? `<div class="auth-tabs"><button data-action="auth" data-mode="login" class="${authMode === 'login' ? 'active' : ''}">Entrar</button><button data-action="auth" data-mode="register" class="${authMode === 'register' ? 'active' : ''}">Criar conta</button></div>` : ''}${content}${!['login', 'register', 'setup'].includes(authMode) ? '<p class="auth-bottom"><button class="text-link" data-action="auth" data-mode="login">Voltar para entrar</button></p>' : ''}${environmentBanner(true)}</div></main></div>`;
}

const pages = [ ['dashboard', 'Visão geral', 'grid'], ['products', 'Boxes', 'products'], ['wallets', 'Carteiras e extrato', 'wallet'], ['deposit', 'Depositar', 'down'], ['withdraw', 'Saques', 'up'], ['network', 'Minha rede', 'people'], ['codes', 'Códigos', 'code'], ['support', 'Suporte', 'support'] ];
function nav() {
  return pages.map(([id, label, ico]) => `<a href="#${id}" class="nav-link ${currentPage === id ? 'active' : ''}" ${currentPage === id ? 'aria-current="page"' : ''}>${icon(ico)}<span>${label}</span>${id === 'support' && (state.tickets || []).some(t => t.status === 'open') ? `<span class="count">${state.tickets.filter(t => t.status === 'open').length}</span>` : ''}</a>`).join('');
}
function mobileNav() {
  const shortcuts = [['dashboard','Painel','grid'],['products','Boxes','products'],
    ['wallets','Carteiras','wallet'],['network','Rede','people']];
  return `<nav class="quick-nav" aria-label="Atalhos do cockpit">${shortcuts.map(([id,label,glyph]) =>
    `<a href="#${id}" ${currentPage===id?'aria-current="page"':''}>${icon(glyph)}<span>${label}</span></a>`).join('')}</nav>`;
}

function sceneMarkup(scene, paint = 'd92b36') {
  return `<div class="paddock-scene scene-${scene}" data-scene="${scene}" data-paint="${paint}" aria-hidden="true"><canvas></canvas></div>`;
}

function racePanel() {
  const now = Date.now();
  const race = raceCalendar.find(item => Date.parse(item.starts || item.day + 'T23:59:59-03:00') > now);
  const raceDay = race?.day ? new Intl.DateTimeFormat('pt-BR', { dateStyle:'long',timeZone:'UTC' }).format(new Date(race.day)) : '';
  const milestones = [
    ['No grid', 'Conta criada', true],
    ['Primeira volta', 'Primeiro pacote ativado', Boolean(state.packages?.length)],
    ['Equipe formada', 'Primeiro cadastro na rede', Number(state.network?.total) > 0],
    ['Bandeira quadriculada', 'Primeiro ciclo concluído', state.packages?.some(item => item.status === 'closed')]
  ];
  return `<section class="paddock-grid" aria-label="Paddock e conquistas">
    <article class="race-feature">
      <div class="paddock-label">Calendário de corridas</div>
      <h2>${race ? esc(race.name) : 'Calendário em atualização'}</h2>
      ${race ? `<p>${[race.round,race.circuit,race.detail || raceDay].filter(Boolean).map(esc).join(' · ')}</p>
        ${race.starts ? `<strong class="race-timer" data-race-countdown="${race.starts}">Aguardando horário</strong>` : '<p>Horário da largada a confirmar.</p>'}
        <a href="${race.source}" target="_blank" rel="noopener noreferrer">Ver programação ${icon('arrow')}</a>` : ''}
    </article>
    <article class="paddock-card"><div class="paddock-label">Campeonato de pilotos · 2026</div><h2>Classificação</h2>
      <ol class="standings-list">${driverStandings.map(([name,points], index) => `<li><span class="standing-position">${String(index+1).padStart(2,'0')}</span><strong>${name}</strong><span>${points} pts</span></li>`).join('')}</ol>
      <a href="https://www.formula1.com/en/results/2026/drivers" target="_blank" rel="noopener noreferrer">Fonte oficial · 03/12/2026 ${icon('arrow')}</a>
    </article>
    <article class="paddock-card"><div class="paddock-label">Seu progresso</div><h2>Conquistas</h2>
      <ul class="milestones">${milestones.map(([name,description,done]) => `<li><span class="milestone-icon ${done?'earned':''}">${icon(done?'check':'lock')}</span><span><strong>${name}</strong><small>${description}</small></span><span class="sr-only">${done?'Concluída':'Pendente'}</span></li>`).join('')}</ul>
    </article>
  </section>`;
}
function render() {
  if (!state) return;
  if (currentPage === 'admin' && state.user.role !== 'admin') currentPage = 'dashboard';
  if (![...pages.map(x => x[0]), 'account', 'admin'].includes(currentPage)) currentPage = 'dashboard';
  const content = ({ dashboard, products: productsPage, wallets: walletsPage, deposit: depositPage, withdraw: withdrawPage, network: networkPage, codes: codesPage, support: supportPage, account: accountPage, admin: adminPage })[currentPage]();
  const entering = renderedPage !== currentPage;
  renderedPage = currentPage;
  app.innerHTML = `<aside class="sidebar" aria-label="Navegação principal">${brand()}<div class="eyebrow nav-group">SEU COCKPIT</div><nav>${nav()}</nav><div class="nav-group">CONTA</div><a class="nav-link ${currentPage === 'account' ? 'active' : ''}" href="#account">${icon('user')}<span>Minha conta</span></a>${state.user.role === 'admin' ? `<a class="nav-link ${currentPage === 'admin' ? 'active' : ''}" href="#admin">${icon('admin')}<span>Administração</span></a>` : ''}<div class="sidebar-bottom"><p>Sistema operacional · Horário de Brasília.</p></div></aside><div class="app-body"><header class="topbar"><div class="topbar-left">${button(icon('menu'), 'menu', 'aria-label="Abrir navegação"', 'icon-only ghost mobile-menu')}<span>COCKPIT</span><span class="muted">/</span><span>${esc(pages.find(x => x[0] === currentPage)?.[1] || (currentPage === 'admin' ? 'Administração' : 'Minha conta'))}</span></div><div class="topbar-right"><span class="small muted clock-label" data-current-clock>${date(state.now)} · BRT</span>${consolidated() ? button('Alertas', 'notifications', 'aria-label="Ver alertas"', 'small ghost') : ''}${button(icon('refresh'), 'refresh', 'title="Atualizar dados" aria-label="Atualizar dados"', 'icon-only ghost')}<a class="avatar" href="#account" aria-label="Minha conta">${esc(initials(state.user.name))}</a><div class="user-name">${esc(state.user.name)}<small>${state.user.role === 'admin' ? 'Administrador' : 'Participante'}</small></div>${button(icon('exit'), 'logout', 'title="Sair" aria-label="Sair da conta"', 'icon-only ghost')}</div></header><main class="main ${entering?'route-enter':''}" id="main">${environmentBanner()}${content}<footer class="page-footer"><span>FÓRMULA 1 WORLD / PAINEL OPERACIONAL</span><span>Horário de Brasília · ${'Integração com provedor Pix'}</span></footer></main>${mobileNav()}</div>`;
  updateWithdrawalPreview();
  updateClocks();
}

function heading(eyebrow, title, subtitle, actions = '') { return `<div class="page-heading"><div><div class="eyebrow">${eyebrow}</div><h1>${title}</h1><p>${subtitle}</p></div>${actions ? `<div class="heading-actions">${actions}</div>` : ''}</div>`; }
function walletCards() {
  const w = state.wallets || {};
  return `<div class="grid wallet-grid"><section class="card wallet-card"><div class="wallet-top"><span class="wallet-label">Carteira de Compra</span>${icon('wallet')}</div><div class="wallet-value mono">${money(w.purchase)}</div><div class="wallet-foot"><span>Disponível para comprar</span><span>Sem saque</span></div><div class="wallet-links"><a href="#deposit">Depositar ↗</a><a href="#products">Ver produtos ↗</a></div></section><section class="card wallet-card featured"><div class="wallet-top"><span class="wallet-label">${consolidated() ? 'Carteira de Rendimentos' : 'Carteira de Dividendos'}</span>${icon('products')}</div><div class="wallet-value mono">${money(w.dividends)}</div><div class="wallet-foot"><span>Saldo liberado</span><span>${icon('lock')} ${money(w.blocked)} bloqueados</span></div><div class="wallet-links"><a href="#withdraw">Solicitar saque ↗</a><a href="#wallets">Ver ciclos ↗</a></div></section><section class="card wallet-card"><div class="wallet-top"><span class="wallet-label">Carteira de Equipe</span>${icon('people')}</div><div class="wallet-value mono">${money(w.team)}</div><div class="wallet-foot"><span>${consolidated() ? 'Comissões Unilevel' : 'Bônus direto e unilevel'}</span><span>Disponível diariamente</span></div><div class="wallet-links"><a href="#network">Minha rede ↗</a><a href="#withdraw">Solicitar saque ↗</a></div></section></div>`;
}
function networkStats() { const n = state.network || {}; return `<div class="card stats-card grid stats-grid"><div class="stat"><p>Cadastros na rede</p><strong>${Number(n.total) || 0}</strong> <small>pessoas</small></div><div class="stat"><p>Participantes ativos</p><strong>${Number(n.active) || 0}</strong> <small>na rede</small></div><div class="stat"><p>Compras da rede · hoje</p><strong>${money(n.todayCents)}</strong></div><div class="stat"><p>Compras da rede · ontem</p><strong>${money(n.yesterdayCents)}</strong></div></div>`; }
function packageCards(packages = state.packages || [], all = false) {
  if (!packages.length) return empty('Seu grid ainda está vazio', 'Escolha um pacote em Produtos. Cada aquisição tem teto e ciclo próprios.', '<a class="button primary small" href="#products">Explorar produtos</a>');
  return `<div class="packages-list">${(all ? packages : packages.slice(0, 5)).map((p, i) => {
    const progress = Math.max(0, Math.min(100, (Number(p.earnedCents) || 0) / (Number(p.capCents) || 1) * 100));
    const blocked = Number(p.blockedCents ?? p.pendingReleaseCents ?? 0);
    const nextCredit = p.status === 'active' ? p.nextAccrualAt : null;
    const nextRelease = p.status === 'active' || blocked > 0 ? p.nextReleaseAt : null;
    return `<article class="card package-card"><div class="package-number">${String(i + 1).padStart(2, '0')}</div><div class="package-details"><h3>${esc(p.productName || 'Pacote')}${p.voucher ? ' <span class="pill">Voucher</span>' : ''}${p.cyclePaused ? ' <span class="pill warning">Ciclo pausado</span>' : ''}</h3><p>${money(p.priceCents)} integral · ${pct(p.dailyRateBps)} / dia · ${esc(String(p.id).slice(0, 8))}</p></div><div class="package-meta"><strong>${money(blocked)}</strong><small>bloqueado neste pacote</small></div><div class="package-progress"><div class="progress-label"><span>${money(p.earnedCents)} contabilizados</span><span>Teto ${money(p.capCents)} · ${progress.toFixed(1).replace('.', ',')}%</span></div><div class="progress" role="progressbar" aria-label="Consumo do teto de ${esc(p.productName)}" aria-valuenow="${Math.round(progress)}" aria-valuemin="0" aria-valuemax="100"><span style="width:${progress}%"></span></div></div><div class="package-cycle">${statusPill(p.status)}${icon('clock')}<span>${nextCredit ? 'Próximo crédito:' : 'Sem novo crédito'}</span>${nextCredit ? `<strong data-countdown="${esc(nextCredit)}">${date(nextCredit)}</strong>` : ''}</div><div class="package-cycle">${icon('lock')}<span>${p.cyclePaused ? 'Liberação congelada · retoma:' : 'Próxima liberação:'}</span>${nextRelease ? `<strong data-countdown="${esc(nextRelease)}">${date(nextRelease)}</strong>` : '<strong>Sem liberação pendente</strong>'}</div></article>`;
  }).join('')}</div>`;
}
function activity(items = state.ledger || []) {
  if (!items.length) return empty('Nenhuma movimentação', 'Suas operações aparecerão aqui com data e origem.');
  return `<div class="activity-list">${items.slice(0, 6).map(x => `<div class="activity-item"><div class="activity-icon">${icon(Number(x.amountCents) >= 0 ? 'down' : 'up')}</div><div class="activity-body"><strong>${esc(x.description || kindName(x.kind))}</strong><small>${esc(labelWallet(x.wallet))} · ${date(x.createdAt)}</small></div><span class="activity-amount ${Number(x.amountCents) >= 0 ? 'positive' : ''}">${Number(x.amountCents) > 0 ? '+' : ''}${money(x.amountCents)}</span></div>`).join('')}</div>`;
}
function referralCard() { return `<section class="card referral-card"><div class="eyebrow red">SUA REDE COMEÇA AQUI</div><h3>Compartilhe seu link</h3><p>O cadastro pelo link mantém o vínculo da indicação. ${consolidated() ? 'Receba comissões de compras da rede enquanto tiver um pacote ativo.' : 'Bônus dependem de qualificação e teto disponível.'}</p><div class="copy-field"><input aria-label="Seu link de indicação" value="${esc(referralLink())}" readonly>${button(icon('copy'), 'copy-ref', 'aria-label="Copiar link de indicação"', 'icon-only')}</div></section>`; }
function communityCard() {
  const links = communityLinks();
  const channels = [['whatsapp','WhatsApp',links.whatsapp],['telegram','Telegram',links.telegram]];
  const actions = channels.map(([key,label,url]) => url
    ? `<a class="button ${key}" href="${esc(url)}" target="_blank" rel="noopener noreferrer">${icon(key)}<span>Entrar no grupo ${label}</span></a>`
    : `<span class="button ${key} is-pending" aria-disabled="true">${icon(key)}<span>${label} · em breve</span></span>`).join('');
  return `<section class="card community-card" aria-label="Grupos oficiais"><div class="community-copy"><div class="eyebrow red">COMUNIDADE OFICIAL</div><h2>Entre no grupo e fique por dentro</h2><p>Avisos da operação, corridas e atendimento direto com a equipe.</p></div><div class="community-actions">${actions}</div></section>`;
}
function cyclePauseBanner() {
  const pause = state.cyclePause;
  if (!pause?.active) return '';
  return `<div class="info-box warning"><strong>Ciclo pausado.</strong> Os créditos diários e as liberações pendentes estão congelados até ${date(pause.resumedAt)}. O saldo já disponível continua sujeito às regras normais de saque.</div>`;
}
function dashboard() {
  const name = String(state.user.name || '').split(' ')[0];
  const packages = state.packages || [];
  return `${heading('VISÃO GERAL / SEU COCKPIT', `Olá, ${esc(name)}.`, 'Acompanhe seus saldos, pacotes e cada movimento da sua rede.', '<a class="button primary" href="#products">'+icon('products')+'<span>Explorar boxes</span></a>')}${cyclePauseBanner()}${communityCard()}${racePanel()}${walletCards()}${networkStats()}<div class="dashboard-columns"><section><div class="section-heading"><h2>Meus pacotes</h2><span class="muted">${packages.filter(p => p.status === 'active').length} ativos / ${packages.length} aquisições</span></div>${packageCards(packages)}${packages.length > 5 ? '<a class="button ghost wide space-top" href="#wallets">Ver todos os pacotes</a>' : ''}</section><aside><section class="card"><div class="card-header"><h3>Últimas movimentações</h3><a class="text-link small" href="#wallets">Extrato</a></div>${activity()}</section>${referralCard()}</aside></div>`;
}
function productsPage() {
  const intro = consolidated() ? 'Confira as condições de cada plano. A taxa e o teto de cada pacote já estão definidos abaixo.' : 'Compare preços, taxas e ciclos dos pacotes.';
  return `${heading('GARAGEM', 'Explore os boxes.', intro)}<div class="grid products-grid garages">${(state.products || []).map(p => {
    const discount = Number(p.discountBps) || 0;
    const finalPrice = Math.floor(p.priceCents * (10000-discount) / 10000);
    const [title, paint] = garageTeams[p.id] || [p.name, 'd92b36'];
    const soon = comingSoon(p);
    return `<article class="card product-card garage-card${soon?' is-coming-soon':''}" style="--team:#${paint}">
      ${soon?'<span class="coming-ribbon">Em breve</span>':''}
      ${sceneMarkup('garage', paint)}<button type="button" class="garage-spin" data-paddock-spin aria-label="Girar carro da equipe ${esc(title)}">${icon('refresh')} Girar carro</button>
      <div class="garage-details"><div class="garage-meta"><span class="paddock-label">${garageTeams[p.id]?'Equipe':'Pacote'}</span>${soon?'<span class="pill soon">Em breve</span>':p.available?'':'<span class="pill danger">Indisponível</span>'}</div>
        <h2>${esc(title)}</h2>${title===p.name?'':`<p class="garage-package">Pacote ${esc(p.name)}</p>`}
        <div class="price mono">${discount?`<span class="old-price">${money(p.priceCents)} · ${pct(discount)} de desconto</span>`:''}${money(finalPrice)}</div>
        <dl class="product-facts"><div><dt>Taxa diária</dt><dd>${pct(p.dailyRateBps)}</dd></div><div><dt>Crédito diário</dt><dd>${money(Math.floor(p.priceCents * p.dailyRateBps / 10000))}</dd></div><div><dt>Teto · 200%</dt><dd>${money(p.priceCents * 2)}</dd></div><div><dt>Liberação</dt><dd>A cada 144 h · 6 dias</dd></div></dl>
        ${soon?button('Em breve', 'buy', 'disabled', 'primary wide'):button(`Revisar compra ${icon('arrow')}`, 'buy', `data-id="${esc(p.id)}" ${p.available ? '' : 'disabled'}`, 'primary wide')}
      </div></article>`;
  }).join('')}</div>`;
}
function ledgerTable(items, showUser = false) {
  if (!items.length) return empty('Nenhum lançamento neste filtro', 'As movimentações ficam registradas por origem, carteira e data.');
  return `<div class="table-wrap"><table><thead><tr>${showUser?'<th>Participante</th>':''}<th>Operação</th><th>Carteira</th><th>Valor</th><th>Data · Brasília</th><th>Referência</th></tr></thead><tbody>${items.map(x => `<tr>${showUser?`<td>${esc(userLabel(x.userId))}</td>`:''}<td class="wrap">${esc(x.description || kindName(x.kind))}<span class="sub">${esc(kindName(x.kind))}</span></td><td>${esc(labelWallet(x.wallet))}</td><td class="mono ${Number(x.amountCents) >= 0 ? 'positive' : ''}">${Number(x.amountCents) > 0 ? '+' : ''}${money(x.amountCents)}</td><td>${date(x.createdAt)}</td><td class="muted small">${esc(String(x.id).slice(0, 12))}</td></tr>`).join('')}</tbody></table></div>`;
}
function walletsPage() {
  const items = (state.ledger || []).filter(x => ledgerFilter === 'all' || x.wallet === ledgerFilter || ledgerFilter === 'dividends' && x.wallet === 'blocked');
  return `${heading('CARTEIRAS / HISTÓRICO', 'Cada saldo, com sua origem.', 'Saldo bloqueado não pode ser usado em compras ou saques.')}${walletCards()}<div class="info-box">${money(state.wallets?.reserved)} estão reservados em solicitações de saque. Taxas e saques não restauram o teto dos pacotes.</div><section class="space-top"><div class="section-heading"><h2>Extrato de movimentações</h2><span class="muted">${items.length} registros</span></div><div class="filters" style="margin-bottom:15px">${[['all','Todas'],['purchase','Compra'],['dividends','Dividendos'],['team','Equipe']].map(([v,l])=>`<button class="filter ${ledgerFilter===v?'active':''}" data-action="ledger-filter" data-filter="${v}">${l}</button>`).join('')}</div><div class="card">${ledgerTable(items)}</div></section><section class="space-top"><div class="section-heading"><h2>Pacotes e ciclos individuais</h2><span class="muted">Teto inclui todos os ganhos brutos</span></div>${packageCards(state.packages || [], true)}</section>`;
}
function chargeTable(charges = state.charges || [], admin = false) {
  if (!charges.length) return empty('Nenhuma cobrança gerada', 'Crie um depósito ou escolha Pix ao comprar um pacote.');
  return `<div class="table-wrap"><table><thead><tr><th>Referência</th>${admin?'<th>Participante</th>':''}<th>Finalidade</th><th>Valor</th><th>Status</th><th>Ação</th></tr></thead><tbody>${charges.map(c => `<tr><td>${esc(String(c.id).slice(0, 10))}<span class="sub">${date(c.createdAt)}</span></td>${admin?`<td>${esc(userLabel(c.userId))}</td>`:''}<td>${['purchase','package'].includes(c.purpose) ? 'Compra de pacote' : 'Depósito em Compra'}</td><td class="mono">${money(c.amountCents)}</td><td>${statusPill(c.status)}</td><td>${`<div class="row-actions">${button('Detalhes', 'charge-details', `data-id="${esc(c.id)}"`, 'small')}${admin && c.status === 'pending' ? button('Aprovar pagamento', 'approve-charge', `data-id="${esc(c.id)}"`, 'small primary') : ''}${!admin && !providerActive() && c.status === 'pending' ? button('Confirmar pagamento', 'confirm-charge', `data-id="${esc(c.id)}"`, 'small') : ''}</div>`}</td></tr>`).join('')}</tbody></table></div>`;
}
function depositPage() {
  return `${heading('DEPÓSITOS / CARTEIRA COMPRA', 'Prepare seu saldo de compra.', 'Depósitos não ativam pacotes nem geram bônus de indicação.')}<div class="columns-two"><section class="card"><div class="card-header"><h2>Novo depósito</h2>${icon('down')}</div><div class="card-body"><form class="form-stack" data-form="deposit">${field('Valor do depósito (R$)', 'amount', {type:'number',attrs:`min="${consolidated() ? 10 : 1}" max="1000000" step="0.01" inputmode="decimal" placeholder="0,00"`,note:consolidated() ? 'Mínimo: R$ 10,00.' : 'Mínimo operacional: R$ 1,00.'})}<div class="summary"><div><span>Destino</span><strong>Carteira de Compra</strong></div><div><span>Uso</span><strong>Apenas comprar pacotes</strong></div></div>${cpfForCharge()}<p class="form-note">${'Confira o valor antes de gerar a cobrança. Após pagar, aguarde a confirmação automática do provedor.'}</p>${chargeCreationNotice()}${formError}<button class="button primary wide" ${canCreatePix() ? '' : 'disabled'}>${'Gerar cobrança Pix'} ${icon('arrow')}</button></form></div></section><section class="card"><div class="card-header"><h2>Cobranças e confirmações</h2><span class="pill ${isSandbox() ? 'warning' : 'success'}">${'PIX'}</span></div>${chargeTable()}</section></div>`;
}
function withdrawalTable(withdrawals = state.withdrawals || [], admin = false) {
  if (!withdrawals.length) return empty('Nenhuma solicitação de saque', 'Pedidos aparecerão aqui com valor bruto, taxa, líquido e status.');
  return `<div class="table-wrap"><table><thead><tr>${admin ? '<th>Participante</th>' : ''}<th>Carteira / data</th><th>Bruto</th><th>Taxa</th><th>Líquido</th><th>Status</th>${admin ? '<th>Ações</th>' : ''}</tr></thead><tbody>${withdrawals.map(w => `<tr>${admin ? `<td>${esc(w.userName || w.userId || w.user_id || '—')}<span class="sub">CPF ${esc(w.cpf || '—')}</span></td>` : ''}<td>${esc(labelWallet(w.wallet))}<span class="sub">${date(w.createdAt)}</span></td><td class="mono">${money(w.grossCents)}</td><td class="mono">${money(w.feeCents)}</td><td class="mono">${money(w.netCents)}</td><td>${statusPill(w.status)}</td>${admin ? `<td>${['pending','approved','reserved','processing'].includes(w.status) ? `<div class="row-actions">${isSandbox() ? (consolidated() && w.status === 'pending' ? button('Aprovar','admin-withdraw',`data-id="${esc(w.id)}" data-status="approved"`,'small') : button('Marcar pago','admin-withdraw',`data-id="${esc(w.id)}" data-status="paid"`,'small')) + button('Rejeitar','admin-withdraw',`data-id="${esc(w.id)}" data-status="rejected"`,'small danger') : ''}${button('Cancelar e devolver','cancel-withdrawal',`data-id="${esc(w.id)}"`,'small')}</div>` : w.status === 'paid' ? `<div class="row-actions">${button('Compensar parcela','compensate-withdrawal',`data-id="${esc(w.id)}" data-user="${esc(w.userId)}"`,'small')}</div>` : '—'}</td>` : ''}</tr>`).join('')}</tbody></table></div>`;
}
function withdrawPage() {
  const cpf = state.user.cpf || '';
  return `${heading('SAQUES / SOLICITAÇÕES', 'Revise. Solicite. Acompanhe.', consolidated() ? 'Todos os dias, das 10h às 17h de Brasília. Intervalo de seis dias entre pedidos.' : 'Janela das 12h às 18h de Brasília. Prazo cadastrado de até 36 horas após o pedido.')}<div class="columns-two"><section class="card"><div class="card-header"><h2>Solicitar saque</h2>${icon('up')}</div><div class="card-body"><form class="form-stack" data-form="withdraw"><label class="field">Carteira de origem<select name="wallet" id="withdraw-wallet"><option value="dividends">${consolidated() ? 'Rendimentos' : 'Dividendos'} · ${money(state.wallets?.dividends)} liberados</option><option value="team">Equipe · ${money(state.wallets?.team)} disponíveis</option></select></label>${field('Valor bruto (R$)','amount',{type:'number',attrs:`id="withdraw-amount" min="${consolidated() ? 10 : 25}" step="0.01" inputmode="decimal"`})}${field('CPF · chave Pix','cpf',{value:cpf,attrs:`inputmode="numeric" maxlength="14" autocomplete="off" ${cpf ? 'readonly' : ''}`,note:cpf?'Para alterar seu CPF, abra um ticket no Suporte.':'Cadastre o CPF do titular no primeiro saque.'})}<div class="summary" id="withdraw-preview"><div><span>Valor solicitado</span><strong data-preview="gross">R$ 0,00</strong></div><div><span>Taxa <span data-preview="rate">${consolidated() ? 0 : 7}%</span></span><strong data-preview="fee">R$ 0,00</strong></div><div class="total"><span>${'Valor líquido'}</span><strong data-preview="net">R$ 0,00</strong></div></div><p class="form-note">Mínimo bruto de R$ ${consolidated() ? 10 : 25}. O valor bruto será reservado na confirmação. ${'O Pix de saída é enviado automaticamente após a confirmação.'}</p>${formError}<button class="button primary wide">Revisar solicitação ${icon('arrow')}</button></form></div></section><section><div class="info-box warning"><strong>Horário operacional</strong><p>${consolidated() ? 'Todos os dias, das 10h00 até antes das 17h00, no horário de Brasília. Os seis dias são contados do último pedido, mesmo entre carteiras.' : 'De 12h00 (inclusive) a 18h00 (exclusive), no horário de Brasília.'} Fora da janela, o saldo permanece disponível. ${'O horário é verificado pelo servidor.'}</p></div><section class="card"><div class="card-header"><h2>Meus pedidos</h2><span class="muted small">${money(state.wallets?.reserved)} reservados</span></div>${withdrawalTable()}</section></section></div>`;
}
function updateWithdrawalPreview() {
  const form = document.querySelector('[data-form="withdraw"]');
  if (!form) return;
  const gross = Math.max(0, Math.round(Number(form.elements.amount.value || 0) * 100));
  const rate = consolidated() ? 0 : form.elements.wallet.value === 'dividends' ? 7 : 5;
  const fee = Math.floor(gross * rate / 100);
  for (const [key,value] of Object.entries({gross:money(gross),rate:`${rate}%`,fee:money(fee),net:money(gross-fee)})) form.querySelector(`[data-preview="${key}"]`).textContent = value;
}
function networkPage() {
  const members = state.network?.members || [];
  return `${heading('REDE / HIERARQUIA', 'Uma visão de toda a sua rede.', consolidated() ? 'Cadastros e ativos da rede. Unilevel até o décimo nível.' : 'Cadastros e ativos da rede. Unilevel limitado a seis níveis.')}${networkStats()}${referralCard()}<div class="level-legend">${(state.unilevelRates?.map(rate => rate / 100) || [10,8,6,4,2,1]).map((p,i)=>`<span>${i+1}º nível <strong>${p}%</strong></span>`).join('')}</div><div class="info-box">${consolidated() ? 'A comissão incide sobre o valor pago na compra do indicado. Cada beneficiário precisa ter um pacote ativo no momento da compra. Comissões inelegíveis são perdidas no próprio nível.' : 'O bônus exige um pacote ativo individual de valor igual ou superior ao pacote gerador.'}</div><div class="table-controls"><input type="search" class="search-input" id="network-search" aria-label="Buscar pessoa na rede" placeholder="${usesSupabase()?'Buscar por nível ou situação…':'Buscar nome ou telefone na rede…'}"><span class="small muted">${members.length} participantes</span></div><section class="card"><div class="card-header"><h2>Árvore de participantes</h2><span class="pill">Todos os níveis</span></div>${members.length ? `<div id="network-members">${members.map(m=>`<div class="network-row" data-network-text="${esc(`${m.name} ${m.phone || ''} nível ${m.depth} ${m.active?'ativo':'inativo'}`.toLocaleLowerCase('pt-BR'))}"><span class="branch" aria-hidden="true">${'· '.repeat(Math.min(12,Math.max(0,(Number(m.depth)||1)-1)))}└</span><span class="avatar">${esc(initials(m.name))}</span><div class="network-person"><strong>${esc(m.name)}</strong><small>${m.phone?`${esc(m.phone)} · `:''}Nível ${Number(m.depth)||1} · Indicador ${esc(String(m.parentId || state.user.id).slice(0,8))}</small></div>${statusPill(m.active?'active':'closed')}</div>`).join('')}</div>` : `<div class="card-body">${empty('Sua rede ainda não tem cadastros','Compartilhe seu link para registrar novas indicações.')}</div>`}</section>${consolidated() ? `<section class="card space-top"><div class="card-header"><h2>Minhas comissões</h2></div>${commissionHistory(state.commissions || [])}</section>` : ''}`;
}
function commissionHistory(entries) {
  if (!entries.length) return '<p class="card-body">Nenhuma comissão apurada.</p>';
  return `<div class="table-wrap"><table><thead><tr><th>Data</th><th>Nível</th><th>Taxa</th><th>Calculado</th><th>Creditado</th><th>Elegibilidade</th></tr></thead><tbody>${entries.map(c=>`<tr><td>${date(c.createdAt)}</td><td>${Number(c.level)}</td><td>${c.rateBps == null ? '—' : pct(c.rateBps)}</td><td>${money(c.requestedCents)}</td><td>${money(c.paidCents)}</td><td>${c.reason === 'unqualified' ? 'Sem pacote ativo' : 'Elegível'}</td></tr>`).join('')}</tbody></table></div>`;
}
function codesPage() {
  return `${heading('CÓDIGOS / CRÉDITOS', 'Um crédito para seu próximo pacote.', 'Códigos válidos creditam exclusivamente a carteira de Compra.')}<div class="columns-two"><section class="card"><div class="card-header"><h2>Resgatar código</h2>${icon('code')}</div><div class="card-body"><form class="form-stack" data-form="redeem">${field('Código promocional','code',{attrs:'maxlength="50" autocomplete="off" placeholder="DIGITE SEU CÓDIGO"'})}<p class="form-note">Um resgate por conta para cada código, sujeito à validade e ao limite global de pessoas. Crédito sem saque e sem consumo de teto.</p>${formError}<button class="button primary wide">Resgatar código ${icon('arrow')}</button></form></div></section><section class="card"><div class="card-header"><h2>Créditos promocionais no extrato</h2></div>${activity((state.ledger || []).filter(x=>['code','promo','code_redemption','promo_code','redeem'].includes(x.kind)))}</section></div>`;
}
function ticketCards(tickets = state.tickets || [], admin = false) {
  if (!tickets.length) return `<div class="card-body">${empty('Nenhum ticket por aqui','Abra uma solicitação para esclarecer dúvidas ou pedir alteração do CPF.')}</div>`;
  return tickets.map(t=>`<article class="ticket"><div class="ticket-head"><h3>${esc(t.subject)}</h3>${statusPill(t.status)}</div><p>${esc(t.message)}</p><small>Protocolo ${esc(String(t.id).slice(0,12))} · ${date(t.createdAt)}${admin?` · Conta ${esc(t.userName||t.userId||t.user_id||'—')}`:''}</small>${t.reply?`<div class="ticket-reply"><strong class="small">Resposta do suporte</strong><p>${esc(t.reply)}</p></div>`:''}${admin?`<div class="row-actions space-top">${button('Responder / atualizar','reply-ticket',`data-id="${esc(t.id)}"`,'small')}</div>`:''}</article>`).join('');
}
function supportPage() {
  return `${heading('SUPORTE / ATENDIMENTO', 'Como podemos ajudar?', 'Abra e acompanhe seus tickets. Alterações de CPF passam pelo suporte.')}${communityCard()}<div class="columns-two"><section class="card"><div class="card-header"><h2>Abrir ticket</h2>${icon('support')}</div><div class="card-body"><form class="form-stack" data-form="ticket">${field('Assunto','subject',{attrs:'minlength="3" maxlength="150" placeholder="Ex.: alteração de CPF"'})}<label class="field">Mensagem<textarea name="message" required minlength="5" maxlength="5000" placeholder="Descreva sua solicitação. Não inclua senhas ou códigos de acesso."></textarea></label>${formError}<button class="button primary wide">Abrir solicitação ${icon('arrow')}</button></form></div></section><section class="card"><div class="card-header"><h2>Meus tickets</h2><span class="pill">${(state.tickets||[]).length}</span></div>${ticketCards()}</section></div>`;
}
function accountPage() {
  const u = state.user;
  return `${heading('CONTA / SEGURANÇA','Seus dados, à vista.','Dados de cadastro e vínculo de indicação.')}<div class="account-grid"><section class="card"><div class="card-header"><h2>Dados da conta</h2>${icon('user')}</div><div class="card-body"><dl class="detail-list">${[['Nome',u.name],['E-mail',u.email],['Telefone',u.phone],['CPF Pix',u.cpf||'Cadastrar no primeiro saque'],['Perfil',u.role==='admin'?'Administrador':'Participante'],['Código de indicação',u.referralCode],['ID da conta',u.id]].map(([k,v])=>`<div><dt>${k}</dt><dd>${esc(v)}</dd></div>`).join('')}</dl><p class="form-note space-top">Para corrigir os dados ou alterar o CPF Pix, abra uma solicitação no suporte.</p><a class="button ghost small space-top" href="#support">Solicitar alteração</a></div></section><section><div class="card"><div class="card-header"><h2>Segurança de acesso</h2>${icon('lock')}</div><div class="card-body"><p class="muted small">A senha atual nunca é exibida. Solicite um link de recuperação para definir uma nova senha. ${esc(authRecoveryText())}</p>${button('Solicitar redefinição de senha','my-recover','','ghost')}</div></div>${referralCard()}</section></div>`;
}

function adminPage() {
  if (!state.admin) return empty('Área administrativa indisponível','A conta atual não recebeu dados administrativos.');
  const a = state.admin;
  const tabs = [['overview','Operação'],['users','Usuários'],['products','Produtos'],['finance','Financeiro'],['cycles','Ciclos'],['network','Rede e comissões'],['withdrawals','Saques'],['codes','Códigos'],['support','Tickets'],['community','Comunidade'],['audit','Auditoria']];
  return `${heading('ADMINISTRAÇÃO / CONTROLE','Visão de operação.','Gerencie a operação com rastreabilidade de cada alteração.')}<div class="admin-banner">ACESSO ADMINISTRATIVO · Alterações são atribuídas à sua conta. ${'Cobranças e saques dependem da confirmação do provedor.'}</div><div class="tabs" role="tablist" aria-label="Áreas administrativas">${tabs.map(([id,label])=>`<button class="tab ${adminTab===id?'active':''}" role="tab" aria-selected="${adminTab===id}" data-action="admin-tab" data-tab="${id}">${label}</button>`).join('')}</div>${({overview:adminOverview,users:adminUsers,products:adminProducts,finance:adminFinance,cycles:adminCycles,network:adminNetwork,withdrawals:()=>`${state.payoutsEnabled?'':'<div class="info-box">Saque automático desligado. Aprove a solicitação, pague o Pix pelo painel do provedor usando o CPF exibido e registre como pago: a reserva é baixada e o saque fica concluído.</div>'}<section class="card"><div class="card-header"><h2>Solicitações de todos os participantes</h2></div>${withdrawalTable(a.withdrawals||[],true)}</section>`,codes:adminCodes,support:()=>`<section class="card"><div class="card-header"><h2>Fila de atendimento</h2></div>${ticketCards(a.tickets||[],true)}</section>`,community:adminCommunity,audit:adminAudit})[adminTab]()}`;
}
function adminCommunity() {
  const links = communityLinks();
  return `<div class="info-box">Os links aparecem nos botões "Grupos oficiais" do painel do participante e da página de suporte. Cada salvamento fica registrado na auditoria.</div><section class="card"><div class="card-header"><h2>Links dos grupos oficiais</h2>${icon('people')}</div><div class="card-body"><form class="form-stack" data-form="admin-community">${field('Convite do WhatsApp','whatsapp',{required:false,value:links.whatsapp,attrs:'maxlength="300" placeholder="https://chat.whatsapp.com/..."'})}${field('Convite do Telegram','telegram',{required:false,value:links.telegram,attrs:'maxlength="300" placeholder="https://t.me/..."'})}<p class="form-note">Somente links https do WhatsApp ou Telegram. Campo vazio mantém o botão correspondente como "em breve".</p>${formError}<button class="button primary">Salvar links</button></form></div></section><div class="space-top">${communityCard()}</div>`;
}
function adminOverview() {
  const a = state.admin;
  const m = a.metrics || {};
  const todayCards = `<div class="grid stats-grid space-top" style="margin-top:-4px">${[
    ['COMPRAS HOJE', money(m.todayPurchasesCents), `${Number(m.todayPurchases) || 0} aquisições no dia`],
    ['SAQUES HOJE', money(m.todayWithdrawalsCents), `${Number(m.todayWithdrawals) || 0} pedidos no dia`],
    ['FATURAS PENDENTES', String(Number(m.pendingCharges) || 0), `${money(m.pendingChargesCents)} aguardando pagamento`],
    ['VOLUME TOTAL', money(m.purchasesCents), `${Number(m.packages) || 0} aquisições confirmadas`]
  ].map(([label, value, note]) => `<section class="card card-body"><div class="eyebrow">${label}</div><div class="wallet-value">${value}</div><span class="small muted">${note}</span></section>`).join('')}</div>${(a.cyclePauses||[]).filter(p=>p.active).length ? `<div class="info-box warning"><strong>Ciclos pausados.</strong> ${(a.cyclePauses||[]).filter(p=>p.active).length} pausa(s) ativa(s) congelam créditos e liberações. Acompanhe em Ciclos.</div>` : ''}`;
  return `<div class="grid stats-grid"><section class="card card-body"><div class="eyebrow">PARTICIPANTES</div><div class="wallet-value">${(a.users||[]).length}</div><span class="small muted">Contas registradas</span></section><section class="card card-body"><div class="eyebrow">SAQUES EM FILA</div><div class="wallet-value">${(a.withdrawals||[]).filter(x=>['pending','approved','reserved','processing'].includes(x.status)).length}</div><span class="small muted">Pendentes de resultado</span></section><section class="card card-body"><div class="eyebrow">TICKETS ABERTOS</div><div class="wallet-value">${(a.tickets||[]).filter(x=>x.status==='open').length}</div><span class="small muted">Aguardando atendimento</span></section><section class="card card-body"><div class="eyebrow">CÓDIGOS</div><div class="wallet-value">${(a.codes||[]).length}</div><span class="small muted">Cadastrados no ambiente</span></section></div>${todayCards}<section class="card"><div class="card-header"><h2>Operações recentes</h2><span class="pill">Auditadas</span></div>${auditItems((a.audit||[]).slice(0,10))}</section>${isSandbox() ? `<section class="clock-panel"><h3>${icon('clock')} Avanço de processamento</h3><p>Horário atual: <strong>${date(state.now)} · Brasília</strong>. Avançar processa créditos diários, comissões e liberações vencidas. O avanço é persistido no ambiente.</p><form data-form="admin-tick" class="clock-form">${field('Avançar quantas horas?','advanceHours',{type:'number',value:24,attrs:'min="1" max="8760" step="1"'})}<button class="button">Revisar avanço</button>${formError}</form></section>` : '<div class="info-box warning space-top">O avanço manual de processamento fica desativado neste ambiente integrado.</div>'}`;
}
function adminUsers() {
  const users = state.admin.users || [];
  const vouchers = new Set((state.admin.packages || []).filter(p => p.voucher).map(p => p.userId));
  return `<div class="table-controls"><input type="search" class="search-input" id="admin-user-search" placeholder="Buscar nome, e-mail ou ID…" aria-label="Buscar usuário"><span class="small muted">${users.length} contas</span></div><section class="card"><div class="table-wrap"><table><thead><tr><th>Nome / ID</th><th>Contato</th><th>Perfil</th><th>Ações</th></tr></thead><tbody>${users.map(u=>`<tr data-user-text="${esc(`${u.name} ${u.email} ${u.id}`.toLocaleLowerCase('pt-BR'))}"><td>${esc(u.name)}<span class="sub">${esc(String(u.id).slice(0,12))}</span></td><td>${esc(u.email)}<span class="sub">${esc(u.phone)}</span></td><td><span class="pill">${u.role==='admin'?'Admin':'Participante'}</span>${vouchers.has(u.id)?'<span class="pill">Voucher</span>':''}</td><td><div class="row-actions">${button('Acessar conta','inspect-user',`data-id="${esc(u.id)}"`,'small')}${button('Editar','edit-user',`data-id="${esc(u.id)}"`,'small')}${button('Ativar voucher','voucher-user',`data-id="${esc(u.id)}"`,'small')}${isSandbox() ? button('Ajustar saldo','adjust-user',`data-id="${esc(u.id)}"`,'small') : ''}${button('Redefinir acesso','recover-user',`data-id="${esc(u.id)}"`,'small ghost')}</div></td></tr>`).join('')}</tbody></table></div></section>`;
}
function adminProducts() {
  if (consolidated()) {
    return `<div class="info-box">Alterações valem para novas aquisições. Os ciclos já iniciados conservam suas condições registradas.</div><div class="admin-products">${state.products.map(p=>`<form class="card admin-product" data-form="admin-product" data-id="${esc(p.id)}">${field('Nome','name',{value:p.name,attrs:'maxlength="80"'})}${field('Preço integral (R$)','price',{type:'number',value:(p.priceCents/100).toFixed(2),attrs:'min="0.01" step="0.01"'})}${field('Taxa diária (%)','rate',{type:'number',value:p.dailyRateBps/100,attrs:'min="0.01" max="100" step="0.01"'})}<label class="inline-check" title="${comingSoon(p)?'Em breve: a compra deste pacote está bloqueada pelo servidor.':'Disponível para venda'}"><input type="checkbox" name="available" ${p.available?'checked':''}>Disponível</label><button class="button small">Salvar</button>${formError}</form>`).join('')}</div>`;
  }
  return `<div class="info-box">Alterações valem para novas aquisições. Pacotes já comprados conservam o preço integral, a taxa e o teto registrados na ativação (regra provisória D07).</div><section class="card card-body" style="margin-bottom:20px"><h3>Desconto em vários produtos</h3><form data-form="admin-bulk-discount" class="form-stack"><div class="filters">${state.products.map(p=>`<label class="inline-check"><input type="checkbox" name="products" value="${esc(p.id)}" checked>${esc(p.name)}</label>`).join('')}</div><div class="clock-form">${field('Desconto (%)','discount',{type:'number',value:0,attrs:'min="0" max="100" step="0.01"'})}<button class="button">Revisar desconto nos selecionados</button></div>${formError}</form></section><div class="admin-products">${(state.products||[]).map(p=>`<form class="card admin-product" data-form="admin-product" data-id="${esc(p.id)}">${field('Nome','name',{value:p.name,attrs:'maxlength="80"'})}${field('Preço integral (R$)','price',{type:'number',value:(p.priceCents/100).toFixed(2),attrs:'min="0.01" step="0.01"'})}${field('Taxa diária (%)','rate',{type:'number',value:p.dailyRateBps/100,attrs:'min="0.01" max="100" step="0.01"'})}${field('Desconto (%)','discount',{type:'number',value:(p.discountBps||0)/100,attrs:'min="0" max="100" step="0.01"'})}<label class="inline-check" title="${comingSoon(p)?'Em breve: a compra deste pacote está bloqueada pelo servidor.':'Disponível para venda'}"><input type="checkbox" name="available" ${p.available?'checked':''}>Disponível</label><button class="button small">Salvar</button>${formError}</form>`).join('')}</div>`;
}
function userLabel(id) {const u=(state.admin?.users||[]).find(x=>x.id===id);return u?u.name:String(id||'—').slice(0,12);}
function adminFinance() {
  const a=state.admin;
  return `<div class="info-box">${''}Aquisições registram preço integral, desconto, valor efetivamente pago e origem. Consulte uma conta em Usuários para ver seus detalhes completos.</div><section class="card"><div class="card-header"><h2>Saldos por participante</h2></div><div class="table-wrap"><table><thead><tr><th>Participante</th><th>Compra</th><th>Dividendos</th><th>Bloqueado</th><th>Equipe</th><th>Reservado</th></tr></thead><tbody>${(a.users||[]).map(u=>`<tr><td>${esc(u.name)}</td>${['purchase','dividends','blocked','team','reserved'].map(w=>`<td class="mono">${money(u.wallets?.[w])}</td>`).join('')}</tr>`).join('')}</tbody></table></div></section><section class="card space-top"><div class="card-header"><h2>Compras confirmadas e tetos</h2><span class="pill">${(a.packages||[]).length} aquisições</span></div>${(a.packages||[]).length?`<div class="table-wrap"><table><thead><tr><th>Conta / pacote</th><th>Preço integral</th><th>Desconto</th><th>Pago</th><th>Origem</th><th>Teto consumido</th><th>Status / ativação</th></tr></thead><tbody>${a.packages.map(p=>`<tr><td>${esc(p.productName)}<span class="sub">${esc(userLabel(p.userId))} · ${esc(String(p.id).slice(0,8))}</span></td><td class="mono">${money(p.priceCents)}</td><td>${pct(p.discountBps)}</td><td class="mono">${p.voucher?'Voucher':money(p.paidCents)}</td><td>${p.voucher?'Voucher sem cobrança':esc(p.paymentSource==='pix'?'Pix':labelWallet(p.paymentSource))}</td><td>${money(p.earnedCents)} / ${money(p.capCents)}</td><td>${statusPill(p.status)}<span class="sub">${date(p.activatedAt)}</span></td></tr>`).join('')}</tbody></table></div>`:`<div class="card-body">${empty('Sem compras confirmadas','As aquisições de toda a operação aparecerão aqui.')}</div>`}</section><section class="card space-top"><div class="card-header"><h2>Faturas geradas (Pix)</h2><span class="small muted">Aprove manualmente quando o pagamento for confirmado fora do webhook</span></div>${chargeTable(a.charges||[], true)}</section><section class="card space-top"><div class="card-header"><h2>Movimentações de toda a operação</h2><span class="small muted">Até 1.000 registros recentes</span></div>${ledgerTable(a.ledger||[],true)}</section><section class="card space-top"><div class="card-header"><h2>Consumo dos tetos por evento</h2></div>${(a.capAllocations||[]).length?`<div class="table-wrap"><table><thead><tr><th>Pacote</th><th>Origem</th><th>Consumo bruto</th><th>Data</th><th>Evento</th></tr></thead><tbody>${a.capAllocations.map(c=>`<tr><td>${esc(String(c.packageId).slice(0,12))}</td><td>${esc(kindName(c.kind))}</td><td>${money(c.amountCents)}</td><td>${date(c.createdAt)}</td><td>${esc(String(c.eventKey).slice(0,28))}</td></tr>`).join('')}</tbody></table></div>`:`<div class="card-body">${empty('Nenhum consumo contabilizado','Créditos financeiros consumirão os tetos correspondentes.')}</div>`}</section>`;
}
function adminCycles() {
  const a = state.admin;
  const pauses = a.cyclePauses || [];
  const compensations = a.compensations || [];
  const users = a.users || [];
  const packages = a.packages || [];
  const activePauses = pauses.filter(p => p.active);
  const userOptions = users.map(u => `<option value="${esc(u.id)}" data-user-text="${esc(`${u.name} ${u.email} ${u.id}`.toLocaleLowerCase('pt-BR'))}">${esc(u.name)} · ${esc(u.email)}</option>`).join('');
  const packageOptions = packages.map(p => `<option value="${esc(p.id)}" data-package-user="${esc(p.userId)}">${esc(p.productName)} · ${esc(userLabel(p.userId))} · ${money(p.priceCents)}</option>`).join('');
  const pauseTable = pauses.length
    ? `<div class="table-wrap"><table><thead><tr><th>Escopo</th><th>Início</th><th>Fim previsto</th><th>Motivo</th><th>Situação</th><th>Ações</th></tr></thead><tbody>${pauses.map(p => `<tr><td>${p.scope === 'all' ? 'Todos os usuários' : esc(userLabel(p.userId))}<span class="sub">${esc(String(p.id).slice(0, 8))}</span></td><td>${date(p.startsAt)}</td><td>${date(p.endsAt)}</td><td class="wrap">${esc(p.reason)}</td><td>${p.active ? '<span class="pill warning">Ciclo pausado</span>' : `<span class="pill">${p.resumedAt ? 'Retomado' : 'Encerrado'}</span>`}</td><td>${p.active ? button('Retomar ciclos', 'resume-cycles', `data-id="${esc(p.id)}"`, 'small') : '—'}</td></tr>`).join('')}</tbody></table></div>`
    : `<div class="card-body">${empty('Nenhuma pausa registrada', 'O congelamento interrompe créditos e liberações e fica no histórico do admin.')}</div>`;
  const compensationTable = compensations.length
    ? `<div class="table-wrap"><table><thead><tr><th>Conta / Pix</th><th>Origem</th><th>Valor</th><th>Restante</th><th>Liberação vinculada</th><th>Situação</th><th>Ação</th></tr></thead><tbody>${compensations.map(c => `<tr><td>${esc(userLabel(c.userId))}<span class="sub">Pix ${esc(String(c.withdrawalId || '—').slice(0, 8))} · CPF ${esc(c.withdrawalCpf || '—')}</span></td><td>${c.kind === 'commission' ? 'Comissão indevida paga' : 'Rendimento antecipado'}<span class="sub">${esc(c.reason)}</span></td><td class="mono">${money(c.amountCents)}</td><td class="mono">${money(c.remainingCents)}</td><td>${date(c.releaseAt)}</td><td>${statusPill(c.status)}</td><td>${c.status === 'open' ? button('Conciliar', 'settle-compensation', `data-id="${esc(c.id)}"`, 'small') : '—'}</td></tr>`).join('')}</tbody></table></div>`
    : `<div class="card-body">${empty('Nenhuma compensação registrada', 'Saque pago com parcela indevida gera saldo a compensar vinculado ao Pix.')}</div>`;
  return `${a.cycleStorage === 'settings' ? '<div class="info-box"><strong>Registro em configuração.</strong> As pausas e compensações estão gravadas no registro de configuração do banco porque a migration 014 ainda não foi aplicada. O comportamento é o mesmo; ao aplicar a migration o motor passa a usar as tabelas dedicadas.</div>' : ''}<div class="info-box"><strong>${activePauses.length} pausa(s) ativa(s).</strong> A pausa congela o relógio do ciclo, os novos créditos e as liberações pendentes. O saldo já disponível continua sujeito às regras normais de saque. Retomada automática no fim do prazo ou pelo botão Retomar ciclos. Pausas sobrepostas contam o tempo em comum uma única vez.</div><div class="columns-two"><section class="card"><div class="card-header"><h2>Congelar ciclos</h2>${icon('lock')}</div><div class="card-body"><form data-form="admin-freeze" class="form-stack"><div class="filters"><label class="inline-check"><input type="radio" name="scope" value="all" checked>Todos os usuários</label><label class="inline-check"><input type="radio" name="scope" value="user">Usuário específico</label></div><div data-freeze-user hidden><input type="search" class="search-input" id="freeze-user-search" aria-label="Buscar conta para pausar" placeholder="Buscar conta por nome, e-mail ou ID…"><label class="field">Conta<select name="userId" id="freeze-user-select">${userOptions}</select></label></div>${field('Duração em horas', 'hours', { type: 'number', value: 24, attrs: 'min="1" max="8760" step="1"' })}${field('Motivo obrigatório', 'reason', { attrs: 'minlength="5" maxlength="300"', note: 'Fica registrado no histórico do admin com o seu usuário.' })}<p class="form-note">Compras feitas durante a pausa começam a contar na retomada.</p>${formError}<button class="button primary wide">Revisar congelamento</button></form></div></section><section class="card"><div class="card-header"><h2>Pausas registradas</h2><span class="pill">${pauses.length} registros</span></div>${pauseTable}</section></div><section class="card space-top"><div class="card-header"><h2>Regularizar liberação antecipada</h2><span class="small muted">Devolve a parcela ao bloqueio na janela de 144 h do pacote</span></div><div class="card-body"><form data-form="admin-reblock" class="form-stack"><label class="field">Conta<select name="targetUserId" id="reblock-user-select">${userOptions}</select></label><label class="field">Pacote<select name="packageId" id="reblock-package-select">${packageOptions}</select></label><div class="clock-form">${field('Valor a devolver ao bloqueio (R$)', 'amount', { type: 'number', attrs: 'min="0.01" step="0.01"' })}</div>${field('Motivo obrigatório', 'reason', { attrs: 'minlength="5" maxlength="300"', note: 'O ajuste fica no extrato do participante e na auditoria.' })}${formError}<button class="button primary wide">Revisar devolução ao bloqueio</button></form></div></section><section class="card space-top"><div class="card-header"><h2>Saldo a compensar</h2><span class="small muted">Somente a parcela indevida de saque já pago</span></div>${compensationTable}</section>`;
}

function adminNetwork() {
  const a=state.admin;
  const rates = consolidated() ? `<section class="card card-body"><h2>Percentuais Unilevel</h2><form data-form="admin-unilevel" class="form-stack"><div class="grid wallet-grid">${state.unilevelRates.map((rate,index)=>field('Nível '+(index+1)+' (%)','level'+index,{type:'number',value:rate/100,attrs:'min="0" max="100" step="0.01" required'})).join('')}</div>${formError}<button class="button primary">Salvar percentuais</button></form></section>` : '';
  return `${rates}<section class="card"><div class="card-header"><h2>Vínculos de indicação</h2></div><div class="table-wrap"><table><thead><tr><th>Participante</th><th>Indicador</th><th>Código individual</th></tr></thead><tbody>${a.users.map(u=>`<tr><td>${esc(u.name)}<span class="sub">${esc(u.email)}</span></td><td>${u.parentId?esc(userLabel(u.parentId)):'Raiz · sem indicador'}</td><td>${esc(u.referralCode)}</td></tr>`).join('')}</tbody></table></div></section><section class="card space-top"><div class="card-header"><h2>Comissões e perdas</h2><span class="small muted">Até 1.000 registros recentes</span>${consolidated() ? button('Exportar CSV', 'export-commissions', '', 'small') : ''}</div>${(a.commissions||[]).length?`<div class="table-wrap"><table><thead><tr><th>Recebedor / origem</th><th>Tipo / nível</th><th>Calculado</th><th>Creditado</th><th>Perdido</th><th>Motivo</th><th>Data</th></tr></thead><tbody>${a.commissions.map(c=>`<tr><td>${esc(userLabel(c.receiverId))}<span class="sub">${c.rateBps != null ? `${esc(c.productName)} · compra de ${esc(userLabel(c.buyerId))} · ${money(c.purchasePaidCents)} · ${pct(c.rateBps)}` : `Pacote gerador ${esc(String(c.sourcePackageId).slice(0,10))}`}</span></td><td>${esc(kindName(c.kind))}<span class="sub">Nível ${Number(c.level)||1}</span></td><td>${money(c.requestedCents)}</td><td class="positive">${money(c.paidCents)}</td><td>${money(c.lostCents)}<span class="sub">Fração descartada: ${Number(c.fractionNumerator)||0}/10000 centavo</span></td><td class="wrap">${esc(({qualified:'Qualificado',insufficient_package:'Pacote insuficiente',unqualified:'Sem qualificação',no_capacity:'Sem teto disponível',cap_exceeded:'Excedente do teto',paid:'Creditado',ineligible:'Sem qualificação'})[c.reason]||c.reason)}${Number(c.paidCents) > 0 ? (c.reversed ? '<span class="pill">Estornada</span>' : `<div class="row-actions">${button('Estornar','reverse-commission',`data-id="${esc(c.id)}"`,'small')}</div>`) : ''}</td><td>${date(c.createdAt)}</td></tr>`).join('')}</tbody></table></div>`:`<div class="card-body">${empty('Sem comissões apuradas','Indicações diretas e unilevel aparecem após eventos geradores.')}</div>`}</section><section class="card space-top"><div class="card-header"><h2>Resgates de códigos</h2></div>${(a.redemptions||[]).length?`<div class="table-wrap"><table><thead><tr><th>Participante</th><th>Código</th><th>Data</th></tr></thead><tbody>${a.redemptions.map(r=>`<tr><td>${esc(userLabel(r.userId))}</td><td>${esc(a.codes.find(c=>c.id===r.codeId)?.code||r.codeId)}</td><td>${date(r.createdAt)}</td></tr>`).join('')}</tbody></table></div>`:`<div class="card-body">${empty('Nenhum resgate registrado','Créditos promocionais resgatados aparecerão nesta lista.')}</div>`}</section>`;
}
function adminCodes() {
  const codes = state.admin.codes||[];
  return `<div class="columns-two"><section class="card"><div class="card-header"><h2>Criar código</h2></div><div class="card-body"><form data-form="admin-code" class="form-stack">${field('Código','code',{attrs:'maxlength="50" autocomplete="off"'})}${field('Crédito por pessoa (R$)','amount',{type:'number',attrs:'min="0.01" step="0.01"'})}${field('Máximo de pessoas','maxUses',{type:'number',attrs:'min="1" max="1000000" step="1"'})}${field('Validade · horário de Brasília','expiresAt',{type:'datetime-local'})}<label class="inline-check"><input type="checkbox" name="enabled" checked>Liberado para resgate</label>${formError}<button class="button primary">Criar código</button></form></div></section><section class="card"><div class="card-header"><h2>Códigos registrados</h2></div>${codes.length?`<div class="table-wrap"><table><thead><tr><th>Código / validade</th><th>Valor</th><th>Uso / limite</th><th>Liberação</th></tr></thead><tbody>${codes.map(c=>`<tr><td>${esc(c.code)}<span class="sub">${date(c.expiresAt)}</span></td><td>${money(c.amountCents)}</td><td>${Number(c.uses??c.usedCount??c.redemptions)||0} / ${Number(c.maxUses)||0}</td><td>${statusPill(c.enabled?'active':'closed')}</td></tr>`).join('')}</tbody></table></div>`:`<div class="card-body">${empty('Nenhum código criado','Cadastre valor, limite e validade para disponibilizar um crédito promocional.')}</div>`}</section></div>`;
}
const auditLabel = a => ({'sandbox_payout':'Liquidação de saque','sandbox_confirm':'Confirmação de pagamento','cycles_frozen':'Ciclos congelados','cycles_resumed':'Ciclos retomados','early_release_reblocked':'Liberação antecipada devolvida ao bloqueio','withdrawal_cancelled_manual':'Saque cancelado e valor devolvido','compensation_registered':'Saldo a compensar registrado','compensation_applied':'Compensação aplicada na liberação','compensation_reconciled':'Compensação conciliada','commission_reversed':'Comissão estornada','withdrawal_status_changed':'Status de saque alterado','admin_charge_confirmed':'Fatura aprovada pelo painel','unilevel_configuration_changed':'Percentuais unilevel alterados'})[a] || a || 'Evento';
function auditItems(items) {
  return items.length ? items.map(x=>`<div class="audit-row"><strong>${esc(auditLabel(x.action||x.kind))}</strong> ${esc(x.description||x.reason||'')}<small>${date(x.createdAt)} · Ator ${esc(x.actorName||userLabel(x.actorId)||x.userId||'sistema')} · ${esc(String(x.id||'').slice(0,12))}</small>${x.details||x.payload?`<div class="muted small break">${esc(typeof (x.details||x.payload)==='string'?(x.details||x.payload):JSON.stringify(x.details||x.payload))}</div>`:''}</div>`).join('') : `<div class="card-body">${empty('Sem eventos de auditoria','Ações administrativas serão exibidas aqui com responsável e data.')}</div>`;
}
function adminAudit() { return `<section class="card"><div class="card-header"><h2>Trilha de auditoria</h2><span class="pill">${(state.admin.audit||[]).length} eventos</span></div>${auditItems(state.admin.audit||[])}</section>`; }

function showDialog(title, body, wide = false) {
  dialog.className = wide ? 'wide' : '';
  delete dialog.dataset.chargeId;
  dialog.innerHTML = `<div class="dialog-head"><h2 id="dialog-title">${title}</h2>${button(icon('close'),'close-dialog','aria-label="Fechar janela"','icon-only ghost')}</div><div class="dialog-body">${body}</div>`;
  if (!dialog.open) dialog.showModal();
}
function showConfirm(title, body, onConfirm, label = 'Confirmar') {
  showDialog(title, `${body}<div class="form-error" role="alert"></div><div class="dialog-footer">${button('Cancelar','close-dialog','','ghost')}<button type="button" class="button primary" id="confirm-operation">${label}</button></div>`);
  dialog.querySelector('#confirm-operation').addEventListener('click', async event => {
    if (busy) return;
    const target = event.currentTarget;
    target.disabled = true; busy = true;
    try { await onConfirm(); if (dialog.open) dialog.close(); }
    catch (error) { dialog.querySelector('.form-error').textContent = error.message; }
    finally { busy = false; if (target.isConnected) target.disabled = false; }
  });
}
async function execute(action, payload = {}, success = 'Operação concluída no ambiente local.') {
  const response = await api('/api/action', {action,...payload});
  if (response.state) { state=response.state; session=state.user; stateReceived=Date.now(); render(); }
  else await loadState();
  toast(success);
  return response.result;
}
function buyDialog(id) {
  const p = state.products.find(x=>String(x.id)===String(id));
  if (!p || !p.available) return toast('Este produto não está disponível.',true);
  if (comingSoon(p)) return toast('Este pacote será liberado em breve.',true);
  const price = Math.floor(p.priceCents*(10000-(p.discountBps||0))/10000);
  if (consolidated()) {
    showDialog('Revise sua compra', `<p>${esc(p.name)} · ${money(price)}</p><p>Seu saldo na Carteira Compra é ${money(state.wallets.purchase)}. O pacote credita rendimentos a cada 24 horas na Carteira Rendimentos, bloqueados, e libera o acumulado a cada 144 horas de ciclo ativo. Taxa diária configurada de ${pct(p.dailyRateBps)} e teto de ${money(p.priceCents * 2)}.</p><form data-form="purchase" data-id="${esc(id)}" class="form-stack"><input type="hidden" name="wallet" value="purchase">${formError}<button class="button primary wide" ${state.wallets.purchase < price ? 'disabled' : ''}>Confirmar compra</button></form>`);
    return;
  }
  showDialog('Revise sua compra', `<div class="eyebrow">PACOTE / ${esc(p.name)}</div><div class="review-value">${money(price)}</div><div class="summary"><div><span>Valor integral</span><strong>${money(p.priceCents)}</strong></div><div><span>Desconto</span><strong>${pct(p.discountBps)}</strong></div><div><span>Taxa diária cadastrada</span><strong>${pct(p.dailyRateBps)}</strong></div><div><span>Dividendo diário</span><strong>${money(Math.floor(p.priceCents*p.dailyRateBps/10000))}</strong></div><div><span>Teto bruto (capital incluído)</span><strong>${money(p.priceCents*2)}</strong></div><div><span>Liberação de dividendos</span><strong>A cada 144 h (6 dias)</strong></div></div><form data-form="purchase" data-id="${esc(id)}" class="form-stack space-top"><label class="field">Pagar com<select name="wallet"><option value="pix" ${canCreatePix() ? '' : 'disabled'}>${'Pix · provedor'}</option>${['purchase','dividends','team'].map(w=>`<option value="${w}" ${Number(state.wallets[w])<price?'disabled':''}>${labelWallet(w)} · ${money(state.wallets[w])}${Number(state.wallets[w])<price?' — saldo insuficiente':''}</option>`).join('')}</select></label>${cpfForCharge()}${chargeCreationNotice()}<p class="form-note">Uma única origem por compra. Primeiro crédito após 24 horas. ${'A aquisição por Pix só é ativada após confirmação do pagamento.'}</p>${formError}<button class="button primary wide">${'Confirmar compra'}</button></form>`);
  updatePurchaseCpf();
}
function provisionalRules() {
  if (consolidated()) {
    showDialog('Regras da operação', '<p>Compras usam a Carteira Compra. Cada pacote conta 24 horas de ciclo ativo por rendimento e libera o acumulado a cada 144 horas (seis créditos), incluindo o último dia. Comissões saem apenas de compras confirmadas, sobre o valor pago, e vão para a Carteira Equipe. Saques exigem CPF e respeitam o intervalo compartilhado de seis dias.</p><p>O saldo bloqueado não pode ser usado em compras ou saques. Pausas administrativas de ciclo congelam créditos e liberações e são informadas no painel.</p>');
    return;
  }
  showDialog('Regras e limites', `<p>Condições aplicadas pela operação:</p><ol class="rules-list"><li>Cadastro sem indicador permitido. ${esc(authRecoveryText())}</li><li>Descontos aplicados a todas as formas de pagamento.</li><li>Volume do painel considera o valor efetivamente pago.</li><li>Pacotes do mesmo valor consomem teto do mais antigo para o mais novo.</li><li>Eventos diários em ordem cronológica e ID do pacote; cada dividendo gera suas comissões imediatamente, com qualificação reavaliada no evento.</li><li>Frações inferiores a um centavo são truncadas por evento e registradas como perda. Precisão final pendente de aprovação.</li><li>Condições de aquisições existentes são preservadas ao alterar produtos.</li><li>Saque rejeitado devolve a reserva bruta uma única vez. Operação incerta mantém reserva. ${'Cobranças e saídas Pix são conciliadas com o provedor.'}</li></ol><div class="dialog-footer">${button('Entendi','close-dialog','','primary')}</div>`,true);
}

async function handleAction(target) {
  const action = target.dataset.action;
  if(action==='confirm-email'){const response=await api('/api/confirm',{token:confirmationToken});session=response.user;await loadState();return;}
  if (action==='retry-session') {target.disabled=true;try{await init();}finally{if(target.isConnected)target.disabled=false;}return;}
  if (action==='charge-details') {chargeDetails(target.dataset.id);return;}
  if (action==='refresh-charge') {target.disabled=true;try{await loadState(false);render();chargeDetails(target.dataset.id);}finally{if(target.isConnected)target.disabled=false;}return;}
  if (action==='copy-pix') {
    const input=dialog.querySelector('#pix-copy-value');
    if(!input)return;
    try{await navigator.clipboard.writeText(input.value);toast('Código Pix copiado. Confira o destinatário e o valor antes de pagar.');}
    catch{input.focus();input.select();toast('Selecione e copie o código Pix exibido.');}
    return;
  }
  if (action==='auth') { authMode=target.dataset.mode; renderAuth(); return; }
  if (action==='menu') { document.querySelector('.sidebar')?.classList.toggle('open'); return; }
  if (action==='close-dialog') { dialog.close(); return; }
  if (action==='rules') { provisionalRules(); return; }
  if (action==='refresh') { target.disabled=true; try {await loadState();toast('Dados atualizados.');} finally {if(target.isConnected)target.disabled=false;} return; }
  if (action==='export-commissions' && state.admin) {
    const header = ['Data','Comprador','Pacote','Pago em centavos','Indicador','Beneficiário','Nível','Taxa em pontos-base','Calculado em centavos','Creditado em centavos','Perdido em centavos','Motivo'];
    const rows = state.admin.commissions.map(c=>[c.createdAt,c.buyerId,c.productName,c.purchasePaidCents,c.directReferrerId,c.receiverId,c.level,c.rateBps,c.requestedCents,c.paidCents,c.lostCents,c.reason]);
    const csv = [header,...rows].map(row=>row.map(value=>{
      const cell = String(value ?? '');
      const safe = /^[\s\uFEFF]*[=+@-]/u.test(cell) ? "'" + cell : cell;
      return '"' + safe.replaceAll('"','""') + '"';
    }).join(',')).join('\r\n');
    const url = URL.createObjectURL(new Blob(['\uFEFF',csv],{type:'text/csv;charset=utf-8'}));
    const link = document.createElement('a');
    link.href = url;
    link.download = 'comissoes-unilevel.csv';
    link.click();
    setTimeout(()=>URL.revokeObjectURL(url),1000);
    return;
  }
  if (action==='notifications') {
    const entries = state.notifications || [];
    showDialog('Alertas do cockpit', `${button('Ativar som nesta sessão', 'enable-race-sound', '', 'small')}${entries.length ? `<ul>${entries.map(item=>`<li>${esc(item.description)} · ${date(item.createdAt)}</li>`).join('')}</ul>` : '<p>Nenhum alerta recente.</p>'}`);
    return;
  }
  if (action==='enable-race-sound') {
    if (!window.AudioContext) return toast('O navegador não oferece reprodução deste som.',true);
    raceAudio ||= new AudioContext();
    await raceAudio.resume();
    playRaceAlert();
    toast('Som dos alertas ativado.');
    return;
  }
  if (action==='logout') { await api('/api/logout',{}); session=null;state=null;authMode='login';renderAuth();return; }
  if (action==='copy-ref') { try {await navigator.clipboard.writeText(referralLink());toast('Link de indicação copiado.');} catch {showDialog('Seu link de indicação',`<label class="field">Selecione e copie o link<input readonly value="${esc(referralLink())}"></label>`);}return; }
  if (action==='buy') {buyDialog(target.dataset.id);return;}
  if (action==='ledger-filter') {ledgerFilter=target.dataset.filter;render();return;}
  if (action==='admin-tab') {adminTab=target.dataset.tab;render();return;}
  if (action==='confirm-charge') {
    if(!isSandbox())throw new Error('Confirmação de cobrança indisponível.');
    const c=[...(state.charges||[]),...(state.admin?.charges||[])].find(x=>String(x.id)===target.dataset.id);
    showConfirm('Confirmar pagamento',`<p>Confirmar o recebimento de <strong>${money(c?.amountCents)}</strong>. A confirmação repetida não duplica o crédito ou a aquisição.</p>`,()=>execute('sandbox_confirm',{chargeId:target.dataset.id},'Pagamento confirmado.'),'Confirmar pagamento');return;
  }
  if (action==='admin-withdraw') {
    if(!isSandbox())throw new Error('Saídas Pix não estão habilitadas; o status não pode ser alterado manualmente aqui.');
    const w=(state.admin.withdrawals||[]).find(x=>String(x.id)===target.dataset.id);
    if (target.dataset.status==='approved') {
      showConfirm('Aprovar solicitação', `<p>Aprovar saque de ${money(w?.netCents)}. O saldo continuará reservado.</p>`, ()=>execute('admin_withdrawal',{withdrawalId:target.dataset.id,status:'approved'},'Saque aprovado.'),'Aprovar');
      return;
    }
    const paid=target.dataset.status==='paid';
    showConfirm(paid?'Registrar pagamento':'Rejeitar solicitação',`<p>Pedido ${esc(target.dataset.id)} · bruto <strong>${money(w?.grossCents)}</strong>, taxa ${money(w?.feeCents)} e líquido <strong>${money(w?.netCents)}</strong>.</p><p>${paid?'O saque será registrado como pago.':'A reserva bruta será liberada para a carteira de origem uma única vez.'}</p>`,()=>execute('admin_withdrawal',{withdrawalId:target.dataset.id,status:target.dataset.status},'Status do saque atualizado.'),paid?'Confirmar pagamento':'Confirmar rejeição');return;
  }
  if (action==='my-recover') {await api('/api/recover',{email:state.user.email});toast(authRecoveryText());return;}
  if (action==='recover-user') {showConfirm('Redefinir acesso',`<p>Solicitar recuperação para a conta ${esc(target.dataset.id)}? ${esc(authRecoveryText())}</p>`,async()=>{await api('/api/admin/recover',{targetUserId:target.dataset.id});toast('Solicitação registrada.');},'Solicitar recuperação');return;}
  if (action==='edit-user') {
    const u=state.admin.users.find(x=>String(x.id)===target.dataset.id);
    showDialog('Editar dados da conta',`<p>As alterações serão registradas em auditoria. Troque o CPF somente após conferir a solicitação correspondente no suporte. ${usesSupabase()?'O e-mail é controlado pelo Supabase Auth.':''}</p><form data-form="admin-user" data-id="${esc(u.id)}" class="form-stack">${field('Nome','name',{value:u.name,attrs:'minlength="2" maxlength="100"'})}${field('E-mail','email',{type:'email',value:u.email,attrs:usesSupabase()?'readonly':'maxlength="200"'})}${field('Telefone','phone',{type:'tel',value:u.phone,attrs:'maxlength="30"'})}${field('CPF Pix','cpf',{value:u.cpf||'',required:false,attrs:'inputmode="numeric" maxlength="14"'})}<label class="inline-check" title="Libera o documento para outro cadastro"><input type="checkbox" name="clearCpf">Remover o CPF desta conta</label>${formError}<button class="button primary">Salvar alterações</button></form>`);return;
  }
  if (action==='voucher-user') {
    const u=state.admin.users.find(x=>String(x.id)===target.dataset.id);
    const products=(state.products||[]).filter(p=>p.available);
    if(!products.length)throw new Error('Nenhum produto disponível para voucher.');
    showDialog(`Ativar voucher · ${esc(u.name)}`,`<div class="admin-banner">ATIVAÇÃO POR VOUCHER · Sem cobrança e sem comissão para a rede. O rendimento diário do pacote continua normal.</div><form data-form="admin-voucher" data-id="${esc(u.id)}" class="form-stack"><label class="field">Pacote<select name="productId">${products.map(p=>`<option value="${esc(p.id)}">${esc(p.name)} · ${money(p.priceCents)} · ${pct(p.dailyRateBps)}/dia</option>`).join('')}</select></label>${field('Motivo da ativação','reason',{attrs:'minlength="5" maxlength="300"',note:'Fica registrado na auditoria com o seu usuário.'})}${formError}<button class="button primary">Revisar ativação</button></form>`);
    return;
  }
  if (action==='adjust-user') {
    if(!isSandbox())throw new Error('Ajustes indisponíveis neste ambiente.');
    const u=state.admin.users.find(x=>String(x.id)===target.dataset.id);
    showDialog('Ajuste de saldo',`<p>Conta: <strong>${esc(u.name)}</strong>. Ajuste com motivo obrigatório e lançamento rastreável.</p><form data-form="admin-adjust" data-id="${esc(u.id)}" class="form-stack"><label class="field">Carteira<select name="wallet"><option value="purchase">Compra</option><option value="dividends">Dividendos liberados</option><option value="team">Equipe</option></select></label>${field('Valor do ajuste (R$)','amount',{type:'number',attrs:'step="0.01"',note:'Use valor positivo para creditar ou negativo para debitar.'})}${field('Motivo obrigatório','reason',{attrs:'minlength="5" maxlength="500"'})}${formError}<button class="button primary">Registrar ajuste</button></form>`);return;
  }
  if (action==='reply-ticket') {
    const t=state.admin.tickets.find(x=>String(x.id)===target.dataset.id);
    showDialog('Responder ticket',`<p><strong>${esc(t.subject)}</strong><br>${esc(t.message)}</p><form data-form="admin-ticket" data-id="${esc(t.id)}" class="form-stack"><label class="field">Resposta<textarea name="reply" required minlength="2" maxlength="5000">${esc(t.reply||'')}</textarea></label><label class="field">Status<select name="status"><option value="open" ${t.status==='open'?'selected':''}>Aberto</option><option value="closed" ${t.status==='closed'?'selected':''}>Encerrado</option></select></label>${formError}<button class="button primary">Salvar resposta</button></form>`);return;
  }
  if (action==='change-sponsor') {
    const u=state.admin.users.find(x=>String(x.id)===target.dataset.id);
    const current=(state.admin.users||[]).find(x=>String(x.id)===String(u.parentId));
    showDialog('Trocar indicador',`<p>Conta <strong>${esc(u.name)}</strong>. Indicador atual: <strong>${current?esc(current.name)+' · '+esc(current.referralCode):'Raiz, sem indicador'}</strong>.</p><form data-form="admin-sponsor" data-id="${esc(u.id)}" class="form-stack">${field('Código do novo indicador','referralCode',{value:current?current.referralCode:'',required:false,attrs:'maxlength="50"',note:'Deixe vazio para tornar a conta raiz. Comissões já pagas não são recalculadas.'})}${formError}<button class="button primary">Salvar vínculo</button></form>`);
    return;
  }
  if (action==='resume-cycles') {
    showConfirm('Retomar ciclos', '<p>Encerrar a pausa agora? Créditos e liberações voltam a contar do ponto em que foram congelados.</p>', ()=>execute('admin_resume_cycles',{pauseId:target.dataset.id,reason:'Retomada manual pelo painel'},'Ciclos retomados.'),'Retomar ciclos');
    return;
  }
  if (action==='cancel-withdrawal') {
    const w=(state.admin.withdrawals||[]).find(x=>String(x.id)===target.dataset.id);
    if(!w)return toast('Saque não encontrado.',true);
    const options=(state.admin.packages||[]).filter(p=>String(p.userId)===String(w.userId)).map(p=>`<option value="${esc(p.id)}">${esc(p.productName)} · ${money(p.priceCents)}</option>`).join('');
    showDialog('Cancelar saque e devolver', `<p>Pedido <strong>${esc(String(w.id).slice(0,10))}</strong> · ${esc(w.userName||userLabel(w.userId))} · bruto <strong>${money(w.grossCents)}</strong> · líquido ${money(w.netCents)}.</p><form data-form="admin-withdraw-cancel" data-id="${esc(w.id)}" class="form-stack"><label class="inline-check"><input type="checkbox" name="pixCancelled">Confirmo que o Pix de saída foi cancelado no provedor</label><label class="field">Destino do valor<select name="destination"><option value="dividends">Saldo disponível · o prazo do rendimento já fechou</option><option value="blocked">Saldo bloqueado · o prazo ainda não fechou</option></select></label>${options?`<label class="field">Pacote que sustenta a nova data<select name="packageId">${options}</select></label>`:'<div class="info-box warning">A conta não tem pacote para calcular a data do bloqueio; devolva como saldo disponível.</div>'}${field('Motivo obrigatório','reason',{attrs:'minlength="5" maxlength="300"',note:'Registra o cancelamento do Pix e a devolução na auditoria.'})}<p class="form-note">Status incerto do Pix mantém a reserva até conciliar: o sistema recusa a devolução nesse caso.</p>${formError}<button class="button primary wide">Confirmar cancelamento</button></form>`);
    return;
  }
  if (action==='compensate-withdrawal') {
    const w=(state.admin.withdrawals||[]).find(x=>String(x.id)===target.dataset.id);
    if(!w)return toast('Saque não encontrado.',true);
    showDialog('Registrar saldo a compensar', `<p>Saque <strong>${esc(String(w.id).slice(0,10))}</strong> de ${esc(userLabel(w.userId))}, pago em <strong>${money(w.grossCents)}</strong>.</p><form data-form="admin-compensation" data-id="${esc(w.id)}" data-user="${esc(w.userId)}" class="form-stack"><label class="field">Origem da parcela indevida<select name="kind"><option value="early_income">Rendimento antecipado · compensa na liberação de 144 h</option><option value="commission">Comissão indevida paga · conciliação separada</option></select></label>${field('Valor indevido (R$)','amount',{type:'number',attrs:'min="0.01" step="0.01"',note:`Somente a parcela indevida. Máximo ${money(w.grossCents)}.`})}${field('Motivo obrigatório','reason',{attrs:'minlength="5" maxlength="300"'})}${formError}<button class="button primary wide">Registrar compensação</button></form>`);
    return;
  }
  if (action==='settle-compensation') {
    showConfirm('Conciliar compensação', '<p>Marcar a compensação como conciliada, fora da liberação automática? Use quando a comissão indevida foi acertada separadamente.</p>', ()=>execute('admin_compensation_settle',{compensationId:target.dataset.id,reason:'Conciliação manual pelo painel'},'Compensação conciliada.'),'Conciliar');
    return;
  }
  if (action==='reverse-commission') {
    showConfirm('Estornar comissão', '<p>Debitar o valor creditado da Carteira Equipe do recebedor? O estorno fica no extrato e na auditoria, e a comissão não pode ser estornada duas vezes.</p>', ()=>execute('admin_reverse_commission',{commissionId:target.dataset.id,reason:'Estorno solicitado no painel'},'Comissão estornada.'),'Estornar comissão');
    return;
  }
  if (action==='approve-charge') {
    const c=(state.admin?.charges||[]).find(x=>String(x.id)===target.dataset.id);
    showDialog('Aprovar fatura',`<p>Cobrança <strong>${esc(String(target.dataset.id).slice(0,10))}</strong> · <strong>${money(c?.amountCents)}</strong> · ${esc(c?userLabel(c.userId):'')}.</p><p>Use somente quando o pagamento já foi confirmado fora do webhook. O crédito ou a ativação do pacote é imediato e fica auditado na sua conta.</p><form data-form="admin-confirm-charge" data-id="${esc(target.dataset.id)}" class="form-stack">${field('Motivo','reason',{attrs:'minlength="3" maxlength="300"',note:'Ex.: Pix recebido e webhook não entregue.'})}${formError}<button class="button primary">Confirmar pagamento</button></form>`);
    return;
  }
  if (action==='inspect-user') {
    target.disabled=true;
    try {
      const response=await api(`/api/admin/user?id=${encodeURIComponent(target.dataset.id)}`);
      const inspected=response.state||response;
      const w=inspected.wallets||{}, u=inspected.user||{};
      const sponsor=(state.admin.users||[]).find(x=>String(x.id)===String(u.parentId));
      const cpf=String(u.cpf||'').replace(/\D/g,'');
      const cpfLabel=cpf.length===11?cpf.replace(/(\d{3})(\d{3})(\d{3})(\d{2})/,'$1.$2.$3-$4'):(cpf||'—');
      const rows=[['Nome',u.name],['E-mail',u.email],['Telefone',u.phone],['CPF Pix',cpfLabel],['Indicador',sponsor?`${sponsor.name} · ${sponsor.referralCode}`:'Raiz, sem indicador'],['Código próprio',u.referralCode],['Perfil',u.role==='admin'?'Administrador':'Participante'],['Criada em',date(u.createdAt)],['Carteira de compra',money(w.purchase)],['Rendimentos liberados',money(w.dividends)],['Bloqueado',money(w.blocked)],['Equipe',money(w.team)],['Reservado em saques',money(w.reserved)]];
      showDialog(`Acessar conta · ${u.name||''}`,`<div class="admin-banner">VISÃO ADMINISTRATIVA · Toda alteração fica registrada na auditoria.</div><dl class="detail-list">${rows.map(([k,v])=>`<div><dt>${k}</dt><dd>${esc(v)}</dd></div>`).join('')}</dl><h3 class="space-top">Faturas geradas</h3>${chargeTable(inspected.charges||[],true)}<h3 class="space-top">Pacotes e consumo de teto</h3>${packageCards(inspected.packages||[],true)}<h3 class="space-top">Movimentações</h3>${ledgerTable(inspected.ledger||[])}<h3 class="space-top">Saques</h3>${withdrawalTable(inspected.withdrawals||[])}<div class="dialog-footer">${button('Editar conta','edit-user',`data-id="${esc(u.id)}"`,'small')}${button('Ativar voucher','voucher-user',`data-id="${esc(u.id)}"`,'small')}${isSandbox()?button('Adicionar saldo','adjust-user',`data-id="${esc(u.id)}"`,'small'):''}${button('Trocar indicador','change-sponsor',`data-id="${esc(u.id)}"`,'small')}${button('Fechar','close-dialog','','ghost')}</div>`,true);
    } finally {if(target.isConnected)target.disabled=false;}return;
  }
}

function formData(form) {return Object.fromEntries(new FormData(form));}
function idFor(form) {return form.dataset.requestId ||= crypto.randomUUID();}
function showFormError(form,error) {const output=form.querySelector('.form-error');if(output)output.textContent=error.message;else toast(error.message,true);}
async function handleForm(form) {
  const data=formData(form), type=form.dataset.form;
  if (['login','register','setup'].includes(type)) {
    const response=await api(`/api/${type}`,data);
    if(response.requiresEmailConfirmation){authMode='login';renderAuth();toast('Conta criada. Entre com CPF e senha.');return;}
    session=response.user;needsSetup=false;await loadState();return;
  }
  if(type==='recover') {await api('/api/recover',{email:data.email});showDialog('Recuperação solicitada',`<p>${esc(authRecoveryText())}</p>`+button('Voltar','close-dialog','','primary'));return;}
  if(type==='reset') {
    if(data.password!==data.confirmPassword)throw new Error('As senhas não coincidem.');
    await api('/api/reset',{token:recoveryToken,password:data.password});
    history.replaceState(null,'',location.pathname);authMode='login';renderAuth();toast('Senha redefinida. Entre com sua nova senha.');return;
  }
  if(type==='deposit') {
    if(!canCreatePix())throw new Error(uncertainCharges()?'Não gere novamente; conciliação necessária para a cobrança anterior.':'Provedor Pix não configurado.');
    const result=await execute('deposit',{amountCents:cents(data.amount),...(providerActive() ? {cpf:data.cpf || state.user.cpf} : {}),requestId:idFor(form)},'Cobrança registrada. Confira os detalhes e o status antes de pagar.');
    if(result?.id&&(result.qrCode||result.paymentUrl||providerActive()))chargeDetails(result.id);
    return;
  }
  if(type==='purchase') {
    if(data.wallet==='pix'&&!canCreatePix())throw new Error(uncertainCharges()?'Não gere novamente; conciliação necessária para a cobrança anterior.':'Provedor Pix não configurado.');
    const result=await execute('purchase',{productId:form.dataset.id,wallet:data.wallet,...(providerActive() && data.wallet==='pix' ? {cpf:data.cpf || state.user.cpf} : {}),requestId:idFor(form)},data.wallet==='pix'?'Cobrança registrada. Consulte os detalhes antes de pagar.':'Pacote ativado.');
    dialog.close();if(data.wallet==='pix'){location.hash='deposit';if(result?.id&&(result.qrCode||result.paymentUrl||providerActive()))chargeDetails(result.id);}return;
  }
  if(type==='withdraw') {
    const gross=cents(data.amount),fee=consolidated()?0:Math.floor(gross*(data.wallet==='dividends'?7:5)/100);
    const payload={wallet:data.wallet,amountCents:gross,cpf:data.cpf,requestId:idFor(form)};
    showConfirm('Confirmar solicitação de saque',`<div class="summary"><div><span>Origem</span><strong>${esc(labelWallet(data.wallet))}</strong></div><div><span>Valor bruto reservado</span><strong>${money(gross)}</strong></div><div><span>Taxa</span><strong>${money(fee)}</strong></div><div><span>CPF Pix</span><strong>${esc(data.cpf)}</strong></div><div class="total"><span>${'Valor líquido'}</span><strong>${money(gross-fee)}</strong></div></div><p class="space-top">O bruto será reservado. ${consolidated() ? 'Prazo de processamento a definir.' : 'Prazo cadastrado: até 36 horas.'} ${'O envio automático de Pix de saída não está habilitado.'}</p>`,()=>execute('withdraw',payload,'Solicitação registrada e saldo reservado.'),'Reservar saldo');return;
  }
  if(type==='redeem') {await execute('redeem',{code:data.code.trim(),requestId:idFor(form)},'Código resgatado na carteira de Compra.');return;}
  if(type==='ticket') {await execute('ticket',{subject:data.subject,message:data.message,requestId:idFor(form)},'Ticket aberto. Acompanhe a resposta nesta página.');return;}
  if(type==='admin-unilevel') {
    const rates = state.unilevelRates.map((_, index) => Math.round(Number(data['level'+index]) * 100));
    await execute('admin_unilevel_rates',{rates},'Percentuais atualizados para novas compras.');
    return;
  }
  if(type==='admin-product') {
    const payload={productId:form.dataset.id,name:data.name,priceCents:cents(data.price),dailyRateBps:Math.round(Number(data.rate)*100),discountBps:Math.round(Number(data.discount || 0)*100),available:form.elements.available.checked};
    showConfirm('Alterar produto',`<p><strong>${esc(data.name)}</strong>: valor integral ${money(payload.priceCents)}, taxa diária ${pct(payload.dailyRateBps)} e desconto ${pct(payload.discountBps)}. Disponibilidade: ${payload.available?'liberada':'desativada'}.</p><p>Condições alteradas valerão para novas aquisições. A ação será auditada.</p>`,()=>execute('admin_product',payload,'Produto atualizado para novas aquisições.'),'Salvar produto');return;
  }
  if(type==='admin-bulk-discount') {
    const selected=new FormData(form).getAll('products');
    if(!selected.length)throw new Error('Selecione ao menos um produto.');
    const bps=Math.round(Number(data.discount)*100);
    showConfirm('Aplicar desconto nos selecionados',`<p>Aplicar <strong>${pct(bps)}</strong> de desconto a <strong>${selected.length} produtos</strong>? As alterações valem para novas compras e serão registradas individualmente.</p>`,async()=>{
      let applied=0;
      try {for(const id of selected){await api('/api/action',{action:'admin_product',productId:id,discountBps:bps});applied++;}}
      catch(error){await loadState();throw new Error(`${applied} de ${selected.length} produtos atualizados. ${error.message}`);}
      await loadState();toast(`Desconto aplicado a ${applied} produtos.`);
    },'Aplicar desconto');return;
  }
  if(type==='admin-code') {
    // The operational timezone is fixed to Brasilia, independently of the browser timezone.
    const expiresAt=new Date(`${data.expiresAt.length===16?data.expiresAt+':00':data.expiresAt}-03:00`).toISOString();
    await execute('admin_code',{code:data.code.trim(),amountCents:cents(data.amount),maxUses:Number(data.maxUses),expiresAt,enabled:form.elements.enabled.checked,requestId:idFor(form)},'Código promocional criado.');return;
  }
  if(type==='admin-tick') {
    if(!isSandbox())throw new Error('Avanço de processamento indisponível neste ambiente.');
    const hours=Number(data.advanceHours);
    showConfirm('Avançar processamento',`<p>Avançar <strong>${hours} horas</strong> e processar todos os eventos vencidos? O horário ficará persistido no banco deste ambiente.</p>`,()=>execute('admin_tick',{advanceHours:hours,requestId:idFor(form)},'Relógio avançado e eventos processados.'),'Avançar e processar');return;
  }
  if(type==='admin-freeze') {
    const scope=form.elements.scope?.value==='user'?'user':'all';
    const hours=Number(data.hours);
    if(!Number.isInteger(hours)||hours<1||hours>8760)throw new Error('Informe a duração em horas entre 1 e 8760.');
    if(scope==='user'&&!data.userId)throw new Error('Escolha a conta que será pausada.');
    const target=scope==='user'?(state.admin.users||[]).find(u=>String(u.id)===String(data.userId)):null;
    showConfirm('Congelar ciclos', `<p>Pausar <strong>${scope==='all'?'todos os usuários':esc(target?.name||'')}</strong> por <strong>${hours} horas</strong>?</p><p>Créditos diários e liberações pendentes param no ponto em que estão. O saldo já disponível continua sujeito às regras normais de saque. A retomada é automática no fim do prazo.</p><p>Motivo: ${esc(data.reason||'')}</p>`, ()=>execute('admin_freeze_cycles',{scope,...(scope==='user'?{userId:data.userId}:{}),hours,reason:String(data.reason||'').trim(),requestId:idFor(form)},'Ciclos congelados e pausa registrada.'),'Congelar ciclos');
    return;
  }
  if(type==='admin-reblock') {
    const amount=cents(data.amount);
    if(!amount||amount<1)throw new Error('Informe o valor a devolver ao bloqueio.');
    showConfirm('Devolver ao bloqueio', `<p>Devolver <strong>${money(amount)}</strong> do saldo liberado de <strong>${esc(userLabel(data.targetUserId))}</strong> para o bloqueio?</p><p>A parcela volta a liberar na próxima janela de 144 h do pacote e o ajuste fica no extrato e na auditoria.</p>`, ()=>execute('admin_reblock',{targetUserId:data.targetUserId,packageId:data.packageId,amountCents:amount,reason:String(data.reason||'').trim(),requestId:idFor(form)},'Valor devolvido ao bloqueio com a data correta.'),'Confirmar devolução');
    return;
  }
  if(type==='admin-withdraw-cancel') {
    if(!form.elements.pixCancelled?.checked)throw new Error('Confirme o cancelamento do Pix no provedor.');
    await execute('admin_withdrawal_cancel',{withdrawalId:form.dataset.id,pixCancelled:true,destination:data.destination,packageId:data.destination==='blocked'?data.packageId:undefined,reason:String(data.reason||'').trim(),requestId:idFor(form)},'Saque cancelado e valor devolvido.');
    dialog.close();
    return;
  }
  if(type==='admin-compensation') {
    const amount=cents(data.amount);
    if(!amount||amount<1)throw new Error('Informe o valor da parcela indevida.');
    await execute('admin_compensation',{targetUserId:form.dataset.user,withdrawalId:form.dataset.id,amountCents:amount,kind:data.kind,reason:String(data.reason||'').trim(),requestId:idFor(form)},'Saldo a compensar registrado.');
    dialog.close();
    return;
  }
  if(type==='admin-sponsor') {
    const code=String(data.referralCode||'').trim();
    const parent=code?(state.admin.users||[]).find(u=>String(u.referralCode)===code):null;
    if(code&&!parent)throw new Error('Código de indicador não encontrado.');
    if(parent&&String(parent.id)===String(form.dataset.id))throw new Error('A conta não pode ser indicadora de si mesma.');
    showConfirm('Trocar indicador',`<p>${parent?`Novo indicador: <strong>${esc(parent.name)}</strong> (${esc(parent.referralCode)}).`:'A conta passa a ser raiz, sem indicador.'}</p><p>Comissões já pagas não são recalculadas e a alteração fica auditada.</p>`,()=>execute('admin_user',{targetUserId:form.dataset.id,parentId:parent?parent.id:null},'Vínculo de indicador atualizado.'),'Confirmar troca');
    return;
  }
  if(type==='admin-community') {
    await execute('admin_community',{whatsapp:String(data.whatsapp||'').trim(),telegram:String(data.telegram||'').trim()},'Links dos grupos atualizados.');
    return;
  }
  if(type==='admin-voucher') {
    const product=(state.products||[]).find(p=>String(p.id)===String(data.productId));
    if(!product)throw new Error('Pacote não encontrado.');
    const daily=Math.floor(product.priceCents*product.dailyRateBps/10000);
    showConfirm('Ativar voucher',`<p>Ativar <strong>${esc(product.name)}</strong> para <strong>${esc(userLabel(form.dataset.id))}</strong> sem cobrança?</p><div class="summary"><div><span>Primeiro crédito</span><strong>${money(daily)} em 24h</strong></div><div><span>Teto</span><strong>${money(product.priceCents*2)}</strong></div><div><span>Comissão para a rede</span><strong>Nenhuma</strong></div></div><p class="space-top">O pacote não exige saldo nem Pix e a ativação fica auditada na sua conta.</p>`,()=>execute('admin_voucher',{targetUserId:form.dataset.id,productId:data.productId,reason:String(data.reason||'').trim(),requestId:idFor(form)},'Voucher ativado. Rendimento diário em 24 horas.'),'Ativar voucher');
    return;
  }
  if(type==='admin-confirm-charge') {
    await execute('admin_confirm_charge',{chargeId:form.dataset.id,reason:String(data.reason||'').trim()},'Pagamento aprovado e creditado.');
    dialog.close();return;
  }
  if(type==='admin-user') {const clearCpf=Boolean(form.elements.clearCpf?.checked);await execute('admin_user',{targetUserId:form.dataset.id,name:data.name,email:data.email,phone:data.phone,...(clearCpf?{cpf:''}:data.cpf?{cpf:data.cpf}:{})},clearCpf?'CPF removido da conta e documento liberado.':'Dados atualizados e alteração auditada.');dialog.close();return;}
  if(type==='admin-ticket') {await execute('admin_ticket',{ticketId:form.dataset.id,reply:data.reply,status:data.status},'Resposta registrada no ticket.');dialog.close();return;}
  if(type==='admin-adjust') {
    if(!isSandbox())throw new Error('Ajustes indisponíveis neste ambiente.');
    const amount=cents(data.amount);
    if(!amount)throw new Error('Informe um valor diferente de zero.');
    // Keep the same dialog/form for review so the request and entered reason survive errors.
    if(!form.dataset.reviewed) {
      form.dataset.reviewed='true';
      const notice=document.createElement('div');notice.className='info-box warning';notice.textContent=`Revisão: ${money(amount)} na carteira ${labelWallet(data.wallet)}. Motivo: ${data.reason}. Clique novamente para confirmar.`;form.insertBefore(notice,form.lastElementChild);form.querySelector('button[type="submit"],button:not([type])').textContent='Confirmar ajuste revisado';return;
    }
    await execute('admin_adjust',{targetUserId:form.dataset.id,wallet:data.wallet,amountCents:amount,reason:data.reason,requestId:idFor(form)},'Ajuste registrado e auditado.');dialog.close();return;
  }
}

document.addEventListener('click',event=>{
  const target=event.target.closest('[data-action]');
  if(target) {event.preventDefault();handleAction(target).catch(error=>toast(error.message,true));}
  if(event.target.closest('.sidebar a'))document.querySelector('.sidebar')?.classList.remove('open');
});
document.addEventListener('submit',async event=>{
  const form=event.target.closest('form[data-form]');if(!form)return;
  event.preventDefault();
  if(form.dataset.busy==='true')return;
  form.dataset.busy='true';
  const buttons=[...form.querySelectorAll('button[type="submit"],button:not([type])')];buttons.forEach(b=>b.disabled=true);
  const error=form.querySelector('.form-error');if(error)error.textContent='';
  try {await handleForm(form);}catch(err){showFormError(form,err);}finally{form.dataset.busy='false';buttons.forEach(b=>b.disabled=false);}
});
document.addEventListener('input',event=>{
  const editedForm=event.target.closest('form');if(editedForm){delete editedForm.dataset.requestId;editedForm.dataset.dirty='true';}
  if(event.target.closest('[data-form="withdraw"]'))updateWithdrawalPreview();
  if(event.target.closest('[data-form="admin-adjust"]')) {
    const form=event.target.closest('form');delete form.dataset.reviewed;form.querySelector('.info-box')?.remove();const btn=form.querySelector('button[type="submit"],button:not([type])');if(btn)btn.textContent='Registrar ajuste';
  }
  if(event.target.id==='network-search') {
    const query=event.target.value.toLocaleLowerCase('pt-BR');document.querySelectorAll('[data-network-text]').forEach(row=>row.hidden=!row.dataset.networkText.includes(query));
  }
  if(event.target.id==='freeze-user-search') {
    const query=event.target.value.toLocaleLowerCase('pt-BR');
    const options=[...document.querySelectorAll('#freeze-user-select option')];
    options.forEach(option=>{option.hidden=!String(option.dataset.userText||'').includes(query);});
    const select=document.querySelector('#freeze-user-select');
    const first=options.find(option=>!option.hidden);
    if(select&&((!select.selectedOptions[0]||select.selectedOptions[0].hidden)&&first))select.value=first.value;
  }
  if(event.target.id==='admin-user-search') {
    const query=event.target.value.toLocaleLowerCase('pt-BR');document.querySelectorAll('[data-user-text]').forEach(row=>row.hidden=!row.dataset.userText.includes(query));
  }
});
document.addEventListener('change',event=>{
  const editedForm=event.target.closest('form');if(editedForm){delete editedForm.dataset.requestId;editedForm.dataset.dirty='true';}
  if(event.target.id==='withdraw-wallet')updateWithdrawalPreview();
  if(event.target.closest('[data-form="purchase"]'))updatePurchaseCpf();
  if(event.target.name==='scope'&&event.target.closest('[data-form="admin-freeze"]')) {
    const form=event.target.closest('form'),box=form.querySelector('[data-freeze-user]');
    if(box)box.hidden=form.elements.scope.value!=='user';
  }
  if(event.target.id==='reblock-user-select') {
    const id=event.target.value,options=[...document.querySelectorAll('#reblock-package-select option')];
    options.forEach(option=>{option.hidden=String(option.dataset.packageUser||'')!==String(id);});
    const select=document.querySelector('#reblock-package-select'),first=options.find(option=>!option.hidden);
    if(select&&first)select.value=first.value;
  }
});
window.addEventListener('hashchange',()=>{currentPage=location.hash.slice(1)||'dashboard';if(state){render();window.scrollTo({top:0});}});
dialog.addEventListener('click',event=>{if(event.target===dialog && !busy){const r=dialog.getBoundingClientRect();if(event.clientX<r.left||event.clientX>r.right||event.clientY<r.top||event.clientY>r.bottom)dialog.close();}});
dialog.addEventListener('cancel',event=>{if(busy)event.preventDefault();});

function updateClocks() {
  if(!state)return;
  const now=new Date(state.now).getTime()+Date.now()-stateReceived;
  document.querySelectorAll('[data-countdown]').forEach(el=>{
    const milliseconds=new Date(el.dataset.countdown).getTime()-now;
    if(milliseconds<=0){el.textContent='Aguardando processamento';return;}
    const seconds=Math.floor(milliseconds/1000),days=Math.floor(seconds/86400),hours=Math.floor(seconds%86400/3600),minutes=Math.floor(seconds%3600/60),s=seconds%60;
    el.textContent=`${days?`${days}d `:''}${String(hours).padStart(2,'0')}:${String(minutes).padStart(2,'0')}:${String(s).padStart(2,'0')}`;
    el.title=date(el.dataset.countdown)+' · Brasília';
  });
  document.querySelectorAll('[data-race-countdown]').forEach(el => {
    const remaining = Math.ceil((Date.parse(el.dataset.raceCountdown) - Date.now()) / 1000);
    if (remaining <= 0) {
      el.textContent = 'Horário da largada atingido';
      return;
    }
    const hours = Math.floor(remaining / 3600) % 24;
    const minutes = Math.floor(remaining / 60) % 60;
    el.textContent = `${Math.floor(remaining / 86400)}d ${String(hours).padStart(2,'0')}h ${String(minutes).padStart(2,'0')}m`;
  });
  document.querySelectorAll('[data-current-clock]').forEach(el=>el.textContent=date(now)+' · BRT');
}
setInterval(updateClocks,1000);
let refreshInFlight=false;
setInterval(async()=>{
  // Preserve entered data and any operation in progress. The scheduler runs on the
  // server; this refresh only reflects persisted results in a quiet cockpit.
  if(!state||!session||busy||refreshInFlight||document.hidden)return;
  if(dialog.open && dialog.dataset.chargeId && providerActive() && !document.activeElement?.matches('input,select,textarea')){
    const id=dialog.dataset.chargeId;refreshInFlight=true;
    try{await loadState(false);render();if(dialog.open&&dialog.dataset.chargeId===id)chargeDetails(id);}catch(error){toast(error.message,true);}finally{refreshInFlight=false;}
    return;
  }
  if(dialog.open||document.activeElement?.closest('form')||document.activeElement?.matches('input,select,textarea')||document.querySelector('form[data-busy="true"],form[data-dirty="true"]'))return;
  refreshInFlight=true;
  try {await loadState();}catch(error){toast(error.message,true);}finally{refreshInFlight=false;}
},30000);
// Enquanto uma cobrança Pix real estiver aberta, consulta o provedor com
// frequência para refletir a confirmação sem ação do participante.
let chargeRefreshInFlight=false;
setInterval(async()=>{
  if(!state||!session||busy||refreshInFlight||chargeRefreshInFlight||document.hidden)return;
  if(!(dialog.open&&dialog.dataset.chargeId&&providerActive()))return;
  const openCharge=findCharge(dialog.dataset.chargeId);
  if(!openCharge||openCharge.status!=='pending')return;
  chargeRefreshInFlight=true;
  try{await loadState(false);render();if(dialog.open&&dialog.dataset.chargeId)chargeDetails(dialog.dataset.chargeId);}catch{}finally{chargeRefreshInFlight=false;}
},8000);

async function init() {
  try {
    const data=await api('/api/session');runtime={sandbox:data.sandbox!==false,pixConfigured:Boolean(data.pixConfigured),backend:data.backend||'sqlite'};session=data.user;needsSetup=Boolean(data.needsSetup);
    if(confirmationToken){app.innerHTML=`<main class="full-error">${brand()}<h1>Confirme seu e-mail</h1><p>Conclua o cadastro para entrar.</p>${button('Confirmar cadastro','confirm-email','','primary')}</main>`;}else if(recoveryToken)renderAuth();else if(session)await loadState();else renderAuth();
  } catch(error) {
    app.innerHTML=`<main class="full-error" id="main">${brand()}<h1 class="space-top">O cockpit está indisponível.</h1><p>${esc(error.message)}</p>${button('Tentar novamente','retry','','primary')}</main>`;
    app.querySelector('[data-action="retry"]').addEventListener('click',init);
  }
}
init();
