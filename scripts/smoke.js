'use strict';
// Starts the real program without showing anything, drives the widget once and prints what happened.
// Run: npx electron scripts/smoke.js      (reads your real quotas through the official CLIs)
process.env.TOKEN_WIDGET_OFFSCREEN = '1';
const { app, BrowserWindow } = require('electron');
const fs = require('node:fs'), os = require('node:os'), path = require('node:path');

app.setPath('userData', fs.mkdtempSync(path.join(os.tmpdir(), 'token-widget-smoke-')));   // leave the real settings alone
require('../src/main.js');

const wait = (ms) => new Promise((done) => setTimeout(done, ms));
const limit = setTimeout(() => { console.log(JSON.stringify({ error: 'timed out' })); app.exit(1); }, 90_000);

app.whenReady().then(async () => {
  const report = { messages: [] };
  try {
    let win;
    while (!(win = BrowserWindow.getAllWindows()[0])) await wait(50);
    win.webContents.on('console-message', (event) => report.messages.push(`${event.level}: ${event.message}`));
    win.webContents.on('preload-error', (event, file, error) => report.messages.push(`preload: ${error.message}`));
    if (win.webContents.isLoading()) await new Promise((done) => win.webContents.once('did-finish-load', done));
    const page = (code) => win.webContents.executeJavaScript(`(async () => { ${code} })()`);
    const look = `({ cls: document.querySelector('.wid')?.className, labels: [...document.querySelectorAll('.row .now')].map((n) => n.textContent),
      rows: [...document.querySelectorAll('.row')].map((n) => n.getAttribute('aria-label')), view: [innerWidth, innerHeight] })`;
    await wait(500);
    report.window = { focusable: win.isFocusable(), onTop: win.isAlwaysOnTop(), visible: win.isVisible(), bounds: win.getBounds() };
    report.bridge = await page(`return { node: typeof require, process: typeof process, tw: Object.keys(window.tw ?? {}) }`);
    report.start = await page(`return ${look}`);

    // A real press, hit-tested by Chromium: the pointer goes down, stays a moment like a finger does, and comes up.
    // element.click() would skip all of that, and a button that slides away while held would still pass.
    const press = async (selector, hold = 250) => {
      const [x, y] = await page(`const b = document.querySelector('${selector}').getBoundingClientRect(); return [Math.round(b.left + b.width / 2), Math.round(b.top + b.height / 2)]`);
      win.webContents.sendInputEvent({ type: 'mouseMove', x, y });
      await wait(100);
      win.webContents.sendInputEvent({ type: 'mouseDown', x, y, button: 'left', clickCount: 1 });
      await wait(hold);
      win.webContents.sendInputEvent({ type: 'mouseUp', x, y, button: 'left', clickCount: 1 });
    };

    await page(`document.querySelector('.dot').click()`);
    for (let i = 0; i < 20; i++) {                                           // a pointer resting on the black keeps it open
      const [w, h] = await page(`return [innerWidth, innerHeight]`);
      win.webContents.sendInputEvent({ type: 'mouseMove', x: w - 30, y: Math.round(h / 2) });
      await wait(100);
    }
    report.open = { ...(await page(`return ${look}`)), bounds: win.getBounds() };
    for (let i = 0; i < 60; i++) {                                           // the CLIs answer within 20 s or give up
      const now = await page(`return ${look}`);
      if (!now.rows.some((text) => text.includes('讀取中'))) { report.quota = now.rows; break; }
      await wait(500);
    }
    await press('.gear');
    await wait(1200);
    report.settings = await page(`return { cls: document.querySelector('.wid').className, subs: document.querySelector('.subs').innerText.replace(/\\n+/g, ' | '), height: document.querySelector('.set').offsetHeight }`);
    if (!report.settings.cls.includes('settings')) throw new Error('pressing the gear did not open the settings');
    report.saved = await page(`document.querySelector('[data-key=quotaMeasure] [data-v=remaining]').click(); await new Promise((r) => setTimeout(r, 500)); return ${look}.labels`);
    report.settingsFile = JSON.parse(fs.readFileSync(path.join(app.getPath('userData'), 'settings.json'), 'utf8'));
    await page(`document.documentElement.dispatchEvent(new MouseEvent('mouseleave'))`);
    await wait(2500);
    report.closed = { cls: (await page(`return ${look}`)).cls, bounds: win.getBounds() };
  } catch (error) { report.error = String(error?.stack ?? error); }
  clearTimeout(limit);
  console.log(JSON.stringify(report, null, 1));
  app.exit(report.error ? 1 : 0);
});
