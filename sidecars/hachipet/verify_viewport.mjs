// 布局回归：舞台必须固定铺满窗口（不可移动），胶囊固定在左下角，iframe 与舞台同尺寸。
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import vm from 'node:vm';

const here = dirname(fileURLToPath(import.meta.url));
const source = await readFile(join(here, 'floating_widget.js'), 'utf8');
const moduleUrl = 'data:text/javascript;base64,' + Buffer.from(source + '\nexport { hachiPetFloatingWidget };').toString('base64');
const { hachiPetFloatingWidget } = await import(moduleUrl);

function fakeDom(width, height) {
  const listeners = [];
  function makeElement(tag) {
    const node = {
      tagName: String(tag).toUpperCase(), children: [], style: {}, dataset: {}, hidden: false,
      classList: { add() {}, remove() {}, toggle() {} },
      setAttribute() {}, remove() {}, append(...items) { node.children.push(...items); },
      appendChild(child) { node.children.push(child); return child; },
      replaceChildren() { node.children.length = 0; },
      addEventListener() {}, removeEventListener() {},
      getBoundingClientRect() { return { x: 0, y: 0, width: 88, height: 30, left: 0, top: 0, right: 88, bottom: 30 }; },
      setPointerCapture() {}, releasePointerCapture() {}, attachShadow() { return shadow; },
      querySelector() { return null; }, querySelectorAll() { return []; }
    };
    return node;
  }
  const shadow = { appendChild() {}, append() {}, querySelector() { return null; }, querySelectorAll() { return []; }, getElementById() { return null; } };
  const document = {
    title: 'Token Usage Statistics Plugin - agy-default - Antigravity',
    body: makeElement('body'), documentElement: makeElement('html'),
    querySelector: () => null, querySelectorAll: () => [], createElement: (tag) => makeElement(tag),
    addEventListener() {}, removeEventListener() {}
  };
  const localStorage = { getItem: () => null, setItem() {}, removeItem() {} };
  const win = {
    URL, URLSearchParams, console, setTimeout, clearTimeout,
    // 模拟环境里不要让 widget 的定时器拖住 Node 进程。
    setInterval: () => 0, clearInterval: () => {},
    location: { origin: 'http://127.0.0.1:4148' },
    innerWidth: width, innerHeight: height, devicePixelRatio: 1,
    document, localStorage, parent: { postMessage() {} },
    addEventListener(type, fn) { listeners.push([type, fn]); }, removeEventListener() {},
    matchMedia: () => ({ matches: false, addEventListener() {} }),
    getComputedStyle: () => ({ getPropertyValue: () => '' }), performance: { now: () => performance.now() }
  };
  win.window = win; win.top = win;
  return { win, listeners };
}

function mount(width, height) {
  const { win, listeners } = fakeDom(width, height);
  const created = [];
  const create = win.document.createElement;
  win.document.createElement = (tag) => { const node = create(tag); created.push(node); return node; };
  vm.runInContext(`(${hachiPetFloatingWidget.toString()})('http://127.0.0.1:18520');`, vm.createContext(win));
  const stage = created.find((n) => n.className === 'stage');
  const chip = created.find((n) => n.className === 'chip');
  const iframe = created.find((n) => n.tagName === 'IFRAME');
  const view = created.find((n) => n.className === 'view');
  const style = created.find((n) => n.tagName === 'STYLE');
  assert.ok(stage && chip && iframe && view, 'created stage / chip / viewport / iframe');
  return { win, stage, chip, iframe, view, style, listeners, host: created[0] };
}

const px = (v) => Number(String(v || '0').replace('px', ''));

for (const [w, h, label] of [[1920, 1032, 'full window'], [1280, 720, 'normal'], [640, 630, 'small workspace'], [420, 320, 'very small']]) {
  const ctx = mount(w, h);
  const css = String(ctx.style.textContent || '');
  assert.match(css, /\.stage\{position:fixed;inset:0/, `${label}: stage is pinned to the window`);
  assert.match(css, /\.view\{position:absolute;inset:0/, `${label}: viewport fills the stage`);
  assert.match(css, /iframe\{[^}]*width:100%;height:100%/, `${label}: iframe fills the viewport`);
  assert.equal(ctx.stage.style.left, undefined, `${label}: stage is never moved by inline styles`);
  assert.equal(ctx.stage.style.width, undefined, `${label}: stage takes the whole window`);
  assert.equal(px(ctx.chip.style.left), 8, `${label}: chip pinned left`);
  assert.equal(px(ctx.chip.style.top), Math.max(4, h - 40), `${label}: chip pinned bottom`);
  console.log(`PASS ${label}: stage fixed inset 0, chip ${ctx.chip.style.left},${ctx.chip.style.top}`);
}

// 窗口尺寸变化时，舞台与 iframe 跟着变大变小，但仍然铺满且不可移动。
{
  const ctx = mount(1920, 1032);
  ctx.win.innerWidth = 900; ctx.win.innerHeight = 640;
  for (const [type, fn] of ctx.listeners) if (type === 'resize') fn({ type: 'resize' });
  assert.equal(ctx.iframe.style.width, '100%');
  assert.equal(ctx.iframe.style.height, '100%');
  assert.equal(ctx.iframe.style.left, '0px');
  assert.equal(ctx.iframe.style.top, '0px');
  assert.equal(px(ctx.chip.style.top), 600);
  assert.equal(ctx.stage.style.left, undefined);
  console.log('PASS resize keeps the stage fixed and full-window');
}
