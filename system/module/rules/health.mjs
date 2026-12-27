import { ULTRA } from "../config.mjs";

/**
 * Health cells. A cell is { size, burnt }; the current Health is one number that fills
 * unburnt cells from left to right, so damage always comes off the right side.
 * Pure functions: they return new state and never change what they are given.
 */

/** Full Health for a Physique level: 150 / 175 / 200. */
export function healthTotal(physique, R = ULTRA.rules) {
  return R.healthBase + (R.healthPerPhysique * Math.max(0, physique - 1));
}

/** Default layout: big cells first, the rest in small ones. */
export function layoutCells(total, R = ULTRA.rules) {
  const cells = [];
  let left = total;
  while ( left >= R.cellBig ) { cells.push({ size: R.cellBig, burnt: false }); left -= R.cellBig; }
  while ( left > 0 ) { const size = Math.min(R.cellSmall, left); cells.push({ size, burnt: false }); left -= size; }
  return cells;
}

/** "50 50 25 25" → cells. Returns null when the text is not a list of allowed sizes. */
export function parseLayout(text, R = ULTRA.rules) {
  const sizes = String(text ?? "").split(/[^\d]+/).filter(Boolean).map(Number);
  if ( !sizes.length || sizes.some(s => ![R.cellBig, R.cellSmall].includes(s)) ) return null;
  return sizes.map(size => ({ size, burnt: false }));
}

export const cellsTotal = cells => cells.reduce((n, c) => n + c.size, 0);

/** Health the fighter can hold now: burnt cells do not count. */
export const liveMax = cells => cells.reduce((n, c) => n + (c.burnt ? 0 : c.size), 0);

/** How the current Health is spread over the cells. */
export function fillCells(cells, value) {
  let left = Math.max(0, Math.min(value, liveMax(cells)));
  return cells.map(c => {
    if ( c.burnt ) return { ...c, value: 0, state: "burnt" };
    const v = Math.min(c.size, left);
    left -= v;
    return { ...c, value: v, state: v === 0 ? "empty" : (v < c.size ? "part" : "full") };
  });
}

/** Burn the rightmost cell that is not burnt yet. */
export function burnCell({ cells, value }) {
  const i = cells.findLastIndex(c => !c.burnt);
  if ( i < 0 ) return { cells, value: 0, cell: -1 };
  const next = cells.map((c, k) => (k === i ? { ...c, burnt: true } : { ...c }));
  return { cells: next, value: Math.min(value, liveMax(next)), cell: i };
}

/** Bandage: fill the first cell that is not full. */
export function fillNextCell({ cells, value }) {
  let sum = 0;
  let current = Math.min(value, liveMax(cells));
  for ( const [i, c] of cells.entries() ) {
    if ( c.burnt ) continue;
    sum += c.size;
    if ( current < sum ) return { cells, value: sum, cell: i };
  }
  return { cells, value: current, cell: -1 };
}

/** Syringe: a burnt cell becomes an empty one. */
export function restoreCell({ cells, value }) {
  const i = cells.findIndex(c => c.burnt);
  if ( i < 0 ) return { cells, value, cell: -1 };
  // Cells burn from the right, so the first burnt one stands right after the live cells.
  // Health does not change, and filling from the left leaves the restored cell empty.
  const next = cells.map((c, k) => (k === i ? { ...c, burnt: false } : { ...c }));
  return { cells: next, value, cell: i };
}

/**
 * Damage of one hit: minus cover, minus armor, rounded, never below zero.
 * Armor loses as much durability as it absorbed.
 */
export function hitDamage(raw, { absorb = 0, armor = null, fx = {} } = {}) {
  const afterCover = Math.max(0, raw - absorb);
  const armorAbsorbed = armor?.durability > 0 ? Math.min(armor.absorb, armor.durability, afterCover) : 0;
  let damage = Math.max(0, Math.round(raw - absorb - armorAbsorbed));
  if ( damage > 0 && fx.extraDamage ) damage += fx.extraDamage;
  return { damage, armorAbsorbed, coverAbsorbed: Math.min(absorb, raw) };
}

/** Health after a hit. down: the fighter falls. */
export function takeHit({ cells, value }, damage, fx = {}) {
  let next = Math.max(0, value - damage);
  if ( damage > 0 && fx.fragile ) next = 0;
  return { cells, value: next, down: next <= 0 };
}

/** Falling unconscious: the rightmost cell burns, the dying level starts to count down. */
export function knockDown({ cells }, physique, fx = {}, R = ULTRA.rules) {
  const burnt = burnCell({ cells, value: 0 });
  return { cells: burnt.cells, value: 0, cell: burnt.cell, dying: fx.fragile ? 1 : R.dyingBase + physique };
}

/** Back on feet: one filled cell. The injury is rolled separately. */
export function standUp({ cells }, R = ULTRA.rules) {
  let state = { cells, value: 0 };
  for ( let i = 0; i < R.standCells; i++ ) state = fillNextCell(state);
  return { cells: state.cells, value: state.value, dying: 0 };
}

/** Injury row for a D66 roll. */
export function injuryFor(roll, table = ULTRA.injuries) {
  return table.find(i => roll >= i.lo && roll <= i.hi) ?? table[0];
}

/**
 * Several hits in a row on one fighter. Stops when the fighter falls.
 * @param {{cells: object[], value: number, armor: {absorb: number, durability: number}|null, fx: object, physique: number}} target
 * @param {{raw: number, absorb?: number}[]} hits
 */
export function applyHits(target, hits, R = ULTRA.rules) {
  const { fx = {}, physique = 1 } = target;
  let health = { cells: target.cells, value: target.value };
  let armor = target.armor ? { ...target.armor } : null;
  const log = [];
  let down = null;
  for ( const hit of hits ) {
    if ( down ) break;
    const d = hitDamage(hit.raw, { absorb: hit.absorb ?? 0, armor, fx });
    if ( armor ) armor.durability -= d.armorAbsorbed;
    const next = takeHit(health, d.damage, fx);
    health = { cells: next.cells, value: next.value };
    log.push({ ...d, value: next.value });
    if ( next.down ) down = knockDown(health, physique, fx, R);
  }
  if ( down ) health = { cells: down.cells, value: 0 };
  return {
    hits: log, ...health, down: !!down, dying: down?.dying ?? 0, burntCell: down?.cell ?? -1,
    armorDurability: armor?.durability ?? null,
    damage: log.reduce((n, h) => n + h.damage, 0),
    armorAbsorbed: log.reduce((n, h) => n + h.armorAbsorbed, 0)
  };
}
