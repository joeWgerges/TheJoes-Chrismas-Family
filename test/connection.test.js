import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { runInNewContext } from 'node:vm';

const source = readFileSync(new URL('../public/shared.js', import.meta.url), 'utf8')
  .replace(/^import .*;\n/gm, '')
  .replace(/^export /gm, '');
const SYNC_MS = 3 * 60_000;

function browser(t) {
  t.mock.timers.enable({ apis: ['Date', 'setTimeout'], now: 1_000_000 });
  const sockets = [];
  const listeners = new Set();
  const document = {
    hidden: false,
    addEventListener(type, fn) { if (type === 'visibilitychange') listeners.add(fn); },
    removeEventListener(type, fn) { if (type === 'visibilitychange') listeners.delete(fn); },
  };
  class Socket {
    constructor(url) { this.url = url; this.readyState = 0; this.sent = []; sockets.push(this); }
    send(value) { assert.equal(this.readyState, 1); this.sent.push(JSON.parse(value)); }
    open() { this.readyState = 1; this.onopen?.(); }
    message(msg) { this.onmessage?.({ data: JSON.stringify(msg) }); }
    close(code = 1000) {
      if (this.readyState === 3) return;
      this.readyState = 3;
      this.onclose?.({ code });
    }
  }
  const context = {
    Date, setTimeout, clearTimeout, document, WebSocket: Socket,
    location: { protocol: 'https:', host: 'party.example' },
  };
  runInNewContext(`${source}\nglobalThis.api = { connect, serverNow };`, context);
  const messages = [];
  const statuses = [];
  let denials = 0;
  const client = context.api.connect('/ws', {
    onMessage: msg => messages.push(msg),
    onStatus: status => statuses.push(status),
    onDenied: () => denials++,
  });
  t.after(() => client.stop());
  return {
    client, sockets, messages, statuses, listeners, api: context.api,
    get denials() { return denials; },
    visible() { document.hidden = false; for (const fn of listeners) fn(); },
  };
}

test('unused join pages send no synchronization traffic', t => {
  const b = browser(t);
  b.sockets[0].open();
  t.mock.timers.tick(20 * 60_000);
  b.visible();
  assert.equal(b.sockets.length, 1);
  assert.deepEqual(b.sockets[0].sent, []);
});

test('signed-in views start three-minute clock synchronization without repeating on every view', t => {
  const b = browser(t);
  const socket = b.sockets[0];
  socket.open();
  socket.message({ t: 'view', view: { now: Date.now() } });
  assert.deepEqual(socket.sent, [{ t: 'sync' }]);
  socket.message({ t: 'sync', now: Date.now() + 5000 });
  assert.equal(b.api.serverNow(), Date.now() + 5000);
  assert.equal(b.messages.length, 1, 'sync replies stay inside the connection helper');
  socket.message({ t: 'view', view: { now: Date.now() } });
  t.mock.timers.tick(SYNC_MS - 1);
  assert.equal(socket.sent.length, 1);
  t.mock.timers.tick(1);
  assert.deepEqual(socket.sent, [{ t: 'sync' }, { t: 'sync' }]);
  socket.message({ t: 'sync', now: Date.now() + 5000 });
  assert.equal(b.sockets.length, 1);
});

test('an unanswered synchronization closes a stale connection and rejoins on a fresh socket', t => {
  const b = browser(t);
  const old = b.sockets[0];
  old.open();
  old.message({ t: 'view', view: {} });
  t.mock.timers.tick(30_000);
  assert.equal(old.readyState, 3);
  assert.deepEqual(b.statuses, [true, false]);
  t.mock.timers.tick(300);
  assert.equal(b.sockets.length, 2);
  const fresh = b.sockets[1];
  fresh.open();
  assert.deepEqual(fresh.sent, [], 'each new connection must receive its own authenticated view');
  fresh.message({ t: 'view', view: {} });
  assert.deepEqual(fresh.sent, [{ t: 'sync' }]);
  fresh.message({ t: 'sync', now: Date.now() });
  old.message({ t: 'view', view: {} });
  old.onclose({ code: 1006 });
  t.mock.timers.tick(1000);
  assert.equal(b.sockets.length, 2, 'late events from an old socket cannot replace the current one');
});

test('returning to a connected page synchronizes only when the previous sample is stale', t => {
  const b = browser(t);
  const socket = b.sockets[0];
  socket.open();
  socket.message({ t: 'view', view: {} });
  socket.message({ t: 'sync', now: Date.now() });
  t.mock.timers.tick(45_000);
  b.visible();
  assert.equal(socket.sent.length, 1);
  // A suspended browser can resume after the wall clock has advanced before
  // its background timers run. Visibility provides an immediate fresh sample.
  t.mock.timers.setTime(Date.now() + SYNC_MS);
  b.visible();
  assert.equal(socket.sent.length, 2);
  b.visible();
  assert.equal(socket.sent.length, 2, 'a pending round trip is never sent twice');
  socket.message({ t: 'sync', now: Date.now() });
});

test('removed players stop synchronization until they join again', t => {
  const b = browser(t);
  const socket = b.sockets[0];
  socket.open();
  socket.message({ t: 'view', view: {} });
  socket.message({ t: 'bye' });
  t.mock.timers.tick(20 * 60_000);
  b.visible();
  assert.equal(socket.readyState, 1);
  assert.equal(socket.sent.length, 1);
  socket.message({ t: 'view', view: {} });
  assert.equal(socket.sent.length, 2);
});

test('stop removes listeners and pending retries and prevents queued joins', t => {
  const b = browser(t);
  const socket = b.sockets[0];
  b.client.send({ t: 'join', name: 'Guest' });
  socket.close();
  b.client.stop();
  b.client.send({ t: 'join', name: 'Late guest' });
  assert.equal(b.listeners.size, 0);
  t.mock.timers.tick(20 * 60_000);
  assert.equal(b.sockets.length, 1);
  assert.deepEqual(socket.sent, []);
});

test('a denied TV connection stops retries and removes its visibility listener', t => {
  const b = browser(t);
  b.sockets[0].open();
  b.sockets[0].close(4003);
  assert.equal(b.denials, 1);
  assert.equal(b.listeners.size, 0);
  t.mock.timers.tick(20 * 60_000);
  assert.equal(b.sockets.length, 1);
});

test('a Join tapped while offline is delivered once on open', t => {
  const b = browser(t);
  const socket = b.sockets[0];
  b.client.send({ t: 'join', name: 'Guest' });
  socket.open();
  assert.deepEqual(socket.sent, [{ t: 'join', name: 'Guest' }]);
  socket.message({ t: 'welcome', token: 'test-token' });
  assert.equal(socket.sent.length, 1, 'welcome alone starts no keepalive before the view arrives');
  socket.message({ t: 'view', view: {} });
  assert.deepEqual(socket.sent.at(-1), { t: 'sync' });
});
