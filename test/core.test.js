'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const quota = require('../src/quota');
const { isFullscreen, hasFrame, NOTIFICATION } = require('../src/fullscreen');
const { bounds, settle } = require('../src/placement');

// ---- quota answers ----
test('codex: tells the 5-hour window from the weekly one by its length', () => {
  const r = quota.parseCodex({ id: 2, result: { rateLimits: { planType: 'plus',
    primary: { usedPercent: 12, windowDurationMins: 300, resetsAt: 1800000000 },
    secondary: { usedPercent: 40.5, windowDurationMins: 10080, resetsAt: 1800500000 } } } });
  assert.deepEqual(r, { plan: 'plus', windows: [
    { kind: 'session', usedPercent: 12, resetsAt: 1800000000000 }, { kind: 'weekly', usedPercent: 40.5, resetsAt: 1800500000000 }] });
});
test('codex: a plan with only a weekly window still reads', () => {
  const r = quota.parseCodex({ result: { rateLimits: { primary: { usedPercent: 3, windowDurationMins: 10080 } } } });
  assert.deepEqual(r.windows, [{ kind: 'weekly', usedPercent: 3, resetsAt: null }]);
});
test('codex: an auth error means signed out, anything else unreachable', () => {
  assert.throws(() => quota.parseCodex({ id: 2, error: { message: 'Not authenticated' } }), { issue: 'signedOut' });
  assert.throws(() => quota.parseCodex({ id: 2, error: { message: 'boom' } }), { issue: 'unreachable' });
});
test('claude: reads both windows and the reset time', () => {
  const r = quota.parseClaude({ type: 'control_response', response: { request_id: 'usage', response: {
    subscription_type: 'max', rate_limits_available: true,
    rate_limits: { five_hour: { utilization: 38, resets_at: '2026-12-18T10:00:00.000+00:00' }, seven_day: { utilization: 52, resets_at: '2026-12-21T00:00:00Z' } } } } });
  assert.equal(r.plan, 'max');
  assert.deepEqual(r.windows, [
    { kind: 'session', usedPercent: 38, resetsAt: Date.UTC(2026, 11, 18, 10) }, { kind: 'weekly', usedPercent: 52, resetsAt: Date.UTC(2026, 11, 21) }]);
});
test('claude: no rate limits available means the CLI is not signed in', () => {
  assert.throws(() => quota.parseClaude({ response: { response: { rate_limits_available: false } } }), { issue: 'signedOut' });
  assert.throws(() => quota.parseClaude({ response: {} }), { issue: 'unreachable' });
});
test('claude: a window without a number is left out, not shown as zero', () => {
  const r = quota.parseClaude({ response: { response: { rate_limits_available: true, rate_limits: { five_hour: { utilization: null }, seven_day: { utilization: 7 } } } } });
  assert.deepEqual(r.windows, [{ kind: 'weekly', usedPercent: 7, resetsAt: null }]);
});

// ---- finding the tools ----
const winEnv = { PATH: 'C:\\Windows\\system32;C:\\Tools', APPDATA: 'C:\\Users\\me\\AppData\\Roaming', LOCALAPPDATA: 'C:\\Users\\me\\AppData\\Local' };
const find = (name, files, env = winEnv) => quota.locate(name, { platform: 'win32', env, home: 'C:\\Users\\me', exists: (f) => files.includes(f) });
test('windows: the native installer location wins', () => {
  assert.deepEqual(find('claude', ['C:\\Users\\me\\.local\\bin\\claude.exe', 'C:\\Users\\me\\AppData\\Roaming\\npm\\claude.cmd']),
    { file: 'C:\\Users\\me\\.local\\bin\\claude.exe', shell: false });
});
test('windows: an npm install is found as .cmd and goes through the shell', () => {
  assert.deepEqual(find('codex', ['C:\\Users\\me\\AppData\\Roaming\\npm\\codex', 'C:\\Users\\me\\AppData\\Roaming\\npm\\codex.cmd']),
    { file: 'C:\\Users\\me\\AppData\\Roaming\\npm\\codex.cmd', shell: true });
});
test('windows: a real program anywhere beats a .cmd earlier on the PATH', () => {
  assert.equal(find('codex', ['C:\\Tools\\codex.cmd', 'C:\\Users\\me\\scoop\\shims\\codex.exe']).file, 'C:\\Users\\me\\scoop\\shims\\codex.exe');
});
test('windows: nothing installed gives null', () => assert.equal(find('claude', []), null));
test('mac: the newest nvm version is tried before older ones', () => {
  const r = quota.locate('codex', { platform: 'darwin', env: { PATH: '/usr/bin' }, home: '/Users/me',
    list: () => ['v18.2.0', 'v24.20.0', 'v9.1.0'], exists: (f) => f.includes('/.nvm/') });
  assert.deepEqual(r, { file: '/Users/me/.nvm/versions/node/v24.20.0/bin/codex', shell: false });
});
test('the command line for cmd.exe keeps spaces and the empty argument', () => {
  assert.equal(quota.commandLine('C:\\Program Files\\x\\claude.cmd', ['-p', '--setting-sources', '']), '"C:\\Program Files\\x\\claude.cmd" -p --setting-sources ""');
});

test('the folder of the tool goes first on the PATH, whatever case Windows spells it in', () => {
  assert.deepEqual(quota.withPath({ Path: 'C:\\Windows', TEMP: 'x' }, 'C:\\Tools', ';'), { Path: 'C:\\Tools;C:\\Windows', TEMP: 'x' });
  assert.deepEqual(quota.withPath({ PATH: '/usr/bin' }, '/opt/bin', ':'), { PATH: '/opt/bin:/usr/bin' });
  assert.deepEqual(quota.withPath({}, '/opt/bin', ':'), { PATH: '/opt/bin' });
});

// ---- asking a tool ----
const node = { file: process.execPath, shell: false };
test('ask: returns the first line that is the answer and ignores noise', async () => {
  const script = `process.stdin.once('data', () => { console.log('not json'); console.log('{"id":1}'); console.log('{"id":2,"ok":true}'); setInterval(() => {}, 1000); });`;
  assert.deepEqual(await quota.ask(node, ['-e', script], ['{"go":1}'], (o) => o.id === 2), { id: 2, ok: true });
});
test('ask: a tool that quits without answering is unreachable', async () => {
  await assert.rejects(quota.ask(node, ['-e', 'process.exit(0)'], ['{}'], () => true), { issue: 'unreachable' });
});
test('ask: a tool that never answers is given up on', async () => {
  await assert.rejects(quota.ask(node, ['-e', 'setInterval(() => {}, 1000)'], ['{}'], () => true, { timeout: 300 }), { issue: 'unreachable' });
});
test('ask: a missing program is unreachable, not a crash', async () => {
  await assert.rejects(quota.ask({ file: '/nowhere/tool', shell: false }, [], ['{}'], () => true), { issue: 'unreachable' });
});

// ---- both together ----
test('one subscription failing never hides the other', async () => {
  const r = await quota.readAll({ claude: async () => { throw Object.assign(new Error(), { issue: 'signedOut' }); },
    gpt: async () => ({ plan: 'plus', windows: [{ kind: 'weekly', usedPercent: 9, resetsAt: null }] }) }, () => 77);
  assert.deepEqual(r, [{ id: 'claude', plan: null, windows: [], issue: 'signedOut', updatedAt: null },
    { id: 'gpt', plan: 'plus', windows: [{ kind: 'weekly', usedPercent: 9, resetsAt: null }], issue: null, updatedAt: 77 }]);
});
test('a dropped connection keeps the last numbers, signing out clears them', () => {
  const old = [{ id: 'claude', plan: 'max', windows: [{ kind: 'weekly', usedPercent: 5, resetsAt: null }], issue: null, updatedAt: 10 },
    { id: 'gpt', plan: 'plus', windows: [{ kind: 'weekly', usedPercent: 6, resetsAt: null }], issue: null, updatedAt: 10 }];
  const next = [{ id: 'claude', plan: null, windows: [], issue: 'unreachable', updatedAt: null }, { id: 'gpt', plan: null, windows: [], issue: 'signedOut', updatedAt: null }];
  const kept = quota.keepLastGood(next, old);
  assert.deepEqual(kept[0], { id: 'claude', plan: 'max', windows: old[0].windows, issue: 'unreachable', updatedAt: 10 });
  assert.deepEqual(kept[1], next[1]);
});

// ---- staying out of the way ----
const screen = { left: 0, top: 0, right: 2560, bottom: 1440 };
const front = (o) => ({ className: 'UnrealWindow', rect: screen, monitor: screen, zoomed: false, framed: false, onWidgetMonitor: true, ...o });
const QUIET = 5;                                            // Windows: nothing special is going on
test('a borderless game that fills the screen hides the widget', () => assert.equal(isFullscreen({ state: QUIET, foreground: front() }), true));
test('presentation mode hides it whatever the window looks like', () => {
  assert.equal(isFullscreen({ state: NOTIFICATION.PRESENTATION, foreground: null }), true);
});
test('exclusive fullscreen hides it when the window in front fills the screen, frame or not', () => {
  for (const framed of [false, true]) assert.equal(isFullscreen({ state: NOTIFICATION.D3D_FULL_SCREEN, foreground: front({ framed, zoomed: framed }) }), true);
});
// Seen on a real PC: Windows kept reporting exclusive fullscreen while an ordinary maximised app was in front,
// and the widget never appeared at all. The report is global and can come from a program that is not in front.
test('a lingering exclusive-fullscreen report does not hide it behind an ordinary maximised window', () => {
  assert.equal(isFullscreen({ state: NOTIFICATION.D3D_FULL_SCREEN, foreground: front({ className: 'Chrome_WidgetWin_1', zoomed: true, framed: true, rect: { left: -8, top: -8, right: 2568, bottom: 1400 } }) }), false);
});
test('nor when nothing is in front, or the fullscreen program is on the other monitor', () => {
  assert.equal(isFullscreen({ state: NOTIFICATION.D3D_FULL_SCREEN, foreground: null }), false);
  assert.equal(isFullscreen({ state: NOTIFICATION.D3D_FULL_SCREEN, foreground: front({ onWidgetMonitor: false }) }), false);
});
test('the vaguer "busy" state alone does not hide it, so a stray report cannot make the widget vanish for good', () => {
  assert.equal(isFullscreen({ state: 2, foreground: front({ rect: { left: 100, top: 80, right: 1700, bottom: 1000 } }) }), false);
});
test('an ordinary window does not', () => assert.equal(isFullscreen({ state: QUIET, foreground: front({ framed: true, rect: { left: 100, top: 80, right: 1700, bottom: 1000 } }) }), false));
test('a maximised window above the taskbar does not', () => {
  assert.equal(isFullscreen({ state: QUIET, foreground: front({ zoomed: true, framed: true, rect: { left: -8, top: -8, right: 2568, bottom: 1400 } }) }), false);
});
test('a maximised window with an auto-hiding taskbar does not either', () => {
  assert.equal(isFullscreen({ state: QUIET, foreground: front({ zoomed: true, framed: true, rect: { left: -8, top: -8, right: 2568, bottom: 1448 } }) }), false);
});
test('a game that calls itself maximised but has no frame still counts', () => {
  assert.equal(isFullscreen({ state: QUIET, foreground: front({ zoomed: true, framed: false }) }), true);
});
test('a game window a little larger than the screen still counts', () => {
  assert.equal(isFullscreen({ state: QUIET, foreground: front({ framed: true, rect: { left: -3, top: -26, right: 2563, bottom: 1443 } }) }), true);
});
test('the desktop and the taskbar are not fullscreen programs', () => {
  for (const className of ['Progman', 'WorkerW', 'Shell_TrayWnd']) assert.equal(isFullscreen({ state: QUIET, foreground: front({ className }) }), false);
});
test('a game on the other monitor leaves the widget alone', () => assert.equal(isFullscreen({ state: QUIET, foreground: front({ onWidgetMonitor: false }) }), false));
test('no window in front, or one that cannot be measured, does not hide it', () => {
  assert.equal(isFullscreen({ state: QUIET, foreground: null }), false);
  assert.equal(isFullscreen({ state: 0, foreground: front({ rect: null }) }), false);
});
test('window styles: a caption or a sizing border is a frame, a bare popup is not', () => {
  assert.equal(hasFrame(0x14CF0000), true);                  // ordinary overlapped window
  assert.equal(hasFrame(0x16CF0000 | 0), true);              // the same, as the signed number Windows hands back
  assert.equal(hasFrame(0x94000000 | 0), false);             // WS_POPUP | WS_VISIBLE: borderless fullscreen
  assert.equal(hasFrame(0x94040000 | 0), true);              // popup that kept its sizing border
});

// ---- placement ----
const display = { bounds: { x: 0, y: 0, width: 1920, height: 1080 }, workArea: { x: 0, y: 0, width: 1920, height: 1032 } };
test('both sizes share the right edge and the centre line', () => {
  const small = bounds(display, false), big = bounds(display, true);
  assert.deepEqual(small, { x: 1900, y: 494, width: 20, height: 44 });
  assert.deepEqual(big, { x: 1560, y: 116, width: 360, height: 800 });
  assert.equal(small.y + small.height / 2, big.y + big.height / 2);
});
test('a second screen to the left or a taskbar on top moves it correctly', () => {
  const d = { bounds: { x: -1280, y: 0, width: 1280, height: 720 }, workArea: { x: -1280, y: 48, width: 1280, height: 672 } };
  assert.deepEqual(bounds(d, false), { x: -20, y: 362, width: 20, height: 44 });
  assert.deepEqual(bounds(d, true), { x: -360, y: 48, width: 360, height: 672 });
});
test('a taskbar on the right side is not covered', () => {
  const d = { bounds: { x: 0, y: 0, width: 1920, height: 1080 }, workArea: { x: 0, y: 0, width: 1858, height: 1080 } };
  assert.equal(bounds(d, false).x, 1838);
  assert.equal(bounds(d, true).x, 1498);
});
test('a window the system made larger than asked still ends at the screen edge', () => {
  const wanted = { x: 1900, y: 494, width: 20, height: 44 };
  assert.equal(settle(wanted, { x: 1900, y: 494, width: 20, height: 44 }), null);
  assert.deepEqual(settle(wanted, { x: 1900, y: 494, width: 136, height: 44 }), { x: 1784, y: 494, width: 136, height: 44 });
});
