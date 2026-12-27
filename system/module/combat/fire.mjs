import { distanceBetween, centerOf } from "./scene.mjs";

/** Fire on the ground is a Region with flags.ultra.fire = { x, y, radius, rounds }. */

export const fires = scene => (scene?.regions ?? []).filter(r => r.flags?.ultra?.fire);

/** Grid spaces within `radius` hexes of a point. */
export function areaOffsets(point, radius, grid) {
  const start = grid.getOffset(point);
  const key = o => `${o.i}.${o.j}`;
  const seen = new Map([[key(start), start]]);
  let edge = [start];
  for ( let r = 0; r < radius; r++ ) {
    const next = [];
    for ( const o of edge ) for ( const n of grid.getAdjacentOffsets(o) ) {
      if ( seen.has(key(n)) ) continue;
      seen.set(key(n), n);
      next.push(n);
    }
    edge = next;
  }
  return [...seen.values()];
}

export async function createFire(scene, point, { radius, rounds }) {
  const grid = scene.grid;
  const shapes = grid.isGridless
    ? [{ type: "circle", x: point.x, y: point.y, radius: (radius + 0.5) * grid.size }]
    : areaOffsets(point, radius, grid).map(o => ({ type: "polygon", points: grid.getVertices(o).flatMap(p => [Math.round(p.x), Math.round(p.y)]) }));
  const [region] = await scene.createEmbeddedDocuments("Region", [{
    name: game.i18n.localize("ULTRA.Fire.region"),
    color: "#ff6a1a",
    shapes,
    visibility: CONST.REGION_VISIBILITY.ALWAYS,
    flags: { ultra: { fire: { x: Math.round(point.x), y: Math.round(point.y), radius, rounds } } }
  }], { controlObject: false });
  return region;
}

/** Start of a round: every fire has one round less to burn. */
export async function tickFire(scene) {
  const lines = [];
  const updates = [];
  const ended = [];
  for ( const region of fires(scene) ) {
    const rounds = region.flags.ultra.fire.rounds - 1;
    if ( rounds > 0 ) updates.push({ _id: region.id, "flags.ultra.fire.rounds": rounds });
    else ended.push(region.id);
  }
  if ( updates.length ) await scene.updateEmbeddedDocuments("Region", updates);
  if ( ended.length ) {
    await scene.deleteEmbeddedDocuments("Region", ended);
    lines.push({ text: game.i18n.localize("ULTRA.Fire.out") });
  }
  return lines;
}

/** Is a point inside any fire of the scene? */
export function pointInFire(scene, point) {
  return fires(scene).some(r => {
    const f = r.flags.ultra.fire;
    return distanceBetween(f, point, scene.grid) <= f.radius;
  });
}

export const tokenInFire = token => pointInFire(token.parent, centerOf(token));
