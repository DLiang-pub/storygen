import { spawn } from 'node:child_process';
import { randomBytes } from 'node:crypto';
import { mkdir, readFile, writeFile, rm } from 'node:fs/promises';
import { resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { parseEnv } from 'node:util';

const root = fileURLToPath(new URL('../../', import.meta.url));
process.chdir(root);
const node = process.execPath;
const wrangler = resolve('node_modules/wrangler/bin/wrangler.js');
const state = resolve('.wrangler/local-state');
const port = Number(process.env.STORYGEN2_PORT || 3810);
const preparationPort = Number(process.env.STORYGEN2_PREPARATION_PORT || 3811);
const host = process.env.STORYGEN2_HOST || '127.0.0.1';
if (![port, preparationPort].every(p => Number.isInteger(p) && p >= 1024 && p <= 65535) || port === preparationPort) throw new Error('Choose two different ports from 1024 to 65535.');
if (!['127.0.0.1', '0.0.0.0'].includes(host)) throw new Error('STORYGEN2_HOST must be 127.0.0.1 or 0.0.0.0.');
let configured = {};
try { configured = parseEnv(await readFile('.dev.vars', 'utf8')); } catch (error) { if (error.code !== 'ENOENT') throw error; }
const secret = randomBytes(32).toString('hex');
const env = { ...process.env, ...configured, STORYGEN2_PREPARATION_SECRET: secret,
  STORYGEN2_PREPARATION_PORT: String(preparationPort), STORYGEN2_PREPARATION_ROOT: resolve(state, 'preparation'),
  STORYGEN2_WORKER_ORIGIN: `http://127.0.0.1:${port}`, WRANGLER_SEND_METRICS: 'false' };
const children = new Set();
const secretFile = resolve('.wrangler', `runtime-${process.pid}.vars`);
let stopping = false;
async function stop(code = 0) { if (stopping) return; stopping = true; for (const child of children) child.kill('SIGTERM'); await rm(secretFile, { force: true }); process.exitCode = code; }
process.on('SIGINT', () => void stop()); process.on('SIGTERM', () => void stop());
function start(args, watch = false) { const child = spawn(node, args, { cwd: root, env, stdio: 'inherit' }); children.add(child); child.once('error', () => void stop(1)); child.once('exit', code => { children.delete(child); if (watch && !stopping) void stop(code || 1); }); return child; }
function run(args) { return new Promise((res, rej) => { const child = start(args); child.once('error', rej); child.once('exit', code => code === 0 ? res() : rej(new Error('Setup command failed.'))); }); }
try {
  await run(['scripts/local/prepare-runtime.mjs']);
  await run([wrangler, 'd1', 'migrations', 'apply', 'DB', '--config', '.wrangler/local/wrangler.json', '--local', '--persist-to', state]);
  await mkdir('.wrangler', { recursive: true });
  const vars = Object.fromEntries(['OPENAI_API_KEY', 'ANTHROPIC_API_KEY'].map(k => [k, env[k] || '']));
  Object.assign(vars, { STORYGEN2_PREPARATION_SECRET: secret, STORYGEN2_PREPARATION_PORT: String(preparationPort) });
  await writeFile(secretFile, Object.entries(vars).map(([k, v]) => `${k}=${JSON.stringify(v)}`).join('\n'), { mode: 0o600 });
  start([wrangler, 'dev', '--config', '.wrangler/local/wrangler.json', '--env-file', secretFile, '--ip', host, '--port', String(port), '--inspector-port', '0', '--persist-to', state, '--local', '--no-show-interactive-dev-session'], true);
  let ready = false;
  for (let attempt = 0; attempt < 120 && !stopping; attempt++) { try { const r = await fetch(`http://127.0.0.1:${port}/`); if (r.ok) { ready = true; break; } } catch {} await new Promise(r => setTimeout(r, 250)); }
  if (!ready) throw new Error('The local app did not become ready.');
  start(['scripts/local/preparation-server.mjs'], true);
  console.log(`StoryGen: http://127.0.0.1:${port} (fictional demo; generation requires your API key)`);
} catch (error) { console.error(error.message); await stop(1); }
