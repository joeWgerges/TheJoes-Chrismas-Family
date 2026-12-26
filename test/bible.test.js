import { test, beforeEach, afterEach, mock } from 'node:test';
import assert from 'node:assert/strict';
import { Party } from '../game.js';
import { TRIVIA_BANKS } from '../bible-games.js';
import { BIBLE_CLUES } from '../bible-clues.js';

let party;
beforeEach(() => {
  mock.timers.enable({ apis: ['Date', 'setTimeout', 'setInterval'], now: 100000 });
  party = new Party();
});
afterEach(() => { party.dispose(); mock.timers.reset(); });

const press = (action, properties = {}) => party.control({ sceneId: party.sceneId, do: action, ...properties });
const view = (id = 'host') => party.view(id).scene;
const join = (n) => Array.from({ length: n }, () => {
  const { player } = party.join('Guest ' + (party.players.size + 1));
  party.setConnected(player.id, true);
  return player.id;
});
const start = (game, mode) => {
  press('start', { game });
  if (mode) press('mode', { mode });
  press('begin');
};
const guess = (id, right = true, sceneId = party.sceneId) => party.act(id, {
  t: 'cluePick', sceneId, option: party.scene.options.findIndex((o) => (o === party.scene.card.answer) === right),
});
const validRef = /^(?:[1-3] )?[A-Z][a-z]+ \d+:\d+(?:-\d+)?$/;

test('four Scripture decks contain 350 distinct questions, compact choices and references', () => {
  assert.deepEqual(Object.fromEntries(Object.entries(TRIVIA_BANKS).map(([key, cards]) => [key, cards.length])),
    { christmas: 150, family: 100, fun: 40, kids: 60 });
  const unique = new Set();
  for (const [mode, cards] of Object.entries(TRIVIA_BANKS)) for (const { q, a, ref, note } of cards) {
    assert.ok(q.trim() && !unique.has(q), q);
    unique.add(q);
    assert.match(ref, validRef);
    assert.equal(a.length, mode === 'kids' ? 3 : 4);
    assert.equal(new Set(a.map((x) => x.trim().toLowerCase())).size, a.length);
    assert.ok(a.every((x) => x.trim()));
    if (['fun', 'kids'].includes(mode)) assert.ok(note?.trim(), q);
  }
});

test('every mystery has a distinct answer, four options, and three cited clues', () => {
  assert.equal(BIBLE_CLUES.length, 64);
  assert.equal(new Set(BIBLE_CLUES.map((c) => c.answer)).size, 64);
  for (const kind of ['person', 'place']) assert.equal(BIBLE_CLUES.filter((c) => c.kind === kind).length, 32);
  for (const { answer, options, refs, hints } of BIBLE_CLUES) {
    assert.equal(options.length, 4);
    assert.equal(new Set(options).size, 4);
    assert.ok(options.includes(answer));
    assert.equal(refs.length, 3);
    assert.equal(hints.length, 3);
    assert.equal(new Set(hints).size, 3);
    assert.ok(hints.every((h) => h.trim() && !h.toLowerCase().includes(answer.toLowerCase() + ' ')), answer);
    for (const ref of refs) assert.match(ref, validRef, answer);
  }
});

test('only the admin can set modes and a stale Start cannot overwrite the new selection', () => {
  const [a, b] = join(2);
  press('start', { game: 'trivia' });
  const sceneId = party.sceneId;
  const mode = { t: 'control', do: 'mode', mode: 'kids', sceneId };
  party.act(b, mode);
  assert.equal(view().mode, 'christmas');
  press('mode', { mode: 'people' });
  assert.equal(view().mode, 'christmas');
  party.act(a, mode);
  assert.equal(view().mode, 'kids');
  press('begin', { sceneId });
  assert.equal(view().type, 'intro');
  press('begin');
  press('mode', { mode: 'fun' });
  assert.equal(view().mode, 'kids');
  assert.equal(view(b).mine.options.length, 3);
});

for (const [mode, cards] of Object.entries(TRIVIA_BANKS)) {
  test('Bible Trivia ' + mode + ' plays ten at a time with no repeats until its own deck is used', () => {
    const [a,b] = join(2);
    start('trivia', mode);
    const seen = new Set();
    for (let i = 0; i < cards.length / 10; i++) {
      assert.equal(view().mode, mode);
      assert.equal(view().total, 10);
      for (const item of party.scene.items) {
        assert.ok(cards.includes(item));
        assert.ok(!seen.has(item.q));
        seen.add(item.q);
      }
      assert.ok(!('mine' in view()));
      const mine = view(a).mine;
      const correct = cards.find((c) => c.q === mine.question).a[0];
      assert.ok(!('answer' in mine) && !('ref' in mine));
      const pick = { t: 'choose', at: 0, option: mine.options.indexOf(correct), sceneId: party.sceneId };
      party.act(a, pick);
      assert.equal(view(a).mine.answer, pick.option);
      assert.match(view(a).mine.ref, validRef);
      assert.equal(view(b).mine.pick, null);
      party.act(a, { t: 'onward', at: 0 });
      party.act(a, pick);
      assert.equal(view(a).mine.pick, null);
      press('next');
      assert.equal(view().ranking[0].points, 100);
      press('again');
      party.act(a, pick);
      assert.equal(view(a).mine.pick, null);
    }
    assert.equal(seen.size, cards.length);
  });
}

test('mystery hint decks have six unique answers per game, mixed mode uses three of each', () => {
  join(3);
  for (const mode of ['mixed','people','places']) {
    start('clues',mode);
    for (let i=0; i<7; i++) {
      assert.equal(view().mode, mode);
      assert.equal(view().rounds,6);
      const seen = new Set(), kinds = [];
      for (let round = 1; round <= 6; round++) {
        assert.equal(view().round, round);
        kinds.push(view().kind);
        assert.equal(view().hints.length, 1);
        press('next'); press('next'); press('next');
        assert.equal(view().phase,'reveal');
        seen.add(view().answer);
        press('next');
      }
      assert.equal(seen.size,6);
      assert.equal(kinds.filter((v) => v === 'person').length, mode === 'mixed' ? 3 : mode === 'people' ? 6 : 0);
      assert.equal(view().phase, 'results');
      press('again');
    }
    press('end');
  }
});

test('a guess stays private and immutable across hints and reconnects until scores are revealed', () => {
  const [a,b,c] = join(3);
  start('clues');
  const old = party.sceneId;
  guess(a, false);
  const wrong = view(a).pick;
  guess(a);
  assert.equal(view(a).pick, wrong);
  party.setConnected(a, false);
  party.setConnected(a, true);
  assert.equal(view(a).pick, wrong);
  guess(b);
  for (const id of ['host', c]) {
    assert.equal(view(id).pick, null);
    assert.equal(view(id).answered, 2);
    for (const field of ['refs','cards','answer','ranking','picks','records']) assert.ok(!(field in view(id)));
    assert.ok(party.view(id).players.every((p) => p.score === 0));
  }
  mock.timers.tick(8_000);
  guess(c,true,old);
  assert.equal(view(c).pick,null);
  guess(c);
  assert.equal(view().phase,'reveal');
  assert.equal(view().hints.length,3);
  assert.equal(view().refs.length,3);
  assert.equal(view().ranking[0].id,b);
  assert.equal(view().ranking[0].points,350);
  assert.equal(view().ranking[1].points,225);
  assert.equal(party.players.get(a).score,0);
});

test('first correct pick gets the most, even after an earlier wrong answer; later places and bonuses scale', () => {
  const [a,b,c,d,e,f] = join(6);
  party.players.get(c).score = 35;
  start('clues', 'people');
  guess(a, false); guess(c); guess(b);
  press('next');
  guess(d);
  press('next');
  guess(f); guess(e);
  assert.deepEqual(view().ranking.map((r) => r.points), [350,250,175,100,100,0]);
  assert.equal(party.players.get(c).score,385);
  assert.equal(party.players.get(c).stats.clueFirsts,1);
  press('next');
  for(let n = 2; n <= 6; n++) {
    for (const id of [b,c,d,e,f,a]) guess(id);
    press('next');
  }
  const results = view();
  assert.equal(results.phase,'results');
  assert.equal(results.ranking[0].id,b);
  assert.equal(results.ranking[0].firsts,5);
  assert.equal(results.ranking[0].right,6);
  assert.equal(results.ranking[0].points,2000);
  assert.equal(party.players.get(c).score,1635);
  press('again');
  assert.equal(view().mode,'people');
  assert.equal(view().round,1);
  press('end'); press('finale');
  assert.equal(view().awards.find((a)=>a.title==='First to guess').id,b);
});

test('only the admin can control a hint clock, pause freezes it and blocks guesses, timeout gives no points', () => {
  const [a,b] = join(2);
  start('clues','places');
  party.act(b, { t: 'control', sceneId: party.sceneId, do: 'next' });
  assert.equal(view().hints.length,1);
  mock.timers.tick(3000);
  press('pause');
  assert.equal(view().remainingMs,5000);
  guess(a);
  assert.equal(view(a).pick,null);
  mock.timers.tick(30000);
  press('resume');
  mock.timers.tick(4999);
  assert.equal(view().hints.length,1);
  mock.timers.tick(1);
  assert.equal(view().hints.length,2);
  mock.timers.tick(8000);
  assert.equal(view().hints.length,3);
  mock.timers.tick(8000);
  assert.equal(view().phase,'reveal');
  assert.ok(view().ranking.every((r) => r.points===0));
  assert.equal(party.players.get(b).score,0);
});

test('late players join the next mystery, kicked players do not hold up scoring, exit cancels the timer', () => {
  const [a,b,c] = join(3);
  start('clues');
  const [late] = join(1);
  assert.equal(view(late).playing,false);
  guess(late);
  for (const option of [-1,4,1.5,'2',null]) party.act(b,{ t:'cluePick',option,sceneId:party.sceneId });
  assert.equal(view().answered,0);
  guess(a);
  party.kick(a);
  guess(c);
  party.setConnected(b, false);
  assert.equal(view().ranking[0].id,c);
  assert.equal(view().ranking[0].points,350);
  press('next');
  assert.ok(view(late).playing);
  press('end');
  mock.timers.tick(90000);
  assert.equal(view().type,'lobby');
});
