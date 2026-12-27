import { test, beforeEach, afterEach, mock } from 'node:test';
import assert from 'node:assert/strict';
import { Party } from '../game.js';
import { WHO_KNOWS_THE_JOES } from '../who-knows-the-joes.js';

let party;
beforeEach(() => {
  mock.timers.enable({ apis: ['setTimeout', 'setInterval', 'Date'], now: 1_000_000 });
  party = new Party();
});
afterEach(() => {
  party.dispose();
  mock.timers.reset();
});

function crowd(n) {
  return Array.from({ length: n }, (_, i) => {
    const { player } = party.join(`Guest ${i + 1}`);
    party.setConnected(player.id, true);
    return player;
  });
}
const press = (action, extra = {}) => party.control({ do: action, sceneId: party.sceneId, ...extra });
const view = (id = 'host') => party.view(id).scene;
const start = () => { press('start', { game: 'joes' }); press('begin'); };
const pick = (id, option, sceneId = party.sceneId) => party.act(id, { t: 'joesPick', sceneId, option });
function answerAll(guests, option = 0) {
  for (const player of guests) if (view(player.id).playing) pick(player.id, option);
}
function reveal() {
  if (view().phase === 'play') mock.timers.tick(20_000);
  if (view().phase === 'countdown') mock.timers.tick(3_000);
  assert.equal(view().phase, 'reveal');
}
function playToEnd(guests, option = 0) {
  const rounds = [];
  while (view().phase !== 'results') {
    assert.equal(view().phase, 'play');
    rounds.push(view());
    answerAll(guests, option);
    reveal();
    press('next');
    assert.ok(rounds.length <= guests.length * 2, 'game finishes after two turns per player');
  }
  return rounds;
}

test('joes content has 180 unique questions, four choices each, and excludes the removed question', () => {
  assert.equal(WHO_KNOWS_THE_JOES.length, 180);
  assert.equal(new Set(WHO_KNOWS_THE_JOES.map((q) => q.id)).size, 180);
  assert.equal(new Set(WHO_KNOWS_THE_JOES.map((q) => q.q)).size, 180);
  for (const { q, choices } of WHO_KNOWS_THE_JOES) {
    assert.equal(q.split('{name}').length, 2);
    assert.equal(choices.length, 4);
    assert.equal(new Set(choices).size, 4);
    assert.ok(choices.every((choice) => typeof choice === 'string' && choice.trim()));
    assert.doesNotMatch(q, /which Egyptian word.*say/i);
  }
});

test('joes requires two players and starts with a private 20-second round', () => {
  crowd(1);
  press('start', { game: 'joes' });
  assert.equal(party.scene.type, 'lobby');
  const { player } = party.join('Second player');
  party.setConnected(player.id, true);
  start();
  assert.equal(view().type, 'joes');
  assert.equal(view().phase, 'play');
  assert.equal(view().rounds, 4);
  assert.equal(view().endsAt - Date.now(), 20_000);
  assert.equal(view().choices.length, 4);
  assert.ok(view().question.includes(party.players.get(view().featured).name));
  assert.ok(!view().question.includes('{name}'));
});

test('joes hides everyone else’s picks until the reveal, including from the TV and captain', () => {
  const guests = crowd(3);
  start();
  const featured = view().featured;
  const other = guests.find((p) => p.id !== featured);
  pick(featured, 2);
  for (const id of ['host', ...guests.map((p) => p.id)]) {
    const scene = view(id);
    assert.ok(!Object.hasOwn(scene, 'picks'));
    assert.ok(!Object.hasOwn(scene, 'answer'));
    assert.ok(!Object.hasOwn(scene, 'gains'));
    if (id !== featured) assert.equal(scene.pick, null);
  }
  assert.equal(view(featured).pick, 2);
  pick(other.id, 1);
  reveal();
  assert.equal(view().answer, 2);
  assert.equal(view().picks[other.id], 1);
});

test('joes ignores stale, invalid and duplicate picks', () => {
  const guests = crowd(3);
  start();
  const id = guests[0].id;
  for (const invalid of [-1, 4, 1.5, '0', null, NaN]) pick(id, invalid);
  pick(id, 1, party.sceneId - 1);
  assert.equal(view(id).pick, null);
  pick(id, 2);
  pick(id, 0);
  assert.equal(view(id).pick, 2);
  assert.equal(view().answered, 1);
});

test('joes awards 100 per correct guess, zero to wrong guesses, and no all-correct bonus', () => {
  const guests = crowd(3);
  start();
  const featured = view().featured;
  const [correct, wrong] = guests.filter((p) => p.id !== featured);
  pick(featured, 1);
  pick(correct.id, 1);
  pick(wrong.id, 0);
  assert.equal(view().phase, 'countdown');
  assert.ok(!Object.hasOwn(view(), 'answer'));
  assert.equal(guests.reduce((sum, p) => sum + p.score, 0), 0);
  mock.timers.tick(2_999);
  assert.equal(view().phase, 'countdown');
  mock.timers.tick(1);
  assert.equal(view().phase, 'reveal');
  assert.equal(correct.score, 100);
  assert.equal(wrong.score, 0);
  assert.equal(party.players.get(featured).score, 0);
  assert.equal(view().gains[correct.id], 100);
  pick(wrong.id, 1);
  mock.timers.tick(30_000);
  assert.equal(correct.score, 100, 'reveal only scores once');
});

test('joes gives the featured player 50 when every other participant guesses correctly', () => {
  const guests = crowd(4);
  start();
  const featured = view().featured;
  answerAll(guests, 3);
  reveal();
  assert.equal(view().answer, 3);
  for (const player of guests) assert.equal(player.score, player.id === featured ? 50 : 100);
  assert.equal(view().gains[featured], 50);
});

test('joes scores no guesses when the featured player never answers', () => {
  const guests = crowd(3);
  start();
  const featured = view().featured;
  for (const p of guests.filter((p) => p.id !== featured)) pick(p.id, 0);
  mock.timers.tick(19_999);
  assert.equal(view().phase, 'play');
  mock.timers.tick(1);
  assert.equal(view().phase, 'countdown');
  reveal();
  assert.equal(view().answer, null);
  assert.ok(guests.every((p) => p.score === 0));
});

test('joes missing guesses get no points and prevent the all-correct bonus', () => {
  const guests = crowd(3);
  start();
  const featured = view().featured;
  const [correct, absent] = guests.filter((p) => p.id !== featured);
  pick(featured, 0);
  pick(correct.id, 0);
  reveal();
  assert.equal(correct.score, 100);
  assert.equal(absent.score, 0);
  assert.equal(party.players.get(featured).score, 0);
});

test('joes pause preserves time and resume continues the question timer', () => {
  crowd(3);
  start();
  mock.timers.tick(5_000);
  press('pause');
  assert.equal(view().paused, true);
  assert.equal(view().remainingMs, 15_000);
  mock.timers.tick(60_000);
  assert.equal(view().phase, 'play');
  press('resume');
  assert.equal(view().paused, false);
  mock.timers.tick(14_999);
  assert.equal(view().phase, 'play');
  mock.timers.tick(1);
  assert.equal(view().phase, 'countdown');
});

test('joes pause also preserves the dramatic countdown', () => {
  const guests = crowd(3);
  start();
  answerAll(guests);
  mock.timers.tick(1_000);
  press('pause');
  assert.equal(view().paused, true);
  assert.equal(view().remainingMs, 2_000);
  mock.timers.tick(10_000);
  assert.equal(view().phase, 'countdown');
  assert.ok(guests.every((p) => p.score === 0));
  press('resume');
  mock.timers.tick(1_999);
  assert.equal(view().phase, 'countdown');
  mock.timers.tick(1);
  assert.equal(view().phase, 'reveal');
});

test('joes admin skip reveals without points and normal players cannot control rounds', () => {
  const guests = crowd(3);
  start();
  const nonCaptain = guests.find((p) => p.id !== party.captainId);
  party.act(nonCaptain.id, { t: 'control', do: 'pause', sceneId: party.sceneId });
  assert.equal(view().paused, false);
  party.act(nonCaptain.id, { t: 'control', do: 'skip', sceneId: party.sceneId });
  assert.equal(view().phase, 'play');
  pick(view().featured, 0);
  press('skip');
  assert.equal(view().phase, 'reveal');
  assert.equal(view().skipped, true);
  assert.equal(view().answer, null);
  assert.deepEqual(view().picks, {});
  assert.equal(view(guests[0].id).pick, null);
  assert.ok(guests.every((p) => p.score === 0));
  press('next');
  assert.equal(view().round, 2);
});

test('joes runs two turns each with unique prompts and gives tied winners the final award', () => {
  const guests = crowd(3);
  start();
  const rounds = playToEnd(guests, 0);
  assert.equal(rounds.length, 6);
  for (const player of guests) assert.equal(rounds.filter((r) => r.featured === player.id).length, 2);
  assert.equal(new Set(rounds.map((r) => r.question.replace(party.players.get(r.featured).name, '{name}'))).size, 6);
  assert.deepEqual(new Set(view().winners), new Set(guests.map((p) => p.id)));
  for (const row of view().ranking) {
    assert.equal(row.right, 4);
    assert.equal(row.points, 500);
    assert.equal(party.players.get(row.id).score, 500);
  }
});

test('joes picks the winner by correct predictions and counts only this game’s points', () => {
  const guests = crowd(3);
  for (const p of guests) p.score = 900;
  const winner = guests[0];
  start();
  while (view().phase !== 'results') {
    const featured = view().featured;
    pick(featured, 0);
    for (const p of guests.filter((p) => p.id !== featured)) pick(p.id, p.id === winner.id ? 0 : 1);
    reveal();
    press('next');
  }
  assert.deepEqual(view().winners, [winner.id]);
  const row = view().ranking.find((r) => r.id === winner.id);
  assert.equal(row.right, 4);
  assert.equal(row.points, 400);
  assert.equal(winner.score, 1_300);
});

test('joes has no winner when nobody makes a correct prediction', () => {
  const guests = crowd(2);
  start();
  while (view().phase !== 'results') {
    const featured = view().featured;
    pick(featured, 0);
    for (const p of guests.filter((p) => p.id !== featured)) pick(p.id, 1);
    reveal();
    press('next');
  }
  assert.deepEqual(view().winners, []);
  assert.ok(view().ranking.every((r) => r.points === 0));
});

test('joes late arrivals sit out until the next game', () => {
  const guests = crowd(2);
  start();
  const { player: late } = party.join('Late guest');
  party.setConnected(late.id, true);
  assert.equal(view(late.id).playing, false);
  pick(late.id, 0);
  assert.equal(view(late.id).pick, null);
  const rounds = playToEnd(guests);
  assert.equal(rounds.length, 4);
  assert.ok(!view().ranking.some((r) => r.id === late.id));
  press('again');
  assert.equal(view().rounds, 6);
  assert.equal(view(late.id).playing, true);
});

test('joes reconnecting players retain their private pick', () => {
  const guests = crowd(3);
  start();
  const featured = view().featured;
  pick(featured, 2);
  party.setConnected(featured, false);
  party.setConnected(featured, true);
  assert.equal(view(featured).pick, 2);
  for (const p of guests.filter((p) => p.id !== featured)) pick(p.id, 2);
  reveal();
  assert.equal(view().answer, 2);
  assert.equal(party.players.get(featured).score, 50);
});

test('joes kicked players do not block the round or gain points', () => {
  const guests = crowd(3);
  start();
  const featured = view().featured;
  const kicked = guests.find((p) => p.id !== featured);
  party.kick(kicked.id);
  for (const p of guests.filter((p) => p.id !== kicked.id)) pick(p.id, 1);
  reveal();
  assert.equal(party.players.has(kicked.id), false);
  assert.ok(!Object.hasOwn(view().gains, kicked.id));
});

test('joes replay uses fresh questions and exiting cancels pending timers', () => {
  const guests = crowd(2);
  start();
  const first = playToEnd(guests).map((r) => r.question.replace(party.players.get(r.featured).name, '{name}'));
  press('again');
  const next = view();
  assert.ok(!first.includes(next.question.replace(party.players.get(next.featured).name, '{name}')));
  answerAll(guests);
  press('end');
  const scores = guests.map((p) => p.score);
  mock.timers.tick(60_000);
  assert.equal(party.scene.type, 'lobby');
  assert.deepEqual(guests.map((p) => p.score), scores);
});

test('joes keeps answers locked during a paused round until the admin resumes', () => {
  const guests = crowd(2);
  start();
  press('pause');
  answerAll(guests, 2);
  assert.equal(view().phase, 'play');
  assert.equal(view().answered, 2);
  assert.equal(view().paused, true);
  mock.timers.tick(40_000);
  assert.ok(!Object.hasOwn(view(), 'answer'));
  press('resume');
  assert.equal(view().phase, 'countdown');
  reveal();
  assert.equal(view().answer, 2);
});

test('joes skips offline featured turns and finishes if fewer than two starters remain', () => {
  const guests = crowd(3);
  start();
  const offline = guests.find((p) => p.id !== view().featured);
  party.setConnected(offline.id, false);
  const featuredIds = [];
  while (view().phase !== 'results') {
    featuredIds.push(view().featured);
    for (const p of guests.filter((p) => p.connected)) pick(p.id, 0);
    reveal();
    press('next');
  }
  assert.ok(!featuredIds.includes(offline.id));
  assert.equal(featuredIds.length, 4);
  party.setConnected(offline.id, true);
  press('again');
  for (const p of guests.slice(1)) party.setConnected(p.id, false);
  press('skip');
  press('next');
  assert.equal(view().phase, 'results');
});

test('joes honors a locked featured answer if the player disconnects before reveal', () => {
  const guests = crowd(3);
  start();
  const featured = view().featured;
  answerAll(guests);
  party.setConnected(featured, false);
  reveal();
  assert.equal(view().answer, 0);
  assert.equal(party.players.get(featured).score, 50);
  assert.ok(guests.filter((p) => p.id !== featured).every((p) => p.score === 100));
});

test('joes deals all 180 cards before repeating and keeps the party finale award', () => {
  const guests = crowd(5);
  start();
  const seen = new Set();
  for (let game = 0; game < 18; game++) {
    while (view().phase !== 'results') {
      const question = view().question.replace(party.players.get(view().featured).name, '{name}');
      assert.ok(!seen.has(question), 'question repeats only after the full bank is used');
      seen.add(question);
      answerAll(guests);
      reveal();
      press('next');
    }
    if (game < 17) press('again');
  }
  assert.equal(seen.size, 180);
  press('end');
  press('finale');
  assert.equal(view().type, 'finale');
  assert.ok(view().awards.some((award) => award.title === 'Knows the Joes Best'));
});

test('joes lets an unanswered featured player reconnect before the timer expires', () => {
  const guests = crowd(3);
  start();
  const featured = view().featured;
  party.setConnected(featured, false);
  for (const p of guests.filter((p) => p.id !== featured)) pick(p.id, 1);
  assert.equal(view().phase, 'play');
  mock.timers.tick(5_000);
  party.setConnected(featured, true);
  pick(featured, 1);
  assert.equal(view().phase, 'countdown');
  reveal();
  assert.equal(view().answer, 1);
  assert.equal(party.players.get(featured).score, 50);
});

test('joes keeps a 24-player game free of repeated prompts when replay crosses the deck boundary', () => {
  const guests = crowd(24);
  start();
  for (let game = 0; game < 2; game++) {
    const seen = new Set();
    let turns = 0;
    while (view().phase !== 'results') {
      const question = view().question.replace(party.players.get(view().featured).name, '{name}');
      assert.ok(!seen.has(question));
      seen.add(question);
      answerAll(guests);
      reveal();
      press('next');
      turns++;
    }
    assert.equal(turns, 48);
    if (game === 0) press('again');
  }
});
