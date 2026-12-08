// Checks the أتوبيس كومبليت mode: same room/code flow, a letter per round,
// ستوب from the first player, scoring per category, duplicates, the timer
// ending a round, and the shared reveal.
//
// Run: node bus-test.mjs

import { readFileSync } from 'node:fs';
import { createServer } from './server.mjs';

const WORDS = JSON.parse(readFileSync(new URL('./data/bus-words.json', import.meta.url), 'utf8')).categories;

const server = createServer();
await new Promise((resolve) => server.listen(0, resolve));
const base = `http://127.0.0.1:${server.address().port}`;

let failures = 0;
function check(name, ok, detail = '') {
    if (ok) console.log(`  ok   ${name}`);
    else { failures += 1; console.log(`  FAIL ${name}${detail ? ` — ${detail}` : ''}`); }
}

async function api(method, url, body) {
    const response = await fetch(`${base}${url}`, {
        method,
        headers: body ? { 'content-type': 'application/json' } : undefined,
        body: body ? JSON.stringify(body) : undefined,
    });
    return { status: response.status, body: await response.json() };
}

const host = await api('POST', '/api/rooms', { name: 'محمد', mode: 'bus', rounds: 5, timer: 15 });
const code = host.body.code;
const guest = await api('POST', `/api/rooms/${code}/join`, { name: 'نور' });
const hAuth = { playerId: host.body.playerId, token: host.body.token };
const gAuth = { playerId: guest.body.playerId, token: guest.body.token };

check('الغرفة اتفتحت على وضع الأتوبيس', host.body.state.mode === 'bus');
check('عدد الحروف 5', host.body.state.total === 5, `${host.body.state.total}`);
check('الخانات الستة موجودة', host.body.state.categories.length === 6, JSON.stringify(host.body.state.categories));
check('البداية من صفر في الأتوبيس', host.body.state.players[0].score === 0);

await api('POST', `/api/rooms/${code}/start`, hAuth);
const started = await api('GET', `/api/rooms/${code}/state?playerId=${hAuth.playerId}&token=${hAuth.token}`);
const letter = started.body.letter;
check('الحرف ظهر', typeof letter === 'string' && letter.length === 1, letter);
check('التايمر شغال على الحرف', started.body.timer?.seconds === 15 && started.body.timer.endsAt > Date.now());

const cats = started.body.categories;

// real words from the dictionary, for the letter this round drew
const key = letter === 'أ' ? 'ا' : letter;
const words = (cat, index) => {
    const list = WORDS[cat]?.[key] ?? [];
    return list[index % Math.max(1, list.length)] ?? '';
};

// The room treats two answers as duplicates when they match after Arabic
// normalization (ة/ه, أ/ا, ى/ي, diacritics), so the expectation must too.
function normArabic(text) {
    return String(text || '')
        .replace(/[\u064B-\u0652\u0670\u0640]/g, '')
        .replace(/[أإآٱ]/g, 'ا')
        .replace(/ى/g, 'ي')
        .replace(/ة/g, 'ه')
        .replace(/\s+/g, ' ')
        .trim();
}
const hostAnswers = {};
const guestAnswers = {};
// Work out what the room should score, so the test holds whatever letter is drawn:
// a category where the letter has only one word cannot produce two different answers.
const expected = { host: 0, guest: 0 };
const addCell = (who, points) => { expected[who] += points; };
cats.forEach((cat, index) => {
    if (index === 0) {
        hostAnswers[cat] = words(cat, 0);
        guestAnswers[cat] = words(cat, 0);
        addCell('host', 5); addCell('guest', 5);                       // duplicate
    } else if (index === 1) {
        hostAnswers[cat] = words(cat, 0);
        guestAnswers[cat] = `${letter}ززز`;
        addCell('host', 10);                                           // guest: fake word, right letter
    } else if (index === 2) {
        hostAnswers[cat] = words(cat, 0);
        addCell('host', 10);                                           // guest empty
    } else {
        const hostWord = words(cat, 0);
        const guestWord = words(cat, 1);
        hostAnswers[cat] = hostWord;
        guestAnswers[cat] = guestWord;
        const same = normArabic(hostWord) === normArabic(guestWord);
        addCell('host', same ? 5 : 10);
        addCell('guest', same ? 5 : 10);
    }
});

await api('POST', `/api/rooms/${code}/bus-answers`, { ...hAuth, answers: hostAnswers });
await api('POST', `/api/rooms/${code}/bus-answers`, { ...gAuth, answers: guestAnswers });
const beforeStop = await api('GET', `/api/rooms/${code}/state?playerId=${gAuth.playerId}&token=${gAuth.token}`);
check('قبل ستوب الكشف لسه مستخبي', beforeStop.body.status === 'question' && beforeStop.body.reveal === null);
check('اللاعب التاني باين إنه بيكتب', beforeStop.body.players.find((p) => p.name === 'نور').submitted === true);

const stopped = await api('POST', `/api/rooms/${code}/stop`, { ...gAuth, answers: guestAnswers });
check('ستوب قفل الجولة', stopped.body.status === 'reveal', stopped.body.status);
check('اللي قال ستوب هو نور', stopped.body.reveal.stopName === 'نور', stopped.body.reveal.stopName);

const rows = stopped.body.reveal.rows;
const hostRow = rows.find((row) => row.name === 'محمد');
const guestRow = rows.find((row) => row.name === 'نور');
check('الخانة الفريدة بـ 10 نقط', hostRow.cells[cats[1]].points === 10, JSON.stringify(hostRow.cells[cats[1]]));
check('الخانة المكررة بـ 5 نقط للاتنين', hostRow.cells[cats[0]].points === 5 && guestRow.cells[cats[0]].points === 5, `${hostRow.cells[cats[0]].points}/${guestRow.cells[cats[0]].points}`);
check('المكرر متعلّم', hostRow.cells[cats[0]].dup === true);
check('اللي مش بنفس الحرف صفر', guestRow.cells[cats[1]].points === 0);
check('كلمة غلط بتبدأ بالحرف بتتحسب غلط', guestRow.cells[cats[1]].valid === false, JSON.stringify(guestRow.cells[cats[1]]));
check('الكلمة الحقيقية بتتحسب صح', hostRow.cells[cats[1]].valid === true, JSON.stringify(hostRow.cells[cats[1]]));
check('الخانة الفاضية صفر', guestRow.cells[cats[2]].points === 0);
check(`محمد خد ${expected.host} نقطة`, hostRow.delta === expected.host, `${hostRow.delta}`);
check(`نور خدت ${expected.guest} نقطة`, guestRow.delta === expected.guest, `${guestRow.delta}`);
check('الرصيد اتحدث', hostRow.score === expected.host && guestRow.score === expected.guest, `${hostRow.score}/${guestRow.score}`);

const guestView = await api('GET', `/api/rooms/${code}/state?playerId=${gAuth.playerId}&token=${gAuth.token}`);
check('الشاشتين شايفين نفس الكشف', JSON.stringify(guestView.body.reveal) === JSON.stringify(stopped.body.reveal));

const notHost = await api('POST', `/api/rooms/${code}/next`, gAuth);
check('مش صاحب الغرفة ما ينقلش', notHost.status === 403);

const next = await api('POST', `/api/rooms/${code}/next`, hAuth);
check('الحرف اللي بعده اتفتح', next.body.index === 1 && next.body.status === 'question', `${next.body.index}/${next.body.status}`);
check('حرف جديد', next.body.letter !== letter);

const waitMs = Math.max(0, next.body.timer.endsAt - Date.now()) + 1200;
await new Promise((resolve) => setTimeout(resolve, waitMs));
const timedOut = await api('GET', `/api/rooms/${code}/state?playerId=${hAuth.playerId}&token=${hAuth.token}`);
check('الوقت خلص والكشف ظهر لوحده', timedOut.body.status === 'reveal', timedOut.body.status);
check('من غير ستوب محدش خد نقط', timedOut.body.reveal.rows.every((row) => row.delta === 0), JSON.stringify(timedOut.body.reveal.rows.map((r) => r.delta)));
check('الرصيد زي ما هو بعد الوقت', timedOut.body.reveal.rows.find((r) => r.name === 'محمد').score === expected.host);

for (let i = 0; i < 8; i += 1) {
    const now = await api('GET', `/api/rooms/${code}/state?playerId=${hAuth.playerId}&token=${hAuth.token}`);
    if (now.body.status === 'finished') break;
    const step = await api('POST', `/api/rooms/${code}/next`, hAuth);
    if (step.body.status === 'question') await api('POST', `/api/rooms/${code}/stop`, { ...hAuth, answers: {} });
}
const finished = await api('GET', `/api/rooms/${code}/state?playerId=${hAuth.playerId}&token=${hAuth.token}`);
check('الجولة خلصت والترتيب ظاهر', finished.body.status === 'finished' && Array.isArray(finished.body.standings), `${finished.body.status}`);

server.close();
console.log(failures === 0 ? '\nكل اختبارات الأتوبيس تمام' : `\n${failures} غلط`);
process.exit(failures === 0 ? 0 : 1);
