import { readFile, writeFile } from 'node:fs/promises';
import http from 'node:http';
import { join } from 'node:path';
import { buildFloatingWidgetScript } from './floating_widget.js';

const LOOPBACK = new Set(['127.0.0.1', 'localhost', '[::1]']);

function profileDir() {
  if (process.platform === 'win32') {
    return join(process.env.APPDATA || join(process.env.USERPROFILE || '', 'AppData', 'Roaming'), 'Antigravity');
  }
  if (process.platform === 'darwin') return join(process.env.HOME || '', 'Library', 'Application Support', 'Antigravity');
  return join(process.env.HOME || '', '.config', 'Antigravity');
}

function getJson(port, path) {
  return new Promise((resolve, reject) => {
    const req = http.request({ hostname: '127.0.0.1', port, path, method: 'GET' }, (res) => {
      let body = '';
      res.setEncoding('utf8');
      res.on('data', (chunk) => {
        body += chunk;
        if (body.length > 1048576) req.destroy(new Error('Response too large'));
      });
      res.on('end', () => {
        if (res.statusCode !== 200) return reject(new Error(`HTTP ${res.statusCode}`));
        try { resolve(JSON.parse(body)); } catch (error) { reject(error); }
      });
    });
    req.on('error', reject);
    req.setTimeout(2000, () => req.destroy(new Error('Timeout')));
    req.end();
  });
}

function validTarget(target, debugPort, resourcePort) {
  try {
    const page = new URL(target.url);
    const ws = new URL(target.webSocketDebuggerUrl);
    if (target.type !== 'page' || Number(page.port) === resourcePort) return false;
    if (!/^\/c\/[0-9a-f-]{20,}\/?$/i.test(page.pathname)) return false;
    return (page.protocol === 'http:' || page.protocol === 'https:') &&
      LOOPBACK.has(page.hostname) && ws.protocol === 'ws:' && LOOPBACK.has(ws.hostname) && Number(ws.port) === debugPort;
  } catch { return false; }
}

async function targets(resourcePort) {
  const raw = await readFile(join(profileDir(), 'DevToolsActivePort'), 'utf8');
  const port = Number(raw.split(/\r?\n/)[0]);
  if (!Number.isInteger(port) || port < 1 || port > 65535) throw new Error('Invalid DevToolsActivePort');
  const list = await getJson(port, '/json/list');
  return Array.isArray(list) ? list.filter((target) => validTarget(target, port, resourcePort)) : [];
}

class CdpClient {
  constructor(wsUrl) {
    this.wsUrl = wsUrl;
    this.pending = new Map();
    this.nextId = 0;
    this.closed = false;
    this.scriptId = null;
    this.mounted = false;
    this.healthyTicks = 0;
  }
  async open() {
    this.ws = new WebSocket(this.wsUrl);
    this.ws.addEventListener('message', (event) => {
      try {
        if (typeof event.data !== 'string' || event.data.length > 2097152) return;
        const message = JSON.parse(event.data);
        if (!message.id) return;
        const item = this.pending.get(message.id);
        if (!item) return;
        this.pending.delete(message.id);
        clearTimeout(item.timer);
        if (message.error) item.reject(new Error(message.error.message || String(message.error.code)));
        else item.resolve(message.result || {});
      } catch {}
    });
    this.ws.addEventListener('close', () => this.disconnect());
    await new Promise((resolve, reject) => {
      const timer = setTimeout(() => { this.close(); reject(new Error('WebSocket timeout')); }, 4000);
      this.ws.addEventListener('open', () => { clearTimeout(timer); resolve(); }, { once: true });
      this.ws.addEventListener('error', () => { clearTimeout(timer); this.close(); reject(new Error('WebSocket error')); }, { once: true });
    });
  }
  send(method, params = {}) {
    if (this.closed || this.ws?.readyState !== 1) return Promise.reject(new Error('Closed'));
    return new Promise((resolve, reject) => {
      const id = ++this.nextId;
      const timer = setTimeout(() => { this.pending.delete(id); reject(new Error(`CDP timeout: ${method}`)); }, 5000);
      this.pending.set(id, { resolve, reject, timer });
      this.ws.send(JSON.stringify({ id, method, params }));
    });
  }
  disconnect() {
    if (this.closed) return;
    this.closed = true;
    for (const item of this.pending.values()) { clearTimeout(item.timer); item.reject(new Error('Disconnected')); }
    this.pending.clear();
  }
  close() { this.disconnect(); try { this.ws?.close(); } catch {} }
}

function evaluationError(result) {
  const detail = result?.exceptionDetails;
  if (!detail) return;
  throw new Error(detail.exception?.description || detail.text || 'Widget evaluation failed');
}

export function startFloatingInjector(baseUrl, statusFile) {
  const resourcePort = Number(new URL(baseUrl).port);
  const widgetCode = buildFloatingWidgetScript(baseUrl);
  const sessions = new Map();
  let ticking = false;
  let stopped = false;
  let lastStatus = '';
  let currentTick = null;

  async function status(state, detail) {
    if (stopped) return;
    const mounted = [...sessions.values()].filter((client) => client.mounted).length;
    const key = `${state}:${detail}:${sessions.size}:${mounted}`;
    if (key === lastStatus) return;
    lastStatus = key;
    try {
      await writeFile(statusFile, JSON.stringify({ state, detail, windows: sessions.size, mounted, updatedAt: new Date().toISOString() }, null, 2));
    } catch {}
  }

  async function attach(target) {
    const client = new CdpClient(target.webSocketDebuggerUrl);
    await client.open();
    try {
      await client.send('Page.enable');
      await client.send('Runtime.enable');
      const added = await client.send('Page.addScriptToEvaluateOnNewDocument', { source: widgetCode });
      client.scriptId = added?.identifier || null;
      // 若同源悬浮层已在当前 SPA 页面存活（例如从设置/插件页切回对话），直接复用，不销毁重建。
      const alive = await client.send('Runtime.evaluate', {
        expression: `(()=>{const h=document.querySelector('[data-agy-hachipet-host]');return Boolean(window.__agyHachiPetInstalled&&h?.shadowRoot&&h.dataset.origin===${JSON.stringify(new URL(baseUrl).origin)})})()`,
        returnByValue: true
      });
      if (alive?.result?.value) {
        client.mounted = true;
        client.healthyTicks = 1;
        return client;
      }
      evaluationError(await client.send('Runtime.evaluate', { expression: widgetCode, returnByValue: true }));
      return client;
    } catch (error) { await cleanup(client); throw error; }
  }

  async function cleanup(client) {
    try {
      if (client.scriptId) await client.send('Page.removeScriptToEvaluateOnNewDocument', { identifier: client.scriptId });
      await client.send('Runtime.evaluate', { expression: 'window.__agyHachiPetDispose?.()' });
    } catch {}
    client.close();
  }

  async function tick() {
    if (ticking || stopped) return;
    ticking = true;
    try {
      const found = await targets(resourcePort);
      if (stopped) return;
      const active = new Set(found.map((target) => target.webSocketDebuggerUrl));
      for (const [url, client] of sessions) {
        if (!active.has(url) || client.closed) { client.close(); sessions.delete(url); }
      }
      for (const target of found) {
        if (!sessions.has(target.webSocketDebuggerUrl)) {
          try {
            const client = await attach(target);
            if (stopped) { await cleanup(client); return; }
            sessions.set(target.webSocketDebuggerUrl, client);
          } catch {}
        }
        if (stopped) return;
      }
      for (const [url, client] of sessions) {
        if (client.mounted && client.healthyTicks > 0 && client.healthyTicks < 2) {
          client.healthyTicks += 1;
          continue;
        }
        try {
          const result = await client.send('Runtime.evaluate', {
            expression: `(()=>{const h=document.querySelector('[data-agy-hachipet-host]');return {installed:Boolean(window.__agyHachiPetInstalled),mounted:Boolean(h?.shadowRoot),ready:h?.dataset.ready==='1'}})()`,
            returnByValue: true
          });
          evaluationError(result);
          const value = result?.result?.value;
          client.mounted = Boolean(value?.mounted);
          if (!value?.installed || !value?.mounted) {
            client.healthyTicks = 0;
            evaluationError(await client.send('Runtime.evaluate', { expression: widgetCode, returnByValue: true }));
          } else {
            client.healthyTicks = value?.ready ? 1 : 0;
          }
          if (stopped) return;
        } catch { client.close(); sessions.delete(url); }
      }
      await status(sessions.size ? 'mounted' : 'waiting-target', sessions.size ? 'HachiPet overlay attached' : 'Waiting for Antigravity workspace');
    } catch (error) {
      await status(error?.code === 'ENOENT' ? 'no-devtools-port' : 'reconnecting', error?.message || 'Waiting for Antigravity');
    } finally { ticking = false; }
  }

  function requestTick() {
    if (!currentTick) currentTick = tick().finally(() => { currentTick = null; });
    return currentTick;
  }
  void requestTick();
  const interval = setInterval(() => void requestTick(), 4000);
  return {
    async dispose() {
      stopped = true;
      clearInterval(interval);
      await currentTick;
      for (const client of sessions.values()) {
        await cleanup(client);
      }
      sessions.clear();
    }
  };
}
