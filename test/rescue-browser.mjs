// Play Save Santa! through real TV and phone controls, including a 24-player layout.
// ~/.nvm/versions/node/v24.22.1/bin/node test/rescue-browser.mjs
import { chromium, devices } from 'playwright-core';
import { spawn } from 'node:child_process';
import { mkdirSync } from 'node:fs';
import assert from 'node:assert/strict';
import WebSocket from 'ws';

const PORT = 4547;
const BASE = `http://localhost:${PORT}`;
const OUT = new URL('../.artifacts/', import.meta.url).pathname;
mkdirSync(OUT, { recursive: true });
const server = spawn(process.execPath, [new URL('../server.js', import.meta.url).pathname], {
  env: { ...process.env, PORT, NO_TUNNEL: '1', PARTY_PACE: '0.3' }, stdio: ['ignore', 'pipe', 'pipe'],
});
let diagnostics = '';
server.stderr.on('data', (data) => { diagnostics += data; });
process.on('exit', () => server.kill());
let browser;
const sockets = [];
const errors = [];
const deadline = setTimeout(() => { console.error('Save Santa browser test timed out'); process.exit(2); }, 180_000);
deadline.unref();
const capture = (page, label) => {
  page.on('pageerror', (error) => errors.push(`${label}: ${error.message}`));
  page.on('console', (message) => {
    if (message.type() === 'error' && !message.text().includes('favicon')) errors.push(`${label}: ${message.text()}`);
  });
};
const shot = (page, label) => page.screenshot({ path: `${OUT}rescue-${label}.png` });

try {
  await new Promise((resolve, reject) => {
    server.stdout.once('data', resolve);
    server.once('exit', (code) => reject(new Error(`Test server exited ${code}. ${diagnostics}`)));
  });
  browser = await chromium.launch({ channel: 'chrome' });
  const tv = await (await browser.newContext({ viewport: { width: 1440, height: 810 } })).newPage();
  capture(tv, 'TV');
  await tv.addInitScript(() => { window.spoken = []; speechSynthesis.speak = (line) => window.spoken.push(line.text); });
  await tv.goto(`${BASE}/host`);
  await tv.getByText('Scan to play', { exact: true }).waitFor();
  assert.match(await tv.title(), /The Joes Christmas/);
  assert.equal(tv.url(), `${BASE}/host`);
  const phones = [];
  for (const [index, name] of ['Alex', 'Bartholomew J', 'Cam', 'Gracie', 'Teta', 'Fady'].entries()) {
    const page = await (await browser.newContext(devices[index === 2 ? 'iPhone SE' : 'iPhone 13'])).newPage();
    capture(page, name);
    await page.addInitScript(() => {
      const NativeWebSocket = window.WebSocket;
      window.WebSocket = class extends NativeWebSocket {
        constructor(...args) {
          super(...args);
          this.addEventListener('message', (event) => {
            const message = JSON.parse(event.data);
            if (message.t === 'view') window.testView = message.view;
          });
        }
      };
    });
    await page.goto(BASE);
    await page.getByLabel('Your name').fill(name);
    await page.getByRole('button', { name: 'Join the party' }).click();
    await page.getByRole('heading', { name, exact: true }).waitFor();
    phones.push({ page, name });
  }
  let view;
  const spy = new WebSocket(`ws://localhost:${PORT}/ws?role=host`);
  sockets.push(spy);
  spy.on('message', (data) => { const message = JSON.parse(data); if (message.t === 'view') view = message.view; });
  await new Promise((resolve) => spy.once('open', resolve));
  const until = async (predicate, label, ms = 12_000) => {
    const end = Date.now() + ms;
    while (Date.now() < end) { if (predicate()) return; await tv.waitForTimeout(25); }
    throw new Error(`Timed out waiting for ${label}. ${JSON.stringify(view?.scene).slice(0, 1600)}`);
  };
  const control = async (action) => {
    await until(() => view.controls.some((c) => c.do === action), `control ${action}`);
    const button = view.controls.find((c) => c.do === action);
    assert.ok(button, `Control ${action} exists in ${view.scene.phase}`);
    await tv.getByRole('button', { name: button.label, exact: true }).click();
  };
  const fit = async (label) => {
    const problems = await tv.evaluate(() => {
      const controls = document.querySelector('.controls')?.getBoundingClientRect();
      return [...document.querySelectorAll('main h1, main h2, main li, main button, main .patch, .rescue-pod, .rescue-health, .rescue-flight, .controls button')].flatMap((el) => {
        const box = el.getBoundingClientRect();
        const name = el.textContent.trim().slice(0, 40);
        return box.left < -1 || box.right > innerWidth + 1 || box.top < -1 || box.bottom > innerHeight + 1
          ? [`Offscreen ${name}`] : controls && !el.closest('.controls') && box.bottom > controls.top + 1
          ? [`Under controls ${name}`] : [];
      });
    });
    assert.deepEqual(problems, [], label);
    await shot(tv, label);
  };
  await until(() => view?.players.length === 6, 'joined players');
  await tv.getByRole('button', { name: 'Turn sound on' }).click();
  await tv.getByRole('button', { name: /Save Santa/ }).click();
  await fit('intro');
  await control('begin');

  // Mission solving and crowd validation follow the shared game contract below.
  await runMissions({ tv, phones, scene: () => view.scene, control, until, fit, shot, sockets, getView: () => view });
  assert.deepEqual(errors, []);
  assert.equal(diagnostics, '', 'Server reports no ignored errors');
  console.log('Save Santa passed cooperative gameplay, pause/resume and responsive browser checks.');
} finally {
  clearTimeout(deadline);
  for (const socket of sockets) socket.close();
  await browser?.close();
  server.kill();
}

async function runMissions({ tv, phones, scene, control, until, fit, shot, sockets, getView }) {
  await until(() => scene().phase === 'mission', 'first mission');
  await control('pause');
  await until(() => scene().paused, 'paused mission');
  const frozen = scene().remainingMs;
  await tv.waitForTimeout(350);
  assert.equal(scene().remainingMs, frozen, 'Paused timer stays fixed');
  await fit('mission-paused');
  await shot(phones[0].page, 'phone-captain');
  await shot(phones[2].page, 'phone-small');
  await control('resume');
  await until(() => !scene().paused, 'resumed mission');

  for (let round = 1; round <= 3; round++) {
    await until(() => scene().phase === 'mission' && scene().round === round, `mission ${round}`);
    if (round === 1) await fit('mission');
    const end = Date.now() + 55_000;
    let solved = 0;
    while (scene().phase === 'mission' && Date.now() < end) {
      const views = await Promise.all(phones.map(async ({ page }) => ({ page, view: await page.evaluate(() => window.testView) })));
      const players = new Map(views.map((entry) => [entry.view.me.id, entry]));
      const jobs = views.flatMap(({ view }) => {
        const task = view.scene.mine?.task;
        if (!task) return [];
        const target = players.get(task.target);
        const device = target?.view.scene.mine?.controls.find((item) => item.label === task.control);
        return device ? [{ task, target, device }] : [];
      });
      await Promise.all(jobs.map(async ({ task, target, device }) => {
        const { page } = target;
        const wrapper = page.locator(`[data-control="${device.id}"]`);
        await wrapper.waitFor();
        if (task.kind === 'dial') {
          await wrapper.getByRole('button', { name: `${device.label} ${task.value * 25}%`, exact: true }).click();
        } else {
          const taps = task.kind === 'toggle' ? 1 : (task.value - device.value + 4) % 4;
          const button = wrapper.getByRole('button', { name: device.label, exact: true });
          for (let i = 0; i < taps; i++) {
            await button.click();
            if (i < taps - 1) await page.waitForTimeout(50);
          }
        }
        solved++;
      }));
      await tv.waitForTimeout(220);
    }
    await until(() => scene().phase === 'missionEnd', `mission ${round} completed`, 1000);
    assert.ok(solved > 0, 'At least one real target control solved the tasks');
    assert.equal(scene().completed, scene().goal, 'Cooperative mission completes every repair');
    await fit(`mission-${round}-end`);
    await control('next');
  }
  await until(() => scene().phase === 'results', 'rescue results');
  assert.equal(scene().win, true);
  assert.equal(scene().missions.length, 3);
  await tv.getByRole('heading', { name: 'Christmas is saved!', exact: true }).waitFor();
  await fit('results');
  await shot(phones[0].page, 'phone-results');
  assert.ok(getView().players.every((player) => player.score > 0), 'Every rescuer earns points');
  await control('again');
  await until(() => scene().phase === 'mission', 'replay');
  await control('end');
  await until(() => scene().type === 'lobby', 'return to lobby');

  // Maximum supported family group. The added guests use the same join protocol as phones.
  for (let i = 7; i <= 24; i++) {
    const socket = new WebSocket(`ws://localhost:${PORT}/ws`);
    sockets.push(socket);
    await new Promise((resolve) => socket.once('open', resolve));
    socket.send(JSON.stringify({ t: 'join', name: `Cousin ${i}` }));
  }
  await until(() => getView().players.length === 24, '24 joined guests');
  await tv.getByRole('button', { name: /Save Santa/ }).click();
  await control('begin');
  await until(() => scene().phase === 'mission', '24-player mission');
  await control('pause');
  await until(() => scene().paused, 'crowd pause');
  await fit('crowd-1440');
  await tv.setViewportSize({ width: 1280, height: 720 });
  await fit('crowd-1280');
  await control('end');
}
