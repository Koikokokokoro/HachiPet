// Resize the live workspace viewport via CDP emulation and assert the pet stays fully visible.
import assert from 'node:assert/strict';
import { readFile, writeFile } from 'node:fs/promises';
import { join } from 'node:path';

const raw = await readFile(join(process.env.APPDATA || '', 'Antigravity', 'DevToolsActivePort'), 'utf8');
const port = Number(raw.split(/\r?\n/)[0]);
const list = await (await fetch(`http://127.0.0.1:${port}/json/list`)).json();
const target = list.find((item) => item.type === 'page' && /^http:\/\/127\.0\.0\.1:\d+\/c\//.test(item.url));
assert.ok(target, 'Antigravity workspace target');
const ws = new WebSocket(target.webSocketDebuggerUrl);
await new Promise((resolve, reject) => { ws.addEventListener('open', resolve, { once: true }); ws.addEventListener('error', reject, { once: true }); });
const pending = new Map();
let nextId = 0;
ws.addEventListener('message', (event) => {
  const message = JSON.parse(String(event.data));
  if (!message.id || !pending.has(message.id)) return;
  const item = pending.get(message.id); pending.delete(message.id);
  if (message.error) item.reject(new Error(message.error.message)); else item.resolve(message.result || {});
});
function send(method, params = {}) {
  return new Promise((resolve, reject) => { const id = ++nextId; pending.set(id, { resolve, reject }); ws.send(JSON.stringify({ id, method, params })); });
}
async function evaluate(expression) {
  const result = await send('Runtime.evaluate', { expression, returnByValue: true });
  if (result.exceptionDetails) throw new Error(result.exceptionDetails.exception?.description || result.exceptionDetails.text);
  return result.result?.value;
}
const geometry = `(()=>{const h=document.querySelector('[data-agy-hachipet-host]');if(!h)return null;
  const s=h.shadowRoot,b=s.querySelector('.chip').getBoundingClientRect(),st=s.querySelector('.stage').getBoundingClientRect();
  const f=s.querySelector('iframe').getBoundingClientRect();
  return {vw:innerWidth,vh:innerHeight,bar:{x:b.x,y:b.y,w:b.width,h:b.height},
    stage:{x:st.x,y:st.y,w:st.width,h:st.height},iframe:{x:f.x,y:f.y,w:f.width,h:f.height},
    stageH:h.dataset.stageH}})()`;
const wait = (ms) => new Promise((resolve) => setTimeout(resolve, ms));
async function shot(name) {
  const image = await send('Page.captureScreenshot', { format: 'png', captureBeyondViewport: false });
  const file = join(process.env.USERPROFILE || '', '.gemini', 'antigravity', 'plugin_data', 'agy-hachipet', name);
  await writeFile(file, Buffer.from(image.data, 'base64'));
  return file;
}
function assertInside(g, label) {
  assert.ok(g.bar.x >= 0 && g.bar.y >= 0, `${label}: chip origin ${JSON.stringify(g.bar)}`);
  assert.ok(g.bar.x + g.bar.w <= g.vw + 0.5, `${label}: chip right ${JSON.stringify(g.bar)} vw=${g.vw}`);
  assert.ok(g.bar.y + g.bar.h <= g.vh + 0.5, `${label}: chip bottom`);
  assert.equal(Math.round(g.stage.x), 0, `${label}: stage starts at the left edge`);
  assert.equal(Math.round(g.stage.y), 0, `${label}: stage starts at the top edge`);
  assert.ok(Math.abs(g.stage.w - g.vw) <= 1, `${label}: stage spans the full width ${g.stage.w} vs ${g.vw}`);
  assert.ok(Math.abs(g.stage.h - g.vh) <= 1, `${label}: stage spans the full height ${g.stage.h} vs ${g.vh}`);
  assert.ok(Math.abs(g.iframe.w - g.vw) <= 1 && Math.abs(g.iframe.h - g.vh) <= 1, `${label}: iframe fills the stage`);
  console.log(`PASS ${label}: ${g.vw}x${g.vh} stage ${Math.round(g.stage.w)}x${Math.round(g.stage.h)}, chip ${Math.round(g.bar.x)},${Math.round(g.bar.y)}`);
}

try {
  const before = await evaluate(geometry);
  assert.ok(before, 'widget mounted');
  assertInside(before, 'full window');
  await shot('resize-before.png');
  for (const [width, height] of [[1180, 760], [900, 640]]) {
    await send('Emulation.setDeviceMetricsOverride', { width, height, deviceScaleFactor: 1, mobile: false });
    await wait(700);
    const g = await evaluate(geometry);
    assertInside(g, `emulated ${width}x${height}`);
    await shot(`resize-${width}x${height}.png`);
  }
} finally {
  await send('Emulation.clearDeviceMetricsOverride');
  await wait(700);
  const after = await evaluate(geometry);
  assertInside(after, 'restored window');
  console.log('RESTORED ' + JSON.stringify({ vw: after.vw, vh: after.vh, stage: after.stage, bar: after.bar }));
  ws.close();
}
