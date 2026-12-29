// Antigravity 插件内置 Hook 上报脚本：仅转发匿名会话生命周期状态给本地 HachiPet Sidecar。
// 严格 fail-open：任何异常都在 250ms 内静默退出并输出合法空 JSON，绝不阻塞 Agent 流程。
import { readFile } from 'node:fs/promises';
import http from 'node:http';
import { basename, join } from 'node:path';
import { homedir } from 'node:os';

function readStdin() {
  return new Promise((resolve) => {
    let data = '';
    const timer = setTimeout(() => resolve(data), 150);
    process.stdin.setEncoding('utf8');
    process.stdin.on('data', (chunk) => {
      data += chunk;
      if (data.length > 262144) { clearTimeout(timer); resolve(data); }
    });
    process.stdin.on('end', () => { clearTimeout(timer); resolve(data); });
    process.stdin.on('error', () => { clearTimeout(timer); resolve(data); });
  });
}

function shortLabel(payload) {
  const rawPath = payload?.cwd || (Array.isArray(payload?.workspacePaths) ? payload.workspacePaths[0] : '') || '';
  if (typeof rawPath !== 'string' || !rawPath.trim()) return '';
  const cleaned = rawPath.replace(/[\\/]+$/, '');
  const name = basename(cleaned).trim();
  if (!name || name === '.' || name === '..') return '';
  return name.slice(0, 24);
}

function postJson(port, token, body) {
  return new Promise((resolve) => {
    const buf = Buffer.from(JSON.stringify(body), 'utf8');
    const req = http.request({
      hostname: '127.0.0.1',
      port,
      path: '/hook',
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        'Content-Length': buf.length,
        'x-hachipet-token': token
      }
    }, (res) => {
      res.resume();
      res.on('end', resolve);
    });
    req.on('error', resolve);
    req.setTimeout(220, () => { req.destroy(); resolve(); });
    req.end(buf);
  });
}

let eventName = '';
try {
  const raw = await readStdin();
  const payload = raw ? JSON.parse(raw) : null;
  eventName = String(payload?.hookEventName || '');
  const id = typeof payload?.conversationId === 'string' ? payload.conversationId.trim() : '';
  const rootId = typeof payload?.rootConversationId === 'string' ? payload.rootConversationId.trim() : '';
  // 过滤内部子代理会话（conversationId !== rootConversationId），避免单个任务派发多个 subagent 时重复计数。
  const isSubagent = Boolean(rootId && id && rootId !== id);
  if (id && !isSubagent && (eventName === 'PreInvocation' || eventName === 'PostInvocation' || eventName === 'Stop')) {
    const dataDir = process.env.PLUGIN_DATA ||
      process.env.ANTIGRAVITY_SIDECAR_DATA_DIR ||
      join(homedir(), '.gemini', 'antigravity', 'plugin_data', 'agy-hachipet');
    const metaRaw = await readFile(join(dataDir, 'sidecar_endpoint.json'), 'utf8').catch(() => '');
    const meta = metaRaw ? JSON.parse(metaRaw) : null;
    const port = Number(meta?.port);
    const token = typeof meta?.token === 'string' ? meta.token : '';
    if (Number.isInteger(port) && port > 0 && port <= 65535 && token) {
      await postJson(port, token, {
        id,
        event: eventName,
        label: shortLabel(payload),
        invocationNum: Number.isFinite(Number(payload?.invocationNum)) ? Number(payload.invocationNum) : 0,
        fullyIdle: payload?.fullyIdle !== false,
        continuationActive: Boolean(payload?.continuationActive),
        terminationReason: typeof payload?.terminationReason === 'string' ? payload.terminationReason : '',
        hasError: Boolean(payload?.error),
        ts: Date.now() / 1000
      });
    }
  }
} catch {}

// 严格按 Antigravity protojson 契约输出空结果，不阻断任何调用或 Stop 流程。
process.stdout.write(eventName === 'Stop' ? '{"decision":""}\n' : '{}\n');
