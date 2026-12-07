// Shared game rules for the room server. Same behaviour as the app in
// /downloads/quiz-game (src/game.ts): bet ladder, scoring, answer matching.

export const START_SCORE = 20;
export const ROUND_SIZES = [20, 30, 50, 100];

export function shuffle(list, random = Math.random) {
    const copy = [...list];
    for (let i = copy.length - 1; i > 0; i -= 1) {
        const j = Math.floor(random() * (i + 1));
        [copy[i], copy[j]] = [copy[j], copy[i]];
    }
    return copy;
}

// The bet goes from 1 up to the round length: a 20-question round allows
// 1..20, a 100-question round allows 1..100.
export function betRange(roundSize) {
    const max = Math.max(1, Math.floor(roundSize));
    return { min: 1, max };
}

export function validBet(roundSize, bet) {
    const value = Number(bet);
    return Number.isInteger(value) && value >= 1 && value <= Math.max(1, Math.floor(roundSize));
}

export function defaultBet(roundSize) {
    const { max } = betRange(roundSize);
    return Math.min(max, Math.max(1, Math.round(max * 0.2)));
}

export function settle(score, bet, right) {
    return right ? score + bet : score;
}

export function normalizeAnswer(value) {
    return String(value)
        .replace(/[\u064B-\u065F\u0670\u0640]/g, '')
        .replace(/[أإآٱ]/g, 'ا')
        .replace(/ى/g, 'ي')
        .replace(/ة/g, 'ه')
        .replace(/[٠-٩]/g, (d) => String('٠١٢٣٤٥٦٧٨٩'.indexOf(d)))
        .replace(/[^\p{L}\p{N}\s]/gu, ' ')
        .replace(/\s+/g, ' ')
        .trim()
        .toLowerCase();
}

export function distance(a, b) {
    const rows = a.length + 1;
    const cols = b.length + 1;
    const grid = Array.from({ length: rows }, (_, i) => Array.from({ length: cols }, (_, j) => (i === 0 ? j : j === 0 ? i : 0)));
    for (let i = 1; i < rows; i += 1) {
        for (let j = 1; j < cols; j += 1) {
            const cost = a[i - 1] === b[j - 1] ? 0 : 1;
            grid[i][j] = Math.min(grid[i - 1][j] + 1, grid[i][j - 1] + 1, grid[i - 1][j - 1] + cost);
        }
    }
    return grid[rows - 1][cols - 1];
}

export function matchesTyped(input, accepts) {
    const given = normalizeAnswer(input);
    if (!given) return false;
    return accepts.some((candidate) => {
        const target = normalizeAnswer(candidate);
        if (!target) return false;
        if (given === target) return true;
        const longest = Math.max(given.length, target.length);
        if (longest < 4) return false;
        return distance(given, target) <= (longest >= 8 ? 2 : 1);
    });
}

/** Turn a raw question row into a playable card with its options shuffled. */
export function toCard(question, random = Math.random) {
    const answerText = question.options[question.answer];
    const typed = question.kind === 'typed';
    return {
        id: question.id,
        category: question.category,
        difficulty: question.difficulty,
        q: question.q,
        why: question.why,
        source: question.source,
        sourceUrl: question.sourceUrl,
        typed,
        answerText,
        accepts: typed ? [answerText, ...(question.accepts ?? [])] : [answerText],
        options: typed
            ? []
            : shuffle(question.options.map((text, i) => ({ text, correct: i === question.answer })), random),
    };
}
