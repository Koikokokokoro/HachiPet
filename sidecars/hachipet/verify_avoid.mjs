// 输入框上沿的落地规则：单向地面、不强制上抬、可跳上也可跳下、影子过渡。
import assert from 'node:assert/strict';
import { readFile, writeFile } from 'node:fs/promises';
import { join } from 'node:path';

const raw = await readFile(join(process.env.APPDATA || '', 'Antigravity', 'DevToolsActivePort'), 'utf8');
const port = Number(raw.split(/\r?\n/)[0]);
const list = await (await fetch(`http://127.0.0.1:${port}/json/list`)).json();
const target = list.find((item) => item.type === 'page' && /^http:\/\/127\.0\.0\.1:\d+\/c\//.test(item.url));
assert.ok(target, 'workspace target');
const ws = new WebSocket(target.webSocketDebuggerUrl);
await new Promise((resolve, reject) => {
  ws.addEventListener('open', resolve, { once: true });
  ws.addEventListener('error', reject, { once: true });
});
const pending = new Map();
const contexts = [];
let nextId = 0;
ws.addEventListener('message', (event) => {
  const message = JSON.parse(String(event.data));
  if (message.method === 'Runtime.executionContextCreated') contexts.push(message.params.context);
  if (!message.id || !pending.has(message.id)) return;
  const item = pending.get(message.id);
  pending.delete(message.id);
  if (message.error) item.reject(new Error(message.error.message)); else item.resolve(message.result || {});
});
const send = (method, params = {}) => new Promise((resolve, reject) => {
  const id = ++nextId;
  pending.set(id, { resolve, reject });
  ws.send(JSON.stringify({ id, method, params }));
});
async function evaluate(expression, contextId) {
  const result = await send('Runtime.evaluate', { expression, contextId, returnByValue: true });
  if (result.exceptionDetails) throw new Error(result.exceptionDetails.exception?.description || result.exceptionDetails.text);
  return result.result?.value;
}
await send('Page.enable');
await send('Runtime.enable');
const tree = await send('Page.getFrameTree');
const frames = [];
(function walk(node) { frames.push(node.frame); for (const child of node.childFrames || []) walk(child); })(tree.frameTree);
const frame = frames.find((f) => /^http:\/\/127\.0\.0\.1:\d+\/\?embed=1/.test(f.url));
assert.ok(frame, 'PET iframe');
const ctx = contexts.filter((c) => c.auxData?.frameId === frame.id && c.auxData?.isDefault).pop();
assert.ok(ctx, 'PET context');
const pet = (expression) => evaluate(expression, ctx.id);
const host = (expression) => evaluate(expression);
const wait = (ms) => new Promise((r) => setTimeout(r, ms));

// 清掉上次失败可能留下的临时样式，保证从干净状态开始。
await evaluate(`(()=>{const el=document.querySelector('.surface-composer');if(!el)return false;
  const prev=el.dataset.hpPrevStyle;
  if(prev!==undefined){el.setAttribute('style',prev||'');delete el.dataset.hpPrevStyle;window.dispatchEvent(new Event('resize'));}
  else if(/100vw|96vw/.test(el.getAttribute('style')||'')){el.removeAttribute('style');window.dispatchEvent(new Event('resize'));}
  return true})()`);
await wait(1600);
const composer = await evaluate(`(()=>{const el=document.querySelector('.surface-composer');if(!el)return null;
  const r=el.getBoundingClientRect();return {x:r.x,y:r.y,w:r.width,h:r.height}})()`);
assert.ok(composer, 'composer found in the workspace');
console.log('COMPOSER ' + JSON.stringify(composer));

const state = () => pet(`(()=>{const b=PET.body,c=PET.cfg.sit,k=b.dim.sitH/(c.foot-c.top),w=c.bodyW*k,h=b.dim.sitH*b.q;
  return {x:b.F.x,left:b.F.x-w/2,right:b.F.x+w/2,top:b.F.y-h,foot:b.F.y,floor:b.floor,mode:b.mode}})()`);
const diag = () => pet('window.__hpDiag ? window.__hpDiag() : null');
const settle = async (limit = 40) => {
  for (let i = 0; i < limit; i++) {
    await pet('PET.manual(true);PET.frame(0.05);true');
    const s = await state();
    if (s.mode === 'sit' && Math.abs(s.foot - s.floor) < 1.5 && i > 3) return s;
  }
  return state();
};

// 放到某个横向位置（脚在窗口底部），只做一次判定，不推进物理。
async function place(x) {
  await pet(`(()=>{const b=PET.body;b.release&&b.release();b.pull=null;b.halt&&b.halt();
    if(b.mode!=='sit'){b.mode='sit';b.act=null;b.grow=null;b.q=1;b.qv=0;}
    b.F.x=${x};b.H.x=${x};b.F.y=b.floor;b.F.vx=0;b.F.vy=0;return true})()`);
  await pet('window.__hpAvoidNow && window.__hpAvoidNow();true');
  return state();
}

// 从 fromY 落下来，让物理自己落地。
async function dropFrom(x, fromY) {
  await pet(`(()=>{const b=PET.body;b.release&&b.release();b.pull=null;b.halt&&b.halt();
    if(b.mode!=='sit'){b.mode='sit';b.act=null;b.grow=null;b.q=1;b.qv=0;}
    b.F.x=${x};b.H.x=${x};b.F.y=${fromY};b.F.vx=0;b.F.vy=0;return true})()`);
  return settle(60);
}

try {
  await pet(`Object.defineProperty(document,'hidden',{configurable:true,get:()=>false});
    Object.defineProperty(document,'visibilityState',{configurable:true,get:()=>'visible'});
    document.dispatchEvent(new Event('visibilitychange'));PET.manual(true);true`);
  console.log('DIAG ' + JSON.stringify(await diag()));

  const middle = composer.x + composer.w / 2;
  const bottom = Math.round(await pet('innerHeight - 6'));

  // 1) 已经站在窗口底部、横向压在输入框下方：不允许被抬上去。
  const stay = await place(middle);
  assert.equal(Math.round(stay.floor), bottom, `pet at the bottom must keep the window floor, got ${JSON.stringify(stay)}`);
  console.log(`PASS at the window bottom over the composer -> floor stays ${bottom}`);

  // 2) 从输入框上方落下：停在输入框上沿。
  const landed = await dropFrom(middle, composer.y - 220);
  assert.ok(Math.abs(landed.foot - composer.y) < 4, `falling from above should land on the composer top, got ${JSON.stringify(landed)}`);
  console.log(`PASS dropped from above -> lands on the composer top ${Math.round(landed.foot)}`);

  // 3) 站在输入框上拎起来：不能先掉一截，松手仍落回输入框。
  await pet(`(()=>{const b=PET.body;b.halt();b.F.x=${middle};b.H.x=${middle};b.F.y=${composer.y};b.F.vy=0;b.q=1;
    b.grab(b.F.x, b.F.y-6);b.drag(b.F.x, b.F.y-200);return true})()`);
  let lowest = Infinity;
  for (let i = 0; i < 10; i++) {
    await pet('PET.manual(true);PET.frame(0.05);true');
    const s = await state();
    if (Number.isFinite(s.foot)) lowest = Math.min(lowest, s.foot);
  }
  assert.ok(lowest <= composer.y + 2, `lifting from the composer must not drop the pet, lowest foot ${Math.round(lowest)}`);
  await pet(`PET.body.drag(PET.body.F.x, ${composer.y - 30});true`);
  for (let i = 0; i < 10; i++) await pet('PET.manual(true);PET.frame(0.05);true');
  await pet('PET.body.release();true');
  const lifted = await settle();
  assert.ok(Math.abs(lifted.foot - composer.y) < 6, `released above the composer should land back on it, got ${JSON.stringify(lifted)}`);
  console.log(`PASS lifted from the composer: never below ${Math.round(lowest)}, lands back at ${Math.round(lifted.foot)}`);

  // 4) 站在输入框上往下拖再松手：回到窗口底部。
  await pet(`(()=>{const b=PET.body;b.halt();b.F.x=${middle};b.H.x=${middle};b.F.y=${composer.y};b.F.vy=0;b.q=1;
    b.grab(b.F.x, b.F.y-6);b.drag(b.F.x, b.F.y-220);return true})()`);
  for (let i = 0; i < 10; i++) await pet('PET.manual(true);PET.frame(0.05);true');
  await pet(`PET.body.drag(PET.body.F.x, ${composer.y + 140});true`);
  for (let i = 0; i < 10; i++) await pet('PET.manual(true);PET.frame(0.05);true');
  await pet('PET.body.release();true');
  const dropped = await settle(60);
  assert.ok(dropped.foot > composer.y + composer.h - 4, `dragging down should return the pet to the bottom, got ${JSON.stringify(dropped)}`);
  console.log(`PASS dragged down from the composer -> back to the bottom ${Math.round(dropped.foot)}`);

  // 5) 在窗口底部横着拖到输入框上方再松手：不能被吸上去。
  await pet(`(()=>{const b=PET.body;b.halt();b.F.x=${composer.x - 300};b.H.x=b.F.x;b.F.y=innerHeight-6;b.F.vy=0;b.q=1;
    b.grab(b.F.x, b.F.y-200);b.drag(b.F.x, b.F.y-200);return true})()`);
  for (let i = 0; i < 6; i++) await pet('PET.manual(true);PET.frame(0.05);true');
  await pet(`PET.body.drag(${middle}, PET.body.F.y-200);true`);
  for (let i = 0; i < 12; i++) await pet('PET.manual(true);PET.frame(0.05);true');
  await pet('PET.body.release();true');
  const sideways = await settle();
  assert.ok(sideways.foot > composer.y + composer.h - 4, `horizontal drag at the bottom must not lift the pet, got ${JSON.stringify(sideways)}`);
  console.log(`PASS horizontal drag at the bottom stays at ${Math.round(sideways.foot)}`);

  // 6) 地面从输入框上沿切到窗口底部时，影子要渐变。
  await pet(`(()=>{const b=PET.body;b.halt();b.F.x=${middle};b.H.x=${middle};b.F.y=${composer.y};b.F.vy=0;b.q=1;
    b.shadowFloor=${composer.y};return true})()`);
  await pet('window.__hpAvoidNow && window.__hpAvoidNow();true');
  await pet(`PET.body.F.x=${composer.x - 300};PET.body.H.x=PET.body.F.x;true`);
  await pet('window.__hpAvoidNow && window.__hpAvoidNow();true');
  const startShadow = await diag();
  const samples = [];
  for (let i = 0; i < 6; i++) {
    await pet('PET.manual(true);PET.frame(0.05);true');
    samples.push(await pet('PET.body.shadowFloor'));
  }
  assert.ok(samples[0] > composer.y + 1 && samples[0] < bottom - 1, `shadow should glide, got ${JSON.stringify(samples)}`);
  for (let i = 0; i < 30; i++) await pet('PET.manual(true);PET.frame(0.05);true');
  const endShadow = await diag();
  assert.ok(Math.abs(endShadow.shadow - endShadow.floor) < 1, `shadow settles on the new floor, got ${JSON.stringify(endShadow)}`);
  console.log(`PASS shadow glides ${Math.round(startShadow.shadow)} -> ${samples.map(Math.round).join(' -> ')} -> ${Math.round(endShadow.shadow)}`);

  // 7) 在输入框上方来回挪：有概率跳上去，其余仍留在底部。
  let up = 0, down = 0;
  for (let round = 0; round < 40; round++) {
    await pet(`(()=>{const b=PET.body;b.halt();b.F.x=${middle};b.H.x=${middle};b.F.y=innerHeight-6;b.F.vy=0;b.q=1;
      b.shadowFloor=innerHeight-6;return true})()`);
    await pet('window.__hpResetLevelCooldown && window.__hpResetLevelCooldown();true');
    await pet(`PET.body.hopTo(${middle + 20}, 60);true`);
    const s = await settle(26);
    if (Math.abs(s.foot - composer.y) < 4) up++;
    else if (Math.abs(s.foot - bottom) < 6) down++;
  }
  assert.ok(up > 0, `some hops should land on the composer (up=${up}, down=${down})`);
  assert.ok(down > 0, `most hops should stay at the bottom (up=${up}, down=${down})`);
  console.log(`PASS hops over the composer: ${up} landed on it, ${down} stayed at the bottom`);

  // 8) 站在输入框上也会自己跳下去，而且上下切换有冷却。
  let cameDown = 0, stayedUp = 0, cooled = 0;
  for (let round = 0; round < 30; round++) {
    await pet(`(()=>{const b=PET.body;b.halt();b.F.x=${middle};b.H.x=${middle};b.F.y=${composer.y};
      b.F.vy=0;b.q=1;b.shadowFloor=${composer.y};return true})()`);
    await pet('window.__hpAvoidNow && window.__hpAvoidNow();true');
    await pet('window.__hpResetLevelCooldown && window.__hpResetLevelCooldown();true');
    const before = await diag();
    await pet(`PET.body.hopTo(${middle + 20}, 60);true`);
    const s = await settle(26);
    const after = await diag();
    if (Math.abs(s.foot - bottom) < 8) cameDown++; else stayedUp++;
    if (after.levelCooldownMs > 0) cooled++;
  }
  assert.ok(cameDown > 0, `the pet should sometimes jump down (down=${cameDown}, up=${stayedUp})`);
  assert.equal(cooled, cameDown, `every jump down should start a cooldown (down=${cameDown}, cooled=${cooled})`);
  console.log(`PASS jumps from the composer: ${cameDown} jumped down, ${stayedUp} stayed, ${cooled} with cooldown`);

  // 8b) 冷却期间不会再切换上下层。
  await pet(`(()=>{const b=PET.body;b.halt();b.F.x=${middle};b.H.x=${middle};b.F.y=${composer.y};b.F.vy=0;b.q=1;return true})()`);
  await pet('window.__hpResetLevelCooldown && window.__hpResetLevelCooldown();true');
  await pet('window.__hpAvoidNow && window.__hpAvoidNow();true');
  const levelOf = (s) => (Math.abs(s.foot - composer.y) < 4 ? 'composer' : Math.abs(s.foot - bottom) < 8 ? 'bottom' : 'air');
  let level = levelOf(await state());
  let switches = 0;
  for (let round = 0; round < 20; round++) {
    await pet(`PET.body.hopTo(${middle + 20}, 60);true`);
    const s = await settle(26);
    const next = levelOf(s);
    if (next !== 'air' && next !== level) { switches++; level = next; }
  }
  assert.ok(switches <= 1, `the cooldown should block repeated level switches, got ${switches} in 20 hops`);
  console.log(`PASS cooldown blocks repeated switches: ${switches} switch in 20 hops`);

  // 9) 输入框几乎占满整行时，上沿仍是落点。
  await evaluate(`(()=>{const el=document.querySelector('.surface-composer');
    el.dataset.hpPrevStyle=el.getAttribute('style')||'';
    el.style.position='fixed';el.style.left='0';el.style.right='0';el.style.width='100vw';el.style.margin='0';
    window.dispatchEvent(new Event('resize'));return true})()`);
  await wait(2200);
  const vw = await evaluate('innerWidth');
  const wide = await dropFrom(vw / 2, 200);
  const composerTop = await evaluate(`document.querySelector('.surface-composer').getBoundingClientRect().top`);
  assert.ok(Math.abs(wide.foot - composerTop) < 4, `full-width composer should catch the pet, got ${JSON.stringify({ wide, composerTop })}`);
  console.log(`PASS full-width composer: pet rests at ${Math.round(wide.foot)} (top ${Math.round(composerTop)})`);
  await evaluate(`(()=>{const el=document.querySelector('.surface-composer');
    el.setAttribute('style',el.dataset.hpPrevStyle||'');delete el.dataset.hpPrevStyle;
    window.dispatchEvent(new Event('resize'));return true})()`);
  await wait(2200);
  await pet('window.__hpAvoidNow && window.__hpAvoidNow();true');
  const beside = await place(200);
  assert.ok(beside.floor >= bottom - 4, `beside the composer the floor returns to the window bottom, got ${JSON.stringify(beside)}`);
  console.log(`PASS beside the composer -> window floor ${Math.round(beside.floor)}`);

  const image = await send('Page.captureScreenshot', { format: 'png', captureBeyondViewport: false });
  const file = join(process.env.USERPROFILE || '', '.gemini', 'antigravity', 'plugin_data', 'agy-hachipet', 'avoid-composer.png');
  await writeFile(file, Buffer.from(image.data, 'base64'));
  console.log('Screenshot: ' + file);
} finally {
  try {
    await pet(`(()=>{const b=PET.body;b.release&&b.release();b.pull=null;b.halt&&b.halt();
      PET.home();PET.manual(false);delete document.hidden;delete document.visibilityState;
      document.dispatchEvent(new Event('visibilitychange'));return true})()`);
  } catch {}
  ws.close();
}
