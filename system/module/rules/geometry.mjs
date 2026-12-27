import { ULTRA } from "../config.mjs";

/**
 * Cover from marked objects: the target is covered when an object on a neighbouring hex stands
 * in the sector (120° by default) that faces the shooter. The best tier wins.
 * @param {{x: number, y: number}} target
 * @param {{x: number, y: number}} shooter
 * @param {{x: number, y: number}[]} neighbours        centres of the hexes around the target
 * @param {{id: string, tier: string, contains: (p: {x: number, y: number}) => boolean}[]} objects
 */
export function coverFrom(target, shooter, neighbours, objects, config = ULTRA) {
  const rank = Object.keys(config.cover);
  const limit = Math.cos(config.rules.coverSector / 360 * Math.PI) - 0.01;
  const vx = shooter.x - target.x;
  const vy = shooter.y - target.y;
  const vl = Math.hypot(vx, vy) || 1;
  let best = null;
  for ( const n of neighbours ) {
    const ox = n.x - target.x;
    const oy = n.y - target.y;
    const cos = ((ox * vx) + (oy * vy)) / ((Math.hypot(ox, oy) || 1) * vl);
    if ( cos < limit ) continue;
    for ( const o of objects ) {
      if ( !o.contains(n) ) continue;
      if ( !best || (rank.indexOf(o.tier) > rank.indexOf(best.tier)) ) best = { id: o.id, tier: o.tier };
    }
  }
  return best;
}

/** Durability loss of a cover object. When it runs out, the cover drops one tier with full durability. */
export function damageCover({ tier, durability }, damage, config = ULTRA) {
  if ( (tier === "none") || !(damage > 0) ) return { tier, durability, broken: false };
  const left = durability - damage;
  if ( left > 0 ) return { tier, durability: left, broken: false };
  const next = config.cover[tier].next ?? "none";
  return { tier: next, durability: config.cover[next].durability, broken: true };
}
