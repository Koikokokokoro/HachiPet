// Live diagnostics. --force-visible is a test-only background rendering override; --dispose removes the overlay.
import { readFile, writeFile } from 'node:fs/promises';
import { join } from 'node:path';

const debugFile = join(process.env.APPDATA || '', 'Antigravity', 'DevToolsActivePort');
const raw = await readFile(debugFile, 'utf8');
const debugPort = Number(raw.split(/\r?\n/)[0]);
const targets = await (await fetch(`http://127.0.0.1:${debugPort}/json/list`)).json();
const target = targets.find((item) => item.type === 'page' && /^http:\/\/127\.0\.0\.1:\d+\/c\//.test(item.url));
if (!target) throw new Error('No Antigravity workspace target');
const ws = new WebSocket(target.webSocketDebuggerUrl);
await new Promise((resolve, reject) => {
  ws.addEventListener('open', resolve, { once: true });
  ws.addEventListener('error', reject, { once: true });
});
let nextId = 0;
const pending = new Map();
const contexts = [];
ws.addEventListener('message', (event) => {
  const message = JSON.parse(String(event.data));
  if (message.method === 'Runtime.executionContextCreated') contexts.push(message.params.context);
  if (!message.id || !pending.has(message.id)) return;
  const { resolve, reject } = pending.get(message.id);
  pending.delete(message.id);
  if (message.error) reject(new Error(message.error.message)); else resolve(message.result || {});
});
function send(method, params = {}) {
  return new Promise((resolve, reject) => {
    const id = ++nextId; pending.set(id, { resolve, reject });
    ws.send(JSON.stringify({ id, method, params }));
  });
}
await send('Page.enable');
await send('Runtime.enable');
if (process.argv.includes('--dispose')) {
  await send('Runtime.evaluate', { expression: 'window.__agyHachiPetDispose?.();true' });
  console.log('HachiPet overlay disposed');
  ws.close();
  process.exit(0);
}
const expression = `(()=>{const h=document.querySelector('[data-agy-hachipet-host]');return {
  installed:Boolean(window.__agyHachiPetInstalled),mounted:Boolean(h?.shadowRoot),
  ready:h?.dataset.ready,skin:h?.dataset.skin,muted:h?.dataset.muted,open:h?.dataset.open,
  viewport:{w:innerWidth,h:innerHeight,dpr:devicePixelRatio,visualW:visualViewport?.width,visualH:visualViewport?.height,
    scrollX:scrollX,scrollY:scrollY,docClientW:document.documentElement.clientWidth,docClientH:document.documentElement.clientHeight},
  audioLocked:h?.dataset.audioLocked,
  avoid:h?.dataset.avoid,
  chip:h&&(()=>{const b=h.shadowRoot.querySelector('.chip').getBoundingClientRect();return {x:b.x,y:b.y,w:b.width,h:b.height}})(),
  stage:h&&(()=>{const b=h.shadowRoot.querySelector('.stage').getBoundingClientRect();return {x:b.x,y:b.y,w:b.width,h:b.height}})(),
  view:h&&(()=>{const b=h.shadowRoot.querySelector('.view').getBoundingClientRect();return {x:b.x,y:b.y,w:b.width,h:b.height}})(),
  iframe:h?.shadowRoot.querySelector('iframe')?.src,hitCount:h?.shadowRoot.querySelectorAll('.hit').length,
  title:document.title
}})()`;
const result = await send('Runtime.evaluate', { expression, returnByValue: true });
if (result.exceptionDetails) throw new Error(result.exceptionDetails.text);
console.log(JSON.stringify(result.result?.value, null, 2));
let petContextId = null;
const tree = await send('Page.getFrameTree');
const frames = [];
function walk(node) { frames.push(node.frame); for (const child of node.childFrames || []) walk(child); }
walk(tree.frameTree);
const petFrame = frames.find((frame) => /^http:\/\/127\.0\.0\.1:\d+\/\?embed=1/.test(frame.url));
if (petFrame) {
  const context = contexts.find((item) => item.auxData?.frameId === petFrame.id && item.auxData?.isDefault);
  if (!context) throw new Error('No default PET execution context');
  petContextId = context.id;
  if (process.argv.includes('--force-visible')) {
    await send('Runtime.evaluate', {
      contextId: context.id,
      expression: `Object.defineProperty(document,'hidden',{configurable:true,get:()=>false});
        Object.defineProperty(document,'visibilityState',{configurable:true,get:()=>'visible'});
        document.dispatchEvent(new Event('visibilitychange'));PET.manual(true);PET.frame(0.016);`
    });
    await new Promise((resolve) => setTimeout(resolve, 600));
  }
  const pet = await send('Runtime.evaluate', {
    contextId: context.id,
    expression: `({href:location.href,hidden:document.hidden,visibility:document.visibilityState,
      hasPet:Boolean(window.PET),mode:window.PET?.body?.mode,look:window.PET?.look?.(),
      skin:window.PET?.cfg?.skin,width:innerWidth,height:innerHeight,
      canvas:[document.getElementById('c')?.width,document.getElementById('c')?.height],
      sound:window.PET?.sound?.state,voices:window.PET?.sound?.loaded})`,
    returnByValue: true
  });
  console.log('PET ' + JSON.stringify(pet.result?.value || pet, null, 2));
  const after = await send('Runtime.evaluate', { expression, returnByValue: true });
  console.log('HOST_AFTER ' + JSON.stringify(after.result?.value, null, 2));
} else console.log('No HachiPet iframe found');
const shot = await send('Page.captureScreenshot', { format: 'png', captureBeyondViewport: false });
const output = join(process.env.USERPROFILE || '', '.gemini', 'antigravity', 'plugin_data', 'agy-hachipet', 'live-preview.png');
await writeFile(output, Buffer.from(shot.data, 'base64'));
console.log('Screenshot: ' + output);
if (petContextId && process.argv.includes('--force-visible')) {
  await send('Runtime.evaluate', {
    contextId: petContextId,
    expression: `delete document.hidden;delete document.visibilityState;PET.manual(false);
      document.dispatchEvent(new Event('visibilitychange'));true`
  });
}
ws.close();
