// Room server for لعبة معلومات عامة.
//
// A room is created with a fresh short code. Players join by code, the host
// starts the round, and every player answers on their own phone. Nobody sees
// another player's bet or answer until the last player in the room has
// answered; then the room reveals every bet, every answer and the points
// together, and the host moves on.
//
// State is in memory: a room lives for ROOM_TTL_MS after its last activity.

import http from 'node:http';
import { readFile } from 'node:fs/promises';
import { randomUUID, randomBytes } from 'node:crypto';
import { fileURLToPath } from 'node:url';
import path from 'node:path';
import { betRange, validBet, defaultBet, settle, matchesTyped, shuffle, toCard, ROUND_SIZES } from './rules.mjs';
import { judgeBusAnswer, BUS_LETTERS, busUsableLetters } from './bus-words.mjs';

const HERE = path.dirname(fileURLToPath(import.meta.url));
const PUBLIC_DIR = path.join(HERE, 'public');
const QUESTIONS_FILE = path.join(HERE, 'questions.json');

// Codes are digits only: Mohamed asked for numbers with no letters, so the
// code he reads out on the phone is just six digits. 6 digits = 1,000,000 codes.
const CODE_ALPHABET = '0123456789';
const CODE_LENGTH = 6;
const ROOM_TTL_MS = 2 * 60 * 60 * 1000;

const questions = JSON.parse(await readFile(QUESTIONS_FILE, 'utf8'));

/** @type {Map<string, Room>} */
const rooms = new Map();

const TIMER_OPTIONS = [15, 20, 25, 30, 35, 45];
const BUS_CATEGORIES = ['ولد', 'بنت', 'جماد', 'بلد', 'حيوان', 'أكلة'];
const BUS_ROUND_CHOICES = [5, 10, 15];
const BUS_POINTS = { unique: 10, duplicate: 5 };
const DEFAULT_TIMER = 30;

// Letters where every category has at least two accepted words, so nobody is
// asked for a letter the dictionary cannot answer.
function usableBusLetters() {
    const usable = busUsableLetters(2);
    return usable.length >= BUS_ROUND_CHOICES[BUS_ROUND_CHOICES.length - 1] ? usable : BUS_LETTERS;
}

function newCode() {
    for (let attempt = 0; attempt < 1000; attempt += 1) {
        const bytes = randomBytes(CODE_LENGTH);
        let code = '';
        for (let i = 0; i < CODE_LENGTH; i += 1) code += CODE_ALPHABET[bytes[i] % CODE_ALPHABET.length];
        if (!rooms.has(code)) return code;
    }
    throw new Error('could not allocate a room code');
}

function newToken() {
    return randomBytes(16).toString('hex');
}

function sweep() {
    const now = Date.now();
    for (const [code, room] of rooms) {
        if (now - room.updatedAt > ROOM_TTL_MS) rooms.delete(code);
    }
}

const MAX_SECTIONS = 4;

function sectionMatch(config, question) {
    if (Array.isArray(config.categories) && config.categories.length > 0) {
        return config.categories.includes(question.category);
    }
    return config.category === 'all' || question.category === config.category;
}

function pool(config) {
    if (Array.isArray(config.ids) && config.ids.length > 0) {
        const byId = new Map(questions.map((q) => [q.id, q]));
        return config.ids.map((id) => byId.get(id)).filter(Boolean);
    }
    return questions.filter(
        (q) => sectionMatch(config, q) && (config.level === 'mix' || q.difficulty === config.level),
    );
}

const MIX_SHARE = { easy: 0.4, medium: 0.4, hard: 0.2 };
const TYPED_SHARE = 0.2;
const LEVEL_NAME = { easy: 'سهل', medium: 'متوسط', hard: 'صعب' };

function countGrid(list) {
    const grid = {
        easy: { typed: 0, choice: 0 },
        medium: { typed: 0, choice: 0 },
        hard: { typed: 0, choice: 0 },
        other: { typed: 0, choice: 0 },
    };
    for (const question of list) {
        const level = grid[question.difficulty] ? question.difficulty : 'other';
        grid[level][question.kind === 'typed' ? 'typed' : 'choice'] += 1;
    }
    return grid;
}

function summariseCards(cards) {
    const got = { easy: 0, medium: 0, hard: 0, typed: 0, total: cards.length };
    for (const card of cards) {
        if (got[card.difficulty] !== undefined) got[card.difficulty] += 1;
        if (card.typed) got.typed += 1;
    }
    return got;
}

// Split the written-answer share across the three levels so the totals add up
// to the round's typed target (largest remainder, so no level drifts).
function typedQuota(quota, typedTarget) {
    const raw = ['easy', 'medium', 'hard'].map((level) => ({ level, value: quota[level] * TYPED_SHARE }));
    const result = { easy: 0, medium: 0, hard: 0 };
    let assigned = 0;
    for (const entry of raw) {
        result[entry.level] = Math.floor(entry.value);
        assigned += result[entry.level];
    }
    const order = [...raw].sort((a, b) => (b.value - Math.floor(b.value)) - (a.value - Math.floor(a.value)));
    let index = 0;
    while (assigned < typedTarget && order.length > 0) {
        const entry = order[index % order.length];
        if (quota[entry.level] > result[entry.level]) {
            result[entry.level] += 1;
            assigned += 1;
        }
        index += 1;
        if (index > 50) break;
    }
    return result;
}

// A mixed round is built to 40% easy, 40% medium, 20% hard, with roughly a
// fifth of the questions written-answer. When the chosen filter cannot supply
// that, the round fills as close as it can and says so instead of quietly
// skewing the difficulty.
function questionKey(question) {
    return String(question && question.q ? question.q : '').replace(/\s+/g, ' ').trim();
}

/** No question may appear twice in one round, whatever the bank holds. */
function uniqueByQuestion(list, wanted, pool) {
    const seen = new Set();
    const out = [];
    const push = (question) => {
        const key = questionKey(question);
        if (!key || seen.has(key)) return false;
        seen.add(key);
        out.push(question);
        return true;
    };
    for (const question of list) {
        if (out.length >= wanted) break;
        push(question);
    }
    if (out.length < wanted) {
        for (const question of shuffle(pool)) {
            if (out.length >= wanted) break;
            push(question);
        }
    }
    return out;
}

function composeDeck(poolQuestions, size) {
    const wanted = Math.min(size, poolQuestions.length);
    const quota = {
        easy: Math.round(wanted * MIX_SHARE.easy),
        medium: Math.round(wanted * MIX_SHARE.medium),
    };
    quota.hard = Math.max(0, wanted - quota.easy - quota.medium);

    const availability = countGrid(poolQuestions);
    const notes = [];
    if (poolQuestions.length < size) {
        notes.push(`القسم ده فيه ${poolQuestions.length} سؤال بس، فالجولة بتيجي ${wanted} سؤال.`);
    }

    const bag = { easy: { typed: [], choice: [] }, medium: { typed: [], choice: [] }, hard: { typed: [], choice: [] } };
    const spare = { typed: [], choice: [] };
    for (const question of shuffle(poolQuestions)) {
        const kind = question.kind === 'typed' ? 'typed' : 'choice';
        if (bag[question.difficulty]) bag[question.difficulty][kind].push(question);
        else spare[kind].push(question);
    }

    const picked = [];
    const draw = (list, count) => list.splice(0, Math.max(0, count));
    const typedTarget = Math.round(wanted * TYPED_SHARE);
    const typedByLevel = typedQuota(quota, typedTarget);

    for (const level of ['easy', 'medium', 'hard']) {
        const want = quota[level];
        if (want <= 0) continue;
        const typedWant = Math.min(typedByLevel[level], bag[level].typed.length);
        const typedTaken = draw(bag[level].typed, typedWant);
        const choiceTaken = draw(bag[level].choice, want - typedTaken.length);
        const short = want - typedTaken.length - choiceTaken.length;
        const typedSoFar = picked.filter((q) => q.kind === 'typed').length;
        const typedRoom = Math.max(0, typedTarget - typedSoFar);
        const moreTyped = short > 0 ? draw(bag[level].typed, Math.min(short, typedRoom)) : [];
        picked.push(...typedTaken, ...choiceTaken, ...moreTyped);
        const available = availability[level].typed + availability[level].choice;
        if (available < want) {
            notes.push(`القسم ده فيه ${available} سؤال ${LEVEL_NAME[level]} بس، والباقي اتكمل من مستويات تانية.`);
        }
    }

    // typed top-up: bring the written-answer share up to a fifth when the pool allows
    let typedCount = picked.filter((q) => q.kind === 'typed').length;
    for (const level of ['easy', 'medium', 'hard']) {
        while (typedCount < typedTarget && bag[level].typed.length > 0) {
            let swapAt = -1;
            for (let i = picked.length - 1; i >= 0; i -= 1) {
                if (picked[i].kind !== 'typed' && picked[i].difficulty === level) { swapAt = i; break; }
            }
            if (swapAt < 0) {
                for (let i = picked.length - 1; i >= 0; i -= 1) {
                    if (picked[i].kind !== 'typed') { swapAt = i; break; }
                }
            }
            if (swapAt < 0) break;
            picked.splice(swapAt, 1);
            picked.push(bag[level].typed.shift());
            typedCount += 1;
        }
    }

    if (picked.length < wanted) {
        const leftovers = [
            ...bag.easy.choice, ...bag.medium.choice, ...bag.hard.choice, ...spare.choice,
            ...bag.easy.typed, ...bag.medium.typed, ...bag.hard.typed, ...spare.typed,
        ];
        picked.push(...leftovers.slice(0, wanted - picked.length));
    }

    const chosen = uniqueByQuestion(picked, wanted, poolQuestions);
    const cards = chosen.map((question) => toCard(question));
    const final = summariseCards(cards);
    const typedAvailable = availability.easy.typed + availability.medium.typed + availability.hard.typed + availability.other.typed;
    if (typedAvailable < typedTarget) {
        notes.push(`الأسئلة المكتوبة في القسم ده ${typedAvailable} سؤال بس من ${wanted}.`);
    }

    return {
        deck: cards,
        composition: {
            asked: { size: wanted, easy: quota.easy, medium: quota.medium, hard: quota.hard, typed: typedTarget },
            got: final,
            notes,
        },
    };
}

function buildDeck(config) {
    const size = Math.min(config.size, 100);
    if (Array.isArray(config.ids) && config.ids.length > 0) {
        const deck = uniqueByQuestion(shuffle(pool(config)), size, pool(config)).map((question) => toCard(question));
        return { deck, composition: { asked: { size: deck.length }, got: summariseCards(deck), notes: [] } };
    }
    if (config.level && config.level !== 'mix') {
        const list = pool(config);
        const deck = uniqueByQuestion(shuffle(list), size, list).map((question) => toCard(question));
        const notes = list.length < size ? [`القسم ده فيه ${list.length} سؤال ${LEVEL_NAME[config.level]} بس.`] : [];
        return { deck, composition: { asked: { size: Math.min(size, list.length) }, got: summariseCards(deck), notes } };
    }
    return composeDeck(pool(config), size);
}

function publicPlayers(room) {
    return [...room.players.values()].map((p) => ({
        id: p.id,
        name: p.name,
        score: p.score,
        answered: p.answers.has(room.index),
        host: p.id === room.hostId,
    }));
}

function questionView(room) {
    const card = room.deck[room.index];
    if (!card) return null;
    return {
        id: card.id,
        category: card.category,
        difficulty: card.difficulty,
        q: card.q,
        typed: card.typed,
        options: card.options.map((o) => o.text),
    };
}

function standings(room) {
    return [...room.players.values()]
        .map((p) => ({ id: p.id, name: p.name, score: p.score }))
        .sort((a, b) => b.score - a.score);
}

function normalizeArabic(text) {
    return String(text || '')
        .replace(/[\u064B-\u0652\u0670\u0640]/g, '')
        .replace(/[أإآٱ]/g, 'ا')
        .replace(/ى/g, 'ي')
        .replace(/ة/g, 'ه')
        .replace(/\s+/g, ' ')
        .trim();
}

function firstLetter(text) {
    let word = normalizeArabic(text);
    if (word.startsWith('ال')) word = word.slice(2);
    return word.charAt(0);
}

function sameLetter(text, letter) {
    const target = firstLetter(letter);
    const first = firstLetter(text);
    return Boolean(target) && first === target;
}

function currentLetter(room) {
    return room.bus?.letters[room.index] ?? '';
}

function busPlayers(room) {
    return [...room.players.values()].map((p) => ({
        id: p.id,
        name: p.name,
        score: p.score,
        submitted: Boolean(p.busAnswers?.[room.index] && Object.keys(p.busAnswers[room.index]).length > 0),
        host: p.id === room.hostId,
    }));
}

function sanitizeBusAnswers(room, body) {
    const out = {};
    const source = body && typeof body.answers === 'object' && body.answers ? body.answers : {};
    for (const category of room.bus.categories) {
        const value = String(source[category] ?? '').trim().slice(0, 40);
        if (value) out[category] = value;
    }
    return out;
}

function revealBus(room) {
    const letter = currentLetter(room);
    const categories = room.bus.categories;
    const rows = [...room.players.values()].map((p) => {
        const answers = p.busAnswers?.[room.index] ?? {};
        const cells = {};
        for (const category of categories) {
            const text = String(answers[category] ?? '').trim();
            cells[category] = { text, valid: Boolean(text) && judgeBusAnswer(category, text, letter), points: 0, dup: false };
        }
        return { id: p.id, name: p.name, cells, delta: 0, score: p.score };
    });

    for (const category of categories) {
        const groups = new Map();
        for (const row of rows) {
            const cell = row.cells[category];
            if (!cell.valid) continue;
            const key = normalizeArabic(cell.text);
            if (!groups.has(key)) groups.set(key, []);
            groups.get(key).push(row);
        }
        for (const group of groups.values()) {
            const points = group.length > 1 ? BUS_POINTS.duplicate : BUS_POINTS.unique;
            for (const row of group) {
                row.cells[category].points = points;
                row.cells[category].dup = group.length > 1;
            }
        }
    }

    for (const row of rows) {
        let delta = 0;
        for (const category of categories) delta += row.cells[category].points;
        row.delta = delta;
        const player = room.players.get(row.id);
        player.score += delta;
        row.score = player.score;
    }

    room.busReveal = {
        index: room.index,
        letter,
        categories,
        rows: rows.sort((a, b) => b.delta - a.delta),
        stopBy: room.stopBy,
        stopName: room.stopBy ? room.players.get(room.stopBy)?.name ?? '' : '',
        scoring: BUS_POINTS,
    };
    room.status = 'reveal';
    room.updatedAt = Date.now();
}

function busStateFor(room, player) {
    const revealed = room.status === 'reveal' || room.status === 'finished';
    return {
        mode: 'bus',
        code: room.code,
        status: room.status,
        youId: player.id,
        hostId: room.hostId,
        index: room.index,
        total: room.bus.letters.length,
        letter: currentLetter(room),
        categories: room.bus.categories,
        points: BUS_POINTS,
        timerSeconds: room.config.timer || DEFAULT_TIMER,
        timer: room.status === 'question' && room.questionEndsAt
            ? { seconds: room.config.timer || DEFAULT_TIMER, endsAt: room.questionEndsAt, now: Date.now() }
            : null,
        players: busPlayers(room),
        yourAnswers: room.status === 'question' ? (player.busAnswers?.[room.index] ?? {}) : null,
        stopBy: room.stopBy,
        reveal: revealed ? room.busReveal : null,
        left: (room.left || []).map((entry) => entry.name),
        notice: room.notice || null,
        standings: room.status === 'finished' ? standings(room) : null,
    };
}

function stateFor(room, player) {
    if (room.config.mode === 'bus') return busStateFor(room, player);
    const revealed = room.status === 'reveal' || room.status === 'finished';
    const own = player.answers.get(room.index);
    return {
        code: room.code,
        status: room.status,
        youId: player.id,
        hostId: room.hostId,
        index: room.index,
        total: room.deck.length,
        composition: room.composition,
        category: room.config.category,
        categories: room.config.categories || [],
        bet: betRange(room.deck.length),
        defaultBet: defaultBet(room.deck.length),
        usedBets: [...(player.usedBets || [])],
        timerSeconds: room.config.timer || DEFAULT_TIMER,
        timer: room.status === 'question' && room.questionEndsAt
            ? { seconds: room.config.timer || DEFAULT_TIMER, endsAt: room.questionEndsAt, now: Date.now() }
            : null,
        question: room.status === 'lobby' ? null : questionView(room),
        players: publicPlayers(room),
        yourAnswer: own
            ? { bet: own.bet, choiceText: own.choiceText, right: revealed ? own.right : null }
            : null,
        reveal: revealed ? room.reveal : null,
        left: (room.left || []).map((entry) => entry.name),
        notice: room.notice || null,
        standings: room.status === 'finished' ? standings(room) : null,
    };
}

function revealNow(room) {
    const card = room.deck[room.index];
    const rows = [...room.players.values()].map((p) => {
        const answer = p.answers.get(room.index);
        const right = Boolean(answer?.right);
        const delta = answer && right ? answer.bet : 0;
        p.score = settle(p.score, answer?.bet ?? 0, right);
        return {
            id: p.id,
            name: p.name,
            bet: answer?.bet ?? 0,
            choiceText: answer?.choiceText ?? 'خلص الوقت',
            timedOut: !answer,
            right,
            delta,
            score: p.score,
        };
    });
    room.reveal = {
        index: room.index,
        correctText: card.answerText,
        why: card.why,
        source: card.source,
        sourceUrl: card.sourceUrl,
        rows: rows.sort((a, b) => b.delta - a.delta),
    };
    room.status = 'reveal';
    room.updatedAt = Date.now();
}

function everyoneAnswered(room) {
    if (room.players.size === 0) return false;
    for (const player of room.players.values()) {
        if (!player.answers.has(room.index)) return false;
    }
    return true;
}

class HttpError extends Error {
    constructor(status, message) {
        super(message);
        this.status = status;
    }
}

function startQuestionClock(room) {
    room.questionEndsAt = Date.now() + (room.config.timer || DEFAULT_TIMER) * 1000;
}

function applyTimer(room) {
    if (room.status !== 'question') return;
    if (!room.questionEndsAt) return;
    if (Date.now() < room.questionEndsAt) return;
    if (room.config.mode === 'bus') revealBus(room);
    else revealNow(room);
}

function requireRoom(code) {
    sweep();
    const room = rooms.get(String(code || '').toUpperCase());
    if (!room) throw new HttpError(404, 'مفيش غرفة بالكود ده');
    applyTimer(room);
    return room;
}

function requirePlayer(room, body) {
    const player = room.players.get(String(body.playerId || ''));
    if (!player) throw new HttpError(403, 'اللاعب مش في الغرفة دي');
    if (body.token !== player.token) throw new HttpError(403, 'توكن اللاعب غلط');
    return player;
}

function requireHost(room, player) {
    if (player.id !== room.hostId) throw new HttpError(403, 'ده مش صاحب الغرفة');
}

async function readJson(req) {
    const chunks = [];
    let size = 0;
    for await (const chunk of req) {
        size += chunk.length;
        if (size > 64 * 1024) throw new HttpError(413, 'الطلب كبير');
        chunks.push(chunk);
    }
    if (chunks.length === 0) return {};
    try {
        return JSON.parse(Buffer.concat(chunks).toString('utf8'));
    } catch {
        throw new HttpError(400, 'JSON غير صالح');
    }
}

function send(res, status, payload) {
    const body = JSON.stringify(payload);
    res.writeHead(status, {
        'content-type': 'application/json; charset=utf-8',
        'cache-control': 'no-store',
        'access-control-allow-origin': '*',
        'access-control-allow-headers': 'content-type',
        'access-control-allow-methods': 'GET,POST,OPTIONS',
    });
    res.end(body);
}

async function serveStatic(res, pathname) {
    const file = pathname === '/' ? 'index.html' : pathname.replace(/^\/+/, '');
    if (file.includes('..')) throw new HttpError(404, 'not found');
    const target = path.join(PUBLIC_DIR, file);
    try {
        const data = await readFile(target);
        const types = {
            '.js': 'text/javascript; charset=utf-8',
            '.css': 'text/css; charset=utf-8',
            '.webmanifest': 'application/manifest+json; charset=utf-8',
            '.svg': 'image/svg+xml',
            '.png': 'image/png',
            '.jpg': 'image/jpeg',
            '.ico': 'image/x-icon',
        };
        const type = types[path.extname(file)] ?? 'text/html; charset=utf-8';
        res.writeHead(200, { 'content-type': type, 'cache-control': 'no-store' });
        res.end(data);
    } catch {
        throw new HttpError(404, 'not found');
    }
}

export { composeDeck };

export function createServer() {
    return http.createServer(async (req, res) => {
        try {
            const url = new URL(req.url, 'http://localhost');
            const parts = url.pathname.split('/').filter(Boolean);

            if (req.method === 'OPTIONS') {
                send(res, 204, {});
                return;
            }

            // How many rooms are open right now, so a deploy can wait for an empty
            // house instead of wiping someone's round. No codes, no player data.
            if (parts[0] === 'api' && parts[1] === 'rooms-live' && req.method === 'GET') {
                const now = Date.now();
                let live = 0;
                let players = 0;
                let lastActivity = 0;
                for (const room of rooms.values()) {
                    if (now - room.updatedAt > ROOM_TTL_MS) continue;
                    live += 1;
                    players += room.players.size;
                    if (room.updatedAt > lastActivity) lastActivity = room.updatedAt;
                }
                send(res, 200, { live, players, lastActivity: lastActivity || null, checkedAt: now });
                return;
            }

            if (parts[0] === 'api' && parts[1] === 'meta' && req.method === 'GET') {
                const categories = new Map();
                for (const question of questions) {
                    const entry = categories.get(question.category) ?? { count: 0, grid: countGrid([]) };
                    entry.count += 1;
                    const level = entry.grid[question.difficulty] ? question.difficulty : 'other';
                    entry.grid[level][question.kind === 'typed' ? 'typed' : 'choice'] += 1;
                    categories.set(question.category, entry);
                }
                send(res, 200, {
                    total: questions.length,
                    grid: countGrid(questions),
                    categories: [...categories].map(([name, entry]) => ({ name, count: entry.count, grid: entry.grid })),
                    levels: ['mix', 'easy', 'medium', 'hard'],
                    roundSizes: ROUND_SIZES,
                    timers: TIMER_OPTIONS,
                    defaultTimer: DEFAULT_TIMER,
                    startScore: 20,
                });
                return;
            }

            if (parts[0] === 'api' && parts[1] === 'rooms' && parts.length === 2 && req.method === 'POST') {
                const body = await readJson(req);
                const name = String(body.name || '').trim().slice(0, 24) || 'اللاعب 1';
                const mode = body.mode === 'bus' ? 'bus' : 'quiz';
                const known = new Set(questions.map((q) => q.category));
                const sections = Array.isArray(body.categories)
                    ? [...new Set(body.categories.map((name) => String(name)).filter((name) => known.has(name)))].slice(0, MAX_SECTIONS)
                    : [];
                const config = {
                    mode,
                    category: sections.length === 0 ? (body.category || 'all') : (sections.length === 1 ? sections[0] : 'mix'),
                    categories: sections,
                    level: body.level || 'mix',
                    size: Number(body.size) || 20,
                    rounds: BUS_ROUND_CHOICES.includes(Number(body.rounds)) ? Number(body.rounds) : 10,
                    timer: TIMER_OPTIONS.includes(Number(body.timer)) ? Number(body.timer) : DEFAULT_TIMER,
                    ids: Array.isArray(body.ids) ? body.ids : undefined,
                };
                let deck = [];
                let composition = null;
                let bus = null;
                if (mode === 'bus') {
                    bus = { letters: shuffle(usableBusLetters()).slice(0, config.rounds), categories: BUS_CATEGORIES.slice() };
                    composition = { asked: { size: config.rounds }, got: { total: config.rounds }, notes: [] };
                } else {
                    const built = buildDeck(config);
                    deck = built.deck;
                    composition = built.composition;
                    if (deck.length === 0) throw new HttpError(400, 'مفيش أسئلة بالاختيار ده');
                }
                const code = newCode();
                const host = { id: randomUUID(), name, token: newToken(), score: mode === 'bus' ? 0 : 20, answers: new Map(), busAnswers: {}, usedBets: new Set() };
                const room = {
                    code,
                    createdAt: Date.now(),
                    updatedAt: Date.now(),
                    hostId: host.id,
                    status: 'lobby',
                    config,
                    deck,
                    composition,
                    bus,
                    index: 0,
                    questionEndsAt: null,
                    stopBy: null,
                    players: new Map([[host.id, host]]),
                    reveal: null,
                    busReveal: null,
                };
                rooms.set(code, room);
                send(res, 201, { code, playerId: host.id, token: host.token, state: stateFor(room, host) });
                return;
            }

            if (parts[0] === 'api' && parts[1] === 'rooms' && parts[3]) {
                const room = requireRoom(parts[2]);
                const action = parts[3];

                if (action === 'state' && req.method === 'GET') {
                    const playerId = url.searchParams.get('playerId');
                    const token = url.searchParams.get('token');
                    const player = requirePlayer(room, { playerId, token });
                    send(res, 200, stateFor(room, player));
                    return;
                }

                if (action === 'join' && req.method === 'POST') {
                    const body = await readJson(req);
                    if (room.status !== 'lobby') throw new HttpError(409, 'اللعبة بدأت بالفعل');
                    const name = String(body.name || '').trim().slice(0, 24) || `لاعب ${room.players.size + 1}`;
                    const player = { id: randomUUID(), name, token: newToken(), score: room.config.mode === 'bus' ? 0 : 20, answers: new Map(), busAnswers: {}, usedBets: new Set() };
                    room.players.set(player.id, player);
                    room.updatedAt = Date.now();
                    send(res, 200, { code: room.code, playerId: player.id, token: player.token, state: stateFor(room, player) });
                    return;
                }

                if (action === 'start' && req.method === 'POST') {
                    const body = await readJson(req);
                    const player = requirePlayer(room, body);
                    requireHost(room, player);
                    if (room.status !== 'lobby') throw new HttpError(409, 'اللعبة بدأت بالفعل');
                    room.status = 'question';
                    room.index = 0;
                    room.reveal = null;
                    room.busReveal = null;
                    room.stopBy = null;
                    for (const p of room.players.values()) p.usedBets = new Set();
                    startQuestionClock(room);
                    room.updatedAt = Date.now();
                    send(res, 200, stateFor(room, player));
                    return;
                }

                if (action === 'bus-answers' && req.method === 'POST') {
                    const body = await readJson(req);
                    const player = requirePlayer(room, body);
                    if (room.config.mode !== 'bus') throw new HttpError(409, 'الغرفة دي مش أتوبيس كومبليت');
                    if (room.status !== 'question') throw new HttpError(409, 'مش وقت الإجابة دلوقتي');
                    player.busAnswers[room.index] = sanitizeBusAnswers(room, body);
                    room.updatedAt = Date.now();
                    send(res, 200, stateFor(room, player));
                    return;
                }

                if (action === 'stop' && req.method === 'POST') {
                    const body = await readJson(req);
                    const player = requirePlayer(room, body);
                    if (room.config.mode !== 'bus') throw new HttpError(409, 'الغرفة دي مش أتوبيس كومبليت');
                    if (room.status !== 'question') throw new HttpError(409, 'الجولة دي خلصت بالفعل');
                    player.busAnswers[room.index] = sanitizeBusAnswers(room, body);
                    if (!room.stopBy) room.stopBy = player.id;
                    revealBus(room);
                    send(res, 200, stateFor(room, player));
                    return;
                }

                if (action === 'leave' && req.method === 'POST') {
                    const body = await readJson(req);
                    const player = requirePlayer(room, body);
                    const wasHost = player.id === room.hostId;
                    room.players.delete(player.id);
                    room.left = [...(room.left || []), { id: player.id, name: player.name }];
                    room.updatedAt = Date.now();

                    let newHostName = null;
                    if (wasHost && room.players.size > 0) {
                        const next = [...room.players.values()][0];
                        room.hostId = next.id;
                        newHostName = next.name;
                    }

                    if (room.players.size === 0) {
                        rooms.delete(room.code);
                        send(res, 200, { left: true, closed: true });
                        return;
                    }

                    if (room.status === 'question') {
                        if (room.config.mode === 'bus') {
                            const waiting = [...room.players.values()].some((p) => !p.busAnswers?.[room.index]);
                            if (!waiting) revealBus(room);
                        } else if (everyoneAnswered(room)) {
                            revealNow(room);
                        }
                    }

                    room.notice = newHostName
                        ? { type: 'host', name: player.name, newHost: newHostName, at: Date.now() }
                        : { type: 'left', name: player.name, at: Date.now() };
                    send(res, 200, { left: true, closed: false });
                    return;
                }

                if (action === 'answer' && req.method === 'POST') {
                    const body = await readJson(req);
                    const player = requirePlayer(room, body);
                    if (room.config.mode === 'bus') throw new HttpError(409, 'الغرفة دي أتوبيس كومبليت');
                    if (room.status !== 'question') throw new HttpError(409, 'مش وقت الإجابة دلوقتي');
                    if (player.answers.has(room.index)) throw new HttpError(409, 'انت جاوبت السؤال ده بالفعل');
                    const card = room.deck[room.index];
                    const bet = Number(body.bet);
                    if (!validBet(room.deck.length, bet)) {
                        throw new HttpError(400, `الرهان لازم يكون من 1 لـ ${room.deck.length}`);
                    }
                    if (!player.usedBets) player.usedBets = new Set();
                    if (player.usedBets.has(bet)) {
                        throw new HttpError(409, 'الرقم ده لعبته في الجولة دي، اختار رقم تاني');
                    }

                    let right = false;
                    let choiceText = '';
                    if (card.typed) {
                        const text = String(body.text || '').trim();
                        if (!text) throw new HttpError(400, 'اكتب إجابتك الأول');
                        right = matchesTyped(text, card.accepts);
                        choiceText = text;
                    } else {
                        const optionIndex = Number(body.optionIndex);
                        const option = card.options[optionIndex];
                        if (!option) throw new HttpError(400, 'اختار إجابة من الاختيارات');
                        right = option.correct;
                        choiceText = option.text;
                    }
                    player.answers.set(room.index, { bet, right, choiceText, at: Date.now() });
                    player.usedBets.add(bet);
                    room.updatedAt = Date.now();
                    if (everyoneAnswered(room)) revealNow(room);
                    send(res, 200, stateFor(room, player));
                    return;
                }

                if (action === 'next' && req.method === 'POST') {
                    const body = await readJson(req);
                    const player = requirePlayer(room, body);
                    requireHost(room, player);
                    if (room.status !== 'reveal') throw new HttpError(409, 'لسه مفيش كشف للإجابات');
                    const total = room.config.mode === 'bus' ? room.bus.letters.length : room.deck.length;
                    if (room.index + 1 >= total) {
                        room.status = 'finished';
                        room.updatedAt = Date.now();
                        send(res, 200, stateFor(room, player));
                        return;
                    }
                    room.index += 1;
                    room.status = 'question';
                    room.reveal = null;
                    room.stopBy = null;
                    startQuestionClock(room);
                    room.updatedAt = Date.now();
                    send(res, 200, stateFor(room, player));
                    return;
                }
            }

            if (parts[0] === 'api') throw new HttpError(404, 'مفيش المسار ده');
            await serveStatic(res, url.pathname);
        } catch (error) {
            const status = error instanceof HttpError ? error.status : 500;
            send(res, status, { error: error.message || 'خطأ غير متوقع' });
        }
    });
}

if (process.argv[1] === fileURLToPath(import.meta.url)) {
    const port = Number(process.env.PORT) || 8787;
    const server = createServer();
    server.listen(port, () => {
        console.log(`quiz room server on http://localhost:${port} (${questions.length} questions)`);
    });
}
