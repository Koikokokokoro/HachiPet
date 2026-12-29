// 左右边界：把桌宠推到窗口最左/最右，确认画布与命中区都还在视口内。
import assert from 'node:assert/strict';
import { readFile, writeFile } from 'node:fs/promises';
import { join } from 'node:path';

const raw = await readFile(join(process.env.APPDATA || '', 'Antigravity', 'DevToolsActivePort'), 'utf8');
const port = Number(raw.split(/\r?\n/)[0]);
const list = await (await fetch(`http://127.0.0.1:${port}/json/list`)).json();
const target = list.find((item) => item.type === 'page' && /^http:\/\/127\.0\.0\.1:\d+\/c\//.test(item.url));
assert.ok(target, 'workspace target');
const ws = new WebSocket(target.webSocketDebuggerUrl);
await new Promise((resolve, reject) => { ws.addEventListener('open', resolve, { once: true }); ws.addEventListener('error', reject, { once: true }); });
const pending = new Map(), contexts = [];
let nextId = 0;
ws.addEventListener('message', (event) => {
  const message = JSON.parse(String(event.data));
  if (message.method === 'Runtime.executionContextCreated') contexts.push(message.params.context);
  if (!message.id || !pending.has(message.id)) return;
  const item = pending.get(message.id); pending.delete(message.id);
  if (message.error) item.reject(new Error(message.error.message)); else item.resolve(message.result || {});
});
const send = (method, params = {}) => new Promise((resolve, reject) => { const id = ++nextId; pending.set(id, { resolve, reject }); ws.send(JSON.stringify({ id, method, params })); });
async function evaluate(expression, contextId) {
  const result = await send('Runtime.evaluate', { expression, contextId, returnByValue: true });
  if (result.exceptionDetails) throw new Error(result.exceptionDetails.exception?.description || result.exceptionDetails.text);
  return result.result?.value;
}
await send('Page.enable'); await send('Runtime.enable');
const tree = await send('Page.getFrameTree');
const frames = [];
(function walk(node) { frames.push(node.frame); for (const child of node.childFrames || []) walk(child); })(tree.frameTree);
const frame = frames.find((f) => /^http:\/\/127\.0\.0\.1:\d+\/\?embed=1/.test(f.url));
assert.ok(frame, 'PET iframe');
const ctx = contexts.filter((c) => c.auxData?.frameId === frame.id && c.auxData?.isDefault).pop();
assert.ok(ctx, 'PET context');
const pet = (expression) => evaluate(expression, ctx.id);
const host = (expression) => evaluate(expression);

async function place(x) {
  await pet(`PET.body.halt();PET.body.F.x=${x};PET.body.F.y=PET.body.floor;PET.body.F.vx=0;
    PET.manual(true);PET.frame(0.05);PET.manual(false);true`);
  await new Promise((r) => setTimeout(r, 120));
  return host(`(()=>{const h=document.querySelector('[data-agy-hachipet-host]'),s=h.shadowRoot;
    const rects=[...s.querySelectorAll('.hit')].map((n)=>{const r=n.getBoundingClientRect();return {l:r.left,t:r.top,r:r.right,b:r.bottom}});
    const f=s.querySelector('iframe').getBoundingClientRect();
    return {vw:innerWidth,vh:innerHeight,iframe:{l:f.left,t:f.top,r:f.right,b:f.bottom},rects}})()`);
}

try {
  await pet(`Object.defineProperty(document,'hidden',{configurable:true,get:()=>false});
    Object.defineProperty(document,'visibilityState',{configurable:true,get:()=>'visible'});
    document.dispatchEvent(new Event('visibilitychange'));true`);
  for (const [x, label] of [[30, 'left edge'], [1890, 'right edge']]) {
    const g = await place(x);
    assert.ok(g.iframe.l >= -0.5 && g.iframe.r <= g.vw + 0.5, `${label}: iframe spans the window`);
    for (const r of g.rects) {
      assert.ok(r.l >= -0.5 && r.r <= g.vw + 0.5, `${label}: hit rect inside the window ${JSON.stringify(r)}`);
      assert.ok(r.t >= -0.5 && r.b <= g.vh + 0.5, `${label}: hit rect vertically inside`);
    }
    console.log(`PASS ${label}: iframe ${Math.round(g.iframe.l)}..${Math.round(g.iframe.r)}, hits ${g.rects.length} inside ${g.vw}x${g.vh}`);
  }
  const image = await send('Page.captureScreenshot', { format: 'png', captureBeyondViewport: false });
  const file = join(process.env.USERPROFILE || '', '.gemini', 'antigravity', 'plugin_data', 'agy-hachipet', 'edge-left.png');
  await writeFile(file, Buffer.from(image.data, 'base64'));
  console.log('Screenshot: ' + file);
} finally {
  await pet(`PET.home();PET.manual(false);delete document.hidden;delete document.visibilityState;
    document.dispatchEvent(new Event('visibilitychange'));true`).catch(() => {});
  ws.close();
}
