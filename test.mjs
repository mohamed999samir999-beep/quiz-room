// End-to-end checks for the room server: create, join, hidden answers,
// reveal together, scoring, next question, typed answers, standings.
//
// Run: node test.mjs

import { readFile } from 'node:fs/promises';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { createServer } from './server.mjs';

const HERE = path.dirname(fileURLToPath(import.meta.url));
const bank = JSON.parse(await readFile(path.join(HERE, 'questions.json'), 'utf8'));
const byId = new Map(bank.map((q) => [q.id, q]));

const server = createServer();
await new Promise((resolve) => server.listen(0, resolve));
const base = `http://127.0.0.1:${server.address().port}`;

let failures = 0;
let passes = 0;

function check(name, ok, detail = '') {
    if (ok) {
        passes += 1;
        console.log(`  ok   ${name}`);
    } else {
        failures += 1;
        console.log(`  FAIL ${name}${detail ? ` — ${detail}` : ''}`);
    }
}

async function api(method, url, body) {
    const response = await fetch(`${base}${url}`, {
        method,
        headers: body ? { 'content-type': 'application/json' } : undefined,
        body: body ? JSON.stringify(body) : undefined,
    });
    const text = await response.text();
    let json = null;
    try {
        json = text ? JSON.parse(text) : null;
    } catch {
        json = { raw: text };
    }
    return { status: response.status, body: json };
}

const create = (body) => api('POST', '/api/rooms', body);
const join = (code, body) => api('POST', `/api/rooms/${code}/join`, body);
const start = (code, body) => api('POST', `/api/rooms/${code}/start`, body);
const answer = (code, body) => api('POST', `/api/rooms/${code}/answer`, body);
const next = (code, body) => api('POST', `/api/rooms/${code}/next`, body);
const state = (code, player) => api('GET', `/api/rooms/${code}/state?playerId=${player.playerId}&token=${player.token}`);

const preferredChoiceIds = ['geo-redsea', 'geo-katrine', 'geo-kilimanjaro', 'geo-delta', 'af-firstworldcup', 'af-stadium', 'kf-egypt-1934-scorer', 'af-salah-from'];
const choiceIds = preferredChoiceIds.filter((id) => byId.get(id) && byId.get(id).kind !== 'typed').slice(0, 4);
if (choiceIds.length < 4) throw new Error('محتاجين 4 أسئلة اختيارات على الأقل للاختبار');

function correctIndex(cardView) {
    const question = byId.get(cardView.id);
    return cardView.options.indexOf(question.options[question.answer]);
}

console.log('\n1. إنشاء غرفة وكود جديد');
const roomA = await create({ name: 'محمد', size: choiceIds.length, ids: choiceIds });
check('الغرفة اتعملت', roomA.status === 201, JSON.stringify(roomA.body));
const codeA = roomA.body.code;
check('الكود 6 أرقام بس', /^[0-9]{6}$/.test(codeA), codeA);
const roomB = await create({ name: 'حد تاني', size: 5, ids: choiceIds });
check('كل غرفة بتاخد كود مختلف', roomB.body.code !== codeA, `${codeA} / ${roomB.body.code}`);
check('الغرفة بتبدأ في اللوبي', roomA.body.state.status === 'lobby');

console.log('\n2. الرهان من 1 لطول الجولة');
const ladder = await create({ name: 'اختبار', size: 20, category: 'all', level: 'mix' });
check('جولة 20: الرهان من 1 لـ 20', ladder.body.state.bet.min === 1 && ladder.body.state.bet.max === 20, JSON.stringify(ladder.body.state.bet));
check('جولة 20 سؤال فيها 20 سؤال', ladder.body.state.total === 20, `${ladder.body.state.total}`);
const ladder50 = await create({ name: 'اختبار', size: 50, category: 'all', level: 'mix' });
check('جولة 50: الرهان من 1 لـ 50', ladder50.body.state.bet.max === 50 && ladder50.body.state.total === 50, JSON.stringify(ladder50.body.state.bet));
const ladder100 = await create({ name: 'اختبار', size: 100, category: 'all', level: 'mix' });
check('جولة 100: الرهان من 1 لـ 100', ladder100.body.state.bet.max === 100, JSON.stringify(ladder100.body.state.bet));

console.log('\n2b. تكوين الجولة 40/40/20 وخُمس إجابة مكتوبة');
const mix20 = await create({ name: 'اختبار', size: 20, category: 'all', level: 'mix' });
const comp = mix20.body.state.composition;
check('20 سؤال = 8 سهل + 8 متوسط + 4 صعب', comp.got.easy === 8 && comp.got.medium === 8 && comp.got.hard === 4, JSON.stringify(comp.got));
check('خُمس الأسئلة إجابة مكتوبة', comp.got.typed === 4, `${comp.got.typed}`);
check('مفيش ملاحظات ناقصة على الكل', comp.notes.length === 0, JSON.stringify(comp.notes));
const mix50 = await create({ name: 'اختبار', size: 50, category: 'all', level: 'mix' });
const comp50 = mix50.body.state.composition;
check('50 سؤال = 20 سهل + 20 متوسط + 10 صعب', comp50.got.easy === 20 && comp50.got.medium === 20 && comp50.got.hard === 10, JSON.stringify(comp50.got));
check('50 سؤال فيهم 10 إجابة مكتوبة', comp50.got.typed === 10, `${comp50.got.typed}`);
const mix100 = await create({ name: 'اختبار', size: 100, category: 'all', level: 'mix' });
const comp100 = mix100.body.state.composition;
check('جولة 100 بتاخد 100 سؤال', comp100.got.total === 100, `${comp100.got.total}`);
check('جولة 100 بتتكوّن كاملة من غير نقص', comp100.got.easy === 40 && comp100.got.medium === 40 && comp100.got.hard === 20, JSON.stringify(comp100.got));
const catCounts = Object.entries(bank.reduce((acc, q) => { acc[q.category] = (acc[q.category] || 0) + 1; return acc; }, {}))
    .sort((a, b) => a[1] - b[1]);
const thinCategory = catCounts[0][0];
const thin = await create({ name: 'اختبار', size: 30, category: thinCategory, level: 'mix' });
const thinComp = thin.body.state.composition;
if (catCounts[0][1] < 30) {
    check('قسم صغير بيتكمل وبقول ليه', thinComp.got.total < 30 && thinComp.got.total > 0 && thinComp.notes.some(n => n.includes('القسم ده فيه')), JSON.stringify(thinComp));
} else {
    check('مفيش قسم أقل من 30 سؤال، فالقسم الأصغر بيكمل 30', thinComp.got.total === 30, JSON.stringify(thinComp.got));
}
const oneLevel = await create({ name: 'اختبار', size: 20, category: 'all', level: 'hard' });
check('لما يختار صعب بس الجولة كلها صعبة', oneLevel.body.state.composition.got.hard === 20 && oneLevel.body.state.composition.got.easy === 0, JSON.stringify(oneLevel.body.state.composition.got));

console.log('\n2c. اختيار أكتر من قسم في نفس الجولة');
const two = await create({ name: 'اختبار', size: 20, categories: ['دين', 'طقس'], level: 'mix' });
check('غرفة بقسمين بتتعمل', two.status === 201, JSON.stringify(two.body).slice(0, 160));
check('الغرفة عارفة القسمين', JSON.stringify(two.body.state.categories) === JSON.stringify(['دين', 'طقس']), JSON.stringify(two.body.state.categories));
check('طول الجولة 20 من القسمين', two.body.state.total === 20, `${two.body.state.total}`);
const twoSeen = [];
let twoView = (await start(two.body.code, two.body)).body;
for (let step = 0; step < 20; step += 1) {
    const card = twoView.question;
    const question = byId.get(card.id);
    twoSeen.push(card.category);
    if (question.kind === 'typed') {
        await answer(two.body.code, { playerId: two.body.playerId, token: two.body.token, bet: step + 1, text: question.options[question.answer] });
    } else {
        await answer(two.body.code, { playerId: two.body.playerId, token: two.body.token, bet: step + 1, optionIndex: card.options.indexOf(question.options[question.answer]) });
    }
    if (step < 19) twoView = (await next(two.body.code, two.body)).body;
}
check('كل أسئلة الجولة من القسمين المختارين', twoSeen.every((name) => name === 'دين' || name === 'طقس'), JSON.stringify(twoSeen));
check('الجولة بتخلط القسمين', new Set(twoSeen).size === 2, JSON.stringify(twoSeen));
const capped = await create({ name: 'اختبار', size: 20, categories: ['معلومات عامة', 'دين', 'فلك', 'حيوانات', 'جغرافيا'], level: 'mix' });
check('أكتر من 4 أقسام بيتقص لـ 4', capped.body.state.categories.length === 4, JSON.stringify(capped.body.state.categories));
const oneSection = await create({ name: 'اختبار', size: 20, categories: ['دين'], level: 'mix' });
check('قسم واحد زي الأول بالظبط', oneSection.body.state.category === 'دين' && oneSection.body.state.total === 20, JSON.stringify({ category: oneSection.body.state.category, total: oneSection.body.state.total }));
const legacy = await create({ name: 'اختبار', size: 20, category: 'دين', level: 'mix' });
check('الطلب القديم بقسم واحد لسه شغال', legacy.status === 201 && legacy.body.state.total === 20, JSON.stringify(legacy.body.state.categories));

console.log('\n3. الدخول بالكود');
const wrong = await join('ZZZZZZ', { name: 'محدش' });
check('كود غلط بيترفض', wrong.status === 404);
const p2 = await join(codeA, { name: 'سارة' });
const p3 = await join(codeA, { name: 'كريم' });
check('لاعبين دخلوا بالكود', p2.status === 200 && p3.status === 200);
const lobby = await state(codeA, roomA.body);
check('صاحب الغرفة شايف 3 لاعبين', lobby.body.players.length === 3, `${lobby.body.players.length}`);
check('اللاعب مش صاحب الغرفة ما يقدرش يبدأ', (await start(codeA, p2.body)).status === 403);

console.log('\n4. البداية والسؤال الأول');
const started = await start(codeA, roomA.body);
check('اللعبة بدأت', started.body.status === 'question', started.body.status);
const q1 = started.body.question;
check('السؤال الأول ظاهر', Boolean(q1?.q), JSON.stringify(q1));
check('مفيش إجابات مسربة جوه السؤال', !('accepts' in (q1 ?? {})) && !('answerText' in (q1 ?? {})) && !('why' in (q1 ?? {})));

const roundLength = started.body.total;
const betBig = roundLength;
const betSmall = 1;
const betMid = Math.min(7, roundLength - 1);

console.log('\n5. الإجابات مخفية لحد ما الكل يجاوب');
const p1Answer = await answer(codeA, {
    playerId: roomA.body.playerId,
    token: roomA.body.token,
    bet: betBig,
    optionIndex: correctIndex(q1),
});
check('أول لاعب جاوب', p1Answer.status === 200, JSON.stringify(p1Answer.body));
check('الغرفة لسه مستخبية', p1Answer.body.status === 'question', p1Answer.body.status);
check('اللي جاوب شايف رهانه', p1Answer.body.yourAnswer?.bet === betBig);
check('اللي جاوب مش شايف لو صح ولا غلط', p1Answer.body.yourAnswer?.right === null);
const p2View = await state(codeA, p2.body);
check('لاعب تاني شايف إن الأول جاوب', p2View.body.players.find((p) => p.id === roomA.body.playerId)?.answered === true);
check('لاعب تاني مش شايف كشف', p2View.body.reveal === null && p2View.body.yourAnswer === null);
const leaked = p2View.body.players.some((p) => 'bet' in p || 'choiceText' in p || 'right' in p);
check('مفيش رهان أو إجابة مسربة للاعبين التانيين', leaked === false, JSON.stringify(p2View.body.players));
check('إجابة مكررة بترفض', (await answer(codeA, { playerId: roomA.body.playerId, token: roomA.body.token, bet: betBig, optionIndex: 0 })).status === 409);
check('رهان أكبر من طول الجولة بيرفض', (await answer(codeA, { playerId: p2.body.playerId, token: p2.body.token, bet: roundLength + 1, optionIndex: 0 })).status === 400);
check('رهان صفر بيرفض', (await answer(codeA, { playerId: p2.body.playerId, token: p2.body.token, bet: 0, optionIndex: 0 })).status === 400);
check('رهان بكسر بيرفض', (await answer(codeA, { playerId: p2.body.playerId, token: p2.body.token, bet: 2.5, optionIndex: 0 })).status === 400);
check('رهان 999 بيرفض', (await answer(codeA, { playerId: p2.body.playerId, token: p2.body.token, bet: 999, optionIndex: 0 })).status === 400);
check('إجابة من غير اختيار بترفض', (await answer(codeA, { playerId: p2.body.playerId, token: p2.body.token, bet: betSmall })).status === 400);

const wrongIndex = (correctIndex(q1) + 1) % q1.options.length;
const p2Answer = await answer(codeA, { playerId: p2.body.playerId, token: p2.body.token, bet: betSmall, optionIndex: wrongIndex });
check('تاني لاعب جاوب غلط', p2Answer.body.status === 'question', p2Answer.body.status);
const p3Answer = await answer(codeA, { playerId: p3.body.playerId, token: p3.body.token, bet: betMid, optionIndex: correctIndex(q1) });
check('الكشف بيحصل لما آخر لاعب يجاوب', p3Answer.body.status === 'reveal', p3Answer.body.status);

console.log('\n6. الكشف مع بعض');
const reveal = p3Answer.body.reveal;
check('كل اللاعبين في الكشف', reveal?.rows.length === 3, `${reveal?.rows.length}`);
check('الإجابة الصح ظاهرة', reveal.correctText === byId.get(q1.id).options[byId.get(q1.id).answer]);
const row1 = reveal.rows.find((r) => r.name === 'محمد');
const row2 = reveal.rows.find((r) => r.name === 'سارة');
const row3 = reveal.rows.find((r) => r.name === 'كريم');
check('رهانات كل اللاعبين ظاهرة', row1.bet === betBig && row2.bet === betSmall && row3.bet === betMid, `${row1.bet}/${row2.bet}/${row3.bet}`);
check('النقط اتوزعت صح', row1.delta === betBig && row2.delta === 0 && row3.delta === betMid, `${row1.delta}/${row2.delta}/${row3.delta}`);
check('الرصيد اتحدث صح والغلط مش بيخصم', row1.score === 20 + betBig && row2.score === 20 && row3.score === 20 + betMid, `${row1.score}/${row2.score}/${row3.score}`);
const p2Reveal = await state(codeA, p2.body);
check('كل اللاعبين شايفين نفس الكشف', p2Reveal.body.reveal?.rows.length === 3 && p2Reveal.body.status === 'reveal');
check('إجابة الغلط باينة في الكشف', p2Reveal.body.reveal.rows.find((r) => r.name === 'سارة').right === false);
check('مش صاحب الغرفة ما يقدرش ينقل', (await next(codeA, p2.body)).status === 403);

console.log('\n7. الجولة بتكمل وتخلص بالترتيب');
const q2 = await next(codeA, roomA.body);
check('انتقل للسؤال التاني', q2.body.status === 'question' && q2.body.index === 1, `${q2.body.status}/${q2.body.index}`);
for (let guard = 0; guard < 12; guard += 1) {
    const view = await state(codeA, roomA.body);
    if (view.body.status === 'finished') break;
    if (view.body.status === 'reveal') {
        await next(codeA, roomA.body);
        continue;
    }
    for (const player of [roomA.body, p2.body, p3.body]) {
        const current = await state(codeA, player);
        if (current.body.status !== 'question' || current.body.yourAnswer) continue;
        const card = current.body.question;
        const usedNow = new Set(current.body.usedBets || []);
        let stepBet = 1;
        while (usedNow.has(stepBet) && stepBet < view.body.bet.max) stepBet += 1;
        if (byId.get(card.id).kind === 'typed') {
            await answer(codeA, { playerId: player.playerId, token: player.token, bet: stepBet, text: 'مش عارف' });
        } else {
            await answer(codeA, { playerId: player.playerId, token: player.token, bet: stepBet, optionIndex: correctIndex(card) });
        }
    }
}
const finished = await state(codeA, roomA.body);
check('الجولة خلصت', finished.body.status === 'finished', finished.body.status);
check('الترتيب ظاهر ومرتب', Array.isArray(finished.body.standings) && finished.body.standings.length === 3
    && finished.body.standings[0].score >= finished.body.standings[2].score, JSON.stringify(finished.body.standings));

console.log('\n8. الإجابة المكتوبة');
const typedRoom = await create({ name: 'محمد', size: 1, ids: ['gk-cairo'] });
const typedStart = await start(typedRoom.body.code, typedRoom.body);
const typedCard = typedStart.body.question;
check('سؤال الإجابة المكتوبة مالوش اختيارات', typedCard.typed === true && typedCard.options.length === 0, JSON.stringify(typedCard));
check('السؤال مش مسرب الإجابات المقبولة', !('accepts' in typedCard));
check('إجابة مكتوبة صح بمعنى قريب بتتقبل', (await answer(typedRoom.body.code, { playerId: typedRoom.body.playerId, token: typedRoom.body.token, bet: 1, text: 'القاهره' })).body.reveal?.rows[0].right === true);

const typedWrongRoom = await create({ name: 'محمد', size: 1, ids: ['gk-cairo'] });
await start(typedWrongRoom.body.code, typedWrongRoom.body);
const emptyTyped = await answer(typedWrongRoom.body.code, { playerId: typedWrongRoom.body.playerId, token: typedWrongRoom.body.token, bet: 1, text: '  ' });
check('الإجابة المكتوبة الفاضية بتترفض', emptyTyped.status === 400, `${emptyTyped.status}`);
const typedWrong = await answer(typedWrongRoom.body.code, { playerId: typedWrongRoom.body.playerId, token: typedWrongRoom.body.token, bet: 1, text: 'الجيزة' });
check('إجابة مكتوبة غلط بتتحسب غلط', typedWrong.body.reveal?.rows[0].right === false, JSON.stringify(typedWrong.body.reveal?.rows));
check('الإجابة الغلط مش بتنقص الرصيد', typedWrong.body.reveal?.rows[0].score === 20, `${typedWrong.body.reveal?.rows[0].score}`);

console.log('\n9. الأمان والحالة');
check('استعلام بحالة غلط بيرفض', (await api('GET', `/api/rooms/${codeA}/state?playerId=${roomA.body.playerId}&token=bad`)).status === 403);
check('الغرفة مش بتتقري من غير توكن', (await api('GET', `/api/rooms/${codeA}/state`)).status === 403);

console.log('\n10. الخروج في نص الجولة');
const leaveRoom = await create({ name: 'سامي', size: choiceIds.length, ids: choiceIds });
const leaveCode = leaveRoom.body.code;
const leaveHost = { playerId: leaveRoom.body.playerId, token: leaveRoom.body.token };
const leaveJoined = await join(leaveCode, { name: 'منى' });
const leaveGuest = { playerId: leaveJoined.body.playerId, token: leaveJoined.body.token };
const leaveStarted = await start(leaveCode, leaveHost);
await answer(leaveCode, { ...leaveHost, bet: 1, optionIndex: correctIndex(leaveStarted.body.question) });
const waiting = (await state(leaveCode, leaveGuest)).body;
check('التاني لسه مجاوبش والجولة مستنية', waiting.status === 'question', waiting.status);
const guestLeft = await api('POST', `/api/rooms/${leaveCode}/leave`, leaveGuest);
check('الخروج بيرجع نجاح', guestLeft.status === 200 && guestLeft.body.left === true, `${guestLeft.status}`);
const afterLeave = (await state(leaveCode, leaveHost)).body;
check('اللي خرج اتشال من اللاعبين', afterLeave.players.length === 1 && afterLeave.players[0].name === 'سامي', JSON.stringify(afterLeave.players));
check('الكشف حصل لوحده بعد الخروج', afterLeave.status === 'reveal', afterLeave.status);
check('اسم اللي خرج ظاهر للباقيين', (afterLeave.left || []).includes('منى'), JSON.stringify(afterLeave.left));

const hostRoom = await create({ name: 'سامي', size: choiceIds.length, ids: choiceIds });
const hostCode = hostRoom.body.code;
const hostHost = { playerId: hostRoom.body.playerId, token: hostRoom.body.token };
const hostJoined = await join(hostCode, { name: 'منى' });
const hostGuest = { playerId: hostJoined.body.playerId, token: hostJoined.body.token };
await start(hostCode, hostHost);
await api('POST', `/api/rooms/${hostCode}/leave`, hostHost);
const afterHostLeft = (await state(hostCode, hostGuest)).body;
check('صاحب الغرفة اللي خرج بيسلّم الغرفة', afterHostLeft.hostId === hostGuest.playerId, afterHostLeft.hostId);
check('الباقيين بيعرفوا إن صاحب الغرفة خرج', afterHostLeft.notice?.type === 'host', JSON.stringify(afterHostLeft.notice));
check('الجولة مكملة بعد خروج صاحب الغرفة', afterHostLeft.status === 'question', afterHostLeft.status);

console.log('\n11. الرهان مش بيتكرر في نفس الجولة');
const betRoom = await create({ name: 'سامي', size: choiceIds.length, ids: choiceIds });
const betCode = betRoom.body.code;
const betHost = { playerId: betRoom.body.playerId, token: betRoom.body.token };
const betStart = await start(betCode, betHost);
await answer(betCode, { ...betHost, bet: 1, optionIndex: correctIndex(betStart.body.question) });
await next(betCode, betHost);
const reused = await answer(betCode, { ...betHost, bet: 1, optionIndex: 0 });
check('نفس الرقم بيرفض في سؤال تاني', reused.status === 409, `${reused.status}`);
const betState = (await state(betCode, betHost)).body;
check('الرقم المستخدم بيرجع في الحالة', (betState.usedBets || []).includes(1), JSON.stringify(betState.usedBets));
const secondView = (await state(betCode, betHost)).body;
const freshBet = 2;
const fresh = secondView.question.typed
    ? await answer(betCode, { ...betHost, bet: freshBet, text: 'مش عارف' })
    : await answer(betCode, { ...betHost, bet: freshBet, optionIndex: 0 });
check('رقم تاني بيمشي عادي', fresh.status === 200, `${fresh.status}`);

server.close();
console.log(`\n${passes} تمام، ${failures} غلط`);
process.exit(failures === 0 ? 0 : 1);
