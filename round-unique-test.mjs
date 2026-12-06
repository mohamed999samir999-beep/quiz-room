// Every round must ask each question at most once, on every category, every size.
// Run: node round-unique-test.mjs
import { readFile } from 'node:fs/promises';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { composeDeck } from './server.mjs';

const HERE = path.dirname(fileURLToPath(import.meta.url));
const bank = JSON.parse(await readFile(path.join(HERE, 'questions.json'), 'utf8'));
const categories = [...new Set(bank.map((q) => q.category))];
const sizes = [20, 30, 50, 100];
const repeats = 40;

let failures = 0;
const fail = (msg) => { failures += 1; console.log('  FAIL', msg); };

function key(q) { return String(q.q || '').replace(/\s+/g, ' ').trim(); }

for (const category of categories) {
  const pool = bank.filter((q) => q.category === category);
  for (const size of sizes) {
    for (let r = 0; r < repeats; r += 1) {
      const { deck } = composeDeck(pool, size);
      const keys = deck.map(key);
      if (new Set(keys).size !== keys.length) fail(`${category} ${size}: سؤال متكرر جوه الجولة`);
      if (deck.length !== Math.min(size, pool.length)) fail(`${category} ${size}: طول الجولة ${deck.length}`);
    }
  }
}

// whole bank as one category
for (const size of sizes) {
  for (let r = 0; r < repeats; r += 1) {
    const { deck } = composeDeck(bank, size);
    const keys = deck.map(key);
    if (new Set(keys).size !== keys.length) fail(`الكل ${size}: سؤال متكرر جوه الجولة`);
  }
}

// the guard itself: a pool carrying the same question twice must still yield a clean deck
const twin = { ...bank[0] };
const dirty = [bank[0], twin, ...bank.slice(1, 60)];
const { deck: dirtyDeck } = composeDeck(dirty, 20);
const dirtyKeys = dirtyDeck.map(key);
if (new Set(dirtyKeys).size !== dirtyKeys.length) fail('الحارس مش شغال: سؤال مكرر عدّى');

console.log(failures === 0 ? 'كل الجولات من غير أي تكرار' : `${failures} مشكلة`);
process.exit(failures === 0 ? 0 : 1);
