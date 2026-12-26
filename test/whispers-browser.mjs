// Full Christmas Whispers browser flow, five phones and a shared TV.
// Run with Node 24 or newer. Screenshots and the real downloaded memory stay in .artifacts.
import { chromium, devices } from 'playwright-core';
import { spawn } from 'node:child_process';
import { mkdirSync, readFileSync } from 'node:fs';
import assert from 'node:assert/strict';
import WebSocket from 'ws';

const PORT = 4546;
const BASE = `http://localhost:${PORT}`;
const OUT = new URL('../.artifacts/', import.meta.url).pathname;
mkdirSync(OUT, { recursive: true });
const deadline = setTimeout(() => { console.error('Christmas Whispers browser flow timed out'); process.exit(2); }, 180_000);
deadline.unref();
const server = spawn(process.execPath, [new URL('../server.js', import.meta.url).pathname], {
  env: { ...process.env, PORT, NO_TUNNEL: '1' }, stdio: ['ignore', 'pipe', 'pipe'],
});
let diagnostics = '';
server.stderr.on('data', (d) => { diagnostics += d; });
process.on('exit', () => server.kill());
let browser;
let spy;
const errors = [];
const capture = (page, label) => {
  page.on('pageerror', (e) => errors.push(`${label}: ${e.message}`));
  page.on('console', (m) => { if (m.type() === 'error' && !m.text().includes('favicon')) errors.push(`${label}: ${m.text()}`); });
};
const screenshot = (page, label) => page.screenshot({ path: `${OUT}whispers-${label}.png` });
try {
  await new Promise((resolve, reject) => {
    server.stdout.once('data', resolve);
    server.once('exit', (code) => reject(new Error(`Test server exited ${code}. ${diagnostics}`)));
  });
  browser = await chromium.launch({ channel: 'chrome' });
  const tvContext = await browser.newContext({ viewport: { width: 1440, height: 810 }, acceptDownloads: true });
  const tv = await tvContext.newPage();
  capture(tv, 'TV');
  await tv.addInitScript(() => {
    window.spoken = [];
    speechSynthesis.speak = (line) => window.spoken.push(line.text);
  });
  await tv.goto(`${BASE}/host`);
  await tv.getByText('Scan to play', { exact: true }).waitFor();
  assert.match(await tv.title(), /The Joes Christmas/);
  assert.equal(tv.url(), `${BASE}/host`);

  const phones = [];
  for (const [index, name] of ['Alex', 'Teta', 'Gracie', 'Fady', 'Queena'].entries()) {
    const context = await browser.newContext(devices[index === 2 ? 'iPhone SE' : 'iPhone 13']);
    const page = await context.newPage();
    capture(page, name);
    await page.addInitScript(() => {
      window.spoken = [];
      speechSynthesis.speak = (line) => window.spoken.push(line.text);
      const Socket = window.WebSocket;
      window.WebSocket = class extends Socket {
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
    phones.push({ page, name, context });
  }
  let view;
  spy = new WebSocket(`ws://localhost:${PORT}/ws?role=host`);
  spy.on('message', (d) => { const message = JSON.parse(d); if (message.t === 'view') view = message.view; });
  await new Promise((resolve) => spy.once('open', resolve));
  const until = async (predicate, label, ms = 12_000) => {
    const end = Date.now() + ms;
    while (Date.now() < end) {
      if (predicate()) return;
      await tv.waitForTimeout(30);
    }
    throw new Error(`Timed out waiting for ${label}. Scene ${JSON.stringify(view?.scene).slice(0, 1200)}`);
  };
  await until(() => view?.players.length === 5, 'joined family');
  const scene = () => view.scene;
  const control = async (action) => {
    const button = view.controls.find((c) => c.do === action);
    assert.ok(button, `The current scene offers ${action}`);
    await tv.getByRole('button', { name: button.label, exact: true }).click();
  };
  const checkTVLayout = async (label) => {
    const faults = await tv.evaluate(() => {
      const controls = document.querySelector('.controls')?.getBoundingClientRect();
      const faults = [];
      for (const node of document.querySelectorAll('.whispers-tv h1, .whispers-tv h2, .whispers-tv .patch, .whispers-tv li, .whispers-tv button, .controls button')) {
        const bounds = node.getBoundingClientRect();
        if (bounds.bottom > innerHeight + 1 || bounds.right > innerWidth + 1 || bounds.top < -1 || bounds.left < -1) faults.push(node.textContent.slice(0, 60));
        const panel = node.closest('.patch');
        if (panel && node.tagName === 'LI' && bounds.bottom > panel.getBoundingClientRect().bottom + 1) faults.push('Score spills from panel ' + node.textContent.slice(0, 40));
        if (controls && !node.closest('.controls') && bounds.bottom > controls.top + 1) faults.push('Controls overlap ' + node.textContent.slice(0, 40));
      }
      return faults;
    });
    assert.deepEqual(faults, [], `${label} fits the shared TV`);
  };
  await screenshot(tv, 'lobby');
  await tv.getByRole('button', { name: 'Turn sound on' }).click();

  const draw = async (page, index) => {
    const pad = page.getByRole('img', { name: 'Drawing pad', exact: true });
    const canvas = await pad.count() ? pad : page.locator('canvas[aria-label="Drawing pad"]');
    await canvas.scrollIntoViewIfNeeded();
    const box = await canvas.boundingBox();
    assert.ok(box && box.width > 100, 'The drawing canvas is usable');
    const x = box.x + box.width * .25;
    const y = box.y + box.height * .3;
    await page.mouse.move(x, y);
    await page.mouse.down();
    for (const [dx, dy] of [[0,0],[.4,.05],[.25,.4],[0,0]]) {
      await page.mouse.move(x + box.width * dx, y + box.height * dy, { steps: 3 });
    }
    await page.mouse.up();
    await page.mouse.move(x + box.width * .15, y + box.height * .15);
    await page.mouse.down();
    await page.mouse.move(x + box.width * .3, y + box.height * (.2 + index * .02), { steps: 4 });
    await page.mouse.up();
  };
  const verifyPNG = async (download, suffix = '') => {
    const name = download.suggestedFilename();
    assert.match(name, /\.png$/i);
    const filename = `${OUT}whispers-memory-download${suffix}.png`;
    await download.saveAs(filename);
    const bytes = readFileSync(filename);
    assert.deepEqual([...bytes.subarray(0, 8)], [137,80,78,71,13,10,26,10]);
    assert.ok(bytes.readUInt32BE(16) >= 1000, 'Saved memory has printable width');
    assert.ok(bytes.readUInt32BE(20) >= 1000, 'Saved memory contains a full story');
    assert.ok(bytes.length > 20_000, 'Memory contains rendered content');
    console.log(`Downloaded ${name}, ${bytes.readUInt32BE(16)} × ${bytes.readUInt32BE(20)} pixels.`);
  };

  await tv.getByRole('button', { name: /Christmas Whispers/ }).click();
  await tv.getByRole('heading', { name: 'Christmas Whispers', exact: true }).waitFor();
  await until(() => scene().mode === 'classic', 'Family Classic default');
  await tv.getByRole('button', { name: /Little Joes/ }).click();
  await until(() => scene().mode === 'little', 'Little Joes mode');
  await screenshot(tv, 'kids-mode');
  await tv.getByRole('button', { name: /Absolute Chaos/ }).click();
  await until(() => scene().mode === 'chaos', 'Absolute Chaos mode');
  await tv.getByRole('button', { name: /Family Classic/ }).click();
  await until(() => scene().mode === 'classic', 'Family Classic mode');
  await screenshot(tv, 'intro');
  await control('begin');
  await until(() => scene().phase === 'author', 'starting sentences');
  const original = phones.map(({ name }) => `${name} rides a giant Christmas penguin.`);
  for (const [index, { page }] of phones.entries()) {
    await page.getByLabel('Starting sentence', { exact: true }).fill(original[index]);
    await page.getByRole('button', { name: 'Send sentence', exact: true }).click();
    assert.ok(!(await tv.locator('body').innerText()).includes(original[index]), 'Original sentence stays private');
  }
  await until(() => scene().phase === 'draw', 'first drawing');
  await control('pause');
  await until(() => scene().paused, 'paused drawing timer');
  await screenshot(tv, 'private-progress');
  await checkTVLayout('Private progress');
  await control('resume');
  for (let stage = 1; stage <= 4; stage++) {
    const phase = stage % 2 ? 'draw' : 'guess';
    await until(() => scene().phase === phase, phase + stage);
    const previousScene = view.sceneId;
    if (phase === 'draw') {
      for (const [index, { page }] of phones.entries()) {
        await draw(page, index);
        if (index === 2) await screenshot(page, `small-drawing-${stage}`);
        await page.getByRole('button', { name: 'Finished drawing', exact: true }).click();
      }
    } else {
      for (const [index, { page }] of phones.entries()) {
        await page.getByLabel('Your guess', { exact: true }).fill(`A penguin carries ${phones[index].name} to Teta.`);
        if (index === 2) await screenshot(page, `small-guess-${stage}`);
        await page.getByRole('button', { name: 'Submit guess', exact: true }).click();
      }
    }
    await until(() => view.sceneId !== previousScene, 'everyone completed ' + phase);
  }
  await until(() => scene().phase === 'reveal', 'story reveal');
  await tv.waitForFunction(() => window.spoken.length > 0);
  await screenshot(tv, 'reveal-start');
  const firstStory = scene().story.id;
  const favoriteOwner = scene().story.owner;
  // At least one drawing is revealed gradually before the faster option is used.
  await control('next');
  await tv.waitForTimeout(750);
  await screenshot(tv, 'stroke-replay');
  await phones[0].page.getByRole('button', { name: 'Hilarious', exact: true }).click();
  await tv.locator('.whispers-reactions').getByText('Alex', { exact: true }).waitFor();
  await control('fast');
  await until(() => scene().storyComplete, 'complete first story');
  await tv.waitForTimeout(375);
  await screenshot(tv, 'story-comparison');
  const downloaded = tv.waitForEvent('download');
  await tv.getByRole('button', { name: 'Save this story', exact: true }).click();
  await verifyPNG(await downloaded);
  for (let index = 1; index < phones.length; index++) {
    await control('next');
    await until(() => scene().storyIndex === index, 'story ' + index);
    await control('fast');
    await until(() => scene().storyComplete, 'complete story ' + index);
  }
  assert.notEqual(scene().story.id, firstStory);
  const revealedStories = scene().memories;
  await control('vote');
  await until(() => scene().phase === 'vote', 'family vote');
  await screenshot(tv, 'voting-progress');
  const voteOrder = [...phones].sort((a, b) => {
    const aId = view.players.find((p) => p.name === a.name).id;
    const bId = view.players.find((p) => p.name === b.name).id;
    return Number(bId === favoriteOwner) - Number(aId === favoriteOwner);
  });
  for (const [index, { page, name }] of voteOrder.entries()) {
    await page.locator('.whisper-vote-list').waitFor();
    const ballot = await page.evaluate(() => window.testView);
    assert.equal(ballot.scene.entries.length, 4, 'Each voter sees the four other stories');
    const ownStory = revealedStories.find((memory) => memory.owner === ballot.me.id);
    assert.ok(!ballot.scene.entries.some((entry) => entry.id === ownStory.id), 'Your own story is excluded');
    assert.equal(await page.locator('main').getByRole('button', { name: /Submit my votes|Submit vote|Finish voting/ }).count(), 0, 'Voting has no separate submit step');
    if (ballot.me.id === favoriteOwner) {
      await page.getByRole('button', { name: 'Skip vote', exact: true }).click();
      await page.getByText('Vote skipped', { exact: true }).waitFor();
    } else {
      const favorite = ballot.scene.entries.find((entry) => entry.id === firstStory);
      assert.ok(favorite, `${name} can choose the favorite story`);
      await page.getByRole('button', { name: `Vote for story ${favorite.number}`, exact: true }).click();
      if (index < voteOrder.length - 1) await page.getByText('Vote saved', { exact: true }).waitFor();
    }
    if (index < voteOrder.length - 1) {
      await until(() => scene().voted === index + 1, 'one-tap vote recorded');
      const locked = await page.evaluate(() => window.testView.scene);
      assert.equal(locked.ballotDone, true);
      assert.equal(locked.myVote, ballot.me.id === favoriteOwner ? null : firstStory);
      assert.equal(await page.locator('.whisper-vote-list button:enabled').count(), 0, 'A saved vote cannot be changed');
    }
  }
  await until(() => scene().phase === 'results', 'automatic favorite-story ranking');
  await tv.locator('.whispers-results').waitFor();
  await screenshot(tv, 'ranking');
  await checkTVLayout('Family ranking');
  const ranking = scene().ranking;
  assert.equal(scene().voteCount, 4);
  assert.deepEqual(scene().topStories, [firstStory]);
  assert.equal(ranking.length, 5);
  assert.deepEqual(ranking.map((r) => r.rank), [1, 2, 2, 2, 2], 'Equal totals share a rank');
  assert.equal(ranking[0].id, favoriteOwner);
  assert.equal(ranking[0].base, 200);
  assert.equal(ranking[0].votes, 4);
  assert.equal(ranking[0].bonus, 200);
  assert.equal(ranking[0].points, 400);
  assert.ok(ranking.slice(1).every((r) => r.base === 200 && r.bonus === 0 && r.votes === 0 && r.points === 200));
  for (const { page, name } of phones) {
    await page.locator('.whisper-my-rank').waitFor();
    const id = view.players.find(player => player.name === name).id;
    assert.equal(await page.locator('.whisper-my-rank').innerText(), id === favoriteOwner ? '1st place' : 'Tied for 2nd');
    assert.match(await page.locator('.whisper-my-points').innerText(), id === favoriteOwner ? /400/ : /200/);
  }
  await screenshot(phones[2].page, 'ranking-small-phone');

  await control('again');
  await until(() => scene().phase === 'author', 'replay starts fresh');
  await control('end');
  await until(() => scene().type === 'lobby', 'return to lobby');
  await tv.getByRole('button', { name: /Christmas Whispers/ }).click();
  await tv.getByRole('button', { name: /Little Joes/ }).click();
  await until(() => scene().mode === 'little', 'kids replay selection');
  await control('begin');
  await until(() => scene().phase === 'author', 'kids author');
  for (const { page } of phones) {
    assert.equal(await page.locator('.whisper-suggestions button').count(), 3);
    await page.locator('.whisper-suggestions button').first().click();
  }
  await phones[2].page.getByRole('button', { name: 'Read private prompt aloud', exact: true }).click();
  await phones[2].page.getByRole('status').filter({ hasText: /headphones/ }).waitFor();
  await phones[2].page.waitForFunction(() => window.spoken.length > 0);
  await Promise.all(phones.map(({ page }) => page.getByRole('button', { name: 'Send sentence', exact: true }).click()));
  await until(() => scene().phase === 'draw', 'kids canvas');
  assert.ok(scene().endsAt - view.now > 59_000, 'Little Joes has 60 seconds to draw');
  await screenshot(phones[2].page, 'kids-drawing');
  await control('end');
  await until(() => scene().type === 'lobby', 'kids return to lobby');

  // The shorter chain should also export. The art is available during the
  // game, and the room must release it as soon as the game is closed.
  await Promise.all(phones.slice(3).map(({ context }) => context.close()));
  await until(() => view.players.filter((p) => p.connected).length === 3, 'three people left');
  await tv.getByRole('button', { name: /Christmas Whispers/ }).click();
  await tv.getByRole('button', { name: 'Absolute Chaos', exact: true }).click();
  await until(() => scene().mode === 'chaos', 'chaos mode');
  await control('begin');
  await until(() => scene().steps === 3, 'short story mode');
  const trio = phones.slice(0, 3);
  for (const { page } of trio) {
    await page.locator('.whisper-suggestions button').last().click();
    await page.getByRole('button', { name: 'Send sentence' }).click();
  }
  await until(() => scene().phase === 'draw', 'short story drawing');
  for (const [index, { page }] of trio.entries()) {
    await draw(page, index);
    if (index === 0) {
      await page.reload();
      await page.locator('.whisper-easel canvas').waitFor();
    }
    await page.getByRole('button', { name: 'Finished drawing' }).click();
  }
  for (const { page } of trio) {
    await page.getByLabel('Your guess').fill('A flying pancake on a scooter.');
    await page.getByRole('button', { name: 'Submit guess' }).click();
  }
  await until(() => scene().phase === 'reveal', 'short story reveal');
  await control('fast');
  await until(() => scene().storyComplete, 'three steps revealed');
  const art = scene().story.steps[1].art;
  const imageURL = BASE + '/art/' + art + '.json';
  const strokes = await (await fetch(imageURL)).json();
  assert.ok(strokes.length > 0, 'the saved strokes are available for drawing playback');
  const download = tv.waitForEvent('download');
  await tv.getByRole('button', { name: 'Save this story' }).click();
  await verifyPNG(await download, '-short');
  for (let index = 1; index < trio.length; index++) {
    await control('next');
    await until(() => scene().storyIndex === index, 'short story ' + index);
    await control('fast');
    await until(() => scene().storyComplete, 'complete short story ' + index);
  }
  await control('skipVote');
  await until(() => scene().phase === 'results', 'direct scores without voting');
  assert.equal(scene().voteCount, 0);
  assert.ok(scene().ranking.every(row => row.rank === 1 && row.base === 100 && row.bonus === 0 && row.points === 100));
  await screenshot(tv, 'skipped-vote-scores');
  await control('end');
  await until(() => scene().type === 'lobby', 'leaving the story gallery');
  assert.equal((await fetch(imageURL)).status, 404);
  assert.deepEqual(errors, []);
  assert.ok(!diagnostics.includes('Ignored a bad message'), diagnostics);
  console.log('Christmas Whispers passed with five browser phones and no page errors.');
} catch (error) {
  console.error(diagnostics);
  throw error;
} finally {
  spy?.close();
  await browser?.close();
  server.kill();
  clearTimeout(deadline);
}
