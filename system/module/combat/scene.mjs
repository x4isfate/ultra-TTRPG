import { ULTRA } from "../config.mjs";
import { coverFrom } from "../rules/geometry.mjs";

/** Measurements on the scene: distances in hexes, elevation, cover objects, neighbours. */

/** Token document from a token, its document, or an actor. Prefers the controlled token of the actor. */
export function tokenOf(actor) {
  if ( !actor ) return null;
  if ( actor.isToken ) return actor.token;
  const active = actor.getActiveTokens();
  return (active.find(t => t.controlled) ?? active[0])?.document ?? null;
}

/** Centre of a token by its document: the token on the canvas may still be moving there. */
export function centerOf(token) {
  const { x, y } = token.getCenterPoint();
  return { x, y };
}

/** Steps between two points on the scene grid: hexes, or grid units on a gridless scene. */
export function distanceBetween(a, b, grid = canvas.grid) {
  const m = grid.measurePath([{ x: a.x, y: a.y }, { x: b.x, y: b.y }]);
  return grid.isGridless ? Math.round(m.distance / (grid.distance || 1)) : m.spaces;
}

export function tokenDistance(a, b) {
  return distanceBetween(centerOf(a), centerOf(b), a.parent?.grid ?? canvas.grid);
}

/**
 * Height of a token: its own elevation plus the regions it stands in. A region raises fighters when
 * its flags.ultra.height is set (a porch, a roof, a hill), so nobody has to type elevations by hand.
 */
export function heightOf(token) {
  return heightAt(token.parent, centerOf(token), token.elevation ?? 0);
}

/** Height of a point for somebody with this elevation. */
export function heightAt(scene, { x, y }, elevation = 0) {
  let height = elevation;
  for ( const region of scene?.regions ?? [] ) {
    const raise = Number(region.flags?.ultra?.height);
    if ( raise && region.testPoint({ x, y, elevation }) ) height += raise;
  }
  return height;
}

/** 1: a is higher than b, −1: lower, 0: level. */
export const elevationOf = (a, b) => Math.sign(heightOf(a) - heightOf(b));

/** Centres of the grid spaces around a point. */
export function neighbourCentres(point, grid = canvas.grid) {
  if ( grid.isGridless ) return [];
  return grid.getAdjacentOffsets({ x: point.x, y: point.y }).map(o => grid.getCenterPoint(o));
}

/** Tiles marked as cover on the scene. */
export function coverObjects(scene = canvas.scene) {
  const out = [];
  for ( const tile of scene?.tiles ?? [] ) {
    const mark = tile.flags?.ultra?.cover;
    if ( !mark || !ULTRA.cover[mark.tier]?.absorb ) continue;
    const bounds = tileBounds(tile);
    out.push({ id: tile.id, tier: mark.tier, contains: p => bounds.contains(p.x, p.y) });
  }
  return out;
}

function tileBounds(tile) {
  if ( tile.object ) return tile.object.bounds;
  const ax = tile.texture?.anchorX ?? 0.5;
  const ay = tile.texture?.anchorY ?? 0.5;
  return new PIXI.Rectangle(tile.x - (tile.width * ax), tile.y - (tile.height * ay), tile.width, tile.height);
}

/** Marked cover between a target and a shooter, or null. */
export function markedCover(target, shooter) {
  const objects = coverObjects(target.parent);
  if ( !objects.length ) return null;
  const point = centerOf(target);
  return coverFrom(point, centerOf(shooter), neighbourCentres(point, target.parent.grid), objects);
}

/** Can the shooter see a point: walls block, everything else is the GM's call. */
export function clearLine(from, to) {
  try {
    return !CONFIG.Canvas.polygonBackends.sight.testCollision(from, to, { type: "sight", mode: "any" });
  } catch {
    return true;
  }
}

/** Is the way from one hex to the next free of walls and closed doors? */
export function clearStep(from, to) {
  try {
    return !CONFIG.Canvas.polygonBackends.move.testCollision(from, to, { type: "move", mode: "any" });
  } catch {
    return true;
  }
}

/** Are these two sides at war: friendly against hostile. */
export function areEnemies(a, b) {
  const { FRIENDLY, HOSTILE } = CONST.TOKEN_DISPOSITIONS;
  return (Math.min(a.disposition, b.disposition) === HOSTILE) && (Math.max(a.disposition, b.disposition) === FRIENDLY);
}

/** Tokens standing next to this one, the token itself first. */
export function adjacentTokens(token, { self = true } = {}) {
  const near = (token.parent?.tokens ?? []).filter(t => (t !== token) && t.actor && (tokenDistance(token, t) <= 1));
  return self ? [token, ...near] : near;
}

/** Tokens within a radius of a point, with their distance in hexes. */
export function tokensAround(point, radius, scene = canvas.scene) {
  return (scene?.tokens ?? []).filter(t => t.actor)
    .map(token => ({ token, distance: distanceBetween(point, centerOf(token), scene.grid) }))
    .filter(t => t.distance <= radius);
}
