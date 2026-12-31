// Browser verification: TV stays 100% English while phones play simultaneously in English, German, Egyptian Arabic (RTL), and Polish.
import { chromium, devices } from 'playwright-core';
import { spawn } from 'node:child_process';
import { mkdirSync } from 'node:fs';
import assert from 'node:assert/strict';

const PORT = 4561;
const BASE = `http://localhost:${PORT}`;
const OUT = new URL('../.artifacts/', import.meta.url).pathname;
mkdirSync(OUT, { recursive: true });

const server = spawn(process.execPath, [new URL('../server.js', import.meta.url).pathname], {
  env: { ...process.env, PORT, NO_TUNNEL: '1', PARTY_PACE: '0.3' },
  stdio: ['ignore', 'pipe', 'pipe'],
});
process.on('exit', () => server.kill());
const errors = [];
let browser;

try {
  await new Promise((resolve, reject) => {
    server.stdout.once('data', resolve);
    server.once('exit', (code) => reject(new Error(`Server exited ${code}`)));
  });
  browser = await chromium.launch({ channel: 'chrome' });
  const watch = (page, who) => {
    page.on('pageerror', (e) => errors.push(`${who}: ${e.message}`));
    page.on('console', (m) => { if (m.type() === 'error' && !m.text().includes('favicon')) errors.push(`${who}: ${m.text()}`); });
  };

  // 1. Open TV / Big Screen (/host)
  const tv = await (await browser.newContext({ viewport: { width: 1440, height: 810 } })).newPage();
  watch(tv, 'TV');
  await tv.addInitScript(() => { speechSynthesis.speak = () => {}; });
  await tv.goto(`${BASE}/host`);
  await tv.getByText('Scan to play', { exact: true }).waitFor();
  assert.equal(await tv.locator('.lang-picker').count(), 0, 'TV must not show language picker');
  assert.equal(await tv.locator('.lang-float').count(), 0, 'TV must not show language switcher');

  // 2. Open 4 phones choosing English, Deutsch, مصري (Egyptian Arabic), and Polski on the Join screen
  const specs = [
    { name: 'Fady', pill: 'English', label: 'Your name', btn: 'Join the party', dir: 'ltr' },
    { name: 'Lukas', pill: 'Deutsch', label: 'Dein Name', btn: 'Mitspielen', dir: 'ltr' },
    { name: 'Teta', pill: 'مصري', label: 'اسمك إيه؟', btn: 'ادخل الحفلة', dir: 'rtl' },
    { name: 'Kasia', pill: 'Polski', label: 'Twoje imię', btn: 'Dołącz do zabawy', dir: 'ltr' },
  ];
  const phones = [];
  for (const s of specs) {
    const page = await (await browser.newContext(devices['iPhone 13'])).newPage();
    watch(page, s.name);
    await page.goto(BASE);
    await page.getByRole('button', { name: s.pill, exact: true }).click();
    assert.equal(await page.evaluate(() => document.documentElement.dir), s.dir, `${s.name} dir`);
    await page.getByLabel(s.label).fill(s.name);
    if (s.pill !== 'English') await page.screenshot({ path: `${OUT}i18n-join-${s.pill}.png` });
    await page.getByRole('button', { name: s.btn, exact: true }).click();
    await page.getByRole('heading', { name: s.name, exact: true }).waitFor();
    phones.push({ ...s, page });
  }

  // Verify TV lobby is still strictly English while phones show their chosen languages
  await tv.getByText('4 at the party').waitFor();
  assert.equal(await tv.evaluate(() => document.documentElement.dir), '');
  await phones[1].page.getByText(/Fady wählt ein Spiel aus/).waitFor();
  await phones[2].page.getByText(/Fady بيختار لعبة/).waitFor();
  await phones[3].page.getByText(/Fady wybiera grę/).waitFor();

  // 3. Start "Who Knows the Joes?" and verify TV stays English while DE, AR-EG, PL phones translate questions & choices
  await phones[0].page.getByRole('button', { name: /Who Knows the Joes\?/ }).click();
  await tv.getByRole('heading', { name: 'Who Knows the Joes?' }).waitFor();
  await phones[1].page.getByRole('heading', { name: 'Wer kennt die Joes?' }).waitFor();
  await phones[2].page.getByRole('heading', { name: 'مين يعرف عيلة جو؟' }).waitFor();
  await phones[3].page.getByRole('heading', { name: 'Kto zna rodzinę Joes?' }).waitFor();

  await phones[0].page.getByRole('button', { name: 'Start', exact: true }).click();
  await tv.locator('.joes-question').waitFor();
  for (const p of phones) await p.page.locator('.joes-question').waitFor();

  // Wait briefly for dynamic content packs to render and verify questions differ by language
  await tv.waitForTimeout(300);
  const tvQ = await tv.locator('.joes-question').innerText();
  const enQ = await phones[0].page.locator('.joes-question').innerText();
  const deQ = await phones[1].page.locator('.joes-question').innerText();
  const arQ = await phones[2].page.locator('.joes-question').innerText();
  const plQ = await phones[3].page.locator('.joes-question').innerText();
  assert.equal(tvQ, enQ, 'TV question matches English');
  assert.notEqual(deQ, enQ, 'German phone question is translated');
  assert.notEqual(arQ, enQ, 'Egyptian Arabic phone question is translated');
  assert.notEqual(plQ, enQ, 'Polish phone question is translated');
  assert.match(arQ, /[\u0600-\u06FF]/, 'Egyptian Arabic question uses Arabic script');

  await phones[1].page.screenshot({ path: `${OUT}i18n-joes-de.png` });
  await phones[2].page.screenshot({ path: `${OUT}i18n-joes-ar.png` });
  await phones[3].page.screenshot({ path: `${OUT}i18n-joes-pl.png` });

  // 4. Test switching language mid-game via the floating 🌐 switcher button on Phone 1
  await phones[0].page.getByRole('button', { name: 'Change language' }).click();
  await phones[0].page.locator('.lang-menu').getByRole('button', { name: 'مصري', exact: true }).click();
  await phones[0].page.waitForFunction(() => document.documentElement.dir === 'rtl');
  assert.equal(await phones[0].page.locator('.joes-question').innerText(), arQ);
  // And TV is STILL English!
  assert.equal(await tv.locator('.joes-question').innerText(), tvQ);
  assert.equal(await tv.evaluate(() => document.documentElement.dir), '');

  assert.deepEqual(errors, []);
  console.log('Browser i18n check passed: TV stayed English while DE, AR-EG (RTL), and PL phones translated UI and questions!');
} finally {
  await browser?.close();
  server.kill();
}
