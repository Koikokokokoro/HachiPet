import { createServer } from 'node:http';
import { existsSync } from 'node:fs';
import { mkdir, readFile, stat, writeFile } from 'node:fs/promises';
import { dirname, extname, join, resolve, sep } from 'node:path';
import { fileURLToPath } from 'node:url';
import { homedir } from 'node:os';
import { startFloatingInjector } from './cdp_injector.mjs';
import { buildFloatingWidgetScript } from './floating_widget.js';

const __dirname = dirname(fileURLToPath(import.meta.url));
const localWeb = resolve(__dirname, 'web');
const webRoot = existsSync(localWeb) ? localWeb : resolve(__dirname, '..', '..', 'web');
const standalone = process.argv.includes('--standalone');
const useCdp = !process.argv.includes('--no-cdp') && (!standalone || process.argv.includes('--cdp'));
const portIndex = process.argv.indexOf('--port');
const requestedPort = portIndex >= 0 ? Number(process.argv[portIndex + 1]) : (standalone ? 18520 : 0);
const port = Number.isInteger(requestedPort) && requestedPort >= 0 && requestedPort <= 65535
  ? requestedPort : 0;
const dataDir = process.env.ANTIGRAVITY_SIDECAR_DATA_DIR ||
  join(homedir(), '.gemini', 'antigravity', 'plugin_data', 'agy-hachipet');
const statusFile = join(dataDir, 'floating_status.json');
const MIME = {
  '.html': 'text/html; charset=utf-8', '.js': 'application/javascript; charset=utf-8',
  '.mjs': 'application/javascript; charset=utf-8', '.json': 'application/json; charset=utf-8',
  '.css': 'text/css; charset=utf-8', '.png': 'image/png', '.webp': 'image/webp',
  '.svg': 'image/svg+xml', '.m4a': 'audio/mp4', '.bin': 'application/octet-stream'
};
let baseUrl = '';
let injector = null;
const FETCH_BLOCKED_PORTS = new Set([
  1, 7, 9, 11, 13, 15, 17, 19, 20, 21, 22, 23, 25, 37, 42, 43, 53, 69, 77, 79,
  87, 95, 101, 102, 103, 104, 109, 110, 111, 113, 115, 117, 119, 123, 135, 137, 139,
  143, 161, 179, 389, 427, 465, 512, 513, 514, 515, 526, 530, 531, 532, 540, 548, 554,
  556, 563, 587, 601, 636, 989, 990, 993, 995, 1719, 1720, 1723, 2049, 3659, 4045,
  5060, 5061, 6000, 6566, 6665, 6666, 6667, 6668, 6669, 6697, 10080
]);

function webPath(pathname) {
  let decoded;
  try { decoded = decodeURIComponent(pathname); } catch { return null; }
  if (decoded.includes('\0') || decoded.includes('\\')) return null;
  const file = resolve(webRoot, decoded.replace(/^\/+/, '') || 'index.html');
  return file === webRoot || !file.startsWith(webRoot + sep) ? null : file;
}

function previewHtml() {
  const script = buildFloatingWidgetScript(baseUrl);
  return '<!doctype html><html lang="zh-CN"><meta charset="utf-8"><title>Pet Overlay Preview</title>' +
    '<style>body{margin:0;min-height:100vh;background:linear-gradient(135deg,#182235,#29354b);color:#dce7fa;font:14px system-ui;padding:32px}main{opacity:.55}</style>' +
    '<main><h1>Antigravity 悬浮层预览</h1><p>透明区域不拦截点击；单击左下角「哈基米」或右键桌宠打开菜单。</p></main><script>' + script + '</script>';
}

const server = createServer(async (req, res) => {
  try {
    if (req.method !== 'GET' && req.method !== 'HEAD') {
      res.writeHead(405, { Allow: 'GET, HEAD' }); res.end(); return;
    }
    const url = new URL(req.url || '/', 'http://127.0.0.1');
    if (url.pathname === '/health') {
      const body = Buffer.from(JSON.stringify({ ok: true, name: 'agy-hachipet' }));
      res.writeHead(200, { 'Content-Type': MIME['.json'], 'Content-Length': body.length, 'Cache-Control': 'no-store' });
      res.end(req.method === 'HEAD' ? undefined : body); return;
    }
    if (url.pathname === '/preview') {
      const body = Buffer.from(previewHtml());
      res.writeHead(200, { 'Content-Type': MIME['.html'], 'Content-Length': body.length, 'Cache-Control': 'no-store' });
      res.end(req.method === 'HEAD' ? undefined : body); return;
    }
    const file = webPath(url.pathname);
    if (!file) { res.writeHead(400); res.end('Bad path'); return; }
    const info = await stat(file).catch(() => null);
    if (!info?.isFile()) { res.writeHead(404); res.end('Not found'); return; }
    const body = req.method === 'HEAD' ? null : await readFile(file);
    const ext = extname(file).toLowerCase();
    const immutableAsset = (url.pathname.startsWith('/art/') || url.pathname.startsWith('/voice/')) &&
      (ext === '.png' || ext === '.webp' || ext === '.m4a' || ext === '.bin');
    res.writeHead(200, {
      'Content-Type': MIME[ext] || 'application/octet-stream',
      'Content-Length': info.size,
      'X-Content-Type-Options': 'nosniff',
      'Cache-Control': immutableAsset ? 'public, max-age=3600' : 'no-cache'
    });
    res.end(body || undefined);
  } catch {
    if (!res.headersSent) res.writeHead(500);
    res.end('Internal error');
  }
});

await mkdir(dataDir, { recursive: true });
async function listenOnce(listenPort) {
  await new Promise((resolveListen, reject) => {
    const onError = (error) => reject(error);
    server.once('error', onError);
    server.listen(listenPort, '127.0.0.1', () => { server.off('error', onError); resolveListen(); });
  });
}
for (let attempt = 0; attempt < 20; attempt++) {
  await listenOnce(port);
  if (!FETCH_BLOCKED_PORTS.has(server.address().port)) break;
  await new Promise((resolveClose) => server.close(resolveClose));
  if (port !== 0) throw new Error(`Browser-blocked port: ${port}`);
  if (attempt === 19) throw new Error('No browser-safe loopback port available');
}
baseUrl = `http://127.0.0.1:${server.address().port}`;
console.log(`[hachipet] resources: ${baseUrl}`);
if (standalone) console.log(`[hachipet] preview: ${baseUrl}/preview`);
if (useCdp) injector = startFloatingInjector(baseUrl, statusFile);
else await writeFile(statusFile, JSON.stringify({ state: 'standalone', detail: 'CDP disabled', windows: 0, updatedAt: new Date().toISOString() }, null, 2));

let closing = false;
async function shutdown() {
  if (closing) return;
  closing = true;
  try { await injector?.dispose(); } catch {}
  await new Promise((resolveClose) => server.close(resolveClose));
  process.exit(0);
}
process.on('SIGINT', () => void shutdown());
process.on('SIGTERM', () => void shutdown());
