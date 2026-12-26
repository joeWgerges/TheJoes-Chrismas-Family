// Real TV and phone checks for the Bible games. Run with Node 24 or newer.
import { chromium, devices } from 'playwright-core';
import { spawn } from 'node:child_process';
import { mkdirSync } from 'node:fs';
import assert from 'node:assert/strict';
import WebSocket from 'ws';
import { TRIVIA } from '../content.js';
import { FAMILY_TRIVIA } from '../bible-family.js';
import { FUN_TRIVIA } from '../bible-fun.js';
import { KIDS_TRIVIA } from '../bible-kids.js';
import { BIBLE_CLUES } from '../bible-clues.js';

const PORT = 4548;
const BASE = `http://localhost:${PORT}`;
const OUT = new URL('../.artifacts/', import.meta.url).pathname;
mkdirSync(OUT, { recursive: true });
const server = spawn(process.execPath, [new URL('../server.js', import.meta.url).pathname], {
  env: { ...process.env, PORT, NO_TUNNEL: '1', PARTY_PACE: '0.3' }, stdio: ['ignore', 'pipe', 'pipe'],
});
let diagnostics = '';
server.stderr.on('data', (data) => { diagnostics += data; });
process.on('exit', () => server.kill());
const errors = [];
let browser;
let spy;
const deadline = setTimeout(() => { console.error('Bible browser checks timed out'); process.exit(2); }, 240_000);
deadline.unref();
const capture = (page, label) => {
  page.on('pageerror', (error) => errors.push(`${label}: ${error.message}`));
  page.on('console', (message) => { if (message.type() === 'error' && !message.text().includes('favicon')) errors.push(`${label}: ${message.text()}`); });
};
const shot = (page, label) => page.screenshot({ path: `${OUT}bible-${label}.png` });
const banks = { kids: KIDS_TRIVIA, family: FAMILY_TRIVIA, fun: FUN_TRIVIA, christmas: TRIVIA };
try {
  await new Promise((resolve, reject) => {
    server.stdout.once('data', resolve);
    server.once('exit', (code) => reject(new Error(`Bible test server exited ${code}. ${diagnostics}`)));
  });
  browser = await chromium.launch({ channel: 'chrome' });
  const tv = await (await browser.newContext({ viewport: { width: 1440, height: 810 } })).newPage();
  capture(tv, 'TV');
  const init = () => {
    window.spoken = [];
    speechSynthesis.speak = (line) => window.spoken.push(line.text);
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
  };
  await tv.addInitScript(init);
  await tv.goto(`${BASE}/host`);
  await tv.getByText('Scan to play', { exact: true }).waitFor();
  assert.match(await tv.title(), /The Joes Christmas/);
  assert.equal(tv.url(), `${BASE}/host`);
  const phones = [];
  for (const [index, name] of ['Alex', 'Gracie', 'Teta'].entries()) {
    const page = await (await browser.newContext(devices[index === 1 ? 'iPhone SE' : 'iPhone 13'])).newPage();
    capture(page, name);
    await page.addInitScript(init);
    await page.goto(BASE);
    await page.getByLabel('Your name').fill(name);
    await page.getByRole('button', { name: 'Join the party', exact: true }).click();
    await page.getByRole('heading', { name, exact: true }).waitFor();
    phones.push({ page, name });
  }
  let view;
  spy = new WebSocket(`ws://localhost:${PORT}/ws?role=host`);
  spy.on('message', (data) => { const message = JSON.parse(data); if (message.t === 'view') view = message.view; });
  await new Promise((resolve) => spy.once('open', resolve));
  const scene = () => view?.scene;
  const until = async (predicate, label, ms = 15_000) => {
    for (const end = Date.now() + ms; Date.now() < end;) {
      if (predicate()) return;
      await tv.waitForTimeout(25);
    }
    throw new Error(`Timed out waiting for ${label}. ${JSON.stringify(scene()).slice(0, 1800)}`);
  };
  const control = async (action) => {
    await until(() => view.controls.some((c) => c.do === action), `control ${action}`);
    const button = view.controls.find((c) => c.do === action);
    await tv.getByRole('button', { name: button.label, exact: true }).click({ timeout: 30_000 });
  };
  const fitTV = async (label) => {
    const faults = await tv.evaluate(() => {
      const controls = document.querySelector('.controls')?.getBoundingClientRect();
      return [...document.querySelectorAll('main h1, main h2, main li, main button, main .patch, .controls button')].flatMap((el) => {
        const box = el.getBoundingClientRect();
        const label = el.textContent.trim().slice(0, 40);
        if (box.width === 0 || box.height === 0) return [];
        if (box.left < -1 || box.right > innerWidth + 1 || box.top < -1 || box.bottom > innerHeight + 1) return [`Offscreen ${label}`];
        if (controls && !el.closest('.controls') && box.bottom > controls.top + 1) return [`Overlapping controls ${label}`];
        return [];
      });
    });
    assert.deepEqual(faults, [], label);
    await shot(tv, label);
  };
  await until(() => view?.players.length === 3, 'family connected');
  await tv.getByRole('button', { name: 'Turn sound on', exact: true }).click();
  await tv.getByRole('button', { name: /^Bible Trivia/ }).click();
  for (const mode of ['Christmas', 'Family', 'Funny Bible Facts', 'Kids']) {
    const button = tv.getByRole('button', { name: mode, exact: true });
    await button.click();
    await tv.getByRole('button', { name: mode, exact: true, pressed: true }).waitFor();
  }
  await fitTV('kids-intro');
  await control('begin');
  await until(() => scene().type === 'trivia' && scene().phase === 'play', 'kids questions');
  const answerTrivia = async (page, bank, wrong = false) => {
    await page.locator('.trivia-card .question').waitFor();
    const q = await page.locator('.trivia-card .question').innerText();
    const card = bank.find((item) => item.q === q);
    assert.ok(card, `Question belongs to selected deck: ${q}`);
    const buttons = page.locator('.trivia-card .choices button');
    assert.equal(await buttons.count(), bank === KIDS_TRIVIA ? 3 : 4);
    const labels = (await buttons.allTextContents()).map((label) => label.replace(/^[ABCD]\s*/, '').trim());
    const answer = labels.findIndex((label) => (label === card.a[0]) !== wrong);
    assert.ok(answer >= 0, `Correct answer appears for ${q}`);
    await buttons.nth(answer).click();
    await page.locator('.verdict').waitFor();
    assert.ok((await page.locator('.verdict').innerText()).includes(card.ref), 'Answered card shows Scripture reference');
    if (card.note) assert.ok((await page.locator('.verdict').innerText()).includes(card.note));
    const next = page.locator('.verdict button');
    await next.click();
    await page.waitForFunction((oldQuestion) => document.querySelector('.trivia-card .question')?.textContent !== oldQuestion, q);
  };
  await Promise.all(phones.map(({ page }) => page.locator('.trivia-card').waitFor()));
  const read = phones[1].page.getByRole('button', { name: 'Read aloud', exact: true });
  await read.click();
  const spokenQuestion = await phones[1].page.locator('.trivia-card .question').innerText();
  await phones[1].page.waitForFunction((q) => window.spoken.some((line) => line.includes(q)), spokenQuestion);
  await shot(phones[1].page, 'kids-small-question');
  for (let q = 0; q < 10; q++) {
    await Promise.all(phones.map(({ page }, index) => answerTrivia(page, KIDS_TRIVIA, q === 0 && index === 1)));
  }
  await until(() => scene().phase === 'results', 'kids scores');
  assert.equal(scene().ranking[0].right, 10);
  assert.equal(scene().ranking.find((r) => view.players.find((p) => p.id === r.id)?.name === 'Gracie').right, 9);
  await phones[1].page.getByRole('heading', { name: 'Worth a look', exact: true }).waitFor();
  await fitTV('kids-results');
  await shot(phones[1].page, 'kids-review');
  await control('again');
  await until(() => scene().phase === 'play', 'kids replay');
  await Promise.all(phones.map(({ page }) => page.locator('.trivia-card').waitFor()));
  assert.equal(await phones[0].page.locator('.choices button').count(), 3);
  await control('end');
  await until(() => scene().type === 'lobby', 'back to lobby');
  for (const [mode, title] of [['family', 'Family'], ['fun', 'Funny Bible Facts'], ['christmas', 'Christmas']]) {
    await tv.getByRole('button', { name: /^Bible Trivia/ }).click();
    await tv.getByRole('button', { name: title, exact: true }).click();
    await until(() => scene().mode === mode, `mode ${mode}`);
    await control('begin');
    await until(() => scene().phase === 'play', `${mode} questions`);
    await answerTrivia(phones[0].page, banks[mode]);
    await control('end');
    await until(() => scene().type === 'lobby', 'trivia lobby');
  }

  await tv.getByRole('button', { name: /^Bible Clue Race/ }).click();
  for (const title of ['People', 'Places', 'People & Places']) {
    const button = tv.getByRole('button', { name: title, exact: true });
    await button.click();
    await tv.getByRole('button', { name: title, exact: true, pressed: true }).waitFor();
  }
  await fitTV('clue-intro');
  await control('begin');
  await until(() => scene().type === 'clues' && scene().phase === 'play', 'first Bible mystery');
  for (let round = 1; round <= 6; round++) {
    await until(() => scene().phase === 'play' && scene().round === round, `mystery ${round}`);
    const clue = BIBLE_CLUES.find((card) => card.hints[0] === scene().hints[0]);
    assert.ok(clue, `Known clue ${scene().hints[0]}`);
    if (round === 1) {
      await control('pause');
      await until(() => scene().paused, 'clue clock paused');
      await fitTV('clue-paused');
      await control('resume');
      await until(() => !scene().paused, 'resumed clues');
    }
    assert.ok(!Object.hasOwn(scene(), 'answer'), 'The answer stays private while guessing');
    if (round === 2) {
      await control('next');
      await until(() => scene().hints.length === 2, 'later-hint scoring');
    }
    const options = scene().options;
    const correct = options.indexOf(clue.answer);
    assert.ok(correct >= 0);
    const pick = async (page, index) => {
      const choices = page.locator('.clue-choice');
      await choices.nth(index).click();
    };
    await pick(phones[0].page, correct);
    // Let later correct guesses demonstrate the first-correct reward.
    await tv.waitForTimeout(125);
    await pick(phones[1].page, correct);
    await pick(phones[2].page, (correct + 1) % 4);
    await until(() => scene().phase === 'reveal', 'Bible answer');
    assert.equal(scene().answer, clue.answer);
    assert.equal(scene().ranking.length, 3);
    const rowFor = (name) => scene().ranking.find((row) => row.id === view.players.find((p) => p.name === name).id);
    assert.equal(rowFor('Alex').place, 1);
    assert.equal(rowFor('Gracie').place, 2);
    assert.equal(rowFor('Alex').points - rowFor('Gracie').points, 100);
    assert.equal(rowFor('Alex').points, round === 2 ? 325 : 350);
    assert.equal(rowFor('Teta').points, 0);
    if (round === 1) {
      await fitTV('clue-answer');
      await shot(phones[1].page, 'clue-small-answer');
    }
    await control('next');
  }
  await until(() => scene().phase === 'results', 'Bible race award');
  const pointsFor = (name) => scene().ranking.find((r) => r.id === view.players.find((p) => p.name === name).id).points;
  assert.ok(pointsFor('Alex') > pointsFor('Gracie'), 'First correct guesses earn more points');
  await fitTV('clue-results');
  await control('again');
  await until(() => scene().phase === 'play' && scene().round === 1, 'race replay');
  await control('end');
  await until(() => scene().type === 'lobby', 'race lobby');
  for (const [mode, label, kind] of [['people', 'People', 'person'], ['places', 'Places', 'place']]) {
    await tv.getByRole('button', { name: /^Bible Clue Race/ }).click();
    await tv.getByRole('button', { name: label, exact: true }).click();
    await until(() => scene().mode === mode, `clue mode ${mode}`);
    await control('begin');
    await until(() => scene().phase === 'play', `${mode} mystery`);
    assert.equal(scene().kind, kind);
    await control('next');
    await until(() => scene().hints.length === 2, 'second clue');
    await control('next');
    await until(() => scene().hints.length === 3, 'third clue');
    await fitTV(`clue-${mode}-three-hints`);
    await control('next');
    await until(() => scene().phase === 'reveal', 'unanswered mystery reveal');
    assert.ok(scene().ranking.every((row) => row.points === 0), 'Unanswered mystery awards no points');
    await control('end');
    await until(() => scene().type === 'lobby', 'category lobby');
  }
  assert.deepEqual(errors, []);
  assert.ok(!diagnostics.includes('Ignored a bad message'), diagnostics);
  console.log('Bible browser checks passed. Kids, Family, Funny Bible Facts, Christmas, and six progressive Bible races verified with three phones.');
} catch (error) {
  console.error(diagnostics);
  throw error;
} finally {
  spy?.close();
  await browser?.close();
  server.kill();
  clearTimeout(deadline);
}
