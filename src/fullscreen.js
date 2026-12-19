'use strict';
// Decides when the widget must get out of the way: a game or any other program fills the screen.

// What SHQueryUserNotificationState reports. 2 ("busy") is left out on purpose: other programs' invisible
// overlays can set it, and then the widget would never come back.
const NOTIFICATION = { D3D_FULL_SCREEN: 3, PRESENTATION: 4 };
// The desktop itself also covers the whole monitor.
const SHELL = new Set(['Progman', 'WorkerW', 'Shell_TrayWnd', 'Shell_SecondaryTrayWnd']);
const WS_DLGFRAME = 0x00400000, WS_THICKFRAME = 0x00040000;

const covers = (rect, monitor) =>
  rect.left <= monitor.left && rect.top <= monitor.top && rect.right >= monitor.right && rect.bottom >= monitor.bottom;

/** A title bar or a sizing border, from a window's style bits. */
const hasFrame = (style) => (style & (WS_DLGFRAME | WS_THICKFRAME)) !== 0;

/**
 * `state` is what Windows reports for "do not disturb the user now"; `foreground` describes the window in front:
 * { className, rect, monitor, zoomed, framed, onWidgetMonitor }, or null when there is none.
 */
function isFullscreen({ state, foreground }) {
  if (state === NOTIFICATION.PRESENTATION) return true;
  if (!foreground || !foreground.rect || !foreground.monitor) return false;
  if (SHELL.has(foreground.className)) return false;
  if (!foreground.onWidgetMonitor) return false;            // a game on the other monitor is not in the way
  const fills = covers(foreground.rect, foreground.monitor);
  // Windows' "exclusive fullscreen" report is global and can linger while an ordinary window is in front (seen on a
  // real PC: the widget never appeared). It counts only when the window in front really fills the screen, frame or not.
  if (state === NOTIFICATION.D3D_FULL_SCREEN) return fills;
  // An ordinary maximised window can cover everything when the taskbar hides itself; that is still ordinary work.
  if (foreground.zoomed && foreground.framed) return false;
  return fills;
}

const TYPES = {
  RECT: { left: 'int32_t', top: 'int32_t', right: 'int32_t', bottom: 'int32_t' },
  MONITORINFO: (RECT) => ({ cbSize: 'uint32_t', rcMonitor: RECT, rcWork: RECT, dwFlags: 'uint32_t' }),
  functions: {
    user32: [
      'intptr_t __stdcall GetForegroundWindow()',
      'int __stdcall GetWindowRect(intptr_t hWnd, _Out_ RECT *lpRect)',
      'int __stdcall GetClassNameW(intptr_t hWnd, void *lpClassName, int nMaxCount)',
      'int __stdcall IsZoomed(intptr_t hWnd)',
      'int32_t __stdcall GetWindowLongW(intptr_t hWnd, int nIndex)',
      'intptr_t __stdcall MonitorFromWindow(intptr_t hWnd, uint32_t dwFlags)',
      'int __stdcall GetMonitorInfoW(intptr_t hMonitor, _Inout_ MONITORINFO *lpmi)',
    ],
    shell32: ['int32_t __stdcall SHQueryUserNotificationState(_Out_ int *pquns)'],
  },
};

/** Returns a function that looks at the screen once, or null where this cannot work (not Windows, library missing). */
function watcher() {
  if (process.platform !== 'win32') return null;
  try {
    const koffi = require('koffi');
    const RECT = koffi.struct('RECT', TYPES.RECT);
    koffi.struct('MONITORINFO', TYPES.MONITORINFO(RECT));
    const api = {};
    for (const [dll, list] of Object.entries(TYPES.functions)) {
      const lib = koffi.load(`${dll}.dll`);
      for (const proto of list) api[/(\w+)\(/.exec(proto)[1]] = lib.func(proto);
    }
    const name = Buffer.alloc(512);
    return () => {
      const out = [0];
      const state = api.SHQueryUserNotificationState(out) === 0 ? out[0] : 0;
      const hwnd = api.GetForegroundWindow();
      if (!hwnd || hwnd == 0) return isFullscreen({ state, foreground: null });   // number or BigInt
      const rect = {}, info = { cbSize: 40 };
      const length = api.GetClassNameW(hwnd, name, 256);
      const ok = api.GetWindowRect(hwnd, rect) && api.GetMonitorInfoW(api.MonitorFromWindow(hwnd, 2), info);   // 2: nearest monitor
      return isFullscreen({ state, foreground: ok ? {
        className: name.toString('utf16le', 0, Math.max(length, 0) * 2), rect, monitor: info.rcMonitor,
        zoomed: api.IsZoomed(hwnd) !== 0, framed: hasFrame(api.GetWindowLongW(hwnd, -16)),   // -16: the style bits
        onWidgetMonitor: (info.dwFlags & 1) === 1,                                           // 1: the primary monitor
      } : null });
    };
  } catch (error) {
    console.error('fullscreen watch unavailable:', error?.message);
    return null;
  }
}

module.exports = { isFullscreen, hasFrame, watcher, NOTIFICATION, TYPES };
