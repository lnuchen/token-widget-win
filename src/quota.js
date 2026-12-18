'use strict';
// Reads subscription quotas by asking the official command line tools.
// Nothing here opens, reads or stores credentials, cookies or tokens: it only starts
// `claude` and `codex`, which use their own sign-in, and reads the percentages they print.

const { spawn } = require('node:child_process');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');

const SERVICES = ['claude', 'gpt'];
const fail = (issue) => Object.assign(new Error(issue), { issue });

/** Answer of `codex app-server` to `account/rateLimits/read`. */
function parseCodex(answer) {
  const limits = answer?.result?.rateLimits;
  if (!limits) throw fail(/auth/i.test(answer?.error?.message ?? '') ? 'signedOut' : 'unreachable');
  // Some plans have only a weekly window, so go by length rather than position.
  const windows = [limits.primary, limits.secondary]
    .filter((w) => w && typeof w.windowDurationMins === 'number' && typeof w.usedPercent === 'number')
    .map((w) => ({ kind: w.windowDurationMins <= 24 * 60 ? 'session' : 'weekly', usedPercent: w.usedPercent,
                   resetsAt: typeof w.resetsAt === 'number' ? w.resetsAt * 1000 : null }));
  return { plan: limits.planType ?? null, windows };
}

/** Answer of `claude -p` to the `get_usage` control request: the numbers behind /usage. */
function parseClaude(answer) {
  const usage = answer?.response?.response;
  if (!usage || typeof usage.rate_limits_available !== 'boolean') throw fail('unreachable');
  if (!usage.rate_limits_available) throw fail('signedOut');
  if (!usage.rate_limits) throw fail('unreachable');
  const windows = [['session', usage.rate_limits.five_hour], ['weekly', usage.rate_limits.seven_day]]
    .filter(([, w]) => w && typeof w.utilization === 'number')
    .map(([kind, w]) => {
      const at = w.resets_at ? Date.parse(w.resets_at) : NaN;
      return { kind, usedPercent: w.utilization, resetsAt: Number.isNaN(at) ? null : at };
    });
  return { plan: usage.subscription_type ?? null, windows };
}

/**
 * Finds a command line tool where its installers put it. On Windows only real programs count
 * (.exe first, then the .cmd that npm writes); the extension-less file next to them is a shell script.
 */
function locate(name, { platform = process.platform, env = process.env, home = os.homedir(), exists = isFile, list = listDir } = {}) {
  const win = platform === 'win32', p = win ? path.win32 : path.posix;
  const fromPath = (Object.entries(env).find(([name]) => name.toUpperCase() === 'PATH')?.[1] ?? '').split(win ? ';' : ':').filter(Boolean);
  let folders;
  if (win) {
    folders = [p.join(home, '.local', 'bin'), ...fromPath,
      env.APPDATA && p.join(env.APPDATA, 'npm'),
      env.LOCALAPPDATA && p.join(env.LOCALAPPDATA, 'Microsoft', 'WinGet', 'Links'),
      p.join(home, 'scoop', 'shims'), p.join(home, '.bun', 'bin')];
  } else {
    const node = p.join(home, '.nvm', 'versions', 'node');
    const versions = list(node).sort((a, b) => b.localeCompare(a, undefined, { numeric: true }));   // newest first
    folders = [p.join(home, '.local', 'bin'), '/opt/homebrew/bin', '/usr/local/bin', ...versions.map((v) => p.join(node, v, 'bin')), ...fromPath];
  }
  folders = folders.filter(Boolean);
  for (const ext of win ? ['.exe', '.cmd', '.bat'] : ['']) {
    for (const folder of folders) {
      const file = p.join(folder, name + ext);
      if (exists(file)) return { file, shell: ext === '.cmd' || ext === '.bat' };
    }
  }
  return null;
}
function isFile(file) { try { return fs.statSync(file).isFile(); } catch { return false; } }
function listDir(folder) { try { return fs.readdirSync(folder); } catch { return []; } }

/** One command line for cmd.exe. Only our own fixed arguments ever pass through here. */
const quote = (text) => (text === '' || /[\s&()^|<>"]/.test(text) ? `"${text.replace(/"/g, '""')}"` : text);
const commandLine = (file, args) => [`"${file}"`, ...args.map(quote)].join(' ');

/** The environment with one more folder in front of the PATH. Windows usually spells that variable `Path`. */
function withPath(env, folder, delimiter) {
  const key = Object.keys(env).find((name) => name.toUpperCase() === 'PATH') ?? 'PATH';
  return { ...env, [key]: [folder, env[key]].filter(Boolean).join(delimiter) };
}

/** Starts a tool, writes a few JSON lines, and resolves with the first JSON line that `isAnswer` accepts. */
function ask(tool, args, input, isAnswer, { timeout = 20000, platform = process.platform } = {}) {
  return new Promise((resolve, reject) => {
    const options = {
      cwd: os.tmpdir(), windowsHide: true, stdio: ['pipe', 'pipe', 'ignore'],
      // Tools installed through npm need `node` beside them, even when we were started with a bare PATH.
      env: withPath(process.env, path.dirname(tool.file), path.delimiter),
    };
    let child, done = false, pending = '';
    const finish = (error, value) => {
      if (done) return;
      done = true; clearTimeout(timer);
      try { child?.stdin.end(); } catch {}
      stop(child, platform);
      error ? reject(error) : resolve(value);
    };
    const timer = setTimeout(() => finish(fail('unreachable')), timeout);
    try {
      // Node refuses to start a .cmd directly, so those go through cmd.exe as one quoted line.
      child = tool.shell ? spawn(commandLine(tool.file, args), { ...options, shell: true }) : spawn(tool.file, args, options);
    } catch { return finish(fail('unreachable')); }
    child.on('error', () => finish(fail('unreachable')));
    child.on('close', () => finish(fail('unreachable')));
    child.stdin.on('error', () => {});                       // a tool that quits early must not take us down
    child.stdout.setEncoding('utf8');
    child.stdout.on('data', (chunk) => {
      pending += chunk;
      for (let end; (end = pending.indexOf('\n')) >= 0;) {
        const line = pending.slice(0, end); pending = pending.slice(end + 1);
        let object; try { object = JSON.parse(line); } catch { continue; }
        if (object && typeof object === 'object' && isAnswer(object)) return finish(null, object);
      }
    });
    child.stdin.write(input.join('\n') + '\n');
  });
}

/** Ends the tool and anything it started. Through cmd.exe, a plain kill would leave the real program running. */
function stop(child, platform) {
  if (!child?.pid || child.exitCode !== null) return;
  if (platform === 'win32') {
    try { spawn('taskkill', ['/pid', String(child.pid), '/T', '/F'], { windowsHide: true, stdio: 'ignore' }).on('error', () => {}); } catch {}
  } else {
    try { child.kill(); } catch {}
  }
}

const READERS = {
  async claude() {
    const tool = locate('claude');
    if (!tool) throw fail('commandMissing');
    return parseClaude(await ask(tool, ['-p', '--input-format', 'stream-json', '--output-format', 'stream-json', '--verbose',
      '--no-session-persistence', '--strict-mcp-config', '--setting-sources', ''], [
      '{"type":"control_request","request_id":"init","request":{"subtype":"initialize"}}',
      '{"type":"control_request","request_id":"usage","request":{"subtype":"get_usage","skip_behaviors":true}}',
    ], (o) => o.response?.request_id === 'usage'));
  },
  async gpt() {
    const tool = locate('codex');
    if (!tool) throw fail('commandMissing');
    return parseCodex(await ask(tool, ['app-server'], [
      '{"id":1,"method":"initialize","params":{"clientInfo":{"name":"token-widget","title":"Token Widget","version":"1.0.0"}}}',
      '{"method":"initialized"}',
      '{"id":2,"method":"account/rateLimits/read"}',
    ], (o) => o.id === 2));
  },
};

/** Both subscriptions side by side. One failing never hides the other. */
async function readAll(readers = READERS, now = Date.now) {
  return Promise.all(SERVICES.map(async (id) => {
    try {
      const r = await readers[id]();
      return { id, plan: r.plan, windows: r.windows, issue: null, updatedAt: now() };
    } catch (error) {
      return { id, plan: null, windows: [], issue: error?.issue ?? 'unreachable', updatedAt: null };
    }
  }));
}

/** A dropped connection keeps the previous numbers on screen; signing out does not. */
function keepLastGood(next, old) {
  return next.map((status) => {
    const before = old?.find((o) => o.id === status.id);
    if (status.issue !== 'unreachable' || !before?.windows.length) return status;
    return { ...status, plan: before.plan, windows: before.windows, updatedAt: before.updatedAt };
  });
}

const placeholder = () => SERVICES.map((id) => ({ id, plan: null, windows: [], issue: 'loading', updatedAt: null }));

module.exports = { SERVICES, parseCodex, parseClaude, locate, commandLine, withPath, ask, readAll, keepLastGood, placeholder };
