// Token Widget for Windows: the black a widget on the right edge, showing Claude and GPT quotas.
import { Spring, WEB, animator, attach, pace, rowCentre, cardCentre } from './black-a.js';

const tw = window.tw;
const $ = (q, root = document) => root.querySelector(q);
const clamp = (v, low, high) => Math.min(Math.max(v, low), high);
const QUICK = { response: 0.16, damping: 1 };
const SIDE = 68, CARD = 180, CARD_H = 88, SET = 304, MAX_SET = 660;
const HOVER_OPEN = 80, RING_FOCUS = 60, LEAVE = 350, LEAVE_SETTINGS = 900;
const OPEN_REFRESH = 60_000, STAY_REFRESH = 300_000;

const SERVICE = {
  claude: { name: 'Claude', color: '#E8707A', icon: 'M12 4v16M5.1 8l13.8 8M18.9 8L5.1 16', login: 'claude auth login', tool: 'claude', product: 'Claude Code' },
  gpt: { name: 'GPT', color: '#9D8CF0', icon: 'M12 3.5l7.4 4.25v8.5L12 20.5l-7.4-4.25v-8.5z', login: 'codex login', tool: 'codex', product: 'Codex CLI' },
};
/** Sample numbers for the "範例" source. They are shown with a 範例 tag and never mixed with real ones. */
const DEMO = [
  { id: 'claude', plan: null, issue: null, updatedAt: null, windows: [{ kind: 'session', usedPercent: 38, resetsAt: null }, { kind: 'weekly', usedPercent: 52, resetsAt: null }] },
  { id: 'gpt', plan: null, issue: null, updatedAt: null, windows: [{ kind: 'session', usedPercent: 64, resetsAt: null }, { kind: 'weekly', usedPercent: 27, resetsAt: null }] },
];
const KIND = { session: '5 小時', weekly: '每週' };
const MEASURE = { used: '已用', remaining: '剩餘' };
const ISSUE = {
  loading: ['讀取中', '讀取中…'], signedOut: ['未登入', 'CLI 尚未登入，請到設定查看步驟。'],
  commandMissing: ['未安裝 CLI', '找不到官方 CLI，請先安裝。'], unreachable: ['讀取失敗', '暫時讀不到，稍後會再試。'],
};
const ICON = {
  pin: 'M8.5 3.5h7M9.5 3.5v6L6.5 13v1.5h11V13l-3-3.5v-6M12 14.5V21', x: 'M4 4l16 16M20 4L4 20',
  gear: 'M12 8.8a3.2 3.2 0 110 6.4 3.2 3.2 0 010-6.4zM10.3 3h3.4l.5 2.5 1.9 1.1 2.4-.9 1.7 3-1.9 1.6v2.4l1.9 1.6-1.7 3-2.4-.9-1.9 1.1-.5 2.5h-3.4l-.5-2.5-1.9-1.1-2.4.9-1.7-3 1.9-1.6v-2.4L3.8 8.7l1.7-3 2.4.9 1.9-1.1z',
};
const icon = (d, color = '') => `<svg class="icon" viewBox="0 0 24 24" aria-hidden="true"${color && ` style="stroke:${color}"`}><path d="${d}"/></svg>`;

// ---- data ----
let settings = { quotaWindow: 'weekly', quotaMeasure: 'used', source: 'live' };
let statuses = [], autostart = false, lastRead = 0, reading = false, stayTimer = 0;

const percent = (f) => (f == null || !Number.isFinite(f) ? '—' : `${Math.round(f * 100)}%`);
const clock = (ms) => new Intl.DateTimeFormat('zh-TW', { hour: '2-digit', minute: '2-digit', hour12: false }).format(ms);
const weekday = (ms) => new Intl.DateTimeFormat('zh-TW', { weekday: 'short' }).format(ms);

/** Everything the screen shows, worked out from the readings and the settings. */
function items() {
  const demo = settings.source === 'demo';
  return (demo ? DEMO : statuses).map((s) => {
    const fraction = (kind) => {
      const w = s.windows.find((x) => x.kind === kind);
      return w ? (settings.quotaMeasure === 'used' ? w.usedPercent : Math.max(100 - w.usedPercent, 0)) / 100 : null;
    };
    const shown = fraction(settings.quotaWindow), reset = s.windows.find((x) => x.kind === settings.quotaWindow)?.resetsAt;
    let foot = MEASURE[settings.quotaMeasure];
    if (s.issue === 'unreachable' && s.updatedAt) foot = `讀取失敗，${clock(s.updatedAt)} 的數字`;
    else if (reset) foot += `，${reset - Date.now() < 86_400_000 ? clock(reset) : `${weekday(reset)} ${clock(reset)}`} 重設`;
    return {
      ...SERVICE[s.id], id: s.id, demo, issue: s.issue, plan: s.plan, label: percent(shown), f: clamp(shown ?? 0, 0, 1), foot,
      pairs: ['session', 'weekly'].filter((k) => fraction(k) != null).map((k) => [percent(fraction(k)), KIND[k]]),
      why: s.windows.length ? null : ISSUE[s.issue]?.[1] ?? '沒有額度資料。',
    };
  });
}

async function refresh(force = false) {
  if (settings.source !== 'live' || reading || (!force && Date.now() - lastRead < OPEN_REFRESH)) return;
  reading = true; lastRead = Date.now();
  try { statuses = await tw.readQuota(); } catch {} finally { reading = false; }
  show();
}

// ---- the widget ----
const stage = $('#stage');
stage.innerHTML = '<section class="wid collapsed" aria-label="Token Widget"><svg class="shape" aria-hidden="true"><path/></svg><button class="dot" aria-label="展開 Token Widget"></button><div class="inside"><div class="rows"></div><div class="card"></div><div class="set"></div></div><button class="gear" aria-label="設定"></button></section>';
const el = $('.wid'), path = $('.shape path'), inside = $('.inside'), dot = $('.dot'), rowsEl = $('.rows'), cardEl = $('.card'), setEl = $('.set'), gearEl = $('.gear');
gearEl.innerHTML = icon(ICON.gear);

const w = new Spring(14), h = new Spring(32), card = new Spring(0), cardY = new Spring(0), gear = new Spring(0);
let appear = [], sweep = [], rowEls = [], arcs = [], labels = [];
let list = [], phase = 'collapsed', focus = -1, pinned = false, expanded = false, opening = false;
let edge, W = 0, H = 0, setH = 0, kick = () => {};
let dwell = 0, dwelling = null, leaving = 0, interactive = false;
const sidebarLength = () => list.length * 84 + 16;

function draw() {
  const high = Math.max(h.value, 0);
  const d = edge.path({ width: w.value, height: high, card: card.value, cardY: cardY.value });
  path.setAttribute('d', d);
  inside.style.clipPath = `path('${d || 'M0 0Z'}')`;
  const room = Math.max((high - CARD_H) / 2, 0);
  cardEl.style.left = `${W - SIDE - CARD}px`; cardEl.style.top = `${H / 2 + clamp(cardY.value, -room, room) - CARD_H / 2}px`;
  const g = Math.max(gear.value, 0), [gx, gy] = edge.at(SIDE / 2, high / 2 + 32);
  // Placed with `translate`, not inside `transform`: the press feedback (`scale` in style.css) must shrink it around
  // its own centre. Inside `transform` it shrank towards the corner of the window, slid out from under the pointer,
  // and the release landed beside it, so the click never happened.
  gearEl.style.translate = `${gx - 22}px ${gy - 22}px`; gearEl.style.transform = `scale(${g})`; gearEl.style.opacity = Math.min(g * 2, 1);
  rowEls.forEach((row, i) => {
    const s = Math.max(appear[i].value, 0), f = sweep[i].value;
    row.style.transform = `scale(${0.5 + s / 2})`; row.style.opacity = Math.min(s, 1);
    arcs[i].style.strokeDasharray = `${Math.max(f, 0) * 100} 200`; arcs[i].style.visibility = f > 0.002 ? '' : 'hidden';   // no dot left behind at 0%
  });
  // Once it has fully folded away, hand the rest of the screen back.
  if (phase === 'collapsed' && expanded && springs().every((s) => s.settled)) { expanded = false; interactive = false; tw.shrink(); }
}
const springs = () => [w, h, card, cardY, gear, ...appear, ...sweep];

/** Rows are rebuilt only when the list of subscriptions itself changes. */
function build() {
  rowsEl.innerHTML = list.map((m, i) => `<button class="row" data-i="${i}"><svg class="ring" viewBox="0 0 40 40" aria-hidden="true"><circle class="track" cx="20" cy="20" r="18"/><circle class="arc" cx="20" cy="20" r="18" pathLength="100" stroke="${m.color}"/><g class="icon" transform="translate(11 11) scale(.75)" style="stroke-width:2.1"><path d="${m.icon}"/></g></svg><span class="roll"></span></button>`).join('');
  rowEls = [...rowsEl.querySelectorAll('.row')]; arcs = [...rowsEl.querySelectorAll('.arc')]; labels = [...rowsEl.querySelectorAll('.roll')];
  appear = list.map(() => new Spring(0)); sweep = list.map(() => new Spring(0));
  rowEls.forEach((row, i) => { row.onclick = () => showCard(i); row.inert = phase !== 'sidebar'; });
  kick = animator(springs(), draw);
}

function layout() {
  W = innerWidth; H = innerHeight; edge = attach('right', W, H);
  rowEls.forEach((row, i) => Object.assign(row.style, { left: `${W - SIDE}px`, top: `${H / 2 + rowCentre(i, list.length) - 42}px`, width: `${SIDE}px`, height: '84px' }));
  Object.assign(dot.style, { left: `${W - 20}px`, top: `${H / 2 - 22}px`, width: '20px', height: '44px' });
  setEl.style.maxHeight = `${Math.max(Math.min(MAX_SET, H - 140), 120)}px`;
  setH = setEl.offsetHeight; setEl.style.top = `${H / 2 - setH / 2}px`;
  draw();
}

function roll(node, text) {
  const now = $('.now', node);
  if (now?.textContent === text) return;
  if (!now) { node.innerHTML = '<span class="now" style="animation:none"></span>'; node.firstChild.textContent = text; return; }
  node.querySelectorAll('.was').forEach((n) => n.remove());
  now.className = 'was'; now.removeAttribute('style');
  node.append(Object.assign(document.createElement('span'), { className: 'now', textContent: text }));
  now.addEventListener('animationend', () => now.remove(), { once: true });
}

/** Puts the current numbers on screen. Wakes the animation only when a ring really has to move. */
function show() {
  const next = items();
  const rebuilt = next.length !== list.length || next.some((m, i) => m.id !== list[i].id);
  list = next;
  if (rebuilt) { build(); enter(phase); }
  list.forEach((m, i) => {
    roll(labels[i], m.label);
    rowEls[i].setAttribute('aria-label', `${m.name}${m.demo ? '（範例）' : ''}，${m.pairs.length ? m.pairs.map(([v, c]) => `${c} ${v}`).join('，') : m.why}`);
    if (phase === 'sidebar') sweep[i].to(m.f, pace(WEB.ringUpdate));
  });
  if (focus >= 0) fillFace($('.face:not(.gone)', cardEl), list[focus]);
  renderSettings();
  layout();
  if (phase === 'settings') { h.to(setH, pace(WEB.settings)); }
  if (rebuilt && phase === 'sidebar') h.to(sidebarLength(), pace(WEB.settings));
  if (springs().some((s) => !s.settled)) kick();
}

function enter(next) {
  phase = next; el.classList.remove('collapsed', 'sidebar', 'settings'); el.classList.add(next);
  const side = next === 'sidebar';
  rowEls.forEach((row) => { row.inert = !side; }); setEl.inert = next !== 'settings'; dot.inert = next !== 'collapsed'; gearEl.inert = next === 'collapsed';
  clearTimeout(leaving); leaving = 0; clearTimeout(dwell); dwelling = null;
  list.forEach((m, i) => {
    appear[i].to(side ? 1 : 0, side ? pace(WEB.ringAppear, i) : QUICK);
    sweep[i].to(side ? m.f : 0, side ? pace(WEB.ringSweep, i) : QUICK);
  });
}

async function open() {
  if (phase !== 'collapsed' || opening) return;
  opening = true;
  let answer;
  try {
    // The window is about to change size. Go blank for that instant, so that no stale picture is stretched or misplaced.
    el.style.visibility = 'hidden';
    await Promise.race([new Promise((done) => requestAnimationFrame(() => requestAnimationFrame(done))), new Promise((done) => setTimeout(done, 80))]);
    answer = await tw.expand();                                           // the window grows first, then the black
  } finally { opening = false; if (!answer?.ok) el.style.visibility = ''; }
  if (!answer?.ok) return;                                                // a fullscreen program is in front
  if (innerWidth < SET) await new Promise((done) => {
    const on = () => { if (innerWidth >= SET) finish(); }, finish = () => { removeEventListener('resize', on); clearTimeout(limit); done(); };
    const limit = setTimeout(finish, 400); addEventListener('resize', on);
  });
  enter('sidebar'); expanded = true; interactive = true; layout(); el.style.visibility = '';   // the phase first: a folded widget hands its window back
  w.to(SIDE, pace(WEB.openWidth)); h.to(sidebarLength(), pace(WEB.openHeight)); gear.to(1, pace(WEB.gearIn)); kick();
  refresh();
  clearInterval(stayTimer); stayTimer = setInterval(() => { if (!document.hidden) refresh(true); }, STAY_REFRESH);
  if (!answer.pointerInside) pointer(null);                               // it left while the window was growing
}

function collapse() {
  if (phase === 'collapsed') return;
  enter('collapsed'); hideCard();
  w.to(14, pace(WEB.closeWidth)); h.to(32, pace(WEB.closeHeight)); gear.to(0, pace(WEB.gearOut));
  clearInterval(stayTimer); stayTimer = 0; kick();
}

/** Told by the system to disappear at once (a game went fullscreen, the screen changed). */
function reset() {
  enter('collapsed'); focus = -1; pinned = false; expanded = false; interactive = false;
  cardEl.replaceChildren(); clearInterval(stayTimer); stayTimer = 0;
  el.style.visibility = ''; w.jump(14); h.jump(32); card.jump(0); gear.jump(0); [...appear, ...sweep].forEach((s) => s.jump(0));
  layout();
}

function toggleSettings() {
  if (phase === 'collapsed') return;
  const going = phase === 'sidebar';
  enter(going ? 'settings' : 'sidebar'); hideCard();
  if (going) { renderSettings(); layout(); refresh(); }
  w.to(going ? SET : SIDE, pace(WEB.settings)); h.to(going ? setH : sidebarLength(), pace(WEB.settings)); kick();
}

function fillFace(face, m) {
  if (!face) return;
  const body = m.why ? `<p class="why">${m.why}</p>` : `<dl>${m.pairs.map(([, c]) => `<div><dt>${c}</dt><dd><span class="roll"></span></dd></div>`).join('')}</dl><p class="foot"></p>`;
  const key = m.why ?? m.pairs.map(([, c]) => c).join();
  if (face.dataset.key !== key) { face.dataset.key = key; $('.body', face).innerHTML = body; }
  face.querySelectorAll('dd .roll').forEach((node, k) => roll(node, m.pairs[k][0]));
  if (!m.why) $('.foot', face).textContent = m.foot;
}

function showCard(i) {
  if (phase !== 'sidebar' || i === focus) return;
  const m = list[i], y = cardCentre(i, list.length);
  if (card.value < 1) cardY.jump(y); else cardY.to(y, pace(WEB.cardSlide));
  focus = i; card.to(CARD, pace(WEB.card)); dropFaces();
  const face = document.createElement('div'); face.className = 'face';
  face.innerHTML = `<header>${m.name}${m.demo ? '<small>範例</small>' : ''}<button class="pin">${icon(ICON.pin)}</button></header><div class="body"></div>`;
  const pin = $('.pin', face), mark = () => { pin.setAttribute('aria-pressed', pinned); pin.setAttribute('aria-label', pinned ? '取消固定' : '固定'); pin.title = pinned ? '取消固定' : '固定，移開滑鼠也不收起'; pin.style.color = pinned ? m.color : ''; };
  pin.onclick = () => { pinned = !pinned; mark(); }; mark();
  fillFace(face, m); cardEl.append(face); kick();
}
function dropFaces() { cardEl.querySelectorAll('.face:not(.gone)').forEach((f) => { f.classList.add('gone'); f.inert = true; f.addEventListener('animationend', () => f.remove(), { once: true }); }); }
function hideCard() { focus = -1; pinned = false; dropFaces(); card.to(0, pace(WEB.closeWidth)); }

// ---- settings ----
const SEGMENTS = [
  ['圓環顯示', 'quotaWindow', [['weekly', '每週額度'], ['session', '5 小時額度']]],
  ['額度數字', 'quotaMeasure', [['used', '已使用'], ['remaining', '剩餘']]],
  ['用量資料', 'source', [['live', '即時'], ['demo', '範例']]],
];
const seg = (name, key, options) => `<div class="seg" role="group" aria-label="${name}"><span class="quiet">${name}</span><div data-key="${key}"><i style="width:calc((100% - 6px)/${options.length})"></i>${options.map(([v, t]) => `<button data-v="${v}">${t}</button>`).join('')}</div></div>`;
setEl.innerHTML = `<header><h2>Token Widget</h2><button class="x" aria-label="關閉設定">${icon(ICON.x)}</button></header>${SEGMENTS.map((s) => seg(...s)).join('')}<div class="subs"></div><p class="quiet note"></p>${seg('開機自動啟動', 'autostart', [['on', '開'], ['off', '關']])}<button class="plain quit">結束 Token Widget</button>`;
$('.x', setEl).onclick = toggleSettings;
$('.quit', setEl).onclick = () => tw.quit();
gearEl.onclick = toggleSettings;
dot.onclick = open;
setEl.addEventListener('click', async (e) => {
  const button = e.target.closest('button'), key = button?.parentElement.dataset.key;
  if (key === 'autostart') { autostart = await tw.setAutostart(button.dataset.v === 'on'); renderSettings(); }
  else if (key) { settings = await tw.saveSettings({ [key]: button.dataset.v }); show(); if (key === 'source') refresh(true); }
  else if (button?.dataset.copy) { if (await tw.copy(button.dataset.copy)) { button.textContent = '已拷貝'; setTimeout(() => { button.textContent = '拷貝指令'; }, 1600); } }
  else if (button?.classList.contains('recheck')) refresh(true);
});

function renderSettings() {
  const live = settings.source === 'live', value = { ...settings, autostart: autostart ? 'on' : 'off' };
  setEl.querySelectorAll('[data-key]').forEach((group) => {
    const buttons = [...group.querySelectorAll('button')], on = buttons.findIndex((b) => b.dataset.v === value[group.dataset.key]);
    buttons.forEach((b, i) => b.setAttribute('aria-pressed', i === on)); group.firstChild.style.transform = `translateX(${Math.max(on, 0) * 100}%)`;
  });
  const html = !live ? '' : statuses.map((s) => {
    const m = SERVICE[s.id], state = s.issue ? ISSUE[s.issue][0] : `已連線${s.plan ? ` · ${s.plan[0].toUpperCase()}${s.plan.slice(1)}` : ''}`;
    const help = s.issue === 'signedOut' ? `<div class="help"><p class="quiet">在終端機（PowerShell）執行 <code>${m.login}</code> 登入一次即可。</p><div class="pills"><button class="chip" data-copy="${s.id}">拷貝指令</button><button class="chip recheck">重新檢查</button></div></div>`
      : s.issue === 'commandMissing' ? `<div class="help"><p class="quiet">找不到 <code>${m.tool}</code> 指令。請先安裝官方的 ${m.product} 並登入。</p><div class="pills"><button class="chip recheck">重新檢查</button></div></div>` : '';
    return `<div class="sub"><div>${icon(m.icon, m.color)}${m.name}<span>${state}</span></div>${help}</div>`;
  }).join('');
  const subs = $('.subs', setEl);
  if (subs.dataset.html !== html) { subs.dataset.html = html; subs.innerHTML = html; }
  $('.note', setEl).textContent = live ? 'Claude 與 GPT 由各自的官方 CLI 回報，小工具不讀取登入憑證。' : '這是範例數字，不是你的真實額度。';
}

// ---- pointer ----
function setInteractive(on) { if (on !== interactive) { interactive = on; tw.interactive(on); } }

/** `target` is what the pointer is on, or null when it is on nothing of ours. */
function pointer(target) {
  if (!target) {
    clearTimeout(dwell); dwelling = null;
    if (phase !== 'collapsed' && !pinned && !leaving) leaving = setTimeout(() => { leaving = 0; collapse(); }, phase === 'settings' ? LEAVE_SETTINGS : LEAVE);
    return;
  }
  clearTimeout(leaving); leaving = 0;
  const on = phase === 'collapsed' ? target.closest('.dot') : phase === 'sidebar' && !pinned ? target.closest('.row') : null;
  if (on === dwelling) return;
  clearTimeout(dwell); dwelling = on;
  if (on) dwell = setTimeout(() => (on === dot ? open() : showCard(+on.dataset.i)), on === dot ? HOVER_OPEN : RING_FOCUS);
}
// Real mouse moves only: the panel growing under a resting pointer must not count as hovering a ring.
addEventListener('mousemove', (e) => {
  const ours = e.target.closest?.('.shape path, button, .card, .set') ? e.target : null;
  if (expanded) setInteractive(!!ours);
  pointer(e.buttons && !ours ? e.target : ours);                         // a held button never counts as leaving
});
document.documentElement.addEventListener('mouseleave', () => { if (expanded) setInteractive(false); pointer(null); });
addEventListener('resize', layout);
addEventListener('contextmenu', (e) => e.preventDefault());

// ---- start ----
tw.onReset(reset);
tw.onAutostart((on) => { autostart = on; renderSettings(); });
const first = await tw.state();
settings = first.settings; statuses = first.statuses; autostart = first.autostart;
show();
