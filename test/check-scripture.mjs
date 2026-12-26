// Optional source check. See README for the eBible.org verse-per-line download.
import { readFileSync } from 'node:fs';
import assert from 'node:assert/strict';
import { TRIVIA_BANKS } from '../bible-games.js';
import { BIBLE_CLUES } from '../bible-clues.js';

const books = {
  Genesis:'GEN', Exodus:'EXO', Numbers:'NUM', Joshua:'JOS', Judges:'JDG', Ruth:'RUT',
  '1 Samuel':'1SA', '2 Samuel':'2SA', '1 Kings':'1KI', '2 Kings':'2KI', '2 Chronicles':'2CH',
  Nehemiah:'NEH', Esther:'EST', Psalms:'PSA', Proverbs:'PRO', Isaiah:'ISA', Daniel:'DAN',
  Hosea:'HOS', Jonah:'JON', Micah:'MIC', Matthew:'MAT', Mark:'MAR', Luke:'LUK', John:'JOH',
  Acts:'ACT', '1 Corinthians':'1CO', Galatians:'GAL', Philippians:'PHI', James:'JAM',
  Jude:'JUD', Revelation:'REV',
};
const input = process.argv[2];
if (!input) throw new Error('Pass the path to engwebp_vpl.txt as the first argument.');
const verses = new Map();
for (const line of readFileSync(input, 'utf8').trim().split(/\r?\n/)) {
  const item = line.match(/^(\w+ \d+:\d+) (.+)$/);
  if (item) verses.set(item[1], item[2]);
}

function verify(ref, text) {
  const parsed = ref.match(/^(.+) (\d+):(\d+)(?:-(\d+))?$/);
  assert.ok(parsed && books[parsed[1]], 'Unknown Bible reference: ' + ref);
  const [, book, chapter, start, end = start] = parsed;
  assert.ok(+start <= +end, 'Reversed verses: ' + ref);
  const passage = [];
  for (let verse = +start; verse <= +end; verse++) {
    const key = books[book] + ' ' + chapter + ':' + verse;
    assert.ok(verses.has(key), 'Missing ' + key + ' for ' + text);
    passage.push(verses.get(key));
  }
  // Optional review output puts the source beside the question for human checking.
  if (process.argv.includes('--review')) console.log('\n' + text + '\n' + ref + '  ' + passage.join(' '));
}
const cards = Object.values(TRIVIA_BANKS).flat();
for (const { q, a, ref, note } of cards) verify(ref, q + ' → ' + a[0] + (note ? ' · ' + note : ''));
for (const { answer, hints, refs } of BIBLE_CLUES) hints.forEach((hint, i) => verify(refs[i], answer + ' · ' + hint));
console.log(`Verified verse ranges for ${cards.length} trivia questions and ${BIBLE_CLUES.length * 3} hints against the supplied Bible text.`);
