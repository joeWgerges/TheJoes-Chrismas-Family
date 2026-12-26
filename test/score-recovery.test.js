// VALKEY_SERVER opts into a localhost-only integration test. The test starts its
// own Valkey process with disk persistence disabled and never uses a hosted URL.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { spawn } from 'node:child_process';
import { randomBytes } from 'node:crypto';
import { createServer, connect as connectSocket } from 'node:net';
import { mkdtemp, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { setTimeout as delay } from 'node:timers/promises';
import WebSocket from 'ws';
import { createClient } from '@redis/client';

const waitFor = async (condition, description, milliseconds = 15_000) => {
  const until = Date.now() + milliseconds;
  while (!condition()) {
    if (Date.now() >= until) throw new Error(`Timed out while ${description}`);
    await delay(20);
  }
};
const freePort = () => new Promise((resolve, reject) => {
  const listener = createServer();
  listener.once('error', reject);
  listener.listen(0, '127.0.0.1', () => {
    const { port } = listener.address();
    listener.close((error) => error ? reject(error) : resolve(port));
  });
});
const acceptsConnections = (port) => new Promise((resolve) => {
  const socket = connectSocket({ port, host: '127.0.0.1' });
  socket.setTimeout(300);
  socket.once('connect', () => { socket.destroy(); resolve(true); });
  socket.once('error', () => { socket.destroy(); resolve(false); });
  socket.once('timeout', () => { socket.destroy(); resolve(false); });
});
const stopChild = async (child, signal = 'SIGTERM') => {
  if (!child || child.exitCode !== null || child.signalCode !== null) return;
  const exited = new Promise((resolve) => child.once('exit', resolve));
  child.kill(signal);
  const force = setTimeout(() => child.kill('SIGKILL'), 5000);
  try { await exited; } finally { clearTimeout(force); }
};

test('score storage and private TV backups recover The Joes without undoing resets or removals', {
  skip: !process.env.VALKEY_SERVER && 'Set VALKEY_SERVER to run isolated local score recovery integration',
  timeout: 90_000,
}, async (t) => {
  const storePort = await freePort();
  let appPort = await freePort();
  while (appPort === storePort) appPort = await freePort();
  const directory = await mkdtemp(join(tmpdir(), 'joes-score-recovery-'));
  const hostKey = randomBytes(32).toString('base64url');
  const storageSecret = randomBytes(32).toString('base64url');
  const base = `http://127.0.0.1:${appPort}`;
  const socketBase = `ws://127.0.0.1:${appPort}/ws`;
  const storeUrl = `redis://127.0.0.1:${storePort}`;
  const children = [], clients = [];
  let app, inspection, appOutput = '';
  t.after(async () => {
    for (const client of clients) client.socket.terminate();
    await stopChild(app);
    if (inspection?.isOpen) inspection.destroy();
    for (const child of children.reverse()) await stopChild(child);
    await rm(directory, { recursive: true, force: true });
  });
  const store = spawn(process.env.VALKEY_SERVER, [
    '--port', String(storePort), '--bind', '127.0.0.1', '--protected-mode', 'yes',
    '--save', '', '--appendonly', 'no', '--dir', directory, '--loglevel', 'warning',
  ], { stdio: ['ignore', 'pipe', 'pipe'] });
  children.push(store);
  let storeFailed = false;
  store.on('error', () => { storeFailed = true; });
  const storeDeadline = Date.now() + 10_000;
  while (!(await acceptsConnections(storePort))) {
    assert.ok(!storeFailed && store.exitCode === null && Date.now() < storeDeadline, 'local Valkey starts');
    await delay(30);
  }
  inspection = createClient({ url: storeUrl });
  inspection.on('error', () => {});
  await inspection.connect();

  const launch = async () => {
    appOutput = '';
    app = spawn(process.execPath, [new URL('../server.js', import.meta.url).pathname], {
      env: {
        ...process.env,
        PORT: String(appPort), PUBLIC_URL: base, NO_TUNNEL: '1',
        HOST_KEY: hostKey, SCORE_STORE_URL: storeUrl, SCORE_STORE_SECRET: storageSecret,
        PARTY_STATE: '',
      },
      stdio: ['ignore', 'pipe', 'pipe'],
    });
    children.push(app);
    app.stdout.on('data', (data) => { appOutput += data.toString(); });
    app.stderr.on('data', (data) => { appOutput += data.toString(); });
    let launchError = false;
    app.on('error', () => { launchError = true; });
    const until = Date.now() + 15_000;
    while (true) {
      assert.ok(!launchError && app.exitCode === null && Date.now() < until,
        'local application starts with its isolated score store');
      try {
        const response = await fetch(base, { signal: AbortSignal.timeout(500) });
        if (response.ok) break;
      } catch { /* the child is still starting */ }
      await delay(30);
    }
  };
  const clientFor = async (role = '') => {
    const client = {
      socket: new WebSocket(`${socketBase}${role ? `?role=${role}` : ''}`),
      messages: [], view: null, token: null, backup: null, closed: null,
    };
    clients.push(client);
    client.socket.on('error', () => {});
    client.socket.on('message', (raw) => {
      const message = JSON.parse(raw);
      client.messages.push(message);
      if (message.t === 'view') client.view = message.view;
      if (message.t === 'welcome') client.token = message.token;
      if (typeof message.backup === 'string') client.backup = message.backup;
    });
    client.socket.on('close', (code) => { client.closed = code; });
    client.send = (message) => client.socket.send(JSON.stringify(message));
    await waitFor(() => client.socket.readyState === WebSocket.OPEN || client.closed !== null, 'opening a local client');
    assert.equal(client.socket.readyState, WebSocket.OPEN);
    return client;
  };
  const hostFor = async (backup = null) => {
    const host = await clientFor('tv');
    host.send({ t: 'openTV', key: hostKey, backup });
    await waitFor(() => host.view, 'authenticating a private TV');
    assert.equal(host.view.games.length, 16);
    assert.ok(!JSON.stringify(host.view).includes(hostKey), 'views keep the host credential private');
    assert.equal(host.view.links.online.url, base);
    return host;
  };
  const joinPhone = async (name, token) => {
    const phone = await clientFor();
    phone.send(token ? { t: 'hello', token } : { t: 'join', name });
    await waitFor(() => phone.token && phone.view?.me, 'joining a phone');
    return phone;
  };
  const press = async (host, action, extra, ready) => {
    host.send({ t: 'control', do: action, sceneId: host.view.sceneId, ...extra });
    await waitFor(() => ready(host.view), `applying ${action}`);
  };
  const saved = (host) => waitFor(() => host.view?.saveStatus === 'saved' && host.backup, 'confirming encrypted scores saved');
  const checkLobby = (host, expectedCount, expectedScore) => {
    assert.equal(host.view.scene.type, 'lobby');
    assert.equal(host.view.players.length, expectedCount);
    assert.ok(host.view.players.every((player) => player.score === expectedScore));
  };
  const reconnect = async (credentials, expectedScore) => {
    const phones = [];
    for (const credential of credentials) {
      const phone = await joinPhone(undefined, credential.token);
      assert.equal(phone.token, credential.token);
      assert.equal(phone.view.me.id, credential.id);
      assert.equal(phone.view.me.score, expectedScore);
      assert.equal(phone.view.scene.type, 'lobby');
      assert.equal(phone.backup, null, 'phones never receive a private TV backup');
      assert.ok(phone.messages.every((message) => !Object.hasOwn(message, 'backup')));
      phones.push(phone);
    }
    return phones;
  };

  await launch();
  let host = await hostFor();
  let phones = [await joinPhone('Player One'), await joinPhone('Player Two')];
  await waitFor(() => host.view.players.length === 2, 'receiving the roster');
  host.send({ t: 'admin', name: 'Player Two' });
  await waitFor(() => host.view.admin === 'Player Two', 'selecting the admin');
  await press(host, 'start', { game: 'present' }, (view) => view.scene.type === 'intro');
  await press(host, 'begin', {}, (view) => view.scene.type === 'present' && view.scene.phase === 'choose');
  for (const phone of phones) phone.send({ t: 'presentPick', choice: 'keep', sceneId: host.view.sceneId });
  await waitFor(() => host.view.scene.phase === 'roundEnd', 'banking the first round');
  assert.ok(host.view.players.every((player) => player.score === 100));
  await press(host, 'next', {}, (view) => view.scene.phase === 'choose' && view.scene.round === 2);
  await saved(host);
  const credentials = phones.map((phone) => ({ token: phone.token, id: phone.view.me.id }));
  const positiveBackup = host.backup;
  assert.ok(typeof positiveBackup === 'string' && positiveBackup.length > 100);
  for (const phone of phones) {
    assert.ok(!positiveBackup.includes(phone.token));
    assert.ok(!JSON.stringify(host.view).includes(phone.token));
    assert.ok(phone.messages.every((message) => !Object.hasOwn(message, 'backup')));
  }
  assert.ok(!positiveBackup.includes('Player One') && !positiveBackup.includes('Player Two'));
  const stored = await inspection.get('joes:party:v1');
  assert.ok(typeof stored === 'string' && stored.length > 100, 'scores live outside the web server');
  assert.ok(!stored.includes('Player One') && !stored.includes(credentials[0].token));

  await t.test('a process replacement restores scores, admin and phone tokens to the lobby', async () => {
    await stopChild(app, 'SIGKILL');
    await launch();
    host = await hostFor(positiveBackup);
    checkLobby(host, 2, 100);
    assert.equal(host.view.admin, 'Player Two');
    assert.ok(host.view.players.every((player) => !player.connected));
    phones = await reconnect(credentials, 100);
    await saved(host);
  });

  await t.test('only an authenticated TV with an intact backup can recover a cleared score store', async () => {
    await stopChild(app, 'SIGKILL');
    assert.equal(await inspection.del('joes:party:v1'), 1);
    await launch();
    const unauthorized = await clientFor('tv');
    unauthorized.send({ t: 'openTV', key: 'wrong-local-test-key', backup: positiveBackup });
    await waitFor(() => unauthorized.closed !== null, 'rejecting an unauthorized backup restore');
    assert.equal(unauthorized.closed, 4003);
    assert.equal(unauthorized.view, null);
    const middle = Math.floor(positiveBackup.length / 2);
    const corrupted = positiveBackup.slice(0, middle) + (positiveBackup[middle] === 'A' ? 'B' : 'A') + positiveBackup.slice(middle + 1);
    const rejected = await clientFor('tv');
    rejected.send({ t: 'openTV', key: hostKey, backup: corrupted });
    await waitFor(() => rejected.view || rejected.closed !== null, 'rejecting a corrupted backup');
    if (rejected.view) checkLobby(rejected, 0, 0);
    rejected.socket.close();
    host = await hostFor(positiveBackup);
    checkLobby(host, 2, 100);
    assert.equal(host.view.admin, 'Player Two');
    phones = await reconnect(credentials, 100);
    await saved(host);
  });

  await t.test('an older TV backup cannot undo a saved score reset or bring back a removed player', async () => {
    await press(host, 'finale', {}, (view) => view.scene.type === 'finale');
    await press(host, 'reset', {}, (view) => view.scene.type === 'lobby' && view.players.every((player) => player.score === 0));
    await saved(host);
    const sameProcess = await hostFor(positiveBackup);
    checkLobby(sameProcess, 2, 0);
    await stopChild(app, 'SIGKILL');
    await launch();
    host = await hostFor(positiveBackup);
    checkLobby(host, 2, 0);
    assert.equal(host.view.admin, 'Player Two');
    phones = await reconnect(credentials, 0);
    host.send({ t: 'kick', id: credentials[0].id });
    await waitFor(() => host.view.players.length === 1, 'removing one guest');
    await saved(host);
    checkLobby(await hostFor(positiveBackup), 1, 0);
    await stopChild(app, 'SIGKILL');
    await launch();
    host = await hostFor(positiveBackup);
    checkLobby(host, 1, 0);
    assert.equal(host.view.players[0].id, credentials[1].id);
    const removedPhone = await clientFor();
    removedPhone.send({ t: 'hello', token: credentials[0].token });
    await waitFor(() => removedPhone.messages.some((message) => message.t === 'bye'), 'rejecting a removed player token');
    assert.equal(removedPhone.view, null);
    await reconnect([credentials[1]], 0);
    await saved(host);
  });
  assert.ok(!/uncaught|unhandled/i.test(appOutput), 'score recovery produces no runtime failures');
});
