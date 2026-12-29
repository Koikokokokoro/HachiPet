import test, { after, before } from 'node:test';
import assert from 'node:assert/strict';
import { spawn } from 'node:child_process';
import { once } from 'node:events';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { readFile } from 'node:fs/promises';
import { mkdtemp, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import vm from 'node:vm';
import { buildFloatingWidgetScript } from './floating_widget.js';

const here = dirname(fileURLToPath(import.meta.url));
let child;
let base;
let output = '';
let dataDir;

before(async () => {
  // 用临时数据目录，避免覆盖正在运行的真实 Sidecar 状态文件。
  dataDir = await mkdtemp(join(tmpdir(), 'agy-hachipet-test-'));
  child = spawn(process.execPath, [join(here, 'main.mjs'), '--standalone', '--port', '18521'], {
    cwd: here, stdio: ['ignore', 'pipe', 'pipe'], windowsHide: true,
    env: { ...process.env, ANTIGRAVITY_SIDECAR_DATA_DIR: dataDir }
  });
  child.stdout.setEncoding('utf8');
  child.stderr.setEncoding('utf8');
  child.stdout.on('data', (chunk) => { output += chunk; });
  child.stderr.on('data', (chunk) => { output += chunk; });
  const deadline = Date.now() + 10000;
  while (!base && Date.now() < deadline) {
    const match = output.match(/resources: (http:\/\/127\.0\.0\.1:\d+)/);
    if (match) { base = match[1]; break; }
    if (child.exitCode !== null) throw new Error('Sidecar exited: ' + output);
    await new Promise((resolve) => setTimeout(resolve, 30));
  }
  assert.ok(base, 'standalone server should report its loopback URL: ' + output);
});

after(async () => {
  if (child && child.exitCode === null) {
    const exited = once(child, 'exit');
    child.kill('SIGTERM');
    await Promise.race([exited, new Promise((resolve) => setTimeout(resolve, 4000))]);
    if (child.exitCode === null) child.kill('SIGKILL');
  }
  if (dataDir) await rm(dataDir, { recursive: true, force: true }).catch(() => {});
});

test('manifests use the Antigravity sidecar layout', async () => {
  const plugin = JSON.parse(await readFile(join(here, '..', '..', 'plugin.json'), 'utf8'));
  const sidecar = JSON.parse(await readFile(join(here, 'sidecar.json'), 'utf8'));
  assert.equal(plugin.name, 'agy-hachipet');
  assert.equal(sidecar.command, 'node');
  assert.deepEqual(sidecar.args, ['main.mjs']);
  assert.equal(sidecar.has_web_ui, false);
});

test('floating script compiles and pins the loopback resource origin', () => {
  const source = buildFloatingWidgetScript('http://127.0.0.1:18520');
  assert.doesNotThrow(() => new vm.Script(source));
  assert.ok(source.includes('http://127.0.0.1:18520'));
  assert.ok(source.includes('__agyHachiPetDispose'));
  assert.ok(source.includes('data-agy-hachipet-host'));
  assert.ok(!source.includes('eval('));
  assert.throws(() => buildFloatingWidgetScript('https://example.com'));
});

test('health and embedded HTML are served safely', async () => {
  const health = await (await fetch(base + '/health')).json();
  assert.deepEqual(health, { ok: true, name: 'agy-hachipet' });
  const html = await (await fetch(base + '/')).text();
  assert.match(html, /adapter\.js/);
  assert.match(html, /script-src 'self'/);
  assert.match(html, /media-src 'self' blob:/);
  const adapter = await (await fetch(base + '/adapter.js')).text();
  assert.match(adapter, /PARENT_ORIGIN/);
  assert.match(adapter, /pet-command/);
  assert.match(adapter, /nonce: NONCE/);
  assert.match(adapter, /hachipet-audio-unlock/);
  const preview = await (await fetch(base + '/preview')).text();
  assert.match(preview, /Pet Overlay Preview/);
  assert.match(preview, /__agyHachiPetInstalled/);
});

test('JSON, PNG, M4A and packed dance frames keep binary content', async () => {
  const art = await (await fetch(base + '/art/anime/art.json')).json();
  assert.ok(Array.isArray(art.images) && art.images.includes('sit'));
  const png = Buffer.from(await (await fetch(base + '/art/anime/sit.png')).arrayBuffer());
  assert.ok(png.length > 1000);
  assert.equal(png.subarray(1, 4).toString(), 'PNG');
  const voice = await fetch(base + '/voice/done_a.m4a');
  assert.equal(voice.headers.get('content-type'), 'audio/mp4');
  assert.ok((await voice.arrayBuffer()).byteLength > 100);
  const dance = Buffer.from(await (await fetch(base + '/art/tang/dance0.bin')).arrayBuffer());
  assert.equal(dance.subarray(0, 4).toString(), 'RIFF');
  assert.equal(dance.subarray(8, 12).toString(), 'WEBP');
});

test('HEAD, missing files and traversal are handled', async () => {
  const head = await fetch(base + '/pet.js', { method: 'HEAD' });
  assert.equal(head.status, 200);
  assert.ok(Number(head.headers.get('content-length')) > 1000);
  assert.equal((await head.text()).length, 0);
  assert.equal((await fetch(base + '/not-found.js')).status, 404);
  const traversal = await fetch(base + '/..%2F..%2Fpackage.json');
  assert.ok([400, 404].includes(traversal.status));
  assert.equal((await fetch(base + '/%00')).status, 400);
  assert.equal((await fetch(base + '/health', { method: 'POST' })).status, 405);
});
