import { test, beforeEach, afterEach, mock } from 'node:test';
import assert from 'node:assert/strict';
import { Party } from '../game.js';
import { WHISPERS_PROMPTS, suggestions } from '../whispers-prompts.js';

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
const start = (mode = 'classic') => {
  press('start', { game: 'whispers' });
  if (mode !== 'classic') press('mode', { mode });
  press('begin');
};
const act = (id, msg) => party.act(id, { ...msg, sceneId: party.sceneId });
const expire = () => mock.timers.tick(Math.max(0, view().endsAt - Date.now()));

test('whispers needs at least three players', () => {
  crowd(2);
  press('start', { game: 'whispers' });
  assert.equal(party.scene.type, 'lobby');
  const { player } = party.join('Third guest');
  party.setConnected(player.id, true);
  start();
  assert.equal(view().type, 'whispers');
});

test('whispers intro mode is controlled only by the admin and validates unknown modes', () => {
  const [captain, other] = crowd(3);
  press('start', { game: 'whispers' });
  party.act(other.id, { t: 'control', do: 'mode', mode: 'little', sceneId: party.sceneId });
  assert.notEqual(view().mode, 'little');
  party.act(captain.id, { t: 'control', do: 'mode', mode: 'little', sceneId: party.sceneId });
  assert.equal(view().mode, 'little');
  press('mode', { mode: 'unknown' });
  assert.equal(view().mode, 'little');
  press('begin');
  assert.equal(view().mode, 'little');
});

test('whispers ignores controls from an old scene', () => {
  crowd(3);
  start();
  const stale = party.sceneId - 1;
  party.control({ do: 'end', sceneId: stale });
  assert.equal(view().type, 'whispers');
  party.control({ do: 'pause', sceneId: stale });
  assert.ok(!view().paused);
});

test('whispers admin pause preserves the exact remaining time', () => {
  crowd(3);
  start();
  mock.timers.tick(7_000);
  const remaining = view().endsAt - Date.now();
  press('pause');
  assert.equal(view().paused, true);
  assert.equal(view().remainingMs, remaining);
  const phase = view().phase;
  mock.timers.tick(90_000);
  assert.equal(view().phase, phase);
  press('resume');
  assert.equal(view().paused, false);
  assert.equal(view().endsAt - Date.now(), remaining);
});

test('whispers player controls cannot pause or end the game without admin permission', () => {
  const guests = crowd(3);
  start();
  const other = guests.find((p) => p.id !== party.captainId);
  for (const action of ['pause', 'end', 'next']) {
    party.act(other.id, { t: 'control', do: action, sceneId: party.sceneId });
    assert.equal(view().type, 'whispers');
    assert.ok(!view().paused);
  }
});

const ink = (id, n = 1) => act(id, { t: 'whisperInk', stroke: { k: n, c: 0, w: 1, p: [30, 40, 500, 600] } });
const text = (id, value, submit = true) => act(id, { t: submit ? 'whisperSubmit' : 'whisperText', text: value });
function completeStep(guests) {
  const phase = view().phase;
  const sceneId = party.sceneId;
  for (const p of guests) {
    const mine = view(p.id).mine;
    if (!mine || mine.done) continue;
    if (phase === 'draw') {
      ink(p.id);
      party.act(p.id, { t: 'whisperDone', sceneId });
    } else party.act(p.id, { t: 'whisperSubmit', sceneId, text: `${p.name} ${phase} ${view().step}` });
  }
}
function finishStories(guests) {
  let turns = 0;
  while (['author', 'draw', 'guess'].includes(view().phase)) {
    completeStep(guests);
    assert.ok(++turns < 6);
  }
  assert.equal(view().phase, 'reveal');
}
function revealAll() {
  let advances = 0;
  while (view().phase === 'reveal' && !(view().storyComplete && view().storyIndex === view().storyCount - 1)) {
    press('next');
    assert.ok(++advances < 150);
  }
}

for (const [mode, drawMs, guessMs] of [['classic', 45_000, 25_000], ['little', 60_000, 40_000], ['chaos', 45_000, 25_000]]) {
  test(`whispers ${mode} uses the configured author, drawing and guess timers`, () => {
    const guests = crowd(3);
    start(mode);
    assert.equal(view().mode, mode);
    assert.equal(view().phase, 'author');
    assert.equal(view().endsAt - Date.now(), 25_000);
    completeStep(guests);
    assert.equal(view().phase, 'draw');
    assert.equal(view().endsAt - Date.now(), drawMs);
    completeStep(guests);
    assert.equal(view().phase, 'guess');
    assert.equal(view().endsAt - Date.now(), guessMs);
  });
}

for (const [n, count] of [[3, 3], [4, 3], [5, 5], [24, 5]]) {
  test(`whispers ${n} players each create a ${count}-step story without author repetition`, () => {
    const guests = crowd(n);
    start();
    assert.equal(view().steps, count);
    finishStories(guests);
    revealAll();
    const memories = view().memories;
    assert.equal(memories.length, n);
    assert.equal(new Set(memories.map((s) => s.owner)).size, n);
    for (const story of memories) {
      assert.equal(story.steps.length, count);
      assert.equal(new Set(story.steps.map((s) => s.player)).size, count);
      assert.deepEqual(story.steps.map((s) => s.type), count === 3 ? ['text', 'draw', 'text'] : ['text', 'draw', 'text', 'draw', 'text']);
    }
  });
}

test('whispers sends three unique suggested sentences privately to each author', () => {
  const guests = crowd(5);
  start();
  const host = JSON.stringify(view());
  for (const p of guests) {
    const mine = view(p.id).mine;
    assert.equal(mine.suggestions.length, 3);
    assert.equal(new Set(mine.suggestions).size, 3);
    assert.ok(mine.suggestions.every((s) => typeof s === 'string' && s.trim()));
    assert.ok(!Object.hasOwn(view(), 'mine') || view().mine == null);
    assert.ok(!host.includes(mine.suggestions[0]));
  }
});

test('whispers hides private drafts and assignments from the host and other phones', () => {
  const guests = crowd(5);
  start();
  text(guests[0].id, 'Private giraffe on the tree', false);
  assert.equal(view(guests[0].id).mine.draft, 'Private giraffe on the tree');
  assert.ok(!JSON.stringify(view()).includes('Private giraffe'));
  assert.ok(!JSON.stringify(view(guests[1].id)).includes('Private giraffe'));
  completeStep(guests);
  const holder = guests.find((p) => view(p.id).mine.prompt.includes('Guest 1'));
  assert.ok(holder);
  ink(holder.id);
  assert.ok(view(holder.id).mine.strokes.length);
  assert.ok(!Object.hasOwn(view(), 'story'));
  assert.ok(!Object.hasOwn(view(), 'memories'));
});

test('whispers draft survives reconnect and duplicate submissions never award twice', () => {
  const guests = crowd(3);
  start();
  text(guests[0].id, 'A penguin balancing a cake', false);
  party.setConnected(guests[0].id, false);
  party.setConnected(guests[0].id, true);
  assert.equal(view(guests[0].id).mine.draft, 'A penguin balancing a cake');
  completeStep(guests);
  ink(guests[0].id);
  assert.equal(view(guests[0].id).mine.strokes.length, 1);
  act(guests[0].id, { t: 'whisperDone' });
  const score = guests[0].score;
  act(guests[0].id, { t: 'whisperDone' });
  assert.equal(guests[0].score, score);
  assert.equal(score, 50);
});

test('whispers requires actual drawing ink before accepting a finished drawing', () => {
  const guests = crowd(3);
  start();
  completeStep(guests);
  act(guests[0].id, { t: 'whisperDone' });
  assert.equal(guests[0].score, 0);
  assert.equal(view(guests[0].id).mine.done, false);
  ink(guests[0].id);
  act(guests[0].id, { t: 'whisperDone' });
  assert.equal(guests[0].score, 50);
});

test('whispers supports undo and clearing without changing other drawings', () => {
  const guests = crowd(3);
  start(); completeStep(guests);
  ink(guests[0].id, 1); ink(guests[0].id, 2); ink(guests[1].id, 1);
  assert.equal(view(guests[0].id).mine.strokes.length, 2);
  act(guests[0].id, { t: 'whisperUndo' });
  assert.equal(view(guests[0].id).mine.strokes.length, 1);
  act(guests[0].id, { t: 'whisperClear' });
  assert.equal(view(guests[0].id).mine.strokes.length, 0);
  assert.equal(view(guests[1].id).mine.strokes.length, 1);
});

test('whispers automatic draft preservation earns no completion points', () => {
  const guests = crowd(3);
  start();
  expire();
  assert.equal(view().phase, 'draw');
  ink(guests[0].id);
  expire();
  assert.equal(view().phase, 'guess');
  text(guests[0].id, 'A dancing camel', false);
  expire();
  assert.equal(view().phase, 'reveal');
  assert.ok(guests.every((p) => p.score === 0));
  revealAll();
  assert.ok(view().memories.flatMap((s) => s.steps).every((entry) => entry.automatic));
});

test('whispers late arrivals watch until the next game and never receive a private assignment', () => {
  const guests = crowd(3); start();
  const { player: late } = party.join('Late guest'); party.setConnected(late.id, true);
  assert.equal(view(late.id).playing, false);
  assert.ok(!view(late.id).mine);
  text(late.id, 'An unwanted extra story');
  finishStories(guests); revealAll();
  assert.equal(view().memories.length, 3);
});

test('whispers disconnects and removals never freeze the game', () => {
  const guests = crowd(5); start();
  party.setConnected(guests[4].id, false);
  party.kick(guests[3].id);
  let turns = 0;
  while (['author', 'draw', 'guess'].includes(view().phase)) {
    completeStep(guests.slice(0, 3));
    if (view().endsAt) expire();
    assert.ok(++turns < 6);
  }
  assert.equal(view().phase, 'reveal');
  for (const viewer of ['host', ...party.players.keys()]) assert.doesNotThrow(() => JSON.stringify(party.view(viewer)));
});

const openVote = (guests) => { finishStories(guests); revealAll(); press('vote'); assert.equal(view().phase, 'vote'); };

test('whispers reveal exposes only the current story prefix until each step is revealed', () => {
  const guests = crowd(3); start(); finishStories(guests);
  assert.equal(view().revealIndex, 0);
  assert.equal(view().story.steps.length, 1);
  assert.equal(view().storyComplete, false);
  assert.ok(!view().memories?.length);
  press('next');
  assert.equal(view().story.steps.length, 2);
  press('next');
  assert.equal(view().storyComplete, true);
  assert.equal(view().story.steps.length, 3);
  assert.equal(view().memories.length, 1);
});

test('whispers fast reveal completes a story without skipping other stories', () => {
  const guests = crowd(5); start(); finishStories(guests);
  const first = view().story.id;
  press('fast');
  assert.equal(view().story.id, first);
  assert.equal(view().storyComplete, true);
  assert.equal(view().story.steps.length, 5);
  press('next');
  assert.notEqual(view().story.id, first);
  assert.equal(view().storyIndex, 1);
});

test('whispers reactions are accepted only during the public reveal', () => {
  const guests = crowd(3); start();
  act(guests[0].id, { t: 'whisperReact', kind: 'laugh' });
  assert.ok(!view().reactions?.length);
  finishStories(guests);
  act(guests[0].id, { t: 'whisperReact', kind: 'laugh' });
  assert.equal(view().reactions.length, 1);
  assert.equal(view().reactions[0].id, guests[0].id);
  act(guests[0].id, { t: 'whisperReact', kind: 'unknown' });
  act(guests[0].id, { t: 'whisperReact', kind: 'laugh' });
  assert.equal(view().reactions.length, 1, 'a burst of taps is throttled');
});

test('whispers voting offers five anonymous award categories with no self-voting', () => {
  const guests = crowd(5); start(); openVote(guests);
  assert.deepEqual(view(guests[0].id).categories.map((c) => c.key), ['artist', 'comedian', 'translation', 'reader', 'story']);
  for (const p of guests) {
    for (const category of view(p.id).categories) {
      assert.ok(category.candidates.length);
      assert.ok(category.candidates.every((c) => !Object.hasOwn(c, 'player') && !Object.hasOwn(c, 'owner')));
      const own = category.candidates.find((c) => !c.eligible);
      assert.ok(own, 'each category includes the player’s own contribution for explicit exclusion');
      act(p.id, { t: 'whisperVote', category: category.key, target: own.id });
      assert.ok(!Object.hasOwn(view(p.id).myVotes, category.key));
    }
  }
});

test('whispers ballot choices stay private and invalid candidates cannot become winners', () => {
  const guests = crowd(3); start(); openVote(guests);
  const p = guests[0];
  const category = view(p.id).categories[0];
  const candidate = category.candidates.find((c) => c.eligible);
  act(p.id, { t: 'whisperVote', category: category.key, target: 'invented-entry' });
  assert.ok(!Object.hasOwn(view(p.id).myVotes, category.key));
  act(p.id, { t: 'whisperVote', category: category.key, target: candidate.id });
  assert.equal(view(p.id).myVotes[category.key], candidate.id);
  assert.ok(!view().myVotes || !Object.keys(view().myVotes).length);
  assert.ok(!Object.hasOwn(view(guests[1].id).myVotes, category.key));
});

test('whispers abstaining is allowed and ballots finish only after all five choices', () => {
  const guests = crowd(3); start(); openVote(guests);
  act(guests[0].id, { t: 'whisperBallotDone' });
  assert.equal(view().voted, 0);
  for (const p of guests) {
    for (const category of view(p.id).categories) act(p.id, { t: 'whisperVote', category: category.key, target: null });
    act(p.id, { t: 'whisperBallotDone' });
  }
  assert.equal(view().phase, 'results');
  assert.ok(view().awards.every((a) => a.ids.length === 0));
  assert.ok(guests.every((p) => p.score === 100));
});

test('whispers awards the specified bonuses once and shares ties', () => {
  const guests = crowd(3); start(); openVote(guests);
  for (const p of guests) {
    for (const category of view(p.id).categories) {
      const candidate = category.candidates.find((c) => c.eligible);
      act(p.id, { t: 'whisperVote', category: category.key, target: candidate.id });
    }
    act(p.id, { t: 'whisperBallotDone' });
  }
  assert.equal(view().phase, 'results');
  const bonus = Object.fromEntries(guests.map((p) => [p.id, 0]));
  const expected = { artist: 200, comedian: 200, translation: 150, reader: 150, story: 200 };
  assert.equal(view().awards.length, 5);
  for (const award of view().awards) {
    assert.equal(award.points, expected[award.key]);
    assert.ok(award.ids.length);
    for (const id of award.ids) bonus[id] += award.points;
  }
  for (const p of guests) assert.equal(p.score, 100 + bonus[p.id]);
  const scores = guests.map((p) => p.score);
  press('finishVote');
  mock.timers.tick(60_000);
  assert.deepEqual(guests.map((p) => p.score), scores);
});

test('whispers finished ballots cannot be rewritten', () => {
  const guests = crowd(3); start(); openVote(guests);
  for (const category of view(guests[0].id).categories) act(guests[0].id, { t: 'whisperVote', category: category.key, target: null });
  act(guests[0].id, { t: 'whisperBallotDone' });
  const category = view(guests[0].id).categories[0];
  const target = category.candidates.find((c) => c.eligible);
  act(guests[0].id, { t: 'whisperVote', category: category.key, target: target.id });
  assert.equal(view(guests[0].id).myVotes[category.key], null);
});

test('whispers vote timeout safely finishes partial ballots', () => {
  const guests = crowd(3); start(); openVote(guests);
  assert.equal(view().endsAt - Date.now(), 60_000);
  const category = view(guests[0].id).categories[0];
  const target = category.candidates.find((c) => c.eligible);
  act(guests[0].id, { t: 'whisperVote', category: category.key, target: target.id });
  expire();
  assert.equal(view().phase, 'results');
  assert.ok(view().awards.find((a) => a.key === category.key).ids.length);
});

test('whispers stale submissions cannot land in the next assignment', () => {
  const guests = crowd(3); start();
  const oldScene = party.sceneId;
  completeStep(guests);
  party.act(guests[0].id, { t: 'whisperInk', sceneId: oldScene, stroke: { k: 1, c: 0, w: 0, p: [10, 10] } });
  assert.equal(view(guests[0].id).mine.strokes.length, 0);
  party.act(guests[0].id, { t: 'whisperSubmit', sceneId: oldScene, text: 'Wrong round' });
  assert.equal(view().phase, 'draw');
});

test('whispers exit clears only this game’s gallery drawings and cancels timers', () => {
  const guests = crowd(3);
  party.gallery.set('other-game-art', []);
  start(); finishStories(guests); revealAll();
  const arts = view().memories.flatMap((s) => s.steps).filter((entry) => entry.type === 'draw').map((entry) => entry.art);
  assert.equal(arts.length, 3);
  assert.ok(arts.every((art) => party.gallery.has(art)));
  const scores = guests.map((p) => p.score);
  press('end');
  mock.timers.tick(120_000);
  assert.equal(view().type, 'lobby');
  assert.deepEqual(guests.map((p) => p.score), scores);
  assert.ok(arts.every((art) => !party.gallery.has(art)));
  assert.ok(party.gallery.has('other-game-art'));
});

test('whispers prompt bank contains exactly 120 distinct original sentences across six balanced themes', () => {
  assert.equal(WHISPERS_PROMPTS.length, 120);
  assert.equal(new Set(WHISPERS_PROMPTS.map((p) => p.id)).size, 120);
  assert.equal(new Set(WHISPERS_PROMPTS.map((p) => p.text.toLowerCase())).size, 120);
  const categories = [...new Set(WHISPERS_PROMPTS.map((p) => p.category))];
  assert.equal(categories.length, 6);
  for (const category of categories) assert.equal(WHISPERS_PROMPTS.filter((p) => p.category === category).length, 20);
  for (const mode of ['little', 'classic', 'chaos']) {
    const prompts = suggestions(mode, ['Gracie', 'Queena', 'Fady'], 72);
    assert.equal(prompts.length, 72);
    assert.equal(new Set(prompts).size, 72);
    assert.ok(prompts.every((s) => typeof s === 'string' && s.length <= 140 && !s.includes('{name}')));
  }
});

test('whispers custom text is bounded, normalized and ignores nontext values', () => {
  const guests = crowd(3); start();
  text(guests[0].id, { toString: 'junk' }, false);
  assert.equal(view(guests[0].id).mine.draft, '');
  text(guests[0].id, ' A\n\t happy\u0000 camel  ', false);
  assert.equal(view(guests[0].id).mine.draft, 'A happy camel');
  text(guests[0].id, 'x'.repeat(1000), false);
  assert.equal(view(guests[0].id).mine.draft.length, 140);
});

test('whispers reconnect snapshot keeps valid ink and rejects malformed strokes', () => {
  const guests = crowd(3); start(); completeStep(guests);
  for (const stroke of [null, {}, { k: 1, c: 99, w: 0, p: [1, 2] }, { k: 1, c: 0, w: 5, p: [1, 2] }]) {
    act(guests[0].id, { t: 'whisperInk', stroke });
  }
  assert.equal(view(guests[0].id).mine.strokes.length, 0);
  act(guests[0].id, { t: 'whisperSync', strokes: [{ k: 10, c: 1, w: 2, p: [-4, 90, 1400, 800] }] });
  assert.deepEqual(view(guests[0].id).mine.strokes[0].p, [0, 90, 1000, 800]);
  party.setConnected(guests[0].id, false); party.setConnected(guests[0].id, true);
  assert.equal(view(guests[0].id).mine.strokes.length, 1);
});

test('whispers shares an exactly tied award and pays each owner once', () => {
  const guests = crowd(3); start(); finishStories(guests); revealAll();
  const drawings = view().memories.flatMap((s) => s.steps).filter((s) => s.type === 'draw');
  press('vote');
  for (let i = 0; i < guests.length; i++) {
    const p = guests[i];
    const target = drawings.find((e) => e.player === guests[(i + 1) % guests.length].id);
    act(p.id, { t: 'whisperVote', category: 'artist', target: target.id });
    for (const category of view(p.id).categories.filter((c) => c.key !== 'artist')) act(p.id, { t: 'whisperVote', category: category.key, target: null });
    act(p.id, { t: 'whisperBallotDone' });
  }
  const award = view().awards.find((a) => a.key === 'artist');
  assert.equal(award.votes, 1);
  assert.deepEqual(new Set(award.ids), new Set(guests.map((p) => p.id)));
  assert.ok(guests.every((p) => p.score === 300));
});

test('whispers removed candidates cannot receive a vote', () => {
  const guests = crowd(4); start(); finishStories(guests); revealAll();
  const lost = view().memories.flatMap((s) => s.steps).find((e) => e.type === 'draw' && e.player === guests[3].id);
  press('vote');
  party.kick(guests[3].id);
  act(guests[0].id, { t: 'whisperVote', category: 'artist', target: lost.id });
  assert.ok(!Object.hasOwn(view(guests[0].id).myVotes, 'artist'));
});

test('whispers replay starts fresh memories while preserving earned party points', () => {
  const guests = crowd(3); start('little'); openVote(guests); press('finishVote');
  const arts = view().memories.flatMap((story) => story.steps).filter((s) => s.type === 'draw').map((s) => s.art);
  const scores = guests.map((p) => p.score);
  press('again');
  assert.equal(view().phase, 'author');
  assert.equal(view().mode, 'little');
  assert.equal(view().step, 0);
  assert.ok(arts.every((art) => !party.gallery.has(art)));
  assert.deepEqual(guests.map((p) => p.score), scores);
});
