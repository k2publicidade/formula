import { createApp } from '../server.js';
import { createRuntimeApp } from '../lib/runtime.js';

// Uma instancia por funcao serverless: o pool PostgreSQL e reaproveitado
// entre invocacoes quentes. Jobs de fundo ficam desligados (ver /api/cron).
let appPromise = null;
const app = () => {
  appPromise ||= createRuntimeApp(process.env, createApp, { jobs: false }).catch(error => {
    appPromise = null;
    throw error;
  });
  return appPromise;
};

export default async function handler(request, response) {
  const { handle } = await app();
  return handle(request, response);
}
