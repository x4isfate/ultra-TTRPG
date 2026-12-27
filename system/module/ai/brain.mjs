import { ULTRA } from "../config.mjs";
import { TREATABLE } from "../combat/actions.mjs";
import { hitDamage } from "../rules/health.mjs";
import { Board, readyAbilities } from "./board.mjs";

/**
 * How a computer fighter chooses. Every possible action gets a value in points of expected damage:
 * what it gives now plus the best thing to do with the points that are left. The fighter does the first
 * step of the best plan, looks at the scene again and thinks anew. The logic comes from the second AI
 * of the combat simulation; the weights are in CONFIG.ULTRA.ai.
 */

/**
 * The best next step. type: move, stand, shoot, throw, suppress, overwatch, reload, task, end.
 * @param {Board} board
 * @returns {{type: string, value: number, idle: number, options: object[]}}  idle: value of doing nothing
 */
export function decide(board) {
  return new Thought(board).decide();
}

/** Is a point of Inspiration worth spending on one more action point? */
export function wantsInspiration(board) {
  const { me } = board;
  if ( !me.inspiration ) return false;
  me.ap += 1;
  const { type, value, idle } = decide(board);
  me.ap -= 1;
  return (type !== "end") && (value - idle >= ULTRA.ai.extraPoint);
}

/** Lying down is free: does it make the fighter noticeably harder to hit? */
export function wantsToLie(board) {
  const { me } = board;
  if ( me.prone || !me.main || !board.enemies.length ) return false;
  const thought = new Thought(board);
  // Whoever has nobody to shoot at from here will need the point to run.
  if ( !thought.attacks(me.cell).next().value ) return false;
  return (thought.danger(me.cell, false) - thought.danger(me.cell, true)) * thought.fear > ULTRA.ai.prone;
}

class Thought {
  constructor(board) {
    this.board = board;
    this.me = board.me;
    this.w = ULTRA.ai;
    const { me, w } = this;
    // A wounded fighter is more careful, an unarmed one too.
    this.fear = w.danger * Math.sqrt(me.max / Math.max(me.hp, 25)) * (me.weapons.length ? 1 : 1.5);
    this.tasks = [...this.#help(), ...board.tasks.map(t => ({ within: 1, cost: ULTRA.rules.apCost.interact, value: w.task, ...t }))];
    this.pulls = [...board.pulls, ...this.#rescues()];
    this.grenades = me.actor.items.filter(i => (i.type === "gear") && (i.system.config.action === "throw") && (i.system.quantity > 0));
    this.options = [];
  }

  #positions = new Map();
  #throws = new Map();

  /* ------------------------------------------------------------ */
  /*  Danger and positions                                          */
  /* ------------------------------------------------------------ */

  /** Damage to expect from one turn of the enemies who see this hex. */
  danger(cell, prone = this.me.prone && (cell === this.me.cell)) {
    const { board, me, w } = this;
    let sum = board.burning(cell) ? w.fire : 0;
    for ( const e of board.enemies ) {
      const weapon = e.watching ?? e.main;
      if ( !weapon || (board.distance(e.cell, cell) > weapon.limit) || !board.lineOfFire(e.cell, cell) ) continue;
      const shot = board.shot(e, me, { weapon, to: cell, prone, reaction: !!e.watching });
      const { damage } = Board.expect(shot, me);
      sum += damage * (e.watching ? 0.7 : 1) * (weapon.ammo ? 1 : 0.5);
    }
    return sum;
  }

  /** How good it is to end the turn here. */
  position(cell) {
    let value = this.#positions.get(cell);
    if ( value !== undefined ) return value;
    const { board, w } = this;
    const { enemies } = board;
    value = -this.danger(cell) * this.fear;
    if ( enemies.length ) value += w.cover * enemies.filter(e => board.cover(cell, e.cell)).length / enemies.length;
    for ( const p of this.pulls ) value -= Math.max(0, board.walk(cell, p.cell) - p.within) * p.value;
    value += board.huntWeight * this.#hunt(cell);
    value -= w.crowd * board.allies.filter(a => (a.state === "up") && (board.distance(a.cell, cell) <= 1)).length;
    this.#positions.set(cell, value);
    return value;
  }

  /** Get within the range of the weapon. The longer nobody shoots, the stronger the urge: a fight must not freeze. */
  #hunt(cell) {
    const { board, me, w } = this;
    const { enemies, quiet } = board;
    if ( !me.weapons.length || !enemies.length ) return 0;
    const range = Math.max(...me.weapons.map(x => x.effective)) * 0.8;
    let seen = false;
    let nearest = Infinity;
    for ( const e of enemies ) {
      const sees = board.lineOfFire(cell, e.cell);
      seen ||= sees;
      nearest = Math.min(nearest, (sees ? board.distance(cell, e.cell) : board.walk(cell, e.cell)) - range);
    }
    return (-Math.max(0, nearest) * w.hunt * (1 + (quiet * w.quiet))) - ((quiet > 0) && !seen ? quiet * 12 : 0);
  }

  /** Shots to expect on the way from those who watch or suppress, and fire. */
  #risk(path) {
    const { board, me, w } = this;
    let sum = 0;
    for ( const e of board.enemies ) {
      const suppressing = me.suppressedBy?.by === e.token.uuid;
      const weapon = suppressing ? e.weapons.find(x => x.id === me.suppressedBy.weapon) ?? e.main : e.watching;
      if ( !weapon?.ammo ) continue;
      const seen = path.filter(c => (board.distance(e.cell, c) <= weapon.limit) && board.lineOfFire(e.cell, c, { fighters: false }));
      if ( !seen.length ) continue;
      const closest = seen.reduce((a, b) => (board.distance(e.cell, a) <= board.distance(e.cell, b) ? a : b));
      sum += Board.expect(board.shot(e, me, { weapon, to: closest, reaction: true }), me).damage;
    }
    if ( !me.burning && path.some(c => board.burning(c)) ) sum += w.fire;
    return sum * this.fear;
  }

  /* ------------------------------------------------------------ */
  /*  Shooting                                                      */
  /* ------------------------------------------------------------ */

  /** Every shot worth taking from a hex. thorough: with abilities and Inspiration. */
  *attacks(cell, { moved = this.me.moved > 0, thorough = false } = {}) {
    const { board, me, w } = this;
    const abilities = thorough ? readyAbilities(me.actor) : [];
    for ( const weapon of me.weapons ) {
      if ( !weapon.ammo ) continue;
      const mode = ULTRA.weaponFeatures[weapon.feature]?.mode && (weapon.ammo > 1) ? weapon.feature : null;
      for ( const target of board.enemies ) {
        if ( (board.distance(cell, target.cell) > weapon.limit) || !board.lineOfFire(cell, target.cell) ) continue;
        for ( const way of ways({ mode, abilities, inspiration: thorough && (me.inspiration > 0) }) ) {
          const shot = board.shot(me, target, { weapon, from: cell, moved, mode: way.mode, ability: way.ability?.id, inspiration: way.inspiration });
          if ( !shot || (shot.chance < w.minChance) ) continue;
          const { damage, kill } = Board.expect(shot, target);
          const single = (damage + (kill * w.kill)) * target.worth;
          const rounds = way.mode ? Math.min(ULTRA.weaponFeatures[way.mode].shots ?? 1, weapon.ammo) : 1;
          const value = (rounds > 1 ? (single * rounds * 0.8) - 10 : single) - (way.inspiration ? w.advantage : 0) - (way.ability ? 2 : 0);
          yield { type: "shoot", weapon, target, shot, ...way, rounds, single, value, cost: ULTRA.rules.apCost.shoot + (way.ability?.ap ?? 0) };
        }
      }
    }
  }

  #bestAttack(cell, moved) {
    let best = null;
    for ( const a of this.attacks(cell, { moved }) ) if ( !best || (a.value > best.value) ) best = a;
    return best;
  }

  /** What overwatch from this hex is worth. */
  #watch(cell) {
    const { board, me, w } = this;
    let best = 0;
    for ( const weapon of me.weapons ) {
      if ( !weapon.ammo ) continue;
      for ( const e of board.enemies ) {
        if ( board.distance(cell, e.cell) > weapon.limit ) continue;
        const { damage } = Board.expect(board.shot(me, e, { weapon, from: cell, reaction: true }), e);
        // Someone who has to run somewhere will run.
        const runs = e.worth > 1 ? 0.9 : w.watch;
        const value = damage * e.worth * runs * (board.lineOfFire(cell, e.cell) ? 1 : 0.7);
        if ( value > best ) best = value;
      }
    }
    return best;
  }

  #watchWeapon() {
    const loaded = this.me.weapons.filter(x => x.ammo);
    return loaded.find(x => x === this.me.main) ?? loaded[0] ?? null;
  }

  #suppress(target, weapon) {
    const { board, me } = this;
    if ( (board.distance(me.cell, target.cell) > weapon.limit) || !board.lineOfFire(me.cell, target.cell) ) return null;
    const shot = board.shot(me, target, { weapon, reaction: true });
    if ( !shot ) return null;
    const R = ULTRA.rules;
    const weaker = target.main && (target.worth <= 1) ? (R.advantage / 100) * target.main.item.system.damage * 1.5 : 0;
    return weaker + ((target.worth > 1 ? 0.95 : 0.5) * Board.expect(shot, target).damage * target.worth);
  }

  /* ------------------------------------------------------------ */
  /*  Grenades                                                      */
  /* ------------------------------------------------------------ */

  /** Hexes worth a grenade, best first. Allies count twice against it. */
  #targetsFor(item) {
    let list = this.#throws.get(item.id);
    if ( list ) return list;
    const { board, me, w } = this;
    const { radius, center, ring } = item.system.blast;
    const frag = item.system.kind === "frag";
    const worth = (u, cell, mine) => {
      const d = board.distance(cell, u === me ? mine : u.cell);
      if ( (d > radius) || (u.state !== "up") ) return 0;
      let damage = u.burning ? 0 : 40;
      if ( frag ) {
        damage = Math.min(u.hp, hitDamage(d ? ring : center, { armor: u.armor, fx: u.fx }).damage);
        if ( damage >= u.hp ) damage += w.kill;
      }
      return damage * (u.enemy && !u.captive ? u.worth : -2);
    };
    const near = new Set(board.enemies.flatMap(e => board.area(e.cell, radius)));
    list = [];
    for ( const cell of near ) {
      const others = board.units.filter(u => u !== me).reduce((n, u) => n + worth(u, cell), 0);
      if ( others > 0 ) list.push({ cell, from: mine => others + worth(me, cell, mine) });
    }
    list.sort((a, b) => b.from(me.cell) - a.from(me.cell));
    this.#throws.set(item.id, list);
    return list;
  }

  /** The best throw from a hex. After a run only the three best places are checked. */
  #bestThrow(from, limit = Infinity) {
    const { board, w } = this;
    let best = null;
    for ( const item of this.grenades ) for ( const place of this.#targetsFor(item).slice(0, limit) ) {
      const value = (place.from(from) * 0.9) - w.throwFee;
      if ( (value <= 0) || (best && (value <= best.value)) || (place.cell === from) ) continue;
      if ( (board.distance(from, place.cell) > item.system.blast.range) || !board.lineOfFire(from, place.cell, { fighters: false }) ) continue;
      best = { type: "throw", item, cell: place.cell, value, cost: ULTRA.rules.apCost.throw };
    }
    return best;
  }

  /* ------------------------------------------------------------ */
  /*  Help and goals                                                */
  /* ------------------------------------------------------------ */

  /** Things to do for oneself and for allies: fire, unconscious friends, bandages. */
  *#help() {
    const { me, w, board } = this;
    const cost = ULTRA.rules.apCost;
    const gear = kind => me.actor.items.find(i => (i.type === "gear") && (i.system.kind === kind) && (i.system.quantity > 0));
    const [bandage, syringe] = [gear("bandage"), gear("syringe")];
    for ( const u of [me, ...board.allies] ) {
      const base = { target: u, within: u === me ? Infinity : 1 };
      if ( u.burning && (u.state !== "dead") ) yield { ...base, id: "extinguish", cost: cost.extinguish, value: w.rescue * (u === me ? 0.6 : 0.5) };
      if ( u.state === "dying" ) {
        const urgent = w.rescue * (1 + (1 / Math.max(1, u.dying))) * (u.worth > 1 ? 1.5 : 1);
        if ( u.actor.canStandUp ) yield { ...base, id: "stabilize", cost: cost.stabilize, value: urgent };
        else if ( syringe ) yield { ...base, id: "treat", item: syringe, cost: cost.syringe, value: urgent * 0.9 };
      }
      if ( u.state !== "up" ) continue;
      if ( bandage && TREATABLE.bandage(u.actor) ) {
        const value = (u.bleeding * 3) + (Math.min(50, u.max - u.hp) * (u.hp < u.max / 2 ? 0.7 : 0.25));
        if ( value > 12 ) yield { ...base, id: "treat", item: bandage, cost: cost.bandage, value };
      }
      if ( syringe && TREATABLE.syringe(u.actor) ) yield { ...base, id: "treat", item: syringe, cost: cost.syringe, value: bandage ? 18 : 6 };
    }
  }

  /** Go to a fallen ally when nobody is closer. */
  #rescues() {
    const { me, board, w } = this;
    const helpers = [me, ...board.allies.filter(a => a.state === "up")];
    return board.allies.filter(a => (a.state === "dying") && a.actor.canStandUp)
      .filter(a => helpers.every(h => (h === me) || (board.distance(h.cell, a.cell) >= board.distance(me.cell, a.cell))))
      .map(a => ({ cell: a.cell, within: 1, value: w.pull * (a.worth > 1 ? 0.9 : 0.6) }));
  }

  #bestTask(cell, ap) {
    let best = null;
    for ( const t of this.tasks ) {
      if ( (t.cost > ap) || (this.board.distance(cell, t.target.cell) > t.within) ) continue;
      if ( !best || (t.value > best.value) ) best = t;
    }
    return best;
  }

  /* ------------------------------------------------------------ */
  /*  Choice                                                        */
  /* ------------------------------------------------------------ */

  /** Value of being on a hex with `ap` points left. */
  #tail(cell, ap, moved) {
    const at = this.position(cell);
    const cost = ULTRA.rules.apCost;
    let best = at;
    const consider = value => { if ( value > best ) best = value; };
    if ( ap >= cost.shoot ) consider(at + (this.#bestAttack(cell, moved)?.value ?? 0));
    if ( ap >= cost.overwatch ) consider(at + this.#watch(cell));
    if ( ap >= cost.throw ) consider(at + (this.#bestThrow(cell, 3)?.value ?? 0));
    consider(at + (this.#bestTask(cell, ap)?.value ?? 0));
    return best;
  }

  decide() {
    const { board, me, w } = this;
    const cost = ULTRA.rules.apCost;
    const here = me.cell;
    const idle = this.position(here);
    const add = (value, option) => this.options.push({ ...option, value });
    add(idle, { type: "end" });
    if ( me.ap <= 0 && me.steps <= 0 ) return this.#pick(idle);

    const getUp = me.prone ? cost.stand : 0;
    const reach = me.ap >= getUp ? board.reach(me.ap - getUp) : new Map();
    /** The best place to end up with the points left after something else. That something ends the current run. */
    const places = new Map();
    const retreat = ap => {
      if ( (ap -= getUp) <= 0 ) return -Infinity;
      if ( !places.has(ap) ) {
        let best = -Infinity;
        for ( const [cell, { steps }] of reach ) if ( Math.ceil(steps / me.speed) <= ap ) best = Math.max(best, this.position(cell));
        places.set(ap, best);
      }
      return places.get(ap);
    };

    // Shots, then a second shot, overwatch or a step back behind cover.
    for ( const a of this.attacks(here, { thorough: true }) ) {
      const left = me.ap - a.cost;
      if ( left < 0 ) continue;
      let then = idle;
      if ( left > 0 ) then = Math.max(idle, a.weapon.ammo > a.rounds ? idle + (a.single * 0.8) : -Infinity, idle + (this.#watch(here) * 0.8), retreat(left));
      add(a.value + then, a);
    }
    const afterwards = (left, share) => (left > 0 ? Math.max(idle, idle + ((this.#tail(here, left, me.moved > 0) - idle) * share)) : idle);
    if ( me.ap >= cost.throw ) {
      const grenade = this.#bestThrow(here);
      if ( grenade ) add(grenade.value + afterwards(me.ap - cost.throw, 0.8), grenade);
    }
    for ( const weapon of me.weapons ) {
      if ( (me.ap >= cost.suppress) && (weapon.ammo >= ULTRA.rules.suppressAmmo) ) for ( const target of board.enemies ) {
        if ( target.suppressed ) continue;
        const value = this.#suppress(target, weapon);
        if ( value !== null ) add(value + afterwards(me.ap - cost.suppress, 0.9), { type: "suppress", weapon, target });
      }
      if ( (me.ap >= me.reload) && (weapon.ammo < weapon.max) ) {
        const empty = !me.weapons.some(x => x.ammo);
        add(idle + (empty ? w.reload : w.reload * 0.3 * (1 - (weapon.ammo / weapon.max))), { type: "reload", weapon });
      }
    }
    const watcher = this.#watchWeapon();
    if ( watcher && board.enemies.length && (me.ap >= cost.overwatch) ) add(idle + this.#watch(here), { type: "overwatch", weapon: watcher });
    for ( const t of this.tasks ) {
      if ( (t.cost <= me.ap) && (board.distance(here, t.target.cell) <= t.within) ) add(t.value + afterwards(me.ap - t.cost, 0.8), { type: "task", ...t });
    }

    // Runs with the best thing to do at the end of them.
    for ( const [cell, { cost: price, steps }] of reach ) {
      const path = Board.path(reach, cell);
      const value = this.#tail(cell, me.ap - getUp - price, true) - this.#risk(path) - 1;
      add(value, { type: me.prone ? "stand" : "move", cell, path, steps });
    }
    if ( me.prone && (me.ap >= getUp) ) add(idle + ((this.danger(here, true) - this.danger(here, false)) * this.fear) - 3, { type: "stand" });
    return this.#pick(idle);
  }

  #pick(idle) {
    this.options.sort((a, b) => b.value - a.value);
    return { ...this.options[0], idle, options: this.options };
  }
}

/** Ways to make one shot: plain, as a fire mode, with an ability, with Inspiration. */
function* ways({ mode, abilities, inspiration }) {
  for ( const m of mode ? [null, mode] : [null] ) {
    for ( const ability of [null, ...abilities] ) {
      yield { mode: m, ability, inspiration: false };
      if ( inspiration ) yield { mode: m, ability, inspiration: true };
    }
  }
}
