import { test, beforeEach, afterEach, mock } from 'node:test';
import assert from 'node:assert/strict';
import { Party } from '../game.js';

let party;
beforeEach(() => {
  mock.timers.enable({ apis: ['setTimeout', 'setInterval', 'Date'], now: 1_000_000 });
  party = new Party();
});
afterEach(() => { party.dispose(); mock.timers.reset(); });

const view = (id = 'host') => party.view(id).scene;
const press = (action, extra = {}) => party.control({ do: action, sceneId: party.sceneId, ...extra });
const crowd = (n) => Array.from({ length: n }, (_, i) => {
  const { player } = party.join(`Guest ${i + 1}`);
  party.setConnected(player.id, true);
  return player;
});
const start = () => { press('start', { game: 'present' }); press('begin'); };
const pick = (id, choice, sceneId = party.sceneId) => party.act(id, { t: 'presentPick', sceneId, choice });
const react = (id, kind, sceneId = party.sceneId) => party.act(id, { t: 'presentReact', sceneId, kind });
const row = (id) => view().rows.find((r) => r.id === id);
const chooseAll = (guests, choice) => guests.forEach((p) => { if (view(p.id).playing) pick(p.id, choice); });
const tickToEnd = () => mock.timers.tick(Math.max(0, view().endsAt - Date.now()));
const openGift = () => {
  assert.equal(view().phase, 'countdown');
  mock.timers.tick(2_999);
  assert.equal(view().phase, 'countdown');
  mock.timers.tick(1);
  assert.equal(view().phase, 'reveal');
};
const finishReveal = () => {
  assert.equal(view().phase, 'reveal');
  mock.timers.tick(3_800);
};

// Tests set only the shuffled reward order. Every player action still uses the public API.
const setDeck = (order) => { party.scene.deck = [...order]; };
const keepRound = (guests) => {
  chooseAll(guests, 'keep');
  if (view().phase === 'countdown') tickToEnd();
  if (view().phase === 'reveal') tickToEnd();
  assert.equal(view().phase, 'roundEnd');
};

test('present requires two guests and starts three rounds with 100 points and five presents', () => {
  crowd(1);
  press('start', { game: 'present' });
  assert.equal(party.scene.type, 'lobby');
  const { player } = party.join('Second guest');
  party.setConnected(player.id, true);
  start();
  assert.equal(view().type, 'present');
  assert.equal(view().phase, 'choose');
  assert.equal(view().round, 1);
  assert.equal(view().rounds, 3);
  assert.equal(view().amount, 100);
  assert.equal(view().remaining, 5);
  assert.deepEqual(view().opened, []);
  assert.equal(view().endsAt - Date.now(), 10_000);
  assert.ok(view().rows.every((r) => r.status === 'active' && r.bank === 0 && r.points === 0));
});

test('present decisions remain private until everyone locks a choice', () => {
  const [a, b, c] = crowd(3);
  start();
  pick(a.id, 'risk');
  assert.equal(view(a.id).pick, 'risk');
  for (const id of ['host', b.id, c.id]) {
    assert.equal(view(id).pick, null);
    assert.deepEqual(view(id).riskers, []);
    assert.deepEqual(view(id).keepers, []);
    assert.ok(!Object.hasOwn(view(id), 'deck'));
    assert.ok(view(id).rows.every((r) => r.status === 'active'));
  }
  assert.equal(view().decided, 1);
  pick(b.id, 'keep');
  assert.equal(b.score, 0, 'banking must not reveal the private choice early');
  assert.equal(row(b.id).bank, 0);
  assert.deepEqual(view().keepers, []);
  pick(c.id, 'risk');
  assert.equal(view().phase, 'countdown');
  assert.deepEqual(new Set(view().riskers), new Set([a.id, c.id]));
  assert.deepEqual(view().keepers, [b.id]);
});

test('present ignores invalid, stale and duplicate decisions', () => {
  const [a] = crowd(3);
  start();
  for (const choice of [null, 0, {}, 'RISK', 'skip']) pick(a.id, choice);
  pick(a.id, 'risk', party.sceneId - 1);
  assert.equal(view(a.id).pick, null);
  pick(a.id, 'keep');
  pick(a.id, 'risk');
  assert.equal(view(a.id).pick, 'keep');
  assert.equal(view().decided, 1);
});

test('present auto-keeps undecided guests at ten seconds', () => {
  const [a, b] = crowd(2);
  start();
  setDeck(['candy', 'bear', 'star', 'diamond', 'coal']);
  pick(a.id, 'risk');
  mock.timers.tick(9_999);
  assert.equal(view().phase, 'choose');
  mock.timers.tick(1);
  assert.equal(view().phase, 'countdown');
  assert.deepEqual(view().keepers, [b.id]);
  openGift();
  assert.equal(row(b.id).bank, 100);
  assert.equal(b.score, 100);
  assert.equal(row(a.id).status, 'active');
});

test('present all-keep ends a round without opening a present', () => {
  const guests = crowd(3);
  start();
  keepRound(guests);
  assert.deepEqual(view().opened, []);
  assert.ok(view().rows.every((r) => r.status === 'safe' && r.bank === 100));
  assert.ok(guests.every((p) => p.score === 100));
  mock.timers.tick(30_000);
  assert.ok(guests.every((p) => p.score === 100), 'banked points are awarded once');
});

test('present shared gifts pay 50, 100, 150 and double, then auto-bank at 800', () => {
  const guests = crowd(3);
  start();
  setDeck(['candy', 'bear', 'star', 'diamond', 'coal']);
  const expected = [150, 250, 400, 800];
  for (let n = 0; n < 4; n++) {
    chooseAll(guests, 'risk');
    openGift();
    assert.equal(view().amount, expected[n]);
    assert.equal(view().remaining, 4 - n);
    assert.equal(view().opened.length, n + 1);
    finishReveal();
    assert.equal(view().phase, n < 3 ? 'choose' : 'roundEnd');
  }
  assert.deepEqual(view().opened, ['candy', 'bear', 'star', 'diamond']);
  assert.ok(view().rows.every((r) => r.status === 'safe' && r.bank === 800));
  assert.ok(guests.every((p) => p.score === 800));
});

test('present diamond doubles the current pot wherever it appears', () => {
  const guests = crowd(2);
  start();
  setDeck(['diamond', 'star', 'bear', 'candy', 'coal']);
  chooseAll(guests, 'risk');
  openGift();
  assert.equal(view().amount, 200);
  finishReveal();
  chooseAll(guests, 'risk');
  openGift();
  assert.equal(view().amount, 350);
});

test('present coal removes only current risk while earlier scores and banked players stay safe', () => {
  const [a, b, c] = crowd(3);
  a.score = b.score = c.score = 900;
  start();
  setDeck(['candy', 'coal', 'bear', 'star', 'diamond']);
  chooseAll([a, b, c], 'risk');
  openGift();
  finishReveal();
  pick(a.id, 'keep');
  pick(b.id, 'risk');
  pick(c.id, 'risk');
  openGift();
  assert.equal(view().amount, 0);
  assert.equal(row(a.id).bank, 150);
  assert.equal(a.score, 1_050);
  assert.equal(row(b.id).status, 'coal');
  assert.equal(row(c.id).status, 'coal');
  assert.equal(b.score, 900);
  assert.equal(c.score, 900);
  finishReveal();
  assert.equal(view().phase, 'roundEnd');
});

test('present pause freezes the clock while choices remain available', () => {
  const [a, b] = crowd(2);
  start();
  mock.timers.tick(3_000);
  press('pause');
  assert.equal(view().paused, true);
  assert.equal(view().remainingMs, 7_000);
  assert.ok(!view().endsAt);
  mock.timers.tick(60_000);
  assert.equal(view().phase, 'choose');
  pick(a.id, 'risk');
  assert.equal(view(a.id).pick, 'risk');
  pick(b.id, 'risk');
  assert.equal(view().phase, 'choose', 'pause prevents automatic reveal');
  press('resume');
  assert.equal(view().phase, 'countdown');
});

test('present pause preserves countdown and reveal durations', () => {
  const guests = crowd(2);
  start();
  setDeck(['candy', 'bear', 'star', 'diamond', 'coal']);
  chooseAll(guests, 'risk');
  mock.timers.tick(1_000);
  press('pause');
  assert.equal(view().remainingMs, 2_000);
  mock.timers.tick(10_000);
  assert.equal(view().phase, 'countdown');
  assert.deepEqual(view().opened, []);
  press('resume');
  mock.timers.tick(1_999);
  assert.equal(view().phase, 'countdown');
  mock.timers.tick(1);
  assert.equal(view().phase, 'reveal');
  mock.timers.tick(800);
  press('pause');
  assert.equal(view().remainingMs, 3_000);
  mock.timers.tick(10_000);
  assert.equal(view().phase, 'reveal');
  press('resume');
  mock.timers.tick(2_999);
  assert.equal(view().phase, 'reveal');
  mock.timers.tick(1);
  assert.equal(view().phase, 'choose');
});

test('present only the captain can control a game from a phone', () => {
  const [captain, other] = crowd(2);
  start();
  party.act(other.id, { t: 'control', do: 'pause', sceneId: party.sceneId });
  assert.equal(view().paused, false);
  party.act(captain.id, { t: 'control', do: 'pause', sceneId: party.sceneId });
  assert.equal(view().paused, true);
  const stale = party.sceneId - 1;
  party.act(captain.id, { t: 'control', do: 'resume', sceneId: stale });
  assert.equal(view().paused, true);
});

test('present safe spectators can send all five validated reactions with a throttle', () => {
  const [safe, active] = crowd(2);
  start();
  setDeck(['candy', 'bear', 'star', 'diamond', 'coal']);
  pick(safe.id, 'keep');
  pick(active.id, 'risk');
  openGift();
  finishReveal();
  assert.equal(view(safe.id).canReact, true);
  assert.equal(view(active.id).canReact, false);
  const before = view().reactions.length;
  react(active.id, 'laugh');
  react(safe.id, 'junk');
  react(safe.id, 'laugh', party.sceneId - 1);
  assert.equal(view().reactions.length, before);
  for (const kind of ['laugh', 'shock', 'go', 'stop', 'hide']) {
    mock.timers.tick(1_500);
    react(safe.id, kind);
    assert.ok(view().reactions.some((r) => r.id === safe.id && r.kind === kind));
  }
  const count = view().reactions.length;
  react(safe.id, 'laugh');
  assert.equal(view().reactions.length, count, 'immediate reaction spam is ignored');
});

test('present reconnect keeps a locked decision and default-keep protects an offline phone', () => {
  const [a, b, c] = crowd(3);
  start();
  setDeck(['candy', 'bear', 'star', 'diamond', 'coal']);
  pick(a.id, 'risk');
  party.setConnected(a.id, false);
  party.setConnected(a.id, true);
  assert.equal(view(a.id).pick, 'risk');
  party.setConnected(c.id, false);
  pick(b.id, 'risk');
  if (view().phase === 'choose') tickToEnd();
  openGift();
  assert.equal(row(c.id).status, 'safe');
  assert.equal(row(c.id).bank, 100);
  assert.equal(c.score, 100);
});

test('present removing a guest does not block revealing or award their deleted account', () => {
  const [a, b, c] = crowd(3);
  start();
  setDeck(['candy', 'bear', 'star', 'diamond', 'coal']);
  pick(a.id, 'risk');
  party.kick(c.id);
  pick(b.id, 'risk');
  openGift();
  assert.ok(!view().rows.some((r) => r.id === c.id));
  assert.equal(party.players.has(c.id), false);
  finishReveal();
  assert.equal(view().phase, 'choose');
});

test('present late guests wait safely until the next round', () => {
  const guests = crowd(2);
  start();
  const { player: late } = party.join('Late guest');
  party.setConnected(late.id, true);
  assert.equal(view(late.id).playing, false);
  pick(late.id, 'risk');
  assert.equal(view(late.id).pick, null);
  keepRound(guests);
  press('next');
  assert.equal(view().round, 2);
  assert.equal(view(late.id).playing, true);
});

test('present runs exactly three rounds, preserves totals and replays with fresh game records', () => {
  const guests = crowd(3);
  start();
  for (let round = 1; round <= 3; round++) {
    assert.equal(view().round, round);
    keepRound(guests);
    assert.ok(guests.every((p) => p.score === round * 100));
    press('next');
  }
  assert.equal(view().phase, 'results');
  assert.ok(view().ranking.every((r) => r.points === 300 && r.risks === 0));
  const millionaire = view().awards.find((a) => a.title === 'Christmas Millionaire');
  assert.deepEqual(new Set(millionaire.ids), new Set(guests.map((p) => p.id)));
  assert.equal(millionaire.value, 300);
  assert.ok(!view().awards.some((a) => ['Fearless Lion', 'Coal Collector'].includes(a.title) && a.ids.length));
  press('again');
  assert.equal(view().phase, 'choose');
  assert.equal(view().round, 1);
  assert.equal(view().amount, 100);
  assert.ok(view().rows.every((r) => r.points === 0));
  assert.ok(guests.every((p) => p.score === 300));
});

test('present game awards track risk, coal, voluntary savings and highest bank independently', () => {
  const [careful, daring, lucky] = crowd(3);
  start();
  // The cautious player banks each time, the daring player takes coal twice,
  // and the lucky player leaves with 250 in round two.
  setDeck(['coal', 'candy', 'bear', 'star', 'diamond']);
  pick(careful.id, 'keep'); pick(daring.id, 'risk'); pick(lucky.id, 'risk');
  openGift(); finishReveal(); press('next');
  setDeck(['candy', 'bear', 'coal', 'star', 'diamond']);
  pick(careful.id, 'keep'); pick(daring.id, 'risk'); pick(lucky.id, 'risk');
  openGift(); finishReveal();
  chooseAll([daring, lucky], 'risk'); openGift(); finishReveal();
  pick(lucky.id, 'keep'); pick(daring.id, 'risk');
  openGift(); finishReveal(); press('next');
  keepRound([careful, daring, lucky]); press('next');
  assert.equal(view().phase, 'results');
  const awards = Object.fromEntries(view().awards.map((a) => [a.title, a]));
  assert.equal(view().awards.length, 5);
  assert.deepEqual(awards['Christmas Millionaire'].ids, [lucky.id]);
  assert.equal(awards['Christmas Millionaire'].value, 350);
  assert.deepEqual(awards['Fearless Lion'].ids, [daring.id]);
  assert.equal(awards['Fearless Lion'].value, 4);
  assert.deepEqual(awards['Smart Saver'].ids, [lucky.id]);
  assert.equal(awards['Smart Saver'].value, 350);
  assert.deepEqual(awards['Coal Collector'].ids, [daring.id]);
  assert.equal(awards['Coal Collector'].value, 2);
  assert.deepEqual(awards['Lucky Elf'].ids, [lucky.id]);
  assert.equal(awards['Lucky Elf'].value, 250);
});

test('present ending a game cancels timers and keeps banked scores', () => {
  const [safe, risk] = crowd(2);
  start();
  setDeck(['candy', 'bear', 'star', 'diamond', 'coal']);
  pick(safe.id, 'keep'); pick(risk.id, 'risk');
  openGift();
  assert.equal(safe.score, 100);
  press('end');
  mock.timers.tick(60_000);
  assert.equal(party.scene.type, 'lobby');
  assert.equal(safe.score, 100);
  assert.equal(risk.score, 0);
});

test('present shows increasing coal risk as good gifts disappear and never exposes the hidden order', () => {
  const guests = crowd(2);
  start();
  assert.deepEqual(new Set(party.scene.deck), new Set(['candy', 'bear', 'star', 'diamond', 'coal']));
  setDeck(['candy', 'bear', 'star', 'diamond', 'coal']);
  for (const remaining of [5, 4, 3, 2]) {
    assert.equal(view().remaining, remaining);
    assert.equal(view().opened.includes('coal'), false);
    assert.ok(!Object.hasOwn(view(), 'deck'));
    assert.ok(!Object.hasOwn(view(), 'gift') || view().gift === undefined);
    chooseAll(guests, 'risk');
    openGift();
    finishReveal();
  }
  assert.equal(view().phase, 'roundEnd');
  assert.ok(view().rows.every((r) => r.bank === 800));
});

test('present automatic banking at four good gifts does not count as voluntary Smart Saver points', () => {
  const guests = crowd(2);
  start();
  for (let round = 1; round <= 3; round++) {
    setDeck(['candy', 'bear', 'star', 'diamond', 'coal']);
    for (let step = 0; step < 4; step++) {
      chooseAll(guests, 'risk'); openGift(); finishReveal();
    }
    press('next');
  }
  assert.equal(view().phase, 'results');
  assert.ok(view().ranking.every((r) => r.points === 2_400 && r.risks === 12 && r.saved === 0 && r.best === 800));
  const saver = view().awards.find((a) => a.title === 'Smart Saver');
  assert.equal(saver.value, 0);
  assert.deepEqual(saver.ids, []);
  press('end'); press('finale');
  assert.ok(view().awards.some((a) => a.title === 'Christmas Risk Taker'));
});

test('present reaction history stays bounded and expires', () => {
  const [safe, active] = crowd(2);
  start();
  pick(safe.id, 'keep'); pick(active.id, 'risk');
  setDeck(['candy', 'bear', 'star', 'diamond', 'coal']);
  openGift(); finishReveal(); press('pause');
  for (let n = 0; n < 30; n++) {
    mock.timers.tick(1_200); react(safe.id, 'laugh');
    assert.ok(view().reactions.length <= 24);
  }
  mock.timers.tick(4_500);
  assert.deepEqual(view().reactions, []);
});

test('present every disconnected undecided player automatically keeps and no timer remains stuck', () => {
  const guests = crowd(2);
  start();
  guests.forEach((p) => party.setConnected(p.id, false));
  if (view().phase === 'choose') mock.timers.tick(10_000);
  assert.equal(view().phase, 'roundEnd');
  assert.ok(guests.every((p) => p.score === 100));
  press('next');
  assert.equal(view().phase, 'results');
});

test('present supports 24 players, shares tied awards and invents no earnings after three coal rounds', () => {
  const guests = crowd(24);
  start();
  for (let round = 1; round <= 3; round++) {
    assert.equal(view().rows.length, 24);
    setDeck(['coal', 'candy', 'bear', 'star', 'diamond']);
    chooseAll(guests, 'risk'); openGift(); finishReveal(); press('next');
  }
  assert.equal(view().phase, 'results');
  assert.equal(view().ranking.length, 24);
  assert.ok(view().ranking.every((r) => r.points === 0 && r.risks === 3 && r.coal === 3));
  for (const award of view().awards) {
    if (['Fearless Lion', 'Coal Collector'].includes(award.title)) {
      assert.equal(award.value, 3);
      assert.deepEqual(new Set(award.ids), new Set(guests.map((p) => p.id)));
    } else {
      assert.equal(award.value, 0);
      assert.deepEqual(award.ids, []);
    }
  }
});

test('present a stale decision from before pause cannot replace a current choice', () => {
  const [a] = crowd(2);
  start();
  const beforePause = party.sceneId;
  press('pause');
  pick(a.id, 'risk', beforePause);
  assert.equal(view(a.id).pick, null);
  pick(a.id, 'keep');
  press('resume');
  assert.equal(view(a.id).pick, 'keep');
  pick(a.id, 'risk');
  assert.equal(view(a.id).pick, 'keep');
});
