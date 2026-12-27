/** What a shot and a grenade look like on the map: drawings on the canvas above the tokens. */

const { CanvasAnimation } = foundry.canvas.animation ?? {};

export const COLORS = { line: 0xffffff, shot: 0xfff1c9, crit: 0xff3d77, body: 0x7fdcff, graze: 0x9fc3d6, miss: 0xb9b4b6, flank: 0xff7aa2, fire: 0xff8a2a, dark: 0x0d0d0e };

/** Can anything be drawn on the map now? */
export const canDraw = () => !!canvas?.ready && !!canvas.interface && !!CanvasAnimation;

const alive = node => !!node && !node.destroyed;
/** Sizes follow the grid. When the map is zoomed out, they grow so that the numbers can still be read. */
const unit = () => (canvas.dimensions.uiScale ?? 1) * Math.min(2.2, Math.max(1, 0.9 / (canvas.stage?.scale.x || 1)));

function add(node) {
  node.eventMode = "none";
  return canvas.interface.addChild(node);
}

/** Run `draw(progress)` with progress from 0 to 1. */
async function tween(node, duration, draw) {
  const state = { t: 0 };
  draw(0);
  await CanvasAnimation.animate([{ parent: state, attribute: "t", from: 0, to: 1 }], {
    context: node, duration, ontick: () => { if ( alive(node) ) draw(Math.min(state.t, 1)); }
  });
}

/** Draw something for a while and remove it. */
async function flash(node, duration, draw) {
  add(node);
  try { await tween(node, duration, draw); }
  finally { if ( alive(node) ) node.destroy({ children: true }); }
}

const easeOut = t => 1 - ((1 - t) ** 3);

function dashed(g, from, to, { dash = 14, gap = 10 } = {}) {
  const length = Math.hypot(to.x - from.x, to.y - from.y);
  const [ux, uy] = [(to.x - from.x) / (length || 1), (to.y - from.y) / (length || 1)];
  for ( let d = 0; d < length; d += dash + gap ) {
    const end = Math.min(d + dash, length);
    g.moveTo(from.x + (ux * d), from.y + (uy * d)).lineTo(from.x + (ux * end), from.y + (uy * end));
  }
}

function label(text, size, color) {
  const { PreciseText } = foundry.canvas.containers;
  const node = new PreciseText(text, PreciseText.getTextStyle({ fontSize: size, fill: color, stroke: COLORS.dark, strokeThickness: size / 8, fontWeight: "600" }));
  node.anchor.set(0.5, 0.5);
  return node;
}

/**
 * A dashed line to the target, a pill with the chance over it and the cover below.
 * Stays until close(); update() changes the numbers while the shooter fills in the window.
 */
export function aimLine(from, to) {
  if ( !canDraw() ) return { update() {}, quiet() {}, close() {} };
  const root = add(new PIXI.Container());
  const line = root.addChild(new PIXI.Graphics());
  const tag = root.addChild(new PIXI.Container());
  return {
    update({ chance, cover, flank }) {
      if ( !alive(root) ) return;
      const s = unit();
      if ( from ) {
        line.clear().lineStyle({ width: 3 * s, color: COLORS.line, alpha: 0.6 });
        dashed(line, from, to, { dash: 14 * s, gap: 10 * s });
      }
      tag.visible = true;
      for ( const old of tag.removeChildren() ) old.destroy({ children: true });
      const half = canvas.dimensions.size / 2;
      const number = label(`${chance}%`, 26 * s, "#ffffff");
      const [w, h] = [Math.max(number.width + (24 * s), 76 * s), 38 * s];
      const y = to.y - half - (26 * s);
      const pill = new PIXI.Graphics().beginFill(COLORS.dark, 0.9).lineStyle({ width: 1.5 * s, color: COLORS.line, alpha: 0.35 })
        .drawRoundedRect(to.x - (w / 2), y - (h / 2), w, h, h / 2).endFill();
      number.position.set(to.x, y);
      const text = label(cover, 20 * s, flank ? "#ff7aa2" : "#d9d3d6");
      text.position.set(to.x, to.y + half + (18 * s));
      tag.addChild(pill, number, text);
    },
    /** Make room for the damage over the target. */
    quiet() {
      if ( alive(root) ) tag.visible = false;
    },
    close() {
      if ( alive(root) ) root.destroy({ children: true });
    }
  };
}

/** A circle that grows and fades. */
export function ripple(at, { color = COLORS.line, radius = 1.6, duration = 500 } = {}) {
  if ( !canDraw() ) return;
  const size = canvas.dimensions.size / 2;
  const g = new PIXI.Graphics();
  return flash(g, duration, t => g.clear().lineStyle({ width: 5 * unit(), color, alpha: 1 - t }).drawCircle(at.x, at.y, size * (0.7 + (radius * easeOut(t)))));
}

/** The bullet: a short bright line. A miss flies past the target. */
export async function tracer(from, to, { outcome, duration = 240 }) {
  if ( !canDraw() ) return;
  const [dx, dy] = [to.x - from.x, to.y - from.y];
  const end = outcome === "miss" ? { x: to.x + (dy * 0.12) + (dx * 0.2), y: to.y - (dx * 0.12) + (dy * 0.2) } : to;
  const at = t => ({ x: from.x + ((end.x - from.x) * t), y: from.y + ((end.y - from.y) * t) });
  const g = new PIXI.Graphics();
  ripple(from, { color: COLORS.shot, radius: 0.5, duration: 250 });
  await flash(g, duration, t => {
    const [a, b] = [at(Math.max(0, t - 0.25)), at(t)];
    g.clear();
    for ( const [width, alpha] of [[14, 0.25], [6, 1]] ) {
      g.lineStyle({ width: width * unit(), color: outcome === "crit" ? COLORS.crit : COLORS.shot, alpha, cap: "round" }).moveTo(a.x, a.y).lineTo(b.x, b.y);
    }
  });
}

/** Text that floats up from a point. Follows Foundry's own setting for scrolling status text. */
export function floatText(at, text, color, { size = 44 } = {}) {
  if ( !canDraw() ) return;
  return canvas.interface.createScrollingText(at, text, {
    anchor: CONST.TEXT_ANCHOR_POINTS.TOP, direction: CONST.TEXT_ANCHOR_POINTS.TOP,
    duration: 1500, distance: canvas.dimensions.size * 0.8,
    fontSize: size * unit(), fill: color, stroke: COLORS.dark, strokeThickness: 6 * unit()
  });
}

/** A grenade in the air with the area it is going to hit. */
export async function lob(from, to, { radius, color, duration = 650 }) {
  if ( !canDraw() ) return;
  const g = new PIXI.Graphics();
  const height = Math.min(canvas.dimensions.size * 3, Math.hypot(to.x - from.x, to.y - from.y) * 0.35);
  await flash(g, duration, t => {
    const s = unit();
    const x = from.x + ((to.x - from.x) * t);
    const y = from.y + ((to.y - from.y) * t) - (Math.sin(Math.PI * t) * height);
    g.clear().beginFill(color, 0.14).lineStyle({ width: 3 * s, color, alpha: 0.6 }).drawCircle(to.x, to.y, radius).endFill()
      .lineStyle({ width: 2 * s, color: COLORS.line, alpha: 1 }).beginFill(COLORS.dark).drawCircle(x, y, 9 * s).endFill();
  });
}

/** Flash and sparks. */
export async function burst(at, { radius, color, duration = 650 }) {
  if ( !canDraw() ) return;
  const sparks = Array.from({ length: 12 }, (_, i) => ({ angle: ((i / 12) * Math.PI * 2) + (Math.random() * 0.4), reach: 0.8 + (Math.random() * 0.5) }));
  const g = new PIXI.Graphics();
  await flash(g, duration, t => {
    const k = easeOut(t);
    g.clear().beginFill(color, 0.75 * (1 - t)).drawCircle(at.x, at.y, radius * (0.3 + (0.7 * k))).endFill()
      .beginFill(COLORS.shot, 0.9 * (1 - t)).drawCircle(at.x, at.y, radius * 0.45 * (1 - t)).endFill();
    for ( const { angle, reach } of sparks ) {
      g.beginFill(COLORS.shot, 1 - t).drawCircle(at.x + (Math.cos(angle) * radius * reach * k), at.y + (Math.sin(angle) * radius * reach * k), 4 * unit()).endFill();
    }
  });
}
