import { ULTRA } from "../config.mjs";
import { combatAbilities, shotInput } from "../combat/shot.mjs";
import { fires } from "../combat/fire.mjs";
import { areEnemies, centerOf, clearLine, clearStep, coverObjects, distanceBetween, heightAt, neighbourCentres } from "../combat/scene.mjs";
import { coverFrom } from "../rules/geometry.mjs";
import { hitDamage } from "../rules/health.mjs";
import { chargeMove } from "../rules/movement.mjs";
import { computeShot } from "../rules/shot.mjs";

/**
 * The fight as a computer fighter sees it: a snapshot of the scene in hexes. Every number comes from
 * the same rule functions as the shot window, so a fighter with any characteristics, weapons, injuries
 * or effects of a setting module is judged correctly.
 *
 * Setting modules may change the snapshot in the "ultra.aiBoard" hook:
 *   board.tasks.push({ target: unit, value, cost, run })  something to do next to a fighter; run: actor => Promise
 *   board.pulls.push({ cell, within, value })           a place to stay close to, one hex or a list
 *   board.huntWeight = 0.3                              how much the fighter wants to attack
 *   unit.captive = true                                 not an enemy, not a helper
 *   unit.worth = 1.6                                    how attractive the target is
 *   board.over = "Ann is safe"                          a goal is reached: tell the GM and stop once
 */
export class Board {
  /**
   * @param {TokenDocument} token  whose turn it is
   * @param {object} [options]
   * @param {number} [options.quiet]  rounds without a single shot
   */
  constructor(token, { quiet = 0 } = {}) {
    this.scene = token.parent;
    this.grid = this.scene.grid;
    this.quiet = quiet;
    this.tasks = [];
    this.pulls = [];
    this.huntWeight = 1;
    this.over = "";
    this.#objects = coverObjects(this.scene);
    this.#walls = [...this.scene.walls].map(({ c: [x1, y1, x2, y2] }) => [Math.min(x1, x2), Math.min(y1, y2), Math.max(x1, x2), Math.max(y1, y2)]);
    this.#fires = fires(this.scene).map(r => r.flags.ultra.fire);
    this.units = this.scene.tokens.filter(t => t.actor?.system.health && (!t.hidden || (t === token))).map(t => this.#unit(t));
    this.me = this.units.find(u => u.token === token);
    for ( const u of this.units ) {
      u.enemy = areEnemies(token, u.token);
      u.ally = (u !== this.me) && (u.token.disposition === token.disposition);
      // The dead do not stop anyone, the fallen lie in the way.
      if ( (u !== this.me) && (u.state !== "dead") ) for ( const key of this.#footprint(u) ) this.#taken.set(key, u);
    }
    Hooks.callAll("ultra.aiBoard", this);
  }

  #objects;
  #walls;
  #fires;
  #floods = new Map();
  #cells = new Map();
  #taken = new Map();
  #sight = new Map();
  #inputs = new Map();

  get enemies() { return this.units.filter(u => u.enemy && !u.captive && (u.state === "up")); }
  get allies() { return this.units.filter(u => u.ally && !u.captive); }

  #unit(token) {
    const { actor } = token;
    const s = actor.system;
    const weapons = actor.weapons.filter(w => w.system.equipped).map(w => ({ id: w.id, item: w, ammo: w.system.ammo.value, max: w.system.ammo.max, effective: w.system.effective, limit: w.system.limit, feature: w.system.feature }));
    const suppressed = actor.getStatus("suppressed")?.flags.ultra ?? null;
    const has = id => actor.statuses.has(id);
    return {
      token, actor, name: token.name, cell: this.cell(centerOf(token)), elevation: token.elevation ?? 0,
      state: s.condition, hp: s.health.value, max: s.health.max, burnt: s.health.cells.some(c => c.burnt), dying: s.health.dying,
      ap: s.ap.value, steps: s.turn.steps, moved: s.turn.moved, speed: s.combat.speed, canDash: s.combat.canDash, reload: s.combat.reload,
      inspiration: s.inspiration.value, inspired: s.turn.inspired,
      armor: actor.hitTarget.armor, fx: s.fx,
      weapons, main: weapons.find(w => w.id === actor.mainWeapon?.id) ?? null,
      domain: shootingDomain(actor),
      watching: has("overwatch") ? weapons.find(w => w.id === actor.getStatus("overwatch").flags.ultra?.weapon) ?? weapons[0] ?? null : null,
      suppressed: has("suppressed"), suppressedBy: suppressed && !suppressed.fired ? suppressed : null,
      prone: has("prone"), sheltered: has("cover"), burning: has("burning"), bleeding: has("bleeding") ? actor.bleedAmount : 0,
      captive: false, worth: 1
    };
  }

  /* ------------------------------------------------------------ */
  /*  Hexes                                                         */
  /* ------------------------------------------------------------ */

  /** The hex of a point or of an offset. The same object for the same hex. */
  cell(at) {
    const { i, j } = "i" in at ? at : this.grid.getOffset(at);
    const key = `${i}.${j}`;
    let cell = this.#cells.get(key);
    if ( !cell ) {
      const { x, y } = this.grid.getCenterPoint({ i, j });
      this.#cells.set(key, cell = { key, i, j, x, y });
    }
    return cell;
  }

  neighbours(cell) {
    return cell.near ??= this.grid.getAdjacentOffsets({ i: cell.i, j: cell.j }).map(o => this.cell(o));
  }

  distance(a, b) {
    if ( a === b ) return 0;
    const known = a.distances ??= new Map();
    let d = known.get(b.key);
    if ( d === undefined ) known.set(b.key, d = distanceBetween(a, b, this.grid));
    return d;
  }

  #footprint({ token, cell }) {
    if ( ((token.width ?? 1) <= 1) && ((token.height ?? 1) <= 1) ) return [cell.key];
    const offsets = token.getOccupiedGridSpaceOffsets?.() ?? [];
    return offsets.length ? offsets.map(o => `${o.i}.${o.j}`) : [cell.key];
  }

  /** Cover objects on a hex. */
  #coversOn(cell) {
    return cell.covers ??= this.#objects.filter(o => o.contains(cell));
  }

  #inside(cell) {
    const r = this.scene.dimensions.sceneRect;
    return (cell.x > r.x) && (cell.y > r.y) && (cell.x < r.x + r.width) && (cell.y < r.y + r.height);
  }

  #open(cell) {
    return cell.open ??= this.#inside(cell) && !this.#coversOn(cell).length;
  }

  burning(cell) {
    return cell.fire ??= this.#fires.some(f => distanceBetween(f, cell, this.grid) <= f.radius);
  }

  height(cell, elevation) {
    cell.heights ??= new Map();
    if ( !cell.heights.has(elevation) ) cell.heights.set(elevation, heightAt(this.scene, cell, elevation));
    return cell.heights.get(elevation);
  }

  /** A cheap test before the real one: is there any wall near the segment? */
  #nearWall(a, b) {
    const [x1, x2] = a.x < b.x ? [a.x, b.x] : [b.x, a.x];
    const [y1, y2] = a.y < b.y ? [a.y, b.y] : [b.y, a.y];
    return this.#walls.some(w => (w[0] <= x2) && (w[2] >= x1) && (w[1] <= y2) && (w[3] >= y1));
  }

  #passable(a, b) {
    return !this.#nearWall(a, b) || clearStep({ x: a.x, y: a.y }, { x: b.x, y: b.y });
  }

  /** Walls and full cover between two hexes, tokens not counted. */
  #screened(a, b) {
    const key = a.key < b.key ? `${a.key}|${b.key}` : `${b.key}|${a.key}`;
    let known = this.#sight.get(key);
    if ( !known ) {
      const between = this.grid.getDirectPath([{ x: a.x, y: a.y }, { x: b.x, y: b.y }]).map(o => this.cell(o)).filter(c => (c !== a) && (c !== b));
      const blocked = between.some(c => this.#coversOn(c).some(o => o.tier === "full")) || (this.#nearWall(a, b) && !clearLine({ x: a.x, y: a.y }, { x: b.x, y: b.y }));
      this.#sight.set(key, known = { blocked, between });
    }
    return known;
  }

  /**
   * Line of fire: walls, full cover and fighters on their feet stop it. The fighter whose turn it is
   * does not count, he may be somewhere else by then.
   */
  lineOfFire(a, b, { fighters = true } = {}) {
    const { blocked, between } = this.#screened(a, b);
    if ( blocked ) return false;
    return !fighters || !between.some(c => this.#taken.get(c.key)?.state === "up");
  }

  /** Cover of someone on `target` from a shooter on `from`. */
  cover(target, from) {
    const near = this.neighbours(target);
    const objects = near.flatMap(c => this.#coversOn(c));
    if ( !objects.length ) return null;
    return coverFrom(target, from, neighbourCentres(target, this.grid), objects);
  }

  /** Hexes within a radius. */
  area(centre, radius) {
    const seen = new Set([centre]);
    let edge = [centre];
    for ( let r = 0; r < radius; r++ ) {
      const next = [];
      for ( const c of edge ) for ( const n of this.neighbours(c) ) if ( !seen.has(n) ) { seen.add(n); next.push(n); }
      edge = next;
    }
    return [...seen];
  }

  /**
   * Where the fighter can run with these action points.
   * @returns {Map<object, {steps: number, cost: number, from: object}>}
   */
  reach(ap) {
    const { me } = this;
    const furthest = me.canDash ? me.steps + (ap * me.speed) : Math.min(me.steps + (ap * me.speed), Math.max(0, me.speed - me.moved));
    const found = new Map([[me.cell, { steps: 0, cost: 0, from: null }]]);
    let edge = [me.cell];
    for ( let steps = 1; (steps <= furthest) && edge.length; steps++ ) {
      const next = [];
      for ( const at of edge ) for ( const n of this.neighbours(at) ) {
        if ( found.has(n) || !this.#open(n) || this.#taken.has(n.key) || !this.#passable(at, n) ) continue;
        found.set(n, { steps, cost: chargeMove({ ap, steps: me.steps, moved: me.moved }, steps, me.speed).cost, from: at });
        next.push(n);
      }
      edge = next;
    }
    found.delete(me.cell);
    return found;
  }

  /** Hexes of a region. Works for regions made of polygons and rectangles. */
  cellsOf(region) {
    const cells = new Set();
    for ( const shape of region.shapes ) {
      const { points = [], x = Math.min(...points.filter((_, i) => !(i % 2))), y = Math.min(...points.filter((_, i) => i % 2)) } = shape;
      const right = points.length ? Math.max(...points.filter((_, i) => !(i % 2))) : x + (shape.width ?? 0);
      const bottom = points.length ? Math.max(...points.filter((_, i) => i % 2)) : y + (shape.height ?? 0);
      const step = this.grid.size / 2;
      for ( let py = y + (step / 2); py < bottom; py += step ) for ( let px = x + (step / 2); px < right; px += step ) {
        const cell = this.cell({ x: px, y: py });
        if ( !cells.has(cell) && region.testPoint({ x: cell.x, y: cell.y, elevation: this.me?.elevation ?? 0 }) ) cells.add(cell);
      }
    }
    return [...cells];
  }

  /**
   * Hexes to walk from one hex to another, or to the closest of several, around walls and cover, tokens
   * not counted. When there is no way (a closed door), the straight distance with a penalty.
   */
  walk(from, goal) {
    const goals = [goal].flat();
    let flood = this.#floods.get(goal);
    if ( !flood ) {
      this.#floods.set(goal, flood = new Map(goals.map(c => [c, 0])));
      let edge = goals;
      for ( let steps = 1; edge.length && (flood.size < FLOOD_LIMIT); steps++ ) {
        const next = [];
        for ( const at of edge ) for ( const n of this.neighbours(at) ) {
          if ( flood.has(n) || !this.#open(n) || !this.#passable(at, n) ) continue;
          flood.set(n, steps);
          next.push(n);
        }
        edge = next;
      }
    }
    return flood.get(from) ?? Math.min(...goals.map(c => this.distance(from, c))) + 10;
  }

  /** Hexes of the way, without the first one. */
  static path(reach, cell) {
    const path = [];
    for ( let at = cell; reach.has(at); at = reach.get(at).from ) path.unshift(at);
    return path;
  }

  /* ------------------------------------------------------------ */
  /*  Shots                                                         */
  /* ------------------------------------------------------------ */

  /**
   * Everything about a shot of one unit at another, each on any hex, or null when it is out of range.
   * `shelter: false` leaves out the "in cover" status: it belongs to the hex the target stands on now.
   */
  shot(by, at, { weapon = by.main, from = by.cell, to = at.cell, moved = by.moved > 0, prone = at.prone, reaction = false, mode, ability, inspiration = false } = {}) {
    if ( !weapon ) return null;
    const distance = this.distance(from, to);
    if ( distance > weapon.limit ) return null;
    const base = this.#input(by, at, weapon, { mode, ability, inspiration });
    let cover = "none";
    if ( !reaction ) cover = this.cover(to, from)?.tier ?? (at.sheltered && (to === at.cell) ? "half" : "none");
    const shot = computeShot({
      ...base, distance, cover, crouched: cover !== "none", moving: reaction, reaction,
      elevation: Math.sign(this.height(from, by.elevation) - this.height(to, at.elevation)),
      shooter: { ...base.shooter, moved }, target: { ...base.target, prone }
    });
    return shot.possible ? shot : null;
  }

  /** The part of the input that does not depend on hexes. */
  #input(by, at, weapon, { mode, ability, inspiration }) {
    const key = `${by.token.id}|${at.token.id}|${weapon.id}|${mode ?? ""}|${ability ?? ""}|${inspiration}`;
    let input = this.#inputs.get(key);
    if ( !input ) this.#inputs.set(key, input = shotInput(by.actor, weapon.item, at.actor, { domain: by.domain, mode, ability, inspiration }));
    return input;
  }

  /** Average damage of a shot and the chance to fell the target with it. */
  static expect(shot, at) {
    if ( !shot ) return { damage: 0, kill: 0 };
    const R = ULTRA.rules;
    let damage = 0;
    let kill = 0;
    for ( const [zone, multiplier] of [["crit", R.critMultiplier], ["body", 1], ["graze", R.grazeMultiplier]] ) {
      const p = shot.zones[zone] / 100;
      if ( !p ) continue;
      const hit = hitDamage(shot.damage * multiplier, { absorb: shot.absorb, armor: at.armor, fx: at.fx }).damage;
      damage += p * hit;
      if ( (hit >= at.hp) || (hit && at.fx.fragile) ) kill += p;
    }
    return { damage, kill };
  }
}

/** Hexes a single search may look through: a map of 100 by 100. */
const FLOOD_LIMIT = 10000;

/** The domain a computer fighter shoots with: the last one used in a shot, otherwise the highest. */
export function shootingDomain(actor) {
  const domains = actor.items.filter(i => i.type === "domain");
  if ( domains.some(d => d.id === actor.system.lastDomain) ) return actor.system.lastDomain;
  return domains.sort((a, b) => b.system.level - a.system.level)[0]?.id ?? "";
}

/** Abilities with combat numbers that are ready now. */
export const readyAbilities = actor => combatAbilities(actor).filter(a => !a.waiting);
