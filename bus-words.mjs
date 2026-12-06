// Word lists and automatic judging for أتوبيس كومبليت.
//
// A written answer counts only if (a) it starts with the round's letter and
// (b) the word exists in that category's list. Nothing is accepted just for
// starting with the right letter.

import { readFileSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const HERE = path.dirname(fileURLToPath(import.meta.url));
const RAW = JSON.parse(readFileSync(path.join(HERE, 'data', 'bus-words.json'), 'utf8'));

/** Letters used by the bus rounds, in the order the room draws them. */
export const BUS_LETTERS = ['أ', 'ب', 'ت', 'ث', 'ج', 'ح', 'خ', 'د', 'ر', 'ز', 'س', 'ش', 'ص', 'ط', 'ع', 'ف', 'ق', 'ك', 'ل', 'م', 'ن', 'ه', 'و', 'ي'];

/** Normalize an Arabic word for comparison. */
export function normalizeBus(text) {
    let s = String(text ?? '');
    s = s.replace(/[\u0610-\u061A\u064B-\u065F\u0670\u06D6-\u06ED\u0640]/g, ''); // tashkeel, tatweel
    s = s.replace(/[أإآٱ]/g, 'ا');
    s = s.replace(/ى/g, 'ي');
    s = s.replace(/ؤ/g, 'و');
    s = s.replace(/ئ/g, 'ي');
    s = s.replace(/ة/g, 'ه');
    s = s.replace(/[^\p{L}\s]/gu, ' ');
    s = s.replace(/\s+/g, ' ').trim();
    if (s.startsWith('ال') && s.length > 3) s = s.slice(2).trim();
    return s;
}

function expandEntry(entry) {
    const forms = new Set();
    for (const part of String(entry).split('/')) {
        const n = normalizeBus(part);
        if (!n) continue;
        forms.add(n);
        if (n.endsWith('ه')) {
            forms.add(n.slice(0, -1)); // سيارة / سيار
            forms.add(`${n.slice(0, -1)}ات`); // سيارات
        }
        if (n.endsWith('ا')) forms.add(`${n}ه`);
    }
    return forms;
}

/** category -> first letter -> Set of accepted normalized forms */
const WORDS = new Map();
/** category -> first letter -> number of entries in the list */
const COUNTS = new Map();

for (const [category, byLetter] of Object.entries(RAW.categories ?? {})) {
    const letters = new Map();
    const counts = new Map();
    for (const [letter, entries] of Object.entries(byLetter)) {
        const key = normalizeBus(letter).charAt(0);
        if (!key) continue;
        const set = letters.get(key) ?? new Set();
        let count = 0;
        for (const entry of entries) {
            const forms = expandEntry(entry);
            if (!forms.size) continue;
            count += 1;
            for (const form of forms) set.add(form);
        }
        if (count) {
            letters.set(key, set);
            counts.set(key, (counts.get(key) ?? 0) + count);
        }
    }
    WORDS.set(category, letters);
    COUNTS.set(category, counts);
}

/** How many entries a category has for a letter. */
export function busListSize(category, letter) {
    const key = normalizeBus(letter).charAt(0);
    return COUNTS.get(category)?.get(key) ?? 0;
}

/** Letters where every category has at least `minimum` entries. */
export function busUsableLetters(minimum = 2) {
    const categories = [...WORDS.keys()];
    return BUS_LETTERS.filter((letter) => categories.every((category) => busListSize(category, letter) >= minimum));
}

/** True when `text` is a real answer in `category` starting with `letter`. */
export function judgeBusAnswer(category, text, letter) {
    const norm = normalizeBus(text);
    if (!norm) return false;
    const target = normalizeBus(letter).charAt(0);
    if (!target || norm.charAt(0) !== target) return false;
    const set = WORDS.get(category)?.get(target);
    if (!set) return false;
    if (set.has(norm)) return true;
    if (norm.endsWith('ات')) {
        const base = norm.slice(0, -2);
        if (set.has(base) || set.has(`${base}ه`)) return true;
    }
    return false;
}

/** Per-category totals, for diagnostics and tests. */
export function busWordTotals() {
    const totals = {};
    for (const [category, counts] of COUNTS) {
        totals[category] = [...counts.values()].reduce((sum, n) => sum + n, 0);
    }
    return totals;
}
