// Live CDP interaction checks. Restores anime + muted and releases the test visibility override.
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import { join } from 'node:path';

const raw = await readFile(join(process.env.APPDATA || '', 'Antigravity', 'DevToolsActivePort'), 'utf8');
const debugPort = Number(raw.split(/\r?\n/)[0]);
const targets = await (await fetch(`http://127.0.0.1:${debugPort}/json/list`)).json();
const target = targets.find((item) => item.type === 'page' && /^http:\/\/127\.0\.0\.1:\d+\/c\//.test(item.url));
assert.ok(target, 'Antigravity workspace target');
const ws = new WebSocket(target.webSocketDebuggerUrl);
await new Promise((resolve, reject) => {
  ws.addEventListener('open', resolve, { once: true }); ws.addEventListener('error', reject, { once: true });
});
const pending = new Map();
const contexts = [];
let nextId = 0;
ws.addEventListener('message', (event) => {
  const message = JSON.parse(String(event.data));
  if (message.method === 'Runtime.executionContextCreated') contexts.push(message.params.context);
  if (!message.id || !pending.has(message.id)) return;
  const item = pending.get(message.id); pending.delete(message.id);
  if (message.error) item.reject(new Error(message.error.message)); else item.resolve(message.result || {});
});
function send(method, params = {}) {
  return new Promise((resolve, reject) => {
    const id = ++nextId; pending.set(id, { resolve, reject });
    ws.send(JSON.stringify({ id, method, params }));
  });
}
const wait = (ms) => new Promise((resolve) => setTimeout(resolve, ms));
async function evaluate(expression, contextId) {
  const result = await send('Runtime.evaluate', { expression, contextId, returnByValue: true, awaitPromise: true });
  if (result.exceptionDetails) throw new Error(result.exceptionDetails.exception?.description || result.exceptionDetails.text);
  return result.result?.value;
}
const host = (expression) => evaluate(expression);
await send('Page.enable'); await send('Runtime.enable');
const tree = await send('Page.getFrameTree');
const frames = [];
function walk(node) { frames.push(node.frame); for (const child of node.childFrames || []) walk(child); }
walk(tree.frameTree);
const frame = frames.find((item) => /^http:\/\/127\.0\.0\.1:\d+\/\?embed=1/.test(item.url));
assert.ok(frame, 'HachiPet iframe');
const context = contexts.find((item) => item.auxData?.frameId === frame.id && item.auxData?.isDefault);
assert.ok(context, 'PET default context');
const pet = (expression) => evaluate(expression, context.id);
async function frameOnce() {
  await pet(`PET.manual(true);PET.frame(0.016);true`);
  await wait(100);
}
async function menuAction(id) {
  if (await host(`document.querySelector('[data-agy-hachipet-host]').shadowRoot.querySelector('.menu').hidden`)) {
    const chip = await host(`(()=>{const r=document.querySelector('[data-agy-hachipet-host]').shadowRoot.querySelector('.chip').getBoundingClientRect();
      return {x:r.x+r.width/2,y:r.y+r.height/2}})()`);
    await mouse('mousePressed', chip, 'left', 1);
    await mouse('mouseReleased', chip, 'left', 0);
    await wait(120);
  }
  const found = await host(`(()=>{const s=document.querySelector('[data-agy-hachipet-host]').shadowRoot;
    const b=s.querySelector('[data-test="${id}"]');
    if(!b||b.disabled)return false;b.click();return true})()`);
  assert.equal(found, true, 'menu action ' + id);
  await wait(100);
}
async function hitCenter() {
  const value = await host(`(()=>{const s=document.querySelector('[data-agy-hachipet-host]').shadowRoot;
    const r=s.querySelector('.hit')?.getBoundingClientRect();return r?{x:r.x+r.width/2,y:r.y+r.height/2}:null})()`);
  assert.ok(value, 'visible PET hit rectangle');
  return value;
}
async function mouse(type, point, button = 'left', buttons = 0) {
  await send('Input.dispatchMouseEvent', { type, x: point.x, y: point.y, button, buttons, clickCount: 1 });
}

let initialBest = 0;
try {
  assert.equal(await pet('Boolean(window.PET)'), true);
  await pet('PET.mute(true);true');
  await wait(100);
  initialBest = await pet(`Number(localStorage.getItem('best')) || 0`);
  await pet(`Object.defineProperty(document,'hidden',{configurable:true,get:()=>false});
    Object.defineProperty(document,'visibilityState',{configurable:true,get:()=>'visible'});true`);
  await frameOnce();

  const transparent = await host(`(()=>{const h=document.querySelector('[data-agy-hachipet-host]');
    const r=h.shadowRoot.querySelector('.stage').getBoundingClientRect();
    return document.elementFromPoint(r.left+3,r.top+3)!==h})()`);
  if (!transparent) console.log('INITIAL_HIT_DEBUG ' + JSON.stringify(await host(`(()=>{const h=document.querySelector('[data-agy-hachipet-host]'),s=h.shadowRoot,f=s.querySelector('iframe');return {audioLocked:h.dataset.audioLocked,iframeStyle:f.getAttribute('style')}})()`)));
  assert.equal(transparent, true, 'empty stage must click through to Antigravity');
  console.log('PASS transparent empty stage');

  const start = await hitCenter();
  await mouse('mousePressed', start, 'left', 1);
  await wait(80);
  assert.equal(await pet('Boolean(PET.body.pull)'), true, 'mousedown reaches PET grab');
  // 原版物理：上移超过 0.42 个坐高才会“啵”地变成长条，尺寸越大需要拉得越多。
  const lift = Math.ceil(150 * (Number(await pet('PET.body.dim.sitH')) || 150) / 150 * 0.75);
  await mouse('mouseMoved', { x: start.x - 35, y: start.y - lift }, 'left', 1);
  await wait(80);
  await frameOnce();
  assert.equal(await pet('PET.body.mode'), 'held', 'drag advances PET physics');
  await mouse('mouseReleased', { x: start.x - 35, y: start.y - lift }, 'left', 0);
  await wait(80);
  assert.notEqual(await pet('PET.body.mode'), 'held', 'mouseup releases PET');
  console.log('PASS pointer drag forwarding');

  await menuAction('toy');
  await frameOnce();
  const toyTransparent = await host(`(()=>{const h=document.querySelector('[data-agy-hachipet-host]');
    const r=h.shadowRoot.querySelector('.stage').getBoundingClientRect();
    return document.elementFromPoint(r.left+3,r.top+3)!==h})()`);
  assert.equal(toyTransparent, true, 'toy mode keeps empty stage click-through');
  await menuAction('toy');
  console.log('PASS toy-mode transparent empty stage');

  await frameOnce();
  const right = await hitCenter();
  await mouse('mousePressed', right, 'right', 2);
  await mouse('mouseReleased', right, 'right', 0);
  await wait(120);
  const menuOpened = await host(`!document.querySelector('[data-agy-hachipet-host]').shadowRoot.querySelector('.menu').hidden`);
  assert.equal(menuOpened, true, 'right click opens Shadow menu');
  console.log('PASS right-click menu');

  await menuAction('skin-tang');
  await wait(1200);
  assert.equal(await pet('PET.cfg.skin'), 'tang');
  assert.equal(await host(`document.querySelector('[data-agy-hachipet-host]').dataset.skin`), 'tang');
  console.log('PASS skin switch and parent state sync');

  await menuAction('act-dance');
  await wait(1800);
  assert.equal(await pet('Boolean(PET.skit)'), true, 'dance package initializes');
  await frameOnce();
  console.log('PASS packed dance initialization');

  await menuAction('skin-anime');
  await wait(1200);
  assert.equal(await pet('PET.cfg.skin'), 'anime');
  await menuAction('home');
  await wait(3300);
  if (!await pet('PET.sound.on')) await menuAction('mute');
  await wait(400);
  assert.equal(await pet('PET.sound.on'), true);
  if (await host(`document.querySelector('[data-agy-hachipet-host]').dataset.audioLocked === '1'`)) {
    const audioTransparent = await host(`(()=>{const h=document.querySelector('[data-agy-hachipet-host]');
      const r=h.shadowRoot.querySelector('.stage').getBoundingClientRect();
      return document.elementFromPoint(r.right-3,r.top+3)!==h})()`);
    if (!audioTransparent) console.log('AUDIO_HIT_DEBUG ' + JSON.stringify(await host(`(()=>{const h=document.querySelector('[data-agy-hachipet-host]'),s=h.shadowRoot,r=s.querySelector('.stage').getBoundingClientRect(),f=s.querySelector('iframe'),e=document.elementFromPoint(r.right-3,r.top+3);return {iframeStyle:f.getAttribute('style'),iframeRect:f.getBoundingClientRect().toJSON(),target:e?.outerHTML?.slice(0,180)}})()`)));
    assert.equal(audioTransparent, true, 'audio lock only opens the button rectangle');
    console.log('PASS audio-lock transparent empty stage');
    const unlock = await host(`(()=>{const r=document.querySelector('[data-agy-hachipet-host]').shadowRoot.querySelector('.stage').getBoundingClientRect();
      return {x:r.left+55,y:r.top+18}})()`);
    await mouse('mousePressed', unlock, 'left', 1);
    await mouse('mouseReleased', unlock, 'left', 0);
    await wait(500);
  }
  console.log('AUDIO ' + JSON.stringify(await pet('({state:PET.sound.state,loaded:PET.sound.loaded})')));
  assert.equal(await pet('PET.sound.state'), 'running', 'real iframe click unlocks audio');
  assert.equal(await host(`document.querySelector('[data-agy-hachipet-host]').dataset.audioLocked`), '0');
  await menuAction('mute');
  assert.equal(await pet('PET.sound.on'), false);
  await frameOnce();
  console.log('PASS restore anime and muted');
  } finally {
  try {
    await pet(`(async()=>{PET.manual(false);await PET.skin('anime');PET.best(${Number(initialBest) || 0});PET.mute(true);PET.home();
      delete document.hidden;delete document.visibilityState;PET.manual(false);
      document.dispatchEvent(new Event('visibilitychange'));})()`);
    await host(`(()=>{const h=document.querySelector('[data-agy-hachipet-host]');if(!h)return true;const s=h.shadowRoot,f=s.querySelector('iframe');
      h.dataset.audioLocked='0';f.style.pointerEvents='none';f.style.inset='0px';f.style.width='100%';f.style.height='100%';
      s.querySelector('.hits').style.visibility='visible';return true})()`);
  } catch {}
  ws.close();
}
