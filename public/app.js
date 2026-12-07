// Client for the room version of لعبة معلومات عامة.
// Every player answers on their own phone. Nothing about another player's bet
// or answer is shown until the last player in the room has answered.

const app = document.getElementById('app');
const STORE_KEY = 'quizRoomSession';

const LEVELS = [
    { id: 'mix', name: 'خليط' },
    { id: 'easy', name: 'سهل' },
    { id: 'medium', name: 'متوسط' },
    { id: 'hard', name: 'صعب' },
];

let meta = null;
let session = loadSession();
let state = null;
let screen = 'home';
let form = { name: session?.name || '', code: '', categories: [], level: 'mix', size: 20, timer: 30, mode: 'quiz', rounds: 10 };
const MAX_SECTIONS = 4;
let ui = { bet: null, option: null, text: '' };
let key = '';
let error = '';
let busy = false;
let pollTimer = null;
let pollBusy = false;

// كل لاعب في شاشة النتيجة بياخد سطر تحت اسمه، والنبرة بتتغيّر مع المركز:
// تحفيز فوق، تريقة تحت. كل مجموعة بتلف على ديك لوحدها، فمفيش سطر بيتكرر
// قبل ما مجموعته تخلص.
const RANK_LINES = {
    winner: [
        'الكأس معاك، بطل الليلة',
        'جامد يا وحش، الجولة دي عليك',
        'مفيش حد قرب منك، إنت لوحدك في الصف الأول',
        'إجاباتك نضيفة، والكأس بيلمع في إيدك',
        'الجولة دي اتسمت باسمك من أول سؤال',
        'خد الكأس وارفعها، إنت عملت اللي عليك وزيادة',
    ],
    top: [
        'قريب أوي من الأول، فرق سؤال واحد',
        'مركز متقدم ومحترم، والجولة الجاية الكأس',
        'إنت من الناس اللي بتخلي الجولة صعبة على الكل',
        'سرعة وتركيز، ناقصك حاجة صغيرة بس',
        'لولا سؤال أو اتنين كنت إنت الأول',
        'أداء ثابت، وده اللي بيوصل للأول في الآخر',
    ],
    middle: [
        'النص الملعون، لا فوق ولا تحت، بس مبسوط',
        'إنت في النص، وده أهدى مكان في الجولة',
        'متوسط، بس مش وحش… خد راحتك',
        'النص ده مكان محترم، محدش بيزعل منه',
        'ماشي في السكة الصح، محتاج جرعة تركيز كمان',
        'كل حاجة في نصها، زي ما إنت',
    ],
    low: [
        'قربت من الآخر، بس لسه فيه أمل',
        'إجاباتك محتاجة مراجعة، والبطيخة بتقرب',
        'الجولة دي مش يومك، والجولة الجاية ممكن تكون',
        'إنت بتلعب بحماس، بس الحماس مش بيكسب لوحده',
        'الترتيب مش في صالحك، بس إنت لسه في اللعبة',
        'خد نفس عميق، والجولة الجاية ابدأ من الأول',
    ],
    last: [
        'المركز الأخير مش نهاية الدنيا، بس الحمار مصمم يمشي معاك',
        'الحمار بيقولك: أخيرًا لقيت اللي يفهمني',
        'لو الإجابات كانت بتوزع بطيخ، إنت خدت أكبر واحدة',
        'الجولة دي كانت تجربة، والتجربة طلعت بطيخة',
        'أنا واثق إنك هتكسب الجولة الجاية… بس مش دلوقتي',
        'خد جايزتك، وإحنا هنقول للناس إنك كنت بتجرب',
    ],
};
const rankDecks = {};
const rankLast = {};
let rankShown = { code: '', lines: [] };

function drawRankLine(band) {
    if (!rankDecks[band] || !rankDecks[band].length) {
        const deck = RANK_LINES[band].slice();
        for (let i = deck.length - 1; i > 0; i -= 1) {
            const j = Math.floor(Math.random() * (i + 1));
            const swap = deck[i];
            deck[i] = deck[j];
            deck[j] = swap;
        }
        if (deck.length > 1 && deck[0] === rankLast[band]) deck.push(deck.shift());
        rankDecks[band] = deck;
    }
    rankLast[band] = rankDecks[band].shift();
    return rankLast[band];
}

function rankBand(position, total) {
    if (position === 0) return 'winner';
    if (position === total - 1) return 'last';
    const share = position / Math.max(total - 1, 1);
    if (share < 0.45) return 'top';
    if (share < 0.75) return 'middle';
    return 'low';
}

// الغرفة = جولة، فالسطور بتتحسب مرة واحدة لكل غرفة وتثبت مع الـpoll.
// لو أكتر من لاعب خلصوا بنفس النتيجة، كل واحد فيهم بياخد السطر المحايد
// بدل سطر الأخير اللي بيعيّط، عشان محدش يتريق على حد مستواه زي مستواه.
function rankLinesFor(code, scores) {
    const total = scores.length;
    if (rankShown.code !== code || rankShown.lines.length !== total) {
        const lines = [];
        for (let i = 0; i < total; i += 1) {
            const tied = scores.filter((score) => score === scores[i]).length > 1;
            lines.push(drawRankLine(tied ? 'middle' : rankBand(i, total)));
        }
        rankShown = { code, lines };
    }
    return rankShown.lines;
}

function loadSession() {
    try {
        const raw = JSON.parse(localStorage.getItem(STORE_KEY) || 'null');
        return raw && raw.code && raw.playerId && raw.token ? raw : null;
    } catch {
        return null;
    }
}

function saveSession(value) {
    session = value;
    if (value) localStorage.setItem(STORE_KEY, JSON.stringify(value));
    else localStorage.removeItem(STORE_KEY);
}

async function call(method, path, body) {
    const response = await fetch(path, {
        method,
        headers: body ? { 'content-type': 'application/json' } : undefined,
        body: body ? JSON.stringify(body) : undefined,
    });
    let data = null;
    try {
        data = await response.json();
    } catch {
        data = null;
    }
    if (!response.ok) throw new Error((data && data.error) || 'حصلت مشكلة، جرب تاني');
    return data;
}

let installPrompt = null;

function isStandalone() {
    return window.matchMedia('(display-mode: standalone)').matches || window.navigator.standalone === true;
}

function isIos() {
    const ua = navigator.userAgent || '';
    return /iPad|iPhone|iPod/.test(ua) || (navigator.platform === 'MacIntel' && navigator.maxTouchPoints > 1);
}

function installHintHidden() {
    try {
        return localStorage.getItem('installHintHidden') === '1';
    } catch {
        return false;
    }
}

function installBlock() {
    if (isStandalone() || installHintHidden()) return '';
    if (installPrompt) {
        return `<div class="card">
            <button class="primary wide" id="install-go">ثبّت اللعبة على الموبايل</button>
            <button class="ghost wide" id="install-dismiss" style="margin-top:8px">مش دلوقتي</button>
        </div>`;
    }
    if (isIos()) {
        return `<div class="card">
            <p class="note center">تثبيت على الآيفون: دوس زرار المشاركة (المربع اللي فيه سهم) ← «إضافة إلى الشاشة الرئيسية» ← إضافة.</p>
            <button class="ghost wide" id="install-dismiss">تمام</button>
        </div>`;
    }
    if (navigator.maxTouchPoints > 0) {
        return `<div class="card">
            <p class="note center">تثبيت على الأندرويد: من قايمة كروم (٣ نقط) ← «تثبيت التطبيق».</p>
            <button class="ghost wide" id="install-dismiss">تمام</button>
        </div>`;
    }
    return '';
}

function escapeHtml(value) {
    return String(value ?? '')
        .replace(/&/g, '&amp;')
        .replace(/</g, '&lt;')
        .replace(/>/g, '&gt;')
        .replace(/"/g, '&quot;');
}

function categoryGrid() {
    if (!meta) return null;
    if (!form.categories.length) return meta.grid || null;
    const grid = {
        easy: { typed: 0, choice: 0 },
        medium: { typed: 0, choice: 0 },
        hard: { typed: 0, choice: 0 },
        other: { typed: 0, choice: 0 },
    };
    for (const name of form.categories) {
        const found = (meta.categories || []).find((category) => category.name === name);
        if (!found || !found.grid) continue;
        for (const level of ['easy', 'medium', 'hard', 'other']) {
            const row = found.grid[level];
            if (!row) continue;
            grid[level].typed += row.typed || 0;
            grid[level].choice += row.choice || 0;
        }
    }
    return grid;
}

function poolCount() {
    if (!meta) return 0;
    const grid = categoryGrid();
    if (!grid) return meta.total || 0;
    let total = 0;
    for (const level of ['easy', 'medium', 'hard', 'other']) {
        const row = grid[level];
        if (!row) continue;
        if (form.level !== 'mix' && level !== form.level) continue;
        total += (row.typed || 0) + (row.choice || 0);
    }
    return total;
}

let roomInfo = false;
let watching = true;

function compositionLine(composition) {
    if (!composition || !composition.got || !composition.got.total) return '';
    const got = composition.got;
    const asked = composition.asked || {};
    if (asked.easy === undefined) {
        return `الجولة ${got.total} سؤال، منها ${got.typed || 0} إجابة مكتوبة.`;
    }
    return `الجولة ${got.total} سؤال: ${got.easy || 0} سهل، ${got.medium || 0} متوسط، ${got.hard || 0} صعب، ومنها ${got.typed || 0} إجابة مكتوبة.`;
}

// ---------- screens ----------

function renderHome() {
    return `
    <div class="brand">
        <div class="brand-mark">؟</div>
        <div class="brand-name">لعبة معلومات عامة</div>
    </div>
    ${error ? `<div class="err">${escapeHtml(error)}</div>` : ''}
    <div class="card">
        <label class="label" for="name">اسمك</label>
        <input id="name" type="text" inputmode="text" autocomplete="given-name" maxlength="24" value="${escapeHtml(form.name)}" placeholder="اكتب اسمك">
    </div>
    <div class="card">
        <span class="label">عندك كود غرفة؟</span>
        <input id="code" class="code-input" type="text" inputmode="numeric" pattern="[0-9]*" autocomplete="off" autocapitalize="off" maxlength="6" value="${escapeHtml(form.code)}" placeholder="123456">
        <div class="btn-row" style="margin-top:12px">
            <button class="primary" id="join-go" ${form.code ? '' : 'disabled'}>دخل الغرفة بالكود</button>
        </div>
        <p class="hint">اكتب الكود اللي صاحب الغرفة بعتهولك، وهتلعب من موبايلك.</p>
    </div>
    <div class="card center">
        <span class="label">مش عندك كود؟</span>
        <p class="hint">اعمل غرفة جديدة وابعت الكود أو اللينك لأصحابك، وكل واحد يلعب من موبايله.</p>
        <button class="ghost wide" data-go="create">اعمل غرفة جديدة</button>
    </div>
    ${session ? `<div class="card center">
        <span class="label">انت في غرفة ${escapeHtml(session.code)}</span>
        <p class="hint">الغرفة لسه مفتوحة، تقدر ترجع لها في أي وقت.</p>
        <button class="ghost wide" id="resume-room">ارجع للغرفة</button>
    </div>` : ''}
    ${installBlock()}
    <p class="foot">كل واحد بيجاوب من موبايله. محدش بيشوف إجابة حد غير لما الكل يجاوب.</p>
    `;
}

function quizConfigCards(available, effective, short) {
    return `
    <div class="card">
        <span class="label">المواضيع</span>
        <div class="chips" id="categories">
            <button class="chip" data-cat="all" data-on="${!form.categories.length}">الكل</button>
            ${(meta?.categories || []).map((category) => `
                <button class="chip" data-cat="${escapeHtml(category.name)}" data-on="${form.categories.includes(category.name)}">${escapeHtml(category.name)}</button>
            `).join('')}
        </div>
        <p class="note">${form.categories.length
            ? `${form.categories.length} من ${MAX_SECTIONS} أقسام: ${escapeHtml(form.categories.join(' + '))}.`
            : `اختار لحد ${MAX_SECTIONS} أقسام مع بعض، والجولة بتخلط بينهم.`}</p>
    </div>
    <div class="card">
        <span class="label">الصعوبة</span>
        <div class="chips" id="levels">
            ${LEVELS.map((level) => `
                <button class="chip" data-level="${level.id}" data-on="${form.level === level.id}">${level.name}</button>
            `).join('')}
        </div>
    </div>
    <div class="card">
        <span class="label">طول الجولة</span>
        <div class="chips" id="sizes">
            ${[20, 30, 50, 100].map((size) => `
                <button class="chip" data-size="${size}" data-on="${form.size === size}">${size} سؤال</button>
            `).join('')}
        </div>
        <p class="note">الجولة بتتقسم ${form.level === 'mix' ? '40% سهل و40% متوسط و20% صعب، وخُمس الأسئلة إجابة مكتوبة' : 'كلها على الصعوبة اللي اخترتها'}.</p>
        <p class="note">${short ? `البنك فيه ${available} سؤال بالاختيار ده دلوقتي، فالجولة هتكون ${effective} سؤال والباقي بيتكمل بأقرب حاجة متاحة.` : `الجولة ${effective} سؤال.`}</p>
    </div>
    `;
}

function busConfigCards() {
    return `
    <div class="card">
        <span class="label">الخانات</span>
        <p class="hint">ولد · بنت · جماد · بلد · حيوان · أكلة</p>
        <p class="note">كل حرف بيظهر مرة، واللي يخلص الأول يقول ستوب.</p>
    </div>
    <div class="card">
        <span class="label">عدد الحروف</span>
        <div class="chips" id="rounds">
            ${[5, 10, 15].map((rounds) => `<button class="chip" data-rounds="${rounds}" data-on="${form.rounds === rounds}">${rounds} حروف</button>`).join('')}
        </div>
    </div>`;
}

function renderCreate() {
    const available = poolCount();
    const effective = Math.min(form.size, available || form.size);
    const short = available > 0 && available < form.size;
    return `
    <div class="brand">
        <div class="brand-mark">؟</div>
        <div class="brand-name">غرفة جديدة</div>
    </div>
    ${error ? `<div class="err">${escapeHtml(error)}</div>` : ''}
    <div class="card">
        <label class="label" for="name">اسمك</label>
        <input id="name" type="text" autocomplete="given-name" maxlength="24" value="${escapeHtml(form.name)}" placeholder="اكتب اسمك">
    </div>
    <div class="card">
        <span class="label">نوع اللعبة</span>
        <div class="chips" id="modes">
            <button class="chip" data-mode="quiz" data-on="${form.mode === 'quiz'}">معلومات عامة</button>
            <button class="chip" data-mode="bus" data-on="${form.mode === 'bus'}">أتوبيس كومبليت</button>
        </div>
    </div>
    ${form.mode === 'bus' ? busConfigCards() : quizConfigCards(available, effective, short)}
    <div class="card">
        <span class="label">وقت السؤال</span>
        <div class="chips" id="timers">
            ${[15, 20, 25, 30, 35, 45].map((seconds) => `
                <button class="chip" data-timer="${seconds}" data-on="${form.timer === seconds}">${seconds} ثانية</button>
            `).join('')}
        </div>
        <p class="note">لما الوقت يخلص، السؤال بيتحسب من غير إجابة ومفيش نقاط بتتخصم، والكشف بيظهر على طول.</p>
    </div>
    <div class="btn-row">
        <button class="primary" id="create-go" ${busy ? 'disabled' : ''}>اعمل الغرفة واستلم الكود</button>
        <button class="ghost wide" data-go="home">رجوع</button>
    </div>
    `;
}

function renderJoin() {
    return `
    <div class="brand">
        <div class="brand-mark">؟</div>
        <div class="brand-name">دخول بكود</div>
    </div>
    ${error ? `<div class="err">${escapeHtml(error)}</div>` : ''}
    <div class="card">
        <label class="label" for="code">كود الغرفة</label>
        <input id="code" class="code-input" type="text" inputmode="numeric" pattern="[0-9]*" autocomplete="off" autocapitalize="off" maxlength="6" value="${escapeHtml(form.code)}" placeholder="123456">
    </div>
    <div class="card">
        <label class="label" for="name">اسمك</label>
        <input id="name" type="text" autocomplete="given-name" maxlength="24" value="${escapeHtml(form.name)}" placeholder="اكتب اسمك">
    </div>
    <div class="btn-row">
        <button class="primary" id="join-go" ${busy ? 'disabled' : ''}>دخل الغرفة</button>
        <button class="ghost wide" data-go="home">رجوع</button>
    </div>
    `;
}

function playersList(players, youId, withAnswers, readyLabel = 'جاوب ✓', waitingLabel = 'لسه بيجاوب…') {
    return `
    <div class="players" data-live="players">
        ${players.map((player) => `
            <div class="player">
                <span class="player-name">${escapeHtml(player.name)}${player.id === youId ? ' (انت)' : ''}${player.host ? ' <span class="pill">صاحب الغرفة</span>' : ''}</span>
                <span class="player-meta">${withAnswers
                    ? (player.answered ? `<span class="tick">${readyLabel}</span>` : waitingLabel)
                    : escapeHtml(String(player.score))}</span>
            </div>
        `).join('')}
    </div>`;
}

function leftNote() {
    const names = state && Array.isArray(state.left) ? state.left : [];
    if (!names.length) return '';
    return `<p class="note center">خرج من الجولة: ${names.map((name) => escapeHtml(name)).join('، ')}</p>`;
}

function noticeBanner() {
    const notice = state && state.notice;
    if (!notice || !notice.at) return '';
    if (Date.now() - notice.at > 12000) return '';
    const text = notice.type === 'host'
        ? `${notice.name} خرج، و${notice.newHost} بقى صاحب الغرفة.`
        : `${notice.name} خرج من الجولة.`;
    return `<p class="note center notice-line">${escapeHtml(text)}</p>`;
}

// لو أعلى نتيجة مشتركة بين أكتر من لاعب، السطر بيقول إنهم تعادلوا بدل ما
// يسمّي فايز واحد، والكأس ما بيتعرضش على صف متعادل.
function winnerName() {
    const rows = state && Array.isArray(state.standings) ? state.standings : [];
    if (rows.length < 2) return '';
    const top = rows[0].score;
    const leaders = rows.filter((row) => row.score === top);
    if (leaders.length > 1) {
        return `<p class="standings-winner">${leaders.map((row) => escapeHtml(row.name)).join(' و')} تعادلوا</p>`;
    }
    return `<p class="standings-winner">${escapeHtml(rows[0].name)} كسب الجولة</p>`;
}

function renderStandings() {
    const unit = state.mode === 'bus' ? 'حرف' : 'سؤال';
    const isHost = state.youId === state.hostId;
    return `
        <div class="topbar">
            <span>خلصت الجولة</span>
            <span class="pill">${state.total} ${unit}</span>
        </div>
        <div class="card standings">
            ${winnerName()}
            <span class="label">الترتيب</span>
            ${(state.standings || []).map((row, index, all) => {
                const topScore = all[0].score;
                const bottomScore = all[all.length - 1].score;
                const topTied = all.filter((row) => row.score === topScore).length > 1;
                const bottomTied = all.filter((row) => row.score === bottomScore).length > 1;
                const first = index === 0 && all.length > 1 && !topTied;
                const last = index === all.length - 1 && all.length > 1 && !bottomTied;
                const lines = rankLinesFor(state.code, all.map((row) => row.score));
                return `
                <div class="score-row${first ? ' winner' : ''}${last ? ' loser' : ''}">
                    <div>
                        <div class="player-name">
                            ${escapeHtml(row.name)}${row.id === state.youId ? ' (انت)' : ''}
                            ${first ? '<img class="prize" src="/prize-cup.png" alt="كأس">' : ''}
                            ${last ? '<img class="prize" src="/prize-watermelon.png" alt="بطيخة"><img class="prize" src="/prize-donkey.png" alt="حمار بيعيّط">' : ''}
                        </div>
                        <div class="player-meta">${escapeHtml(lines[index] || '')}</div>
                    </div>
                    <span class="rank">${index + 1}</span>
                    <span class="total">${row.score}</span>
                </div>`;
            }).join('')}
        </div>
        <div class="btn-row">
            ${isHost ? `<button class="primary" id="again">غرفة جديدة بنفس الاختيارات</button>` : ''}
            <button class="ghost wide" id="leave">الرئيسية</button>
        </div>
        `;
}


function renderBusRoom(you, isHost) {
    const pointsLine = `كل خانة صح ومش مكررة ${state.points?.unique ?? 10} نقط، ولو حد تاني كتب نفس الإجابة ${state.points?.duplicate ?? 5} نقط لكل واحد، والفاضي أو اللي مش بنفس الحرف صفر.`;
    if (state.status === 'lobby') {
        return `
        <div class="topbar">
            <span>${escapeHtml(you?.name || '')}</span>
            <span class="pill">أتوبيس كومبليت</span>
        </div>
        ${error ? `<div class="err">${escapeHtml(error)}</div>` : ''}
        <div class="card center">
            <span class="label">كود الغرفة</span>
            <div class="code-big">${escapeHtml(state.code)}</div>
            <p class="hint">ابعت الكود أو اللينك لأصحابك، وهما يدخلوا بيه.</p>
            <div class="link-line">${escapeHtml(inviteLink())}</div>
            <div class="btn-row" style="margin-top:12px">
                <button class="wide" id="share-code">ابعت الكود واللينك</button>
                <button class="ghost wide" id="copy-code">انسخ الكود</button>
                <button class="ghost wide" id="copy-link">انسخ اللينك</button>
            </div>
        </div>
        <div class="card">
            <span class="label">تكوين الجولة</span>
            <p class="hint">${state.total} حروف · الخانات: ${state.categories.map((category) => escapeHtml(category)).join(' · ')}</p>
            <p class="note">وقت كل حرف ${state.timerSeconds || 30} ثانية.</p>
            <p class="note">${pointsLine}</p>
        </div>
        <div class="card">
            <span class="label">اللاعبين (${state.players.length})</span>
            ${playersList(state.players.map((player) => ({ ...player, answered: player.submitted })), state.youId, true, 'جاهز ✓', 'لسه بيكتب…')}
        </div>
        <div class="btn-row">
            ${isHost
                ? `<button class="primary" id="start-go">ابدأ أول حرف (${state.total} حروف)</button>`
                : `<div class="card center hint">مستنيين صاحب الغرفة يبدأ…</div>`}
            <button class="ghost wide" id="leave">خروج من الغرفة</button>
        </div>
        ${leftNote()}
        `;
    }

    if (state.status === 'question') {
        busDraftFor(state);
        return `
        <div class="topbar">
            <span>حرف ${state.index + 1} من ${state.total}</span>
            <span class="pill">${escapeHtml(state.letter)}</span>
        </div>
        <div class="bar"><i style="width:${Math.round(((state.index + 1) / state.total) * 100)}%"></i></div>
        <p class="note center" data-live="clock"></p>
        ${error ? `<div class="err">${escapeHtml(error)}</div>` : ''}
        <div class="card center">
            <span class="label">الحرف</span>
            <div class="letter-big">${escapeHtml(state.letter)}</div>
        </div>
        <div class="card">
            ${state.categories.map((category) => `
                <label class="bus-row">
                    <span class="bus-cat">${escapeHtml(category)}</span>
                    <input class="bus-input" data-bus-cat="${escapeHtml(category)}" type="text" autocomplete="off" maxlength="40" value="${escapeHtml(busDraft.answers[category] || '')}" placeholder="حاجة بتبدأ بـ ${escapeHtml(state.letter)}">
                </label>
            `).join('')}
        </div>
        <div class="btn-row">
            <button class="primary" id="bus-stop">ستوب!</button>
        </div>
        <div class="card">
            <span class="label">اللاعبين</span>
            ${playersList(state.players.map((player) => ({ ...player, answered: player.submitted })), state.youId, true, 'جاهز ✓', 'لسه بيكتب…')}
        </div>
        ${noticeBanner()}
        ${leftNote()}
        <div class="btn-row" style="margin-top:10px">
            <button class="ghost wide" id="leave-round">خروج من الجولة</button>
        </div>
        `;
    }

    if (state.status === 'reveal') {
        const reveal = state.reveal;
        const mine = reveal.rows.find((row) => row.id === state.youId);
        return `
        <div class="topbar">
            <span>حرف ${state.index + 1} من ${state.total}</span>
            <span class="pill">حرف ${escapeHtml(reveal.letter)}</span>
        </div>
        <div class="bar"><i style="width:${Math.round(((state.index + 1) / state.total) * 100)}%"></i></div>
        <div class="card center">
            <span class="label">${reveal.stopBy ? `${escapeHtml(reveal.stopName)} قال ستوب الأول` : 'خلص الوقت'}</span>
            <div class="letter-big">${escapeHtml(reveal.letter)}</div>
            <p class="hint">انت خدت ${mine ? mine.delta : 0} نقطة في الحرف ده.</p>
        </div>
        <p class="hint">الكلمة بتتحسب صح لو موجودة في قايمة الفئة وتبدأ بحرف الجولة. أي كلمة تانية بتتحسب غلط.</p>
        ${reveal.rows.map((row) => `
            <div class="card">
                <div class="score-row">
                    <div>
                        <div class="player-name">${escapeHtml(row.name)}${row.id === state.youId ? ' (انت)' : ''}</div>
                        <div class="player-meta">${row.delta > 0 ? `+${row.delta}` : row.delta} نقطة</div>
                    </div>
                    <span class="total">${row.score}</span>
                </div>
                ${reveal.categories.map((category) => {
                    const cell = row.cells[category] || { text: '', points: 0, dup: false, valid: false };
                    const tag = !cell.text
                        ? 'فاضية'
                        : (cell.valid ? (cell.dup ? `صح · مكررة · ${cell.points}` : `صح · ${cell.points}`) : 'غلط');
                    return `<div class="bus-cell">
                        <span class="bus-cat">${escapeHtml(category)}</span>
                        <span class="bus-text">${escapeHtml(cell.text || '—')}</span>
                        <span class="bus-tag${cell.valid ? ' ok' : ''}${cell.text && !cell.valid ? ' bad' : ''}">${tag}</span>
                    </div>`;
                }).join('')}
            </div>
        `).join('')}
        <div class="btn-row">
            ${isHost
                ? `<button class="primary" id="next-go">${state.index + 1 >= state.total ? 'شوف الترتيب' : 'الحرف اللي بعده'}</button>`
                : `<div class="card center hint">مستنيين صاحب الغرفة ينقل للحرف اللي بعده…</div>`}
            <button class="ghost wide" id="leave-round">خروج من الجولة</button>
        </div>
        ${noticeBanner()}
        ${leftNote()}
        `;
    }

    if (state.status === 'finished') {
        return renderStandings();
    }

    return `<div class="card center">…</div>`;
}

let busDraft = { index: null, answers: {} };
let busSaveTimer = null;

function busDraftFor(currentState) {
    if (!busDraft || busDraft.index !== currentState.index) {
        busDraft = { index: currentState.index, answers: { ...(currentState.yourAnswers || {}) } };
    }
    return busDraft;
}

function scheduleBusSave() {
    clearTimeout(busSaveTimer);
    busSaveTimer = setTimeout(saveBusAnswers, 900);
}

async function saveBusAnswers() {
    if (!state || state.mode !== 'bus' || state.status !== 'question' || !session) return;
    try {
        await call('POST', `/api/rooms/${state.code}/bus-answers`, { ...auth(), answers: busDraft.answers });
    } catch {
        // a failed autosave is not worth interrupting the round for
    }
}

async function sayStop() {
    if (!state || state.mode !== 'bus' || state.status !== 'question' || busy) return;
    clearTimeout(busSaveTimer);
    busy = true;
    try {
        state = await call('POST', `/api/rooms/${state.code}/stop`, { ...auth(), answers: busDraft.answers });
        if (state.status === 'reveal') vibrate();
        key = '';
        render();
    } catch (problem) {
        error = problem.message;
        render();
    } finally {
        busy = false;
    }
}

function renderRoom() {
    if (!state) return `<div class="card center">بنوصل للغرفة…</div>`;
    const you = state.players.find((player) => player.id === state.youId);
    const isHost = state.youId === state.hostId;

    if (state.mode === 'bus') return renderBusRoom(you, isHost);

    if (state.status === 'lobby') {
        return `
        <div class="topbar">
            <span>${escapeHtml(you?.name || '')}</span>
            <span class="pill">اللوبي</span>
        </div>
        ${error ? `<div class="err">${escapeHtml(error)}</div>` : ''}
        <div class="card center">
            <span class="label">كود الغرفة</span>
            <div class="code-big">${escapeHtml(state.code)}</div>
            <p class="hint">ابعت الكود أو اللينك لأصحابك، وهما يدخلوا بيه.</p>
            <div class="link-line">${escapeHtml(inviteLink())}</div>
            <div class="btn-row" style="margin-top:12px">
                <button class="wide" id="share-code">ابعت الكود واللينك</button>
                <button class="ghost wide" id="copy-code">انسخ الكود</button>
                <button class="ghost wide" id="copy-link">انسخ اللينك</button>
            </div>
        </div>
        <div class="card">
            <span class="label">تكوين الجولة</span>
            <p class="hint">${escapeHtml(compositionLine(state.composition))}</p>
            ${(state.composition?.notes || []).map((note) => `<p class="note">${escapeHtml(note)}</p>`).join('')}
            <p class="note">وقت كل سؤال ${state.timerSeconds || 30} ثانية.</p>
        </div>
        <div class="card">
            <span class="label">اللاعبين (${state.players.length})</span>
            ${playersList(state.players, state.youId, false)}
        </div>
        <div class="btn-row">
            ${isHost
                ? `<button class="primary" id="start-go">ابدأ اللعبة (${state.total} سؤال)</button>`
                : `<div class="card center hint">مستنيين صاحب الغرفة يبدأ…</div>`}
            <button class="ghost wide" id="leave">خروج من الغرفة</button>
        </div>
        ${leftNote()}
        `;
    }

    if (state.status === 'question') {
        const answered = state.players.filter((player) => player.answered).length;
        if (state.yourAnswer) {
            return `
            <div class="topbar">
                <span>سؤال ${state.index + 1} من ${state.total}</span>
                <span class="pill">${escapeHtml(state.question.category)}</span>
            </div>
            <div class="bar"><i style="width:${Math.round(((state.index + 1) / state.total) * 100)}%"></i></div>
            <p class="note center" data-live="clock"></p>
            <div class="card waiting">
                <div class="big">✓</div>
                <h2>جاوبت</h2>
                <p class="hint">رهانك: <b>${state.yourAnswer.bet}</b> نقطة</p>
                <p class="note" data-live="answered">${answered} من ${state.players.length} جاوبوا. مفيش حد شايف إجابة حد لحد ما آخر واحد يجاوب.</p>
            </div>
            <div class="card">
                <span class="label">اللاعبين</span>
                ${playersList(state.players, state.youId, true)}
            </div>
            ${noticeBanner()}
            ${leftNote()}
            <div class="btn-row" style="margin-top:12px">
                <button class="ghost wide" id="leave-round">خروج من الجولة</button>
            </div>
            `;
        }

        const usedBets = new Set(state.usedBets || []);
        const affordable = Math.max(you?.score ?? 0, 1);
        let betBoxes = [];
        for (let value = state.bet.min; value <= state.bet.max; value += 1) {
            if (usedBets.has(value) || value > affordable) continue;
            betBoxes.push(value);
        }
        if (betBoxes.length === 0) betBoxes = [state.bet.min];
        const betChosen = ui.bet !== null && betBoxes.includes(ui.bet);
        const betShown = betChosen ? ui.bet : betBoxes[0];
        const options = state.question.typed
            ? `<input id="typed" type="text" inputmode="text" autocomplete="off" value="${escapeHtml(ui.text)}" placeholder="اكتب إجابتك هنا" ${betChosen ? '' : 'disabled'}>`
            : `<div class="options" id="options">
                ${state.question.options.map((option, index) => `
                    <button class="option" data-option="${index}" data-on="${ui.option === index}" ${betChosen ? '' : 'disabled'}>
                        <span class="option-key">${index + 1}</span>
                        <span>${escapeHtml(option)}</span>
                    </button>
                `).join('')}
            </div>`;

        return `
        <div class="topbar">
            <span>سؤال ${state.index + 1} من ${state.total}</span>
            <span class="pill">${escapeHtml(state.question.category)}</span>
        </div>
        <div class="bar"><i style="width:${Math.round(((state.index + 1) / state.total) * 100)}%"></i></div>
        <p class="note center" data-live="clock"></p>
        ${error ? `<div class="err">${escapeHtml(error)}</div>` : ''}
        <h1 class="question">${escapeHtml(state.question.q)}</h1>
        <div class="card">
            <div class="row">
                <span class="label" id="bet-label">${betChosen ? 'رهانك' : 'اختار رهانك'}</span>
                <span class="bet-value"><b id="bet-value">${betShown}</b> <span class="hint">من ${state.bet.max}</span></span>
            </div>
            <div class="bet-grid" id="bet-grid">
                ${betBoxes.map((value) => `<button class="bet-box" data-bet="${value}" data-on="${betChosen && ui.bet === value}">${value}</button>`).join('')}
            </div>
            <p class="note">الرقم اللي تلعبه بيخرج من الخانات، وكل رقم بيتلعب مرة واحدة في الجولة.</p>
        </div>
        ${options}
        <div class="btn-row" style="margin-top:14px">
            <button class="primary" id="answer-go" ${betChosen && (state.question.typed ? ui.text.trim().length > 0 : ui.option !== null) && !busy ? '' : 'disabled'}>جاوب</button>
        </div>
        <p class="note center" data-live="answered">${answered} من ${state.players.length} جاوبوا</p>
        ${noticeBanner()}
        ${leftNote()}
        <div class="btn-row" style="margin-top:10px">
            <button class="ghost wide" id="leave-round">خروج من الجولة</button>
        </div>
        `;
    }

    if (state.status === 'reveal') {
        const reveal = state.reveal;
        const mine = reveal.rows.find((row) => row.id === state.youId);
        const correctAnswer = state.question.typed ? reveal.correctText : reveal.correctText;
        return `
        <div class="topbar">
            <span>سؤال ${state.index + 1} من ${state.total}</span>
            <span class="pill">الإجابات ظهرت</span>
        </div>
        <div class="bar"><i style="width:${Math.round(((state.index + 1) / state.total) * 100)}%"></i></div>
        <div class="card">
            <div class="reveal-head">
                <span class="mark ${mine?.right ? 'ok' : 'bad'}">${mine?.timedOut ? '⏱' : mine?.right ? '✓' : '×'}</span>
                <h2>${mine?.timedOut ? 'خلص الوقت' : mine?.right ? 'إجابة صح' : 'الإجابة غلط'}</h2>
            </div>
            <div class="answer-card">
                <span class="label">الإجابة الصح</span>
                <b>${escapeHtml(correctAnswer)}</b>
                ${reveal.why ? `<p class="why">${escapeHtml(reveal.why)}</p>` : ''}
                ${reveal.source ? `<p class="src">المصدر: ${reveal.sourceUrl ? `<a href="${escapeHtml(reveal.sourceUrl)}" target="_blank" rel="noopener">${escapeHtml(reveal.source)}</a>` : escapeHtml(reveal.source)}</p>` : ''}
            </div>
            <p class="hint">${escapeHtml(state.question.q)}</p>
        </div>
        <div class="card">
            <span class="label">رهانات وإجابات الكل</span>
            ${reveal.rows.map((row) => `
                <div class="score-row">
                    <div>
                        <div class="player-name">${escapeHtml(row.name)}${row.id === state.youId ? ' (انت)' : ''}</div>
                        <div class="player-meta">${row.timedOut ? 'خلص الوقت · مفيش نقاط' : `${escapeHtml(row.choiceText)} · رهان ${row.bet}`}</div>
                    </div>
                    <span class="${row.delta >= 0 ? 'delta-pos' : 'delta-neg'}">${row.delta > 0 ? '+' + row.delta : row.delta}</span>
                    <span class="total">${row.score}</span>
                </div>
            `).join('')}
        </div>
        <div class="btn-row">
            ${isHost
                ? `<button class="primary" id="next-go">${state.index + 1 >= state.total ? 'شوف الترتيب' : 'السؤال اللي بعده'}</button>`
                : `<div class="card center hint">مستنيين صاحب الغرفة ينقل للسؤال اللي بعده…</div>`}
            <button class="ghost wide" id="leave-round">خروج من الجولة</button>
        </div>
        ${noticeBanner()}
        ${leftNote()}
        `;
    }

    if (state.status === 'finished') {
        return renderStandings();
    }

    return `<div class="card center">…</div>`;
}

// ---------- render + events ----------

function hasBackTarget() {
    // الرئيسية مفيش وراها حاجة، فمفيش زرار رجوع عليها
    return screen !== 'home';
}

function backBar() {
    return hasBackTarget()
        ? `<div class="backbar"><button class="back-btn" id="back-go" type="button">→ رجوع</button></div>`
        : '';
}

function renderRoomInfo() {
    const you = state.players.find((player) => player.id === state.youId);
    const unit = state.mode === 'bus' ? 'حرف' : 'سؤال';
    const where = state.status === 'lobby'
        ? 'الغرفة لسه في اللوبي'
        : `${state.index + 1} من ${state.total} ${unit}`;
    return `
    <div class="topbar">
        <span>${escapeHtml(you?.name || '')}</span>
        <span class="pill">لوحة الغرفة</span>
    </div>
    <div class="card center">
        <span class="label">كود الغرفة</span>
        <div class="code-big">${escapeHtml(state.code)}</div>
        <p class="hint">ابعت الكود أو اللينك لأصحابك، وهما يدخلوا بيه.</p>
        <div class="link-line">${escapeHtml(inviteLink())}</div>
        <div class="btn-row" style="margin-top:12px">
            <button class="wide" id="share-code">ابعت الكود واللينك</button>
            <button class="ghost wide" id="copy-code">انسخ الكود</button>
            <button class="ghost wide" id="copy-link">انسخ اللينك</button>
        </div>
    </div>
    <div class="card">
        <span class="label">اللاعبين (${state.players.length})</span>
        ${playersList(state.players, state.youId, false)}
    </div>
    <div class="btn-row">
        <button class="primary" id="resume-round">ارجع للجولة · ${escapeHtml(where)}</button>
        <button class="ghost wide" id="leave">خروج من الغرفة</button>
    </div>
    ${noticeBanner()}
    ${leftNote()}
    `;
}

function render() {
    let html;
    if (screen === 'home') html = renderHome();
    else if (screen === 'create') html = renderCreate();
    else if (screen === 'join') html = renderJoin();
    else if (screen === 'room' && roomInfo && state) html = renderRoomInfo();
    else html = renderRoom();
    app.innerHTML = backBar() + html;
    bind();
}

function currentKey() {
    if (screen !== 'room' || !state) return `${screen}|${roomInfo ? 'info' : 'main'}|${error}`;
    if (state.mode === 'bus') {
        return [screen, 'bus', state.status, state.index, error].join('|');
    }
    return [
        screen,
        roomInfo ? 'info' : 'main',
        state.status,
        state.index,
        state.players.length,
        Boolean(state.yourAnswer),
        error,
    ].join('|');
}

let clockSkew = 0;

function updateClock() {
    const nodes = app.querySelectorAll('[data-live="clock"]');
    if (!nodes.length) return;
    if (!state?.timer || state.status !== 'question') {
        for (const node of nodes) node.textContent = '';
        return;
    }
    const left = Math.max(0, Math.ceil((state.timer.endsAt - (Date.now() + clockSkew)) / 1000));
    for (const node of nodes) node.textContent = left > 0 ? `⏱ ${left} ثانية` : 'خلص الوقت';
    const answerButton = app.querySelector('#answer-go');
    if (answerButton && left <= 0) answerButton.disabled = true;
}

setInterval(updateClock, 400);

function refreshBits() {
    if (!state) return;
    const answered = state.players.filter((player) => player.answered).length;
    for (const node of app.querySelectorAll('[data-live="answered"]')) {
        if (state.status === 'question' && state.yourAnswer) {
            node.textContent = `${answered} من ${state.players.length} جاوبوا. مفيش حد شايف إجابة حد لحد ما آخر واحد يجاوب.`;
        } else {
            node.textContent = `${answered} من ${state.players.length} جاوبوا`;
        }
    }
    if (state.mode === 'bus' && state.status === 'question') {
        const ready = state.players.filter((player) => player.submitted).length;
        for (const node of app.querySelectorAll('[data-live="answered"]')) {
            node.textContent = `${ready} من ${state.players.length} جاهزين`;
        }
    }
    const playersBox = app.querySelector('[data-live="players"]');
    if (playersBox && (state.status === 'lobby' || state.status === 'question')) {
        playersBox.outerHTML = playersList(state.players, state.youId, state.status === 'question');
    }
}

function bind() {
    const nameInput = document.getElementById('name');
    if (nameInput) {
        nameInput.addEventListener('input', () => { form.name = nameInput.value; });
    }

    for (const button of app.querySelectorAll('[data-go]')) {
        button.addEventListener('click', () => {
            error = '';
            screen = button.dataset.go;
            render();
        });
    }

    const codeInput = document.getElementById('code');
    if (codeInput) {
        codeInput.addEventListener('input', () => {
            form.code = codeInput.value.replace(/[^0-9]/g, '').slice(0, 6);
            codeInput.value = form.code;
            const go = document.getElementById('join-go');
            if (go) go.disabled = !form.code;
        });
    }

    for (const chip of app.querySelectorAll('[data-cat]')) {
        chip.addEventListener('click', () => {
            const value = chip.dataset.cat;
            if (value === 'all') form.categories = [];
            else if (form.categories.includes(value)) form.categories = form.categories.filter((name) => name !== value);
            else if (form.categories.length < MAX_SECTIONS) form.categories = [...form.categories, value];
            render();
        });
    }
    for (const chip of app.querySelectorAll('[data-level]')) {
        chip.addEventListener('click', () => { form.level = chip.dataset.level; render(); });
    }
    for (const chip of app.querySelectorAll('[data-size]')) {
        chip.addEventListener('click', () => { form.size = Number(chip.dataset.size); render(); });
    }
    for (const chip of app.querySelectorAll('[data-timer]')) {
        chip.addEventListener('click', () => { form.timer = Number(chip.dataset.timer); render(); });
    }
    for (const chip of app.querySelectorAll('[data-mode]')) {
        chip.addEventListener('click', () => { form.mode = chip.dataset.mode; render(); });
    }
    for (const chip of app.querySelectorAll('[data-rounds]')) {
        chip.addEventListener('click', () => { form.rounds = Number(chip.dataset.rounds); render(); });
    }

    const installDismiss = document.getElementById('install-dismiss');
    if (installDismiss) {
        installDismiss.addEventListener('click', () => {
            try {
                localStorage.setItem('installHintHidden', '1');
            } catch {
                /* private mode */
            }
            render();
        });
    }
    const installGo = document.getElementById('install-go');
    if (installGo) {
        installGo.addEventListener('click', async () => {
            if (!installPrompt) return;
            installPrompt.prompt();
            try {
                await installPrompt.userChoice;
            } catch {
                // the browser can refuse without telling us why; nothing to do
            }
            installPrompt = null;
            render();
        });
    }

    const createGo = document.getElementById('create-go');
    if (createGo) createGo.addEventListener('click', createRoom);

    const joinGo = document.getElementById('join-go');
    if (joinGo) joinGo.addEventListener('click', joinRoom);

    const shareCode = document.getElementById('share-code');
    if (shareCode) shareCode.addEventListener('click', shareRoom);

    const copyCode = document.getElementById('copy-code');
    if (copyCode) copyCode.addEventListener('click', async () => {
        try {
            await navigator.clipboard.writeText(state.code);
            copyCode.textContent = 'اتنسخ ✓';
        } catch {
            copyCode.textContent = state.code;
        }
    });

    const copyLink = document.getElementById('copy-link');
    if (copyLink) copyLink.addEventListener('click', async () => {
        try {
            await navigator.clipboard.writeText(inviteLink());
            copyLink.textContent = 'اتنسخ ✓';
        } catch {
            copyLink.textContent = inviteLink();
        }
    });

    const backGo = document.getElementById('back-go');
    if (backGo) backGo.addEventListener('click', goBack);

    const resumeRound = document.getElementById('resume-round');
    if (resumeRound) resumeRound.addEventListener('click', () => {
        roomInfo = false;
        key = '';
        render();
    });

    const resumeRoom = document.getElementById('resume-room');
    if (resumeRoom) resumeRoom.addEventListener('click', resumeSession);

    const startGo = document.getElementById('start-go');
    if (startGo) startGo.addEventListener('click', startGame);

    const nextGo = document.getElementById('next-go');
    if (nextGo) nextGo.addEventListener('click', nextQuestion);

    const answerGo = document.getElementById('answer-go');
    if (answerGo) answerGo.addEventListener('click', submitAnswer);
    for (const input of app.querySelectorAll('[data-bus-cat]')) {
        input.addEventListener('input', () => {
            busDraft.answers[input.dataset.busCat] = input.value;
            scheduleBusSave();
        });
    }
    const busStop = document.getElementById('bus-stop');
    if (busStop) busStop.addEventListener('click', sayStop);

    const leave = document.getElementById('leave');
    if (leave) leave.addEventListener('click', () => leaveNow(false));

    const leaveRound = document.getElementById('leave-round');
    if (leaveRound) leaveRound.addEventListener('click', () => leaveNow(true));

    const again = document.getElementById('again');
    if (again) again.addEventListener('click', async () => {
        const config = state ? { category: state.config?.category, level: state.config?.level, size: state.total } : {};
        await createRoom(config);
    });

    for (const box of app.querySelectorAll('[data-bet]')) {
        box.addEventListener('click', () => applyBet(Number(box.dataset.bet)));
    }

    for (const option of app.querySelectorAll('[data-option]')) {
        option.addEventListener('click', () => {
            if (ui.bet === null) return;
            ui.option = Number(option.dataset.option);
            for (const other of app.querySelectorAll('[data-option]')) {
                other.dataset.on = String(Number(other.dataset.option) === ui.option);
            }
            updateAnswerButton();
        });
    }

    const typed = document.getElementById('typed');
    if (typed) {
        typed.addEventListener('input', () => {
            ui.text = typed.value;
            updateAnswerButton();
        });
    }
}

// ---------- actions ----------

function goBack() {
    error = '';
    if (screen === 'room') {
        if (roomInfo) {
            roomInfo = false;
            key = '';
            render();
            return;
        }
        // في نص الجولة أو في اللوبي: مانخليهوش يخرج من الغرفة بالرجوع
        if (state && state.status !== 'lobby') {
            roomInfo = true;
            key = '';
            render();
            return;
        }
        if (state && state.status === 'lobby') {
            watching = false;
            stopPolling();
            screen = 'home';
            render();
            return;
        }
    }
    if (screen === 'create' || screen === 'join') {
        screen = 'home';
        render();
        return;
    }
    if (screen === 'home') {
        if (history.length > 1) history.back();
        return;
    }
    screen = 'home';
    render();
}

async function resumeSession() {
    if (!session) return;
    try {
        state = await call('GET', `/api/rooms/${session.code}/state?playerId=${encodeURIComponent(session.playerId)}&token=${encodeURIComponent(session.token)}`);
        watching = true;
        screen = 'room';
        roomInfo = false;
        key = '';
        startPolling();
        render();
    } catch {
        saveSession(null);
        error = 'الغرفة دي اتقفلت. اعمل غرفة جديدة.';
        render();
    }
}

async function createRoom(overrides = {}) {
    if (busy) return;
    busy = true;
    error = '';
    render();
    try {
        const body = {
            name: form.name.trim() || 'لاعب 1',
            category: (overrides.categories || form.categories).length === 1 ? (overrides.categories || form.categories)[0] : ((overrides.categories || form.categories).length ? 'mix' : 'all'),
            categories: overrides.categories || form.categories,
            level: overrides.level || form.level,
            size: overrides.size || form.size,
            timer: overrides.timer || form.timer,
            mode: overrides.mode || form.mode,
            rounds: overrides.rounds || form.rounds,
        };
        const data = await call('POST', '/api/rooms', body);
        saveSession({ code: data.code, playerId: data.playerId, token: data.token, name: body.name, config: body });
        form.name = body.name;
        state = data.state;
        watching = true;
        screen = 'room';
        ui = { bet: null, option: null, text: '' };
        key = '';
        startPolling();
        render();
    } catch (problem) {
        error = problem.message;
    } finally {
        busy = false;
        render();
    }
}

async function joinRoom() {
    if (busy) return;
    const code = form.code.trim().toUpperCase();
    if (code.length !== 6) {
        error = 'الكود 6 حروف، اكتبه كامل';
        render();
        return;
    }
    busy = true;
    error = '';
    render();
    try {
        const body = { name: form.name.trim() || 'لاعب' };
        const data = await call('POST', `/api/rooms/${code}/join`, body);
        saveSession({ code: data.code, playerId: data.playerId, token: data.token, name: body.name, config: null });
        state = data.state;
        watching = true;
        screen = 'room';
        ui = { bet: null, option: null, text: '' };
        key = '';
        startPolling();
        render();
    } catch (problem) {
        error = problem.message;
    } finally {
        busy = false;
        render();
    }
}

async function startGame() {
    try {
        state = await call('POST', `/api/rooms/${state.code}/start`, auth());
        ui = { bet: null, option: null, text: '' };
        render();
    } catch (problem) {
        error = problem.message;
        render();
    }
}

async function nextQuestion() {
    try {
        state = await call('POST', `/api/rooms/${state.code}/next`, auth());
        ui = { bet: null, option: null, text: '' };
        render();
    } catch (problem) {
        error = problem.message;
        render();
    }
}

async function submitAnswer() {
    if (busy || ui.bet === null) return;
    const typed = state.question.typed;
    if (!typed && ui.option === null) return;
    if (typed && !ui.text.trim()) return;
    busy = true;
    render();
    try {
        const body = { ...auth(), bet: ui.bet };
        if (typed) body.text = ui.text.trim();
        else body.optionIndex = ui.option;
        state = await call('POST', `/api/rooms/${state.code}/answer`, body);
        if (state.status === 'reveal') vibrate();
        render();
    } catch (problem) {
        error = problem.message;
    } finally {
        busy = false;
        render();
    }
}

function applyBet(value) {
    ui.bet = value;
    const display = document.getElementById('bet-value');
    if (display) display.textContent = String(value);
    const label = document.getElementById('bet-label');
    if (label) label.textContent = 'رهانك';
    for (const option of app.querySelectorAll('[data-option]')) option.disabled = false;
    const typed = document.getElementById('typed');
    if (typed) typed.disabled = false;
    for (const box of app.querySelectorAll('[data-bet]')) {
        box.dataset.on = String(Number(box.dataset.bet) === value);
    }
    updateAnswerButton();
}

function updateAnswerButton() {
    const go = document.getElementById('answer-go');
    if (!go || !state || !state.question) return;
    const ready = ui.bet !== null && (state.question.typed ? ui.text.trim().length > 0 : ui.option !== null);
    go.disabled = !ready || busy;
}

function auth() {
    return { playerId: session.playerId, token: session.token };
}

async function leaveNow(confirmFirst) {
    if (confirmFirst && !window.confirm('متأكد إنك عايز تخرج من الجولة؟ الجولة هتخلص عليك والنتيجة مش هتتحسب لك.')) return;
    const current = state;
    const creds = auth();
    saveSession(null);
    state = null;
    stopPolling();
    screen = 'home';
    error = '';
    render();
    if (!current || !current.code) return;
    try {
        await call('POST', `/api/rooms/${current.code}/leave`, creds);
    } catch {
        // الغرفة يتيمه تكون قفلت خلاص، مفيش حاجة تتعمل
    }
}

function inviteLink() {
    return `${location.origin}${location.pathname}?code=${state.code}`;
}

function shareRoom() {
    const link = inviteLink();
    const text = `يلا نلعب لعبة معلومات عامة\nالكود: ${state.code}\n${link}`;
    if (navigator.share) {
        navigator.share({ text }).catch(() => {});
        return;
    }
    navigator.clipboard.writeText(text).then(() => {
        const button = document.getElementById('share-code');
        if (button) button.textContent = 'اتنسخ ✓';
    }).catch(() => {});
}

function vibrate() {
    if (navigator.vibrate) navigator.vibrate(80);
}

// ---------- polling ----------

function startPolling() {
    stopPolling();
    pollTimer = setInterval(tick, 1400);
}

function stopPolling() {
    if (pollTimer) clearInterval(pollTimer);
    pollTimer = null;
}

async function tick() {
    if (!session || pollBusy) return;
    if (!watching) return;
    pollBusy = true;
    try {
        const next = await call('GET', `/api/rooms/${session.code}/state?playerId=${encodeURIComponent(session.playerId)}&token=${encodeURIComponent(session.token)}`);
        const previousStatus = state?.status;
        const previousIndex = state?.index;
        state = next;
        if (state.timer) clockSkew = state.timer.now - Date.now();
        updateClock();
        if (screen !== 'room') {
            screen = 'room';
            render();
            return;
        }
        if (previousStatus !== state.status) {
            ui = { bet: null, option: null, text: '' };
            if (state.status === 'reveal') vibrate();
        }
        if (previousIndex !== state.index) ui = { bet: null, option: null, text: '' };
        if (state.mode === 'bus' && state.status === 'question') busDraftFor(state);
        const nextKey = currentKey();
        if (nextKey !== key) render();
        else refreshBits();
    } catch (problem) {
        if (problem.message.includes('مفيش غرفة')) {
            saveSession(null);
            state = null;
            watching = false;
            stopPolling();
            screen = 'home';
            error = 'الغرفة اتقفلت. اعمل غرفة جديدة.';
            render();
        }
    } finally {
        pollBusy = false;
    }
}

// ---------- boot ----------

async function boot() {
    try {
        meta = await call('GET', '/api/meta');
    } catch {
        meta = { total: 0, categories: [] };
    }

    const params = new URLSearchParams(location.search);
    const code = (params.get('code') || '').replace(/[^0-9]/g, '').slice(0, 6);
    if (code) {
        form.code = code;
        screen = 'join';
    }

    if (session) {
        try {
            state = await call('GET', `/api/rooms/${session.code}/state?playerId=${encodeURIComponent(session.playerId)}&token=${encodeURIComponent(session.token)}`);
            screen = 'room';
            startPolling();
        } catch {
            saveSession(null);
            state = null;
        }
    }

    key = currentKey();
    render();
}

// keep the key in sync after a render triggered by local actions
const originalRender = render;
render = function patchedRender() {
    originalRender();
    key = currentKey();
};

window.addEventListener('beforeinstallprompt', (event) => {
    event.preventDefault();
    installPrompt = event;
    if (screen === 'home') render();
});

if ('serviceWorker' in navigator) {
    window.addEventListener('load', () => {
        navigator.serviceWorker.register('/sw.js').catch(() => {});
    });
}

boot();
