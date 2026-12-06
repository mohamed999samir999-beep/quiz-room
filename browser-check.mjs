// Plays a full 20-question round on the PUBLISHED page in a real browser and
// screenshots the screens, so what we claim as working is what a phone opens.

import puppeteer from 'puppeteer-core';
import { mkdir } from 'node:fs/promises';

const URL = process.argv[2] || 'https://files.instinct.com/2bvfk18o8hzb';
const OUT = '/downloads/shots-app';
await mkdir(OUT, { recursive: true });

let passes = 0;
let failures = 0;
function check(name, ok, detail = '') {
    if (ok) { passes += 1; console.log(`  ok   ${name}`); }
    else { failures += 1; console.log(`  FAIL ${name}${detail ? ` — ${detail}` : ''}`); }
}
const sleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms));

const browser = await puppeteer.launch({
    executablePath: '/usr/bin/google-chrome',
    headless: true,
    args: ['--no-sandbox', '--disable-dev-shm-usage', '--lang=ar'],
});
const page = await browser.newPage();
await page.setViewport({ width: 390, height: 844, deviceScaleFactor: 2, isMobile: true, hasTouch: true });
page.on('pageerror', (error) => console.log('  page error:', error.message));
page.on('console', (message) => {
    if (message.type() === 'error') console.log('  console error:', message.text().slice(0, 160));
});

await page.goto(URL, { waitUntil: 'networkidle2', timeout: 60000 });
await sleep(2500);

async function findAppFrame() {
    for (let attempt = 0; attempt < 20; attempt += 1) {
        for (const frame of page.frames()) {
            try {
                const found = await frame.$('.quiz-bet, .quiz-players, .quiz-question');
                if (found) return frame;
            } catch {
                // frame detached mid-check
            }
        }
        await sleep(500);
    }
    return null;
}

const frame = await findAppFrame();
check('الصفحة المنشورة فتحت التطبيق', Boolean(frame), page.url());

async function text() {
    return frame.evaluate(() => document.body.innerText);
}

async function safeClick(handle) {
    try {
        await handle.evaluate((element) => element.scrollIntoView({ block: 'center' }));
        await handle.click();
    } catch {
        try { await page.mouse.up(); } catch { /* nothing stuck */ }
        try { await handle.evaluate((element) => element.click()); } catch { /* element went away */ }
    }
    await sleep(150);
}

async function clickByText(selector, needle) {
    const handles = await frame.$$(selector);
    for (const handle of handles) {
        const label = await handle.evaluate((element) => (element.textContent || '').trim());
        if (label.includes(needle)) {
            await safeClick(handle);
            await sleep(250);
            return true;
        }
    }
    return false;
}

await page.screenshot({ path: `${OUT}/app-1-start.png` });
const startText = await text();
check('شاشة البداية ظاهرة', startText.includes('لعبة معلومات عامة'));
check('البنك بقى 168 سؤال', startText.includes('168 سؤال'), startText.slice(0, 200));
check('طول الجولة 20 و30 و50 و100', ['20 سؤال', '30 سؤال', '50 سؤال', '100 سؤال'].every((label) => startText.includes(label)), startText.slice(0, 300));
check('الشرح بيقول 40/40/20 وإجابة مكتوبة', startText.includes('40%') && startText.includes('إجابة مكتوبة'));

check('اختار جولة 20 سؤال', await clickByText('button', '20 سؤال'));
check('بدأ الجولة', await clickByText('button', 'يلا نبدأ'));
await sleep(700);
await page.screenshot({ path: `${OUT}/app-2-question.png` });

const slider = await frame.$('.quiz-bet-slider');
check('الرهان سلايدر مش سلم', Boolean(slider));
if (slider) {
    const bounds = await slider.evaluate((element) => ({ min: element.min, max: element.max, value: element.value }));
    check('السلايدر من 1 لـ 20', bounds.min === '1' && bounds.max === '20', JSON.stringify(bounds));
}

let questionsPlayed = 0;
for (let guard = 0; guard < 60; guard += 1) {
    const body = await text();
    if (body.includes('راجع اللي غلط') || body.includes('جولة تانية')) break;

    const betChip = await frame.$('.quiz-bet-chip:not(:disabled)');
    if (betChip) await safeClick(betChip);

    let answered = false;
    const typedInput = await frame.$('.quiz-typed input');
    if (typedInput) {
        await typedInput.click();
        await typedInput.type('مش عارف', { delay: 2 });
        answered = await clickByText('button', 'تأكد من الإجابة');
    } else {
        const option = await frame.$('.quiz-option:not(:disabled)');
        if (option) {
            await safeClick(option);
            answered = true;
        }
    }
    if (answered) questionsPlayed += 1;
    await sleep(200);

    if (guard === 0) await page.screenshot({ path: `${OUT}/app-3-reveal.png` });

    if (!(await clickByText('button', 'السؤال اللي بعده'))) {
        if (!(await clickByText('button', 'شوف النتيجة'))) break;
    }
    await sleep(220);
}

await sleep(600);
await page.screenshot({ path: `${OUT}/app-4-result.png` });
const resultText = await text();
check('وصلنا لآخر الجولة', resultText.includes('جولة تانية'), resultText.slice(-300));
check('لعبت 20 سؤال', questionsPlayed === 20, `${questionsPlayed}`);

const prizes = await frame.evaluate(() => [...document.querySelectorAll('.quiz-prize')].map((img) => img.getAttribute('alt')));
check('الكأس للأول', prizes.includes('كأس'), JSON.stringify(prizes));
check('البطيخة والحمار لآخر واحد', prizes.includes('بطيخة') && prizes.includes('حمار بيعيّط'), JSON.stringify(prizes));
check('الكلام مرح مش بيسخر', resultText.includes('الجولة الجاية ليك'));

// the ranking itself, with the prizes, as it looks on screen
const ranking = await frame.$('.quiz-ranking');
if (ranking) {
    await frame.evaluate(() => {
        const element = document.querySelector('.quiz-ranking');
        if (element) element.scrollIntoView({ block: 'start' });
    });
    await sleep(600);
    await page.screenshot({ path: `${OUT}/app-5-ranking.png` });
}

// a thin category must say on screen what it could not supply
await clickByText('button', 'غيّر الإعدادات');
try {
    await frame.waitForFunction(() => document.body.innerText.includes('إعدادات الجولة'), { timeout: 10000 });
} catch {
    await sleep(1200);
    await clickByText('button', 'غيّر الإعدادات');
    await frame.waitForFunction(() => document.body.innerText.includes('إعدادات الجولة'), { timeout: 15000 });
}
await sleep(400);
await frame.waitForFunction(() => document.body.innerText.includes('كرة قدم عالمية'), { timeout: 10000 });
const pickedCategory = await clickByText('button', 'كرة قدم عالمية');
check('اختار قسم كورة قدم عالمية', pickedCategory);
await clickByText('button', '20 سؤال');
await clickByText('button', 'يلا نبدأ');
await frame.waitForFunction(() => document.body.innerText.includes('القسم ده فيه') || document.body.innerText.includes('السؤال'), { timeout: 15000 }).catch(() => {});
await sleep(1200);
const thinText = await text();
check('قسم صغير بيقول على الشاشة إنه مش كامل', thinText.includes('القسم ده فيه'), thinText.slice(0, 400));
await page.screenshot({ path: `${OUT}/app-6-thin-category.png` });

await browser.close();
console.log(`\n${passes} تمام، ${failures} غلط — الصور في ${OUT}`);
process.exit(failures === 0 ? 0 : 1);
