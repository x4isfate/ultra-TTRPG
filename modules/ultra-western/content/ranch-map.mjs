/**
 * Mason's ranch, 50 by 50 hexes. The layout repeats the "hostage" map of the combat simulation,
 * so the numbers found there stay valid at the table.
 * Hexes are [column, row] of a pointy-topped grid where odd rows are shifted right.
 * Both the scene and its background picture are built from this file.
 */
export const COLS = 50;
export const ROWS = 50;
export const HEX = 100;
export const ROW = HEX * Math.sqrt(3) / 2;
export const HEX_HEIGHT = HEX * 2 / Math.sqrt(3);

/** Centre of a hex in scene pixels. */
export const centre = (c, r) => ({ x: (c + 0.5 + ((r & 1) ? 0.5 : 0)) * HEX, y: (r * ROW) + (HEX_HEIGHT / 2) });
/** Corners of a hex in scene pixels. */
export function corners(c, r) {
  const { x, y } = centre(c, r);
  const h = HEX_HEIGHT / 2;
  return [[x, y - h], [x + 50, y - (h / 2)], [x + 50, y + (h / 2)], [x, y + h], [x - 50, y + (h / 2)], [x - 50, y - (h / 2)]];
}
export const WIDTH = (COLS + 0.5) * HEX;
export const HEIGHT = Math.round(((ROWS - 1) * ROW) + HEX_HEIGHT);

const key = (c, r) => `${c},${r}`;
const span = (a, b) => Array.from({ length: b - a + 1 }, (_, i) => a + i);
const block = (c0, r0, c1, r1) => span(r0, r1).flatMap(r => span(c0, c1).map(c => [c, r]));

function steps([c1, r1], [c2, r2]) {
  const cube = (c, r) => { const x = c - ((r - (r & 1)) / 2); return [x, -x - r, r]; };
  const a = cube(c1, r1);
  const b = cube(c2, r2);
  return Math.max(...a.map((v, i) => Math.abs(v - b[i])));
}

/** The generator of the simulation: the same seed scatters the same rocks and bushes. */
function random(seed) {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6D2B79F5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

/** Houses are solid: walls around, no way in. Inclusive hex rectangles. */
export const BUILDINGS = [
  { id: "house", name: "Дом", hexes: [18, 6, 30, 12], roof: "#7d4a35" },
  { id: "barn", name: "Амбар", hexes: [34, 8, 42, 16], roof: "#8a3b2c" },
  { id: "shed", name: "Сарай", hexes: [6, 10, 12, 16], roof: "#6b5a45" },
  { id: "smokehouse", name: "Коптильня", hexes: [44, 22, 48, 27], roof: "#5c5148" },
  { id: "coop", name: "Курятник", hexes: [1, 24, 5, 28], roof: "#77694c" }
];

/** Outline of a building in scene pixels: every hex centre inside, the neighbours outside. */
export function outline([c0, r0, c1, r1]) {
  return { x: (c0 * HEX) + 25, y: Math.round((r0 * ROW) + 14), w: (c1 - c0 + 1) * HEX, h: Math.round(((r1 - r0) * ROW) + 87) };
}

/** Places one level above the yard. */
export const HEIGHTS = [
  { id: "porch", name: "Крыльцо, выше на уровень", hexes: block(18, 13, 30, 13) },
  { id: "hayloft", name: "Сеновал, выше на уровень", hexes: block(34, 17, 36, 18) },
  { id: "tower", name: "Водонапорная башня, выше на уровень", hexes: [[14, 20], [15, 20], [14, 21]] },
  { id: "hill", name: "Холм, выше на уровень", hexes: block(2, 30, 9, 36).filter(h => steps(h, [5, 33]) <= 2) }
];

/** The gang's horses. Ann is safe here. */
export const EXIT = { id: "exit", name: "Лошади: Энн спасена", hexes: block(15, 47, 34, 49) };

/** Trodden ground and the road south. */
export const DIRT = [...block(7, 13, 43, 30), ...block(22, 31, 27, 49)];
/** The creek is only a picture. */
export const CREEK = span(0, COLS - 1).flatMap(c => { const r = 37 + Math.round(Math.sin(c / 6) * 1.4); return [[c, r], [c, r + 1]]; });

/** Where the fighters stand at the start. */
export const STARTS = {
  coul: [18, 39], may: [24, 40], burk: [30, 39],
  ann: [24, 18],
  reeves: [40, 20], duke: [33, 26], hank: [14, 24], sam: [26, 14]
};

/** Cover: [column, row, tier, picture]. */
const PLACED = [
  [13, 20, "light", "barrel"],
  // Corral, with gates at 28,25 and 33,28
  ...span(28, 38).map(c => [c, 22, "light", "fence"]), ...span(28, 38).filter(c => c !== 33).map(c => [c, 28, "light", "fence"]),
  ...span(23, 27).filter(r => r !== 25).map(r => [28, r, "light", "fence-side"]), ...span(23, 27).map(r => [38, r, "light", "fence-side"]),
  [22, 16, "half", "crate"], [23, 16, "half", "crate"], [26, 17, "half", "crate"],
  [19, 19, "half", "hay"], [20, 19, "half", "hay"], [30, 15, "half", "firewood"], [31, 15, "half", "firewood"],
  [24, 21, "full", "well"], [16, 24, "half", "firewood"], [17, 24, "half", "firewood"],
  [22, 26, "light", "sacks"], [23, 26, "light", "sacks"], [10, 20, "full", "tree"],
  [33, 25, "half", "hay"], [34, 25, "half", "hay"], [41, 19, "half", "crate"], [42, 19, "half", "crate"],
  [12, 28, "light", "fence"], [13, 28, "light", "fence"], [27, 31, "half", "boulder"], [21, 32, "half", "boulder"],
  [40, 31, "full", "rock"], [8, 31, "full", "rock"], [30, 33, "light", "bush"], [18, 34, "light", "bush"],
  [25, 40, "half", "boulder"], [20, 42, "light", "bush"], [29, 42, "light", "bush"],
  [15, 35, "half", "log"], [16, 35, "half", "log"], [33, 35, "half", "log"], [34, 36, "half", "boulder"],
  [24, 34, "full", "tree"], [19, 30, "light", "sacks"], [29, 29, "half", "crate"],
  [37, 19, "half", "wagon-left"], [38, 19, "half", "wagon-middle"], [39, 19, "half", "wagon-right"],
  [17, 15, "half", "trough"], [17, 16, "half", "trough"]
];

/** Rocks, logs and bushes around the yard, scattered the way the simulation does it. */
function scattered() {
  const taken = new Set([...PLACED, ...BUILDINGS.flatMap(b => block(...b.hexes)), ...CREEK].map(([c, r]) => key(c, r)));
  const next = random(1877);
  const out = [];
  for ( let i = 0; i < 80; i++ ) {
    const c = Math.floor(next() * COLS);
    const r = Math.floor(next() * ROWS);
    if ( (r >= 12) && (r <= 30) && (c >= 6) && (c <= 44) ) continue;
    if ( (r >= 45) || taken.has(key(c, r)) ) continue;
    const roll = next();
    const tier = roll < 0.22 ? "full" : (roll < 0.55 ? "half" : "light");
    const kinds = { full: ["tree", "rock"], half: ["boulder", "log"], light: ["bush", "cactus"] }[tier];
    taken.add(key(c, r));
    out.push([c, r, tier, kinds[(c + r) % 2]]);
  }
  return out;
}

export const COVER = [...PLACED, ...scattered()];
export const COVER_KINDS = [...new Set(COVER.map(c => c[3]))];

/** Picture of a cover object. Side fences and troughs stand in a zigzag of rows, so they have two versions. */
export const pictureOf = (kind, row) => (["fence-side", "trough"].includes(kind) ? `${kind}-${(row & 1) ? "odd" : "even"}` : kind);
