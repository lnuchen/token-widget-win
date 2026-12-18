'use strict';
// Token Widget for Windows. A tool, not an app: no taskbar button, never takes the keyboard,
// stays out of Alt+Tab, and disappears while a game or any other program fills the screen.

const { app, BrowserWindow, Tray, Menu, ipcMain, screen, clipboard, nativeImage, powerMonitor } = require('electron');
const fs = require('node:fs');
const path = require('node:path');
const quota = require('./quota');
const { watcher } = require('./fullscreen');
const { bounds, settle } = require('./placement');

const WATCH_EVERY = 1000;                                   // milliseconds between looks for a fullscreen program
const COPYABLE = { claude: 'claude auth login', gpt: 'codex login' };
const CHOICES = { quotaWindow: ['weekly', 'session'], quotaMeasure: ['used', 'remaining'], source: ['live', 'demo'] };
const offscreen = !!process.env.TOKEN_WIDGET_OFFSCREEN;     // the self-check draws without touching the desktop

let win = null, tray = null, expanded = false;
let settings = { quotaWindow: 'weekly', quotaMeasure: 'used', source: 'live', autostart: true };
let statuses = quota.placeholder(), reading = null;
let look = null, watchTimer = null, fullscreen = false, hiddenByUser = false;

// ---- settings on disk ----
const settingsFile = () => path.join(app.getPath('userData'), 'settings.json');
function loadSettings() {
  try {
    const saved = JSON.parse(fs.readFileSync(settingsFile(), 'utf8'));
    for (const [key, allowed] of Object.entries(CHOICES)) if (allowed.includes(saved[key])) settings[key] = saved[key];
    if (typeof saved.autostart === 'boolean') settings.autostart = saved.autostart;
  } catch {}                                                // first run, or a damaged file: keep the defaults
}
function saveSettings() {
  try { fs.mkdirSync(path.dirname(settingsFile()), { recursive: true }); fs.writeFileSync(settingsFile(), JSON.stringify(settings, null, 2)); } catch {}
}

// ---- start with Windows ----
// Only the built program registers itself; a development run never touches the system.
const autostart = () => app.isPackaged && app.getLoginItemSettings().openAtLogin;
function setAutostart(on) {
  settings.autostart = on; saveSettings();
  if (app.isPackaged) app.setLoginItemSettings({ openAtLogin: on });
  refreshTray();
  win?.webContents.send('autostart', autostart());
  return autostart();
}
/** Windows remembers the program's location. After the folder was moved, point it at the new place. */
function repairAutostart() {
  if (app.isPackaged && settings.autostart && !autostart()) app.setLoginItemSettings({ openAtLogin: true });
}

// ---- window ----
const display = () => screen.getPrimaryDisplay();
function place() {
  if (!win || win.isDestroyed()) return;
  const wanted = bounds(display(), expanded);
  win.setBounds(wanted);
  const corrected = settle(wanted, win.getBounds());
  if (corrected) win.setBounds(corrected);
}

function createWindow() {
  win = new BrowserWindow({
    ...bounds(display(), false), title: 'Token Widget', show: false,
    frame: false, transparent: true, backgroundColor: '#00000000', hasShadow: false, thickFrame: false, roundedCorners: false,
    movable: false, minimizable: false, maximizable: false, fullscreenable: false,
    skipTaskbar: true, focusable: false, alwaysOnTop: true,
    ...(process.platform === 'win32' ? { type: 'toolbar' } : {}),   // a tool window: never in Alt+Tab
    webPreferences: { preload: path.join(__dirname, 'preload.js'), contextIsolation: true, nodeIntegration: false, sandbox: true, offscreen, devTools: !app.isPackaged },
  });
  win.setAlwaysOnTop(true, 'pop-up-menu');                  // above the taskbar, like the edge of the screen itself
  win.webContents.on('will-navigate', (e) => e.preventDefault());
  win.webContents.setWindowOpenHandler(() => ({ action: 'deny' }));
  win.loadFile(path.join(__dirname, 'renderer', 'index.html'));
  win.once('ready-to-show', () => { applyVisibility(); });
  win.on('closed', () => { win = null; });
}

/** Folds the widget away at once and gives every pixel back. */
function fold() {
  expanded = false;
  if (!win || win.isDestroyed()) return;
  win.webContents.send('reset');
  win.setIgnoreMouseEvents(false);
  place();
}

function applyVisibility() {
  if (!win || win.isDestroyed() || offscreen) return;
  if (fullscreen || hiddenByUser) { fold(); win.hide(); return; }
  if (!win.isVisible()) { place(); win.showInactive(); win.setAlwaysOnTop(true, 'pop-up-menu'); }
}

// ---- staying out of the way of fullscreen programs ----
function checkFullscreen() {
  if (!look) return false;
  let now = fullscreen;
  try { now = look(); } catch {}
  if (now !== fullscreen) { fullscreen = now; applyVisibility(); }
  return fullscreen;
}
function watch(on) {
  clearInterval(watchTimer); watchTimer = null;
  if (on && look) { watchTimer = setInterval(checkFullscreen, WATCH_EVERY); checkFullscreen(); }
}

// ---- tray ----
function refreshTray() {
  if (!tray) return;
  tray.setContextMenu(Menu.buildFromTemplate([
    { label: '暫時隱藏', type: 'checkbox', checked: hiddenByUser, click: (item) => { hiddenByUser = item.checked; applyVisibility(); } },
    ...(look ? [] : [{ label: '這台電腦無法偵測全螢幕，玩遊戲前請手動隱藏', enabled: false }]),
    { label: '開機自動啟動', type: 'checkbox', checked: autostart(), enabled: app.isPackaged, click: (item) => setAutostart(item.checked) },
    { type: 'separator' },
    { label: '結束 Token Widget', click: () => app.quit() },
  ]));
}
function createTray() {
  tray = new Tray(nativeImage.createFromPath(path.join(__dirname, '..', 'assets', 'tray.png')));
  tray.setToolTip('Token Widget');
  tray.on('click', () => tray.popUpContextMenu());
  refreshTray();
}

// ---- what the page may ask for ----
const fromWidget = (event) => win && event.sender === win.webContents;
function handle(channel, answer) { ipcMain.handle(channel, (event, ...args) => (fromWidget(event) ? answer(...args) : undefined)); }

handle('state', () => ({ settings: publicSettings(), statuses, autostart: autostart() }));
const publicSettings = () => ({ quotaWindow: settings.quotaWindow, quotaMeasure: settings.quotaMeasure, source: settings.source });
handle('settings:save', (change) => {
  for (const [key, allowed] of Object.entries(CHOICES)) if (allowed.includes(change?.[key])) settings[key] = change[key];
  saveSettings();
  return publicSettings();
});
handle('quota:read', () => {
  reading ??= quota.readAll().then((next) => { statuses = quota.keepLastGood(next, statuses); return statuses; }).finally(() => { reading = null; });
  return reading;
});
handle('expand', () => {
  if (checkFullscreen() || hiddenByUser) return { ok: false };
  expanded = true;
  place();
  win.setIgnoreMouseEvents(false);
  const area = win.getBounds(), at = screen.getCursorScreenPoint();
  return { ok: true, pointerInside: at.x >= area.x && at.x <= area.x + area.width && at.y >= area.y && at.y <= area.y + area.height };
});
handle('shrink', () => { expanded = false; win.setIgnoreMouseEvents(false); place(); });
handle('autostart:set', (on) => setAutostart(on === true));
handle('copy', (id) => { if (!COPYABLE[id]) return false; clipboard.writeText(COPYABLE[id]); return true; });
// While open, only the black takes the mouse; the clear area around it lets clicks through to what is behind.
ipcMain.on('interactive', (event, on) => {
  if (!fromWidget(event) || !expanded) return;
  if (on) win.setIgnoreMouseEvents(false); else win.setIgnoreMouseEvents(true, { forward: true });
});
ipcMain.on('quit', (event) => { if (fromWidget(event)) app.quit(); });

// ---- life cycle ----
// A panel this small draws fine without the graphics card, and then it never competes with a game for it.
if (!process.argv.includes('--gpu')) app.disableHardwareAcceleration();

if (!app.requestSingleInstanceLock()) {
  app.quit();                                               // the copy already running is the one that stays
} else {
  if (process.platform === 'win32') app.setAppUserModelId('local.tokenwidget.win');
  app.whenReady().then(() => {
    Menu.setApplicationMenu(null);
    app.dock?.hide();                                       // only matters when trying it on a Mac
    loadSettings();
    repairAutostart();                                      // on by default, like the Mac version; the switch is in the settings
    look = offscreen ? null : watcher();
    createWindow();
    if (!offscreen) createTray();
    watch(true);
    for (const change of ['display-metrics-changed', 'display-added', 'display-removed']) screen.on(change, () => { fold(); });
    // Nobody is looking while the PC sleeps or is locked.
    for (const pause of ['suspend', 'lock-screen']) powerMonitor.on(pause, () => watch(false));
    for (const resume of ['resume', 'unlock-screen']) powerMonitor.on(resume, () => watch(true));
  });
  app.on('window-all-closed', () => app.quit());
}
