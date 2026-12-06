// Checks the per-question timer: both players see the same countdown, time-out
// counts as unanswered with no points taken, and the reveal shows together.
//
// Run: node timer-test.mjs

import { createServer } from './server.mjs';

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

const host = await api('POST', '/api/rooms', { name: 'محمد', size: 20, timer: 15 });
const code = host.body.code;
const guest = await api('POST', `/api/rooms/${code}/join`, { name: 'نور' });
await api('POST', `/api/rooms/${code}/start`, { playerId: host.body.playerId, token: host.body.token });

const hostState = await api('GET', `/api/rooms/${code}/state?playerId=${host.body.playerId}&token=${host.body.token}`);
const guestState = await api('GET', `/api/rooms/${code}/state?playerId=${guest.body.playerId}&token=${guest.body.token}`);
check('التايمر مظبوط على 15 ثانية', hostState.body.timer?.seconds === 15, JSON.stringify(hostState.body.timer));
check('اللاعبين شايفين نفس نهاية الوقت', hostState.body.timer?.endsAt === guestState.body.timer?.endsAt, `${hostState.body.timer?.endsAt} / ${guestState.body.timer?.endsAt}`);
check('العداد في اللوبي مذكور', hostState.body.timerSeconds === 15);

const card = hostState.body.question;
const answer = card.typed
    ? { playerId: host.body.playerId, token: host.body.token, bet: 5, text: 'مش مهم' }
    : { playerId: host.body.playerId, token: host.body.token, bet: 5, optionIndex: 0 };
const answered = await api('POST', `/api/rooms/${code}/answer`, answer);
check('اللاعب الأول جاوب', answered.status === 200 && Boolean(answered.body.yourAnswer));

const before = await api('GET', `/api/rooms/${code}/state?playerId=${guest.body.playerId}&token=${guest.body.token}`);
check('قبل ما الوقت يخلص الكشف لسه مستخبي', before.body.status === 'question' && before.body.reveal === null);

const waitMs = Math.max(0, hostState.body.timer.endsAt - Date.now()) + 1200;
await new Promise((resolve) => setTimeout(resolve, waitMs));

const after = await api('GET', `/api/rooms/${code}/state?playerId=${guest.body.playerId}&token=${guest.body.token}`);
const hostAfter = await api('GET', `/api/rooms/${code}/state?playerId=${host.body.playerId}&token=${host.body.token}`);
check('الوقت خلص والكشف ظهر لوحده', after.body.status === 'reveal', after.body.status);
check('اللي مجاوبش متحسبلهش إجابة', after.body.reveal?.rows.find((row) => row.name === 'نور')?.timedOut === true, JSON.stringify(after.body.reveal?.rows));
check('اللي مجاوبش ماخدش خصم', after.body.reveal?.rows.find((row) => row.name === 'نور')?.delta === 0);
check('اللي مجاوبش رصيده زي ما هو', after.body.reveal?.rows.find((row) => row.name === 'نور')?.score === 20);
const hostRow = after.body.reveal?.rows.find((row) => row.name === 'محمد');
check('اللي جاوب صح اتحسبله رهانه', hostRow?.right ? hostRow?.delta === 5 : hostRow?.delta === 0, JSON.stringify(hostRow));
check('رصيد اللي جاوب غلط زي ما هو', hostRow?.right ? hostRow?.score === 25 : hostRow?.score === 20, `${hostRow?.score}`);
check('الشاشتين شايفين نفس الكشف', JSON.stringify(after.body.reveal) === JSON.stringify(hostAfter.body.reveal));

const late = await api('POST', `/api/rooms/${code}/answer`, { ...answer, playerId: guest.body.playerId, token: guest.body.token });
check('إجابة بعد الوقت بتترفض', late.status === 409, `${late.status}`);

server.close();
console.log(failures === 0 ? '\nكل اختبارات التايمر تمام' : `\n${failures} غلط`);
process.exit(failures === 0 ? 0 : 1);
