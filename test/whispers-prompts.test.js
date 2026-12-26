import { test, mock } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { WHISPERS_PROMPTS, suggestions } from '../whispers-prompts.js';

const bank = WHISPERS_PROMPTS;
const easy = bank.filter((card) => card.easy);

test('whispers has 120 distinct family starters and six balanced categories', () => {
  assert.equal(bank.length, 120);
  assert.equal(new Set(bank.map((card) => card.id)).size, 120);
  assert.equal(new Set(bank.map((card) => card.text.toLocaleLowerCase())).size, 120);
  const categories = [...new Set(bank.map((card) => card.category))];
  assert.equal(categories.length, 6);
  for (const category of categories) assert.equal(bank.filter((card) => card.category === category).length, 20);
  assert.equal(easy.length, 20);
  assert.equal(bank.filter((card) => card.chaos).length, 100);
  for (const [i, card] of bank.entries()) {
    assert.equal(card.id, i + 1);
    assert.ok(card.text.length >= 10 && card.text.length <= 100, card.text);
    assert.ok(card.text.endsWith('.'));
    assert.doesNotMatch(card.text, /\b(Fady|Gracie|Queena|Joe|Kimo)\b/);
    assert.equal((card.text.match(/\{name\}/g) ?? []).length, card.text.includes('{name}') ? 1 : 0);
  }
});

test('all 36 proposed starting scenes remain in their original categories', () => {
  const expected = [
    ['The Joes Family', [
      'Teta riding a motorcycle to church.', '{name} hiding inside a Christmas present.',
      '{name} teaching a chicken how to dance.', '{name} flying on a giant pizza.',
      '{name} sleeping inside the refrigerator.', '{name} racing Santa on a bicycle.',
    ]],
    ['Egyptian Family Life', [
      'Teta cooking molokhia on the moon.', 'A camel eating a giant plate of koshari.',
      'Santa delivering presents in a tuk-tuk.', 'A pharaoh eating macarona béchamel.',
      'A chicken dancing at an Egyptian wedding.', 'Teta chasing a camel with a wooden spoon.',
    ]],
    ['Christmas Chaos', [
      'Santa getting stuck inside a washing machine.', 'A snowman eating hot soup.',
      'A reindeer wearing high heels.', 'Christmas presents escaping from Santa.',
      'Santa riding a giant banana.', 'An elf sleeping inside a Christmas stocking.',
    ]],
    ['Funny Animals', [
      'A monkey brushing a crocodile’s teeth.', 'A penguin delivering pizza.',
      'A giraffe trying to hide behind a tree.', 'A cow wearing wedding clothes.',
      'A dinosaur riding a tiny bicycle.', 'A chicken playing football.',
    ]],
    ['Crazy Adventures', [
      'A superhero afraid of a mouse.', 'An astronaut making pancakes on the moon.',
      'A pirate searching for his missing socks.', 'A robot trying to eat spaghetti.',
      'A giant baby climbing the Pyramids.', 'A wizard turning a car into a sandwich.',
    ]],
    ['Easy Mode for Kids', [
      'A happy sun wearing sunglasses.', 'A cat sleeping on a pizza.', 'A dog driving a car.',
      'A dancing banana.', 'A fish wearing a hat.', 'A snowman eating ice cream.',
    ]],
  ];
  for (const [category, scenes] of expected) for (const text of scenes) {
    assert.ok(bank.some((card) => card.text === text && card.category === category), text);
  }
});

test('three suggestions per phone remain distinct at every party size and in every mode', () => {
  for (const mode of ['classic', 'little', 'chaos']) {
    for (let players = 3; players <= 24; players++) {
      const count = players * 3;
      const names = Array.from({ length: players }, (_, i) => 'Cousin ' + (i + 1));
      const choices = suggestions(mode, names, count);
      assert.equal(choices.length, count, mode + ' with ' + players + ' players');
      assert.equal(new Set(choices).size, count);
      assert.ok(choices.every((text) => !text.includes('{name}') && text.endsWith('.')));
    }
  }
});

test('Little Joes deals all twenty easy scenes before adding familiar-name variants', () => {
  const choices = suggestions('little', ['Gracie', 'Queena', 'Fady'], 72);
  assert.deepEqual(new Set(choices.slice(0, 20)), new Set(easy.map((card) => card.text)));
  for (const text of choices.slice(20)) {
    assert.ok(easy.some((card) => text.startsWith(card.text.slice(0, -1) + ' at ')), text);
    assert.match(text, / at (Gracie|Queena|Fady|Teta|Santa|a cousin)’s party\.$/);
  }
  for (const names of [[], ['Solo'], ['Same', 'Same'], null, [null, 42, '   ']]) {
    const deal = suggestions('little', names, 72);
    assert.equal(deal.length, 72);
    assert.equal(new Set(deal).size, 72);
  }
});

test('Classic prioritizes family themes and Chaos uses its silly scene pool', () => {
  const names = ['Teta', 'Gracie', 'Kimo'];
  const classic = suggestions('classic', names, 72);
  const featured = bank.filter((card) => ['The Joes Family', 'Egyptian Family Life', 'Christmas Chaos'].includes(card.category));
  const renderings = (cards) => new Set(cards.flatMap(({ text }) => names.map((name) => text.replaceAll('{name}', () => name))));
  assert.ok(classic.filter((text) => renderings(featured).has(text)).length >= 57);
  const chaos = suggestions('chaos', names, 72);
  assert.ok(chaos.every((text) => renderings(bank.filter((card) => card.chaos)).has(text)));
});

test('names render literally, including replacement tokens and punctuation', () => {
  const restore = mock.method(Math, 'random', () => 0);
  try {
    const unusual = '$& $` $\' Éva';
    const output = suggestions('classic', [unusual], 72);
    assert.ok(output.some((text) => text.includes(unusual)));
    assert.ok(output.every((text) => !text.includes('{name}')));
    const little = suggestions('little', [unusual], 72);
    assert.ok(little.some((text) => text.includes(unusual + '’s party.')));
    const trimmed = suggestions('classic', ['  Mary   Jane  '], 72);
    assert.ok(trimmed.some((text) => text.includes('Mary Jane')));
    assert.ok(suggestions('chaos', [], 72).every((text) => !text.includes('undefined')));
  } finally { restore.mock.restore(); }
});

test('empty or oversized requests remain bounded and unknown mode uses Classic', () => {
  assert.deepEqual(suggestions('classic', [], 0), []);
  assert.deepEqual(suggestions('classic', [], -3), []);
  assert.equal(suggestions('little', [], 900).length, 72);
  assert.equal(suggestions('unknown', [], 72).length, 72);
  assert.equal(suggestions('classic', [], 3.9).length, 3);
  assert.equal(suggestions().length, 3);
});

test('the readable prompt list matches every game card', () => {
  const document = readFileSync(new URL('../docs/christmas-whispers-prompts.md', import.meta.url), 'utf8');
  assert.equal((document.match(/^\d+\. /gm) ?? []).length, 120);
  for (const card of bank) {
    assert.ok(document.includes(card.id + '. ' + card.text.replaceAll('{name}', '[Name]')));
  }
});
