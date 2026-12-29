// Verify parent preferences survive a fresh iframe origin/storage, then restore defaults.
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import { join } from 'node:path';

const raw = await readFile(join(process.env.APPDATA || '', 'Antigravity', 'DevToolsActivePort'), 'utf8');
const port = Number(raw.split(/\r?\n/)[0]);
const list = await (await fetch(`http://127.0.0.1:${port}/json/list`)).json();
const target = list.find((item) => item.type === 'page' && /^http:\/\/127\.0\.0\.1:\d+\/c\//.test(item.url));
assert.ok(target);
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
function send(method, params = {}) {
  return new Promise((resolve, reject) => { const id = ++nextId; pending.set(id, { resolve, reject }); ws.send(JSON.stringify({ id, method, params })); });
}
async function evaluate(expression, contextId) {
  const result = await send('Runtime.evaluate', { expression, contextId, returnByValue: true });
  if (result.exceptionDetails) throw new Error(result.exceptionDetails.exception?.description || result.exceptionDetails.text);
  return result.result?.value;
}
const host = (expression) => evaluate(expression);
async function petContext() {
  const tree = await send('Page.getFrameTree'), frames = [];
  function walk(node) { frames.push(node.frame); for (const child of node.childFrames || []) walk(child); }
  walk(tree.frameTree);
  const frame = frames.find((item) => /^http:\/\/127\.0\.0\.1:\d+\/\?embed=1/.test(item.url));
  assert.ok(frame, 'PET frame');
  const matches = contexts.filter((item) => item.auxData?.frameId === frame.id && item.auxData?.isDefault);
  const context = matches[matches.length - 1];
  assert.ok(context, 'PET default context');
  return context.id;
}
async function waitReady() {
  const deadline = Date.now() + 15000;
  while (Date.now() < deadline) {
    if (await host(`document.querySelector('[data-agy-hachipet-host]')?.dataset.ready === '1'`)) return;
    await new Promise((resolve) => setTimeout(resolve, 150));
  }
  throw new Error('PET ready timeout');
}
async function setFreshPreference(pref) {
  await host(`localStorage.setItem('agyHachiPet:pref:v1',${JSON.stringify(JSON.stringify(pref))});true`);
  const context = await petContext();
  await evaluate('localStorage.clear();true', context);
  await host('window.__agyHachiPetDispose?.();true');
  await waitReady();
  return petContext();
}
async function reloadWithPreference(pref) {
  await host(`localStorage.setItem('agyHachiPet:pref:v1',${JSON.stringify(JSON.stringify(pref))});true`);
  const previous = await petContext();
  await evaluate('localStorage.clear();location.reload();true', previous);
  const deadline = Date.now() + 15000;
  while (Date.now() < deadline) {
    try {
      const current = await petContext();
      if (current !== previous && await evaluate('Boolean(window.PET)', current)) return current;
    } catch {}
    await new Promise((resolve) => setTimeout(resolve, 150));
  }
  throw new Error('iframe reload timeout');
}
await send('Page.enable'); await send('Runtime.enable');
try {
  let context = await setFreshPreference({ open: true, muted: true, skin: 'tang', size: 1.4, grow: 'free', best: 1.23 });
  const deadline = Date.now() + 8000;
  while (Date.now() < deadline && await evaluate(`PET.cfg.skin`, context) !== 'tang') await new Promise((resolve) => setTimeout(resolve, 100));
  assert.equal(await evaluate(`PET.cfg.skin`, context), 'tang');
  assert.equal(await evaluate(`PET.brain.grow`, context), 'free');
  assert.equal(await evaluate(`PET.sound.on`, context), false);
  assert.equal(await evaluate(`Number(localStorage.getItem('best'))`, context), 1.23);
  const saved = JSON.parse(await host(`localStorage.getItem('agyHachiPet:pref:v1')`));
  assert.equal(saved.skin, 'tang'); assert.equal(saved.size, 1.4); assert.equal(saved.grow, 'free'); assert.equal(saved.best, 1.23);
  console.log('PASS fresh iframe restores skin, size, grow, mute and stretch record');

  context = await reloadWithPreference({ open: true, muted: true, skin: 'tang', size: 1.4, grow: 'free', best: 1.23 });
  const reloadDeadline = Date.now() + 8000;
  while (Date.now() < reloadDeadline && await evaluate(`PET.cfg.skin`, context) !== 'tang') await new Promise((resolve) => setTimeout(resolve, 100));
  assert.equal(await evaluate(`PET.cfg.skin`, context), 'tang');
  assert.equal(await evaluate(`Number(localStorage.getItem('best'))`, context), 1.23);
  console.log('PASS iframe-only reload ignores pre-ready default state');

  context = await setFreshPreference({ open: true, muted: true, skin: 'anime', size: 1, grow: 'little', best: 0 });
  assert.equal(await evaluate(`PET.cfg.skin`, context), 'anime');
  assert.equal(await evaluate(`PET.brain.grow`, context), 'little');
  assert.equal(await evaluate(`Number(localStorage.getItem('best')) || 0`, context), 0);
  console.log('PASS defaults restored after preference test');
} finally {
  try {
    await host(`localStorage.setItem('agyHachiPet:pref:v1',JSON.stringify({open:true,muted:true,skin:'anime',size:1,grow:'little',best:0}));true`);
    const context = await petContext();
    await evaluate(`PET.skin('anime');PET.setSize(1);PET.grow('little');PET.mute(true);PET.best(0);PET.manual(false);true`, context);
  } catch {}
  ws.close();
}
