import { createApp } from '../server.js';
import { createRuntimeApp } from '../lib/runtime.js';

let appPromise;
const app = () => {
  appPromise ??= createRuntimeApp(process.env, createApp, { jobs: false, hosted: true }).catch(error => {
    appPromise = undefined;
    throw error;
  });
  return appPromise;
};

export default async function handler(request, response) {
  let runtime;
  try {
    runtime = await app();
  } catch {
    response.writeHead(503, {
      'Content-Type': 'application/json; charset=utf-8',
      'Cache-Control': 'no-store',
    });
    response.end(JSON.stringify({ error: 'Ambiente de homologacao indisponivel.' }));
    return;
  }
  return runtime.handle(request, response);
}
