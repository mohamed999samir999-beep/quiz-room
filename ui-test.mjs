// Drives the real client in a real browser with two players, the way two
// phones would, and saves a screenshot of every screen.
//
// Run: node ui-test.mjs

import puppeteer from 'puppeteer-core';
import { mkdir } from 'node:fs/promises';
import { createServer } from './server.mjs';

const server = createServer();
await new Promise((resolve) => server.listen(0, resolve));
const BASE = `http://127.0.0.1:${server.address().port}`;
const OUT = '/downloads/shots';
await mkdir(OUT, { recursive: true });

let failures = 0;
let passes = 0;
function check(name, ok, detail = '') {
    if (ok) { passes += 1; console.log(`  ok   ${name}`); }
    else { failures += 1; console.log(`  FAIL ${name}${detail ? ` — ${detail}` : ''}`); }
}
const sleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms));

// a short room so the whole round can be played out in a test
const created = await (await fetch(`${BASE}/api/rooms`, {
    method: 'POST',
    headers: { 'content-type': 'application/json' },
    body: JSON.stringify({ name: 'محمد', size: 4, ids: ['geo-redsea', 'gk-cairo', 'geo-katrine', 'af-ahly-caf'] }),
})).json();
const code = created.code;
check('الغرفة اتعملت بكود أرقام', /^[0-9]{6}$/.test(code), code);

const browser = await puppeteer.launch({
    executablePath: '/usr/bin/google-chrome',
    headless: true,
    args: ['--no-sandbox', '--disable-dev-shm-usage', '--lang=ar'],
});

async function newPlayer() {
    const context = await browser.createBrowserContext();
    const page = await context.newPage();
    await page.setViewport({ width: 390, height: 844, deviceScaleFactor: 2, isMobile: true, hasTouch: true });
    page.on('pageerror', (error) => console.log('  page error:', error.message));
    return page;
}

async function shot(page, name) {
    await sleep(300);
    await page.screenshot({ path: `${OUT}/${name}.png` });
}

const host = await newPlayer();
await host.goto(BASE, { waitUntil: 'networkidle2' });
await host.waitForSelector('#name');
await shot(host, 'room-1-home');
check('مفيش زرار رجوع في الرئيسية', !(await host.$('#back-go')));

// the create screen, filled in, before pressing the button
await host.type('#name', 'محمد');
await host.click('[data-go="create"]');
await host.waitForSelector('#create-go');
await shot(host, 'room-2-create');

// الأقسام: اختيار أكتر من قسم في نفس الوقت
const catChips = await host.$$('[data-cat]');
check('في شيب لكل قسم', catChips.length > 4, `${catChips.length}`);
await catChips[1].click();
await sleep(150);
await (await host.$$('[data-cat]'))[2].click();
await sleep(200);
const twoNote = await host.$eval('#categories + .note', (node) => node.textContent.trim());
check('اتنين أقسام اتختاروا', twoNote.includes('2 من 4'), twoNote);
await shot(host, 'room-2b-two-sections');
await host.click('[data-cat="all"]');
await sleep(150);
for (let index = 1; index <= 5; index += 1) {
    const chips = await host.$$('[data-cat]');
    await chips[index].click();
    await sleep(120);
}
const fourNote = await host.$eval('#categories + .note', (node) => node.textContent.trim());
check('أكتر من 4 أقسام مش مسموح', fourNote.includes('4 من 4'), fourNote);
await shot(host, 'room-2c-max-four');
await host.click('[data-cat="all"]');
await sleep(150);
check('زرار الرجوع موجود في شاشة الغرفة الجديدة', Boolean(await host.$('#back-go')));
await host.click('#back-go');
await sleep(300);
check('الرجوع من شاشة الغرفة الجديدة بيرجع للرئيسية', Boolean(await host.$('#join-go')) && !(await host.$('#create-go')));
await host.click('[data-go="create"]');
await host.waitForSelector('#create-go');

// join the room the API created, as the host phone
await host.evaluate((session) => {
    localStorage.setItem('quizRoomSession', JSON.stringify(session));
}, { code: created.code, playerId: created.playerId, token: created.token, name: 'محمد' });
await host.goto(BASE, { waitUntil: 'networkidle2' });
await host.waitForSelector('.code-big', { timeout: 10000 });
const shownCode = await host.$eval('.code-big', (node) => node.textContent.trim());
check('صاحب الغرفة شايف نفس الكود', shownCode === code, shownCode);
await shot(host, 'room-3-lobby-host');

// back from the lobby goes home and STAYS home (the poll must not drag us back in)
check('زرار الرجوع موجود في اللوبي', Boolean(await host.$('#back-go')));
await host.click('#back-go');
await sleep(400);
check('الرجوع من اللوبي بيرجع للرئيسية', Boolean(await host.$('#join-go')));
await sleep(2600);
check('الرجوع من اللوبي بيفضل في الرئيسية والغرفة لسه مفتوحة', Boolean(await host.$('#join-go')) && Boolean(await host.$('#resume-room')));
await host.click('#resume-room');
await host.waitForSelector('.code-big', { timeout: 10000 });
check('الرجوع للغرفة من الرئيسية بيرجع للوبي', Boolean(await host.$('#back-go')));

const guest = await newPlayer();
await guest.goto(`${BASE}/?code=${code}`, { waitUntil: 'networkidle2' });
await guest.waitForSelector('#join-go');
const prefilled = await guest.$eval('#code', (node) => node.value);
check('اللينك بيملا الكود لوحده', prefilled === code, prefilled);
check('زرار الرجوع موجود في شاشة الدخول بالكود', Boolean(await guest.$('#back-go')));
await guest.click('#back-go');
await sleep(300);
check('الرجوع من شاشة الدخول بيرجع للرئيسية', Boolean(await guest.$('#join-go')));
await guest.goto(`${BASE}/?code=${code}`, { waitUntil: 'networkidle2' });
await guest.waitForSelector('#join-go');
await guest.type('#name', 'سارة');
await shot(guest, 'room-4-join');
await guest.click('#join-go');
await guest.waitForSelector('.player', { timeout: 10000 });

await host.waitForFunction(() => document.querySelectorAll('.player').length === 2, { timeout: 10000 });
await shot(host, 'room-5-lobby-two');

const lobbyText = await host.evaluate(() => document.body.innerText);
check('اللوبي بيقول تكوين الجولة', /إجابة مكتوبة/.test(lobbyText) && /الجولة 4 سؤال/.test(lobbyText));

await host.click('#start-go');
await host.waitForSelector('.question', { timeout: 10000 });
await guest.waitForSelector('.question', { timeout: 10000 });
await shot(host, 'room-6-question');

const backOnQuestion = await host.$('#back-go');
check('زرار الرجوع موجود في شاشة السؤال', Boolean(backOnQuestion));
await host.click('#back-go');
await host.waitForSelector('#resume-round', { timeout: 8000 });
const infoText = await host.evaluate(() => document.body.innerText);
check('الرجوع بيفتح لوحة الغرفة والكود باين', /كود الغرفة/.test(infoText) && infoText.includes(code));
await shot(host, 'room-6b-room-info');
await host.click('#resume-round');
await host.waitForSelector('.question', { timeout: 8000 });
const backText = await host.evaluate(() => document.body.innerText);
check('الرجوع مش بيخرج من الغرفة', /سؤال 1 من 4/.test(backText) && !/اللوبي/.test(backText), backText.slice(0, 80));

const betBoxes = await host.$$eval('[data-bet]', (nodes) => nodes.map((node) => Number(node.dataset.bet)));
check('الرهان شبكة مربعات من 1 لطول الجولة', betBoxes.length === 4 && betBoxes[0] === 1 && betBoxes[3] === 4, JSON.stringify(betBoxes));

async function answer(page, optionIndex = 0) {
    await page.waitForSelector('#answer-go', { timeout: 8000 });
    const boxes = await page.$$('[data-bet]');
    if (boxes.length) await boxes[0].click();
    const typed = await page.$('#typed');
    if (typed) {
        await typed.click();
        await typed.type('مش عارف', { delay: 3 });
    } else {
        const options = await page.$$('[data-option]');
        await options[Math.min(optionIndex, options.length - 1)].click();
    }
    await page.waitForFunction(() => {
        const button = document.getElementById('answer-go');
        return button && !button.disabled;
    }, { timeout: 8000 });
    await page.click('#answer-go');
    await sleep(400);
}

async function readyToAnswer(page, timeout = 6000) {
    try {
        await page.waitForSelector('#answer-go', { timeout });
        return true;
    } catch {
        return false;
    }
}

// host answers first, then the guest: nothing about either answer shows until both are in
await answer(host, 0);
await host.waitForSelector('.waiting', { timeout: 10000 });
await shot(host, 'room-7-waiting');

const guestTextBefore = await guest.evaluate(() => document.body.innerText);
check('الشاشة التانية لسه من غير كشف', (await guest.$('.score-row')) === null);
check('الشاشة التانية شايفة إن الأول جاوب بس مش رهانه', /جاوب/.test(guestTextBefore) && !/رهانات وإجابات الكل/.test(guestTextBefore));
await shot(guest, 'room-8-guest-still-answering');

await answer(guest, 1);
await guest.waitForSelector('.score-row', { timeout: 10000 });
await host.waitForSelector('#next-go', { timeout: 10000 });
await shot(host, 'room-9-reveal-host');
await shot(guest, 'room-10-reveal-guest');

const revealText = await host.evaluate(() => document.body.innerText);
check('الكشف بيوري رهانات وإجابات الكل', /رهانات وإجابات الكل/.test(revealText));

// play the rest of the round to the standings
for (let guard = 0; guard < 40; guard += 1) {
    if (await host.$('.standings')) break;
    if (await host.$('#next-go')) {
        await host.click('#next-go');
        await sleep(800);
        continue;
    }
    if (await readyToAnswer(host)) await answer(host, guard % 4);
    if (await readyToAnswer(guest, 5000)) await answer(guest, (guard + 1) % 4);
    await sleep(500);
}
await host.waitForSelector('.standings', { timeout: 15000 });
await shot(host, 'room-11-standings');
await shot(guest, 'room-12-standings-guest');

const standingsText = await host.evaluate(() => document.body.innerText);
check('الترتيب ظاهر في الآخر', /الترتيب/.test(standingsText));
const standings = await host.evaluate(() => {
    const rows = [...document.querySelectorAll('.standings .score-row')];
    return {
        totals: rows.map((r) => Number(r.querySelector('.total')?.textContent || 0)),
        metas: rows.map((r) => (r.querySelector('.player-meta')?.textContent || '').trim()),
        prizes: [...document.querySelectorAll('.standings img.prize')].map((img) => img.getAttribute('src')),
        winners: rows.filter((r) => r.classList.contains('winner')).length,
        losers: rows.filter((r) => r.classList.contains('loser')).length,
    };
});
const tied = new Set(standings.totals).size === 1 && standings.totals.length > 1;
if (tied) {
    check('التعادل مافيهوش كأس ولا بطيخة ولا حمار', standings.prizes.length === 0 && standings.winners === 0 && standings.losers === 0, JSON.stringify(standings));
    check('التعادل بيتقال في العنوان', /تعادلوا/.test(standingsText));
} else {
    check('الكأس للأول', standings.prizes.includes('/prize-cup.png') && standings.winners === 1, JSON.stringify(standings));
    check('البطيخة والحمار لآخر واحد', standings.prizes.includes('/prize-watermelon.png') && standings.prizes.includes('/prize-donkey.png') && standings.losers === 1, JSON.stringify(standings));
}
check('كل لاعب ليه سطر تحت اسمه', standings.metas.length === standings.totals.length && standings.metas.every((m) => m.length > 0), JSON.stringify(standings.metas));

await browser.close();
server.close();
console.log(`\n${passes} تمام، ${failures} غلط — الصور في ${OUT}`);
process.exit(failures === 0 ? 0 : 1);
