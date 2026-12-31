import { test } from 'node:test';
import assert from 'node:assert/strict';
import { GAMES } from '../game.js';
import { CATEGORIES, WORDLE_WORDS, CHARADES, FIRST_SKETCHES, SKETCHES, TRIVIA } from '../content.js';
import { FAMILY_TRIVIA } from '../bible-family.js';
import { FUN_TRIVIA } from '../bible-fun.js';
import { KIDS_TRIVIA } from '../bible-kids.js';
import { BIBLE_CLUES } from '../bible-clues.js';
import { WHO_KNOWS_THE_JOES } from '../who-knows-the-joes.js';
import { WHISPERS_PROMPTS, suggestions } from '../whispers-prompts.js';
import { MODES } from '../public/modes.js';
import { RESCUE_MISSIONS, RESCUE_STATIONS } from '../public/rescue-shared.js';
import { WHISPERS_REACTIONS } from '../public/whispers-rules.js';
import { UI } from '../public/i18n-ui.js';
import {
  LANGUAGES, getLang, setLang, setTestLang, ui, tContent, tWordleMeaning,
  tJoes, tWhisper, tTriviaQuestion, tTriviaOption, tTriviaNote, tClue, tRef,
  tServerError, tServerNotice,
} from '../public/i18n-core.js';

test('supports English, German, Egyptian Arabic (RTL), and Polish', () => {
  assert.deepEqual(LANGUAGES.map((l) => l.code), ['en', 'de', 'ar', 'pl']);
  assert.equal(LANGUAGES.find((l) => l.code === 'ar').dir, 'rtl');
  assert.equal(LANGUAGES.find((l) => l.code === 'de').dir, 'ltr');
  assert.equal(LANGUAGES.find((l) => l.code === 'pl').dir, 'ltr');
});

test('TV / host screen ignores language changes and always stays in English', async () => {
  const prevDoc = globalThis.document;
  try {
    globalThis.document = {
      documentElement: { lang: 'en', dir: 'ltr' },
      body: { classList: { contains: (cls) => cls === 'host' } },
    };
    await setLang('ar');
    assert.equal(getLang(), 'en');
    assert.equal(ui(), null);
    assert.equal(globalThis.document.documentElement.dir, 'ltr');
  } finally {
    globalThis.document = prevDoc;
  }
});

for (const lang of ['de', 'ar', 'pl']) {
  test(`${lang}: covers all 16 game rules, modes, station controls, and UI dictionaries`, async () => {
    await setTestLang(lang);
    const u = UI[lang];
    assert.ok(u);
    for (const gameId of Object.keys(GAMES)) {
      assert.ok(u.rules[gameId]?.title, `missing rule title for ${gameId}`);
      assert.ok(u.rules[gameId]?.blurb, `missing rule blurb for ${gameId}`);
      assert.equal(u.rules[gameId]?.steps?.length, 3, `expected 3 steps for ${gameId}`);
    }
    for (const [gameId, list] of Object.entries(MODES)) {
      for (const m of list) {
        assert.ok(u.modes[gameId]?.[m.id]?.title, `missing mode title ${gameId}.${m.id}`);
        assert.ok(u.modes[gameId]?.[m.id]?.description, `missing mode desc ${gameId}.${m.id}`);
      }
    }
    for (const mission of RESCUE_MISSIONS) {
      assert.ok(u.rescueMissions[mission], `missing rescue mission ${mission}`);
    }
    for (const station of RESCUE_STATIONS.flat()) {
      assert.ok(u.rescueControls[station.label], `missing rescue control ${station.label}`);
    }
    for (const kind of Object.keys(WHISPERS_REACTIONS)) {
      assert.ok(u.whispersReactions[kind], `missing whisper reaction ${kind}`);
    }
    assert.notEqual(tServerError('Type a name first.'), 'Type a name first.');
    assert.notEqual(tServerError('Fady is taken. Add an initial?'), 'Fady is taken. Add an initial?');
    assert.notEqual(tServerNotice('Not in the word list'), 'Not in the word list');
  });

  test(`${lang}: translates 100% of party & family content (Categories, Wordle, Charades, Sketches, Joes, Whispers)`, async () => {
    await setTestLang(lang);
    for (const cat of CATEGORIES) {
      assert.ok(typeof tContent(cat.name) === 'string' && tContent(cat.name).length > 0, `category ${cat.name}`);
      for (const w of cat.words) {
        assert.ok(typeof tContent(w) === 'string' && tContent(w).length > 0, `word ${w}`);
      }
    }
    for (const w of WORDLE_WORDS) {
      assert.ok(tWordleMeaning(w), `missing wordle meaning for ${w}`);
    }
    for (const c of CHARADES) {
      assert.ok(typeof tContent(c) === 'string' && tContent(c).length > 0, `charade ${c}`);
    }
    for (const s of [...FIRST_SKETCHES, ...SKETCHES]) {
      const tr = tContent(s);
      assert.ok(typeof tr === 'string' && tr.length > 0 && tr !== s, `untranslated sketch: ${s}`);
    }
    for (const item of WHO_KNOWS_THE_JOES) {
      const res = tJoes(item.id, 'Fady', item.q.replace('{name}', 'Fady'), item.choices);
      assert.ok(res.question.includes('Fady'), `Joes #${item.id} missing player name: ${res.question}`);
      assert.ok(!res.question.includes('{name}'), `Joes #${item.id} kept raw {name}`);
      assert.notEqual(res.question, item.q.replace('{name}', 'Fady'), `Joes #${item.id} untranslated`);
      assert.equal(res.choices.length, 4, `Joes #${item.id} choices count`);
    }
    for (const p of WHISPERS_PROMPTS) {
      const rendered = p.text.replaceAll('{name}', 'Gracie');
      const tr = tWhisper(rendered);
      assert.notEqual(tr, rendered, `Whispers #${p.id} untranslated: ${rendered}`);
      if (p.text.includes('{name}')) assert.ok(tr.includes('Gracie'), `Whispers #${p.id} missing Gracie: ${tr}`);
    }
    // Verify Little Joes "... at <name>’s party." generated prompts translate cleanly too
    for (const sample of suggestions('little', ['Queena'], 40)) {
      const tr = tWhisper(sample);
      assert.notEqual(tr, sample, `Little Joes prompt untranslated: ${sample}`);
    }
  });

  test(`${lang}: translates 100% of Bible Trivia (350 cards) and Bible Clue Race (64 mysteries)`, async () => {
    await setTestLang(lang);
    const allTrivia = [...TRIVIA, ...FAMILY_TRIVIA, ...FUN_TRIVIA, ...KIDS_TRIVIA];
    assert.equal(allTrivia.length, 350);
    for (const item of allTrivia) {
      const q = tTriviaQuestion(item.q);
      assert.notEqual(q, item.q, `Trivia q untranslated: ${item.q}`);
      for (const opt of item.a) {
        const trOpt = tTriviaOption(item.q, opt);
        assert.ok(typeof trOpt === 'string' && trOpt.length > 0, `Trivia opt missing: ${opt}`);
      }
      if (item.note) {
        const trNote = tTriviaNote(item.q, item.note);
        assert.notEqual(trNote, item.note, `Trivia note untranslated: ${item.note}`);
      }
      assert.ok(tRef(item.ref).length > 0);
    }
    for (const card of BIBLE_CLUES) {
      assert.ok(tClue(card.answer).length > 0, `Clue answer missing: ${card.answer}`);
      for (const opt of card.options) assert.ok(tClue(opt).length > 0, `Clue opt missing: ${opt}`);
      for (const hint of card.hints) {
        const trHint = tClue(hint);
        assert.notEqual(trHint, hint, `Clue hint untranslated: ${hint}`);
      }
      for (const r of card.refs) assert.ok(tRef(r).length > 0);
    }
  });
}
