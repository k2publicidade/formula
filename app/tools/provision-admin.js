// Offline provisioning for a future live deployment. No secret is printed or copied.
import { readFileSync, writeFileSync, existsSync, mkdirSync } from 'node:fs';
import { resolve, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';
import { createEngine } from '../lib/engine.js';
import { hashPassword } from '../lib/auth.js';

if(process.env.F1W_BACKEND==='supabase')throw new Error('No modo Supabase use f1w.provision_admin no SQL Editor; este script e somente SQLite.');

const appDir = resolve(dirname(fileURLToPath(import.meta.url)), '..');
const dataDir = process.env.F1W_DATA_DIR || resolve(appDir, 'data-live');
const passwordFile = process.env.F1WORLD_ADMIN_PASSWORD_FILE;
if (!passwordFile || !process.env.F1WORLD_ADMIN_NAME || !process.env.F1WORLD_ADMIN_EMAIL || !process.env.F1WORLD_ADMIN_PHONE) throw new Error('Provisione nome, e-mail, telefone e caminho do arquivo protegido da senha pelo fluxo seguro OpenBot.');
const passwordHash = hashPassword(readFileSync(passwordFile, 'utf8').trim());
mkdirSync(dataDir, { recursive: true });
const modeFile = resolve(dataDir, 'mode.json');
if (existsSync(modeFile)) {
  if (JSON.parse(readFileSync(modeFile, 'utf8')).mode !== 'live') throw new Error('Nao reutilize o banco de simulacao.');
} else {
  if (existsSync(resolve(dataDir, 'domain.sqlite'))) throw new Error('Banco existente sem modo verificado.');
  writeFileSync(modeFile, JSON.stringify({ mode: 'live' }), { flag: 'wx', mode: 0o600 });
}
const engine = createEngine({ filename: resolve(dataDir, 'domain.sqlite'), sandbox: false });
try {
  if (engine.hasAdmin()) throw new Error('Administrador ja provisionado. Use recuperacao de acesso para redefinir senha.');
  engine.bootstrapAdmin({ name: process.env.F1WORLD_ADMIN_NAME, email: process.env.F1WORLD_ADMIN_EMAIL, phone: process.env.F1WORLD_ADMIN_PHONE, passwordHash });
  console.log('Administrador provisionado. Nenhuma senha foi exibida.');
} finally { engine.close(); }
