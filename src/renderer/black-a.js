// black a: the liquid outline and the springs, for the web. No dependencies.

export const SPRING = {
  openWidth: { response: 0.38, damping: 0.66 },
  openHeight: { response: 0.46, damping: 0.7 },
  card: { response: 0.38, damping: 0.74 },
  cardSlide: { response: 0.4, damping: 0.78 },
  gearIn: { response: 0.4, damping: 0.6, delay: 0.16 },
  gearOut: { response: 0.22, damping: 1 },
  settings: { response: 0.46, damping: 0.78 },
  closeWidth: { response: 0.36, damping: 1 },
  closeHeight: { response: 0.42, damping: 1 },
  ringAppear: { response: 0.46, damping: 0.64, delay: 0.08, stagger: 0.06 },
  ringSweep: { response: 0.85, damping: 0.78, delay: 0.16, stagger: 0.11 },
  reduced: { response: 0.22, damping: 1 },
};

/** The same springs at the speed approved for web pages: a click should answer a little sooner. */
export const WEB = { ringUpdate: { response: 0.31, damping: 0.82 } };
for (const [name, s] of Object.entries(SPRING)) {
  WEB[name] = name === 'reduced' ? s : {
    ...s,
    response: s.response * (name === 'ringSweep' ? 0.86 : 0.91),
    ...(s.delay && { delay: s.delay * 0.78 }),
    ...(s.stagger && { stagger: s.stagger * 0.8 }),
  };
}

export const calm = globalThis.matchMedia?.('(prefers-reduced-motion: reduce)') ?? { matches: false };
/** The spring to use now: honours reduced motion and adds the stagger of row `index`. */
export const pace = (spec, index = 0) => calm.matches ? SPRING.reduced : { ...spec, delay: (spec.delay ?? 0) + index * (spec.stagger ?? 0) };

/** One animated number. Retargeting keeps the velocity, so interruptions stay smooth. */
export class Spring {
  constructor(value) {
    this.value = this.target = value;
    this.velocity = 0;
    this.wait = 0;
    this.spec = SPRING.reduced;
  }
  get settled() { return this.value === this.target && this.velocity === 0; }
  to(target, spec) {
    if (target === this.target) return;
    // A delay only makes sense from rest; mid-flight it would freeze the motion.
    this.wait = this.velocity === 0 ? spec.delay ?? 0 : 0;
    this.target = target;
    this.spec = spec;
  }
  jump(value) {
    this.value = this.target = value;
    this.velocity = this.wait = 0;
  }
  step(seconds) {
    if (this.settled) return;
    let left = Math.min(seconds, 0.1);
    const used = Math.min(this.wait, left);
    this.wait -= used;
    left -= used;
    const omega = (2 * Math.PI) / this.spec.response;
    while (left > 0) {
      const dt = Math.min(left, 1 / 960);
      this.velocity += (omega * omega * (this.target - this.value) - 2 * this.spec.damping * omega * this.velocity) * dt;
      this.value += this.velocity * dt;
      left -= dt;
    }
    if (this.wait <= 0 && Math.abs(this.target - this.value) < 0.002 && Math.abs(this.velocity) < 0.04) this.jump(this.target);
  }
}

/** Calls `step(seconds)` every frame until it returns false. The returned function starts it again. */
export function loop(step) {
  let last = 0, running = false;
  const frame = (now) => {
    const seconds = last ? (now - last) / 1000 : 1 / 60;
    last = now;
    if (step(seconds)) requestAnimationFrame(frame); else { running = false; last = 0; }
  };
  return () => { if (!running) { running = true; requestAnimationFrame(frame); } };
}

/** Runs only while something moves. Call the returned function after every `to()`. */
export const animator = (springs, draw) => loop((seconds) => {
  springs.forEach((s) => s.step(seconds));
  draw();
  return !springs.every((s) => s.settled);
});

/**
 * SVG path for a body attached to a right-hand edge, with a card growing out of its left side.
 * `edge` is the x of that edge and `centre` the y it is centred on. For other edges use `attach()`.
 */
export function outline({ edge, centre, width, height, card = 0, cardY = 0, cardHeight = 88, radius = 22 }) {
  width = Math.max(width, 0);
  height = Math.max(height, 0);
  if (width <= 0.5 || height <= 0.5) return '';
  const inner = edge - width, top = centre - height / 2, bottom = centre + height / 2;
  const ch = Math.min(cardHeight, height), travel = (height - ch) / 2;
  const cc = centre + Math.min(Math.max(cardY, -travel), travel), cardTop = cc - ch / 2, cardBottom = cc + ch / 2;
  const flare = Math.min(radius, width / 2);

  const p = [[edge, top - flare], [edge, top]];
  if (card > 0.5) {
    const outer = inner - card;
    if (cardTop - top > 0.5) p.push([inner, top], [inner, cardTop]);
    p.push([outer, cardTop], [outer, cardBottom]);
    if (bottom - cardBottom > 0.5) p.push([inner, cardBottom], [inner, bottom]);
  } else {
    p.push([inner, top], [inner, bottom]);
  }
  p.push([edge, bottom], [edge, bottom + flare]);

  const gap = (a, b) => Math.hypot(b[0] - a[0], b[1] - a[1]);
  const toward = (a, b, d) => { const g = gap(a, b) || 1; return [a[0] + ((b[0] - a[0]) * d) / g, a[1] + ((b[1] - a[1]) * d) / g]; };
  const xy = (q) => `${q[0].toFixed(2)} ${q[1].toFixed(2)}`;
  let d = `M${xy(p[0])}`;
  for (let i = 1; i < p.length - 1; i++) {
    const [a, b, c] = [p[i - 1], p[i], p[i + 1]];
    const before = i === 1 ? gap(a, b) : gap(a, b) / 2, after = i === p.length - 2 ? gap(b, c) : gap(b, c) / 2;
    const r = Math.min(radius, before, after);
    const turn = (b[0] - a[0]) * (c[1] - b[1]) - (b[1] - a[1]) * (c[0] - b[0]);
    d += `L${xy(toward(b, a, r))}A${r.toFixed(2)} ${r.toFixed(2)} 0 0 ${turn > 0 ? 1 : 0} ${xy(toward(b, c, r))}`;
  }
  return `${d}L${xy(p[p.length - 1])}Z`;
}

/** Vertical centre of a row, and of the card beside it, relative to the body's centre. */
export const rowCentre = (index, rows, rowHeight = 84) => (index - (rows - 1) / 2) * rowHeight;
export function cardCentre(index, rows, { rowHeight = 84, padding = 8, cardHeight = 88 } = {}) {
  const limit = (rows * rowHeight + padding * 2 - cardHeight) / 2;
  if (index === 0) return -limit;
  return index === rows - 1 ? limit : rowCentre(index, rows, rowHeight);
}

/**
 * Puts the outline on any edge of a W x H stage. Everything is measured as `depth` (in from the edge)
 * and `along` (from the middle of the edge): `at(depth, along)` gives x and y, and `path()` takes the
 * options of `outline()` with width = depth, height = length along the edge, cardHeight = card length.
 */
export function attach(side, W, H) {
  const at = {
    right: (depth, along) => [W - depth, H / 2 + along],
    left: (depth, along) => [depth, H / 2 + along],
    top: (depth, along) => [W / 2 + along, depth],
    bottom: (depth, along) => [W / 2 + along, H - depth],
  }[side];
  const mirrored = side === 'left' || side === 'bottom';   // a mirror image turns its corners the other way
  const path = (options) => outline({ ...options, edge: 0, centre: 0 }).replace(
    /([ML])(-?[\d.]+) (-?[\d.]+)|A([\d.]+) [\d.]+ 0 0 ([01]) (-?[\d.]+) (-?[\d.]+)/g,
    (_, move, x, y, r, sweep, ax, ay) => {
      const [px, py] = at(-(move ? x : ax), +(move ? y : ay)).map((v) => v.toFixed(2));
      return move ? `${move}${px} ${py}` : `A${r} ${r} 0 0 ${mirrored ? 1 - sweep : sweep} ${px} ${py}`;
    });
  return { at, path };
}
