'use strict';
// Where the window sits. Both sizes share the right edge and the vertical centre, so swapping them is invisible.

const CANVAS = { collapsed: { width: 20, height: 44 }, open: { width: 360, height: 800 } };

/** `display` is Electron's; its `workArea` is the screen without the taskbar. */
function bounds(display, expanded) {
  const size = expanded ? CANVAS.open : CANVAS.collapsed;
  // Even, so that half of it is whole and the two sizes stay on the same centre line.
  const height = Math.min(size.height, Math.floor(display.workArea.height / 2) * 2);
  const centre = Math.round(display.workArea.y + display.workArea.height / 2);
  return { x: display.workArea.x + display.workArea.width - size.width, y: centre - height / 2, width: size.width, height };
}

/** If the system granted another size than asked for, keep the right edge and the centre line where they belong. */
function settle(wanted, got) {
  if (got.width === wanted.width && got.height === wanted.height) return null;
  return { x: wanted.x + wanted.width - got.width, y: Math.round(wanted.y + (wanted.height - got.height) / 2), width: got.width, height: got.height };
}

module.exports = { CANVAS, bounds, settle };
