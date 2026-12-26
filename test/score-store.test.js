import { test } from 'node:test';
import assert from 'node:assert/strict';
import { setImmediate as turn } from 'node:timers/promises';
import { scoreCodec, trackScores } from '../score-store.js';

function setup(write) {
  let score = 0, onReady;
  const statuses = [];
  const store = { write, subscribe(fn) { onReady = fn; return () => { onReady = null; }; } };
  const tracker = trackScores({
    key: 'test-room', store, getState: () => ({ score }), onStatus: s => statuses.push(s),
  });
  return { tracker, statuses, update(n) { score = n; tracker.changed(); }, reconnect: () => onReady?.() };
}

test('score updates coalesce without an empty startup save or a write per frame', async () => {
  const values = [];
  let release;
  const example = setup(async (key, previous, value) => {
    assert.equal(key, 'test-room');
    assert.equal(previous, values.at(-1) ?? null);
    values.push(value);
    if (values.length === 1) await new Promise(resolve => { release = resolve; });
    return 1;
  });
  assert.equal(values.length, 0);
  example.update(100);
  example.update(200);
  example.update(300);
  example.update(300);
  assert.equal(values.length, 1);
  release();
  await turn();
  example.update(300);
  await example.tracker.stop();
  assert.deepEqual(values.map(v => JSON.parse(v).score), [100, 300]);
  assert.deepEqual(example.statuses, ['saving', 'saved']);
});

test('a disconnect after a confirmed write republishes the current score on reconnect', async () => {
  const values = [];
  const example = setup(async (key, previous, value) => { values.push(value); return 1; });
  example.update(123);
  await turn();
  await example.reconnect();
  assert.equal(values.length, 2);
  assert.equal(values[0], values[1]);
  await example.tracker.stop();
  await example.reconnect();
  assert.equal(values.length, 2);
});

test('a lost acknowledgement before the next score recovers without a stale write', async () => {
  const values = [];
  let stored = null;
  const example = setup(async (key, previous, value) => {
    if (stored !== previous && stored !== value) return 0;
    stored = value;
    values.push(JSON.parse(value).score);
    if (values.length === 1) throw Error('Acknowledgement lost');
    return 1;
  });
  example.update(150);
  example.update(350);
  await turn();
  assert.equal(example.tracker.status, 'retrying');
  await example.reconnect();
  assert.equal(example.tracker.status, 'saved');
  assert.equal(JSON.parse(stored).score, 350);
  assert.deepEqual(values, [150, 150, 350]);
  await example.tracker.stop();
});

test('an older server does not retry over a newer stored scoreboard', async (t) => {
  let attempts = 0;
  t.mock.method(console, 'error', () => {});
  const example = setup(async () => { attempts++; return 0; });
  example.update(100);
  await turn();
  example.update(200);
  await example.reconnect();
  await example.tracker.stop();
  assert.equal(attempts, 1);
  assert.equal(example.tracker.status, 'conflict');
});

test('a sealed scoreboard round-trips only in its own room and installation', () => {
  const saved = { players: [{ name: 'Test guest', score: 100, token: 'test-seat-token' }] };
  const codec = scoreCodec('example-test-installation', 'room-a');
  const raw = codec.encode(saved);
  assert.deepEqual(codec.decode(raw), saved);
  assert.equal(raw.includes('test-seat-token'), false);
  assert.throws(() => scoreCodec('example-test-installation', 'room-b').decode(raw));
  assert.throws(() => scoreCodec('other-test-installation', 'room-a').decode(raw));
});
