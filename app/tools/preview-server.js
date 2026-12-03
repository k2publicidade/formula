// Isolated browser QA environment. Never opens or changes the delivered data/.
import { mkdtempSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { createApp } from '../server.js';

const dataDir = mkdtempSync(join(tmpdir(), 'f1w-browser-'));
const { server } = createApp({ dataDir });
const port = Number(process.env.PREVIEW_PORT || 3101);
server.listen(port, '127.0.0.1', () => console.log(`Isolated QA: http://127.0.0.1:${port}`));
process.on('SIGINT', () => server.close(() => process.exit(0)));
process.on('SIGTERM', () => server.close(() => process.exit(0)));
