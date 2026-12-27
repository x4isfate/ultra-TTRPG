import { test } from "node:test";
import assert from "node:assert/strict";
import { env } from "./fake/foundry.mjs";
import { map, ranch } from "./fake/ranch.mjs";
import { fight, walk } from "./fake/world.mjs";
import { distanceBetween, centerOf, markedCover, tokenDistance } from "../system/module/combat/scene.mjs";

/**
 * Whole fights at the ranch played by simple bots through the same commands as the buttons, then by the AI.
 * Nobody checks tactics here: the point is that no order of actions breaks the documents.
 */
const FIGHTS = Number(process.env.FIGHTS ?? 30);
const AI_FIGHTS = Number(process.env.AI_FIGHTS ?? 4);
const ROUNDS = 25;
await game.settings.set("ultra", "aiPace", 0);

function seeded(seed) {
  let a = seed;
  return () => { a = (a + 0x6D2B79F5) >>> 0; let t = Math.imul(a ^ (a >>> 15), a | 1); t ^= t + Math.imul(t ^ (t >>> 7), t | 61); return ((t ^ (t >>> 14)) >>> 0) / 4294967296; };
}
const blocked = new Set([...map.COVER.map(([c, r]) => `${c},${r}`), ...map.BUILDINGS.flatMap(b => {
  const [c0, r0, c1, r1] = b.hexes;
  return Array.from({ length: (c1 - c0 + 1) * (r1 - r0 + 1) }, (_, i) => `${c0 + (i % (c1 - c0 + 1))},${r0 + Math.floor(i / (c1 - c0 + 1))}`);
})]);

/** Hexes of a greedy walk towards a point. */
function path(scene, token, goal, steps) {
  const { grid } = scene;
  const out = [];
  let at = grid.getOffset(centerOf(token));
  const busy = new Set(scene.tokens.filter(t => t !== token).map(t => { const { i, j } = grid.getOffset(centerOf(t)); return `${j},${i}`; }));
  for ( let n = 0; n < steps; n++ ) {
    const now = distanceBetween(grid.getCenterPoint(at), goal, grid);
    const next = grid.getAdjacentOffsets(at)
      .filter(({ i, j }) => i >= 0 && j >= 0 && i < map.ROWS && j < map.COLS && !blocked.has(`${j},${i}`) && !busy.has(`${j},${i}`))
      .map(o => ({ o, d: distanceBetween(grid.getCenterPoint(o), goal, grid) }))
      .sort((a, b) => a.d - b.d)[0];
    if ( !next || (next.d > now) ) break;
    at = next.o;
    out.push([at.j, at.i]);
    if ( !next.d ) break;
  }
  return out;
}

const isComputer = token => token.actor.system.ai.enabled;

function check(scene, where) {
  for ( const { name, actor } of scene.tokens ) {
    const { health, ap, combat, condition } = actor.system;
    const at = `${where}, ${name}`;
    assert.ok(Number.isInteger(health.value) && health.value >= 0 && health.value <= health.max, `${at}: Health ${health.value}/${health.max}`);
    assert.ok(Number.isInteger(ap.value) && ap.value >= 0 && ap.value <= 4, `${at}: AP ${ap.value}`);
    assert.equal(condition === "up", health.value > 0, `${at}: ${condition} with ${health.value} Health`);
    assert.ok(combat.speed >= 1, `${at}: speed ${combat.speed}`);
    for ( const w of actor.weapons ) assert.ok(w.system.ammo.value >= 0 && w.system.ammo.value <= w.system.ammo.max, `${at}: ammo ${w.system.ammo.value}`);
  }
  for ( const tile of scene.tiles ) {
    const { tier, durability } = tile.flags.ultra.cover;
    assert.ok(tier === "none" || durability > 0, `${where}: broken cover ${tile.name} ${tier} ${durability}`);
  }
}

test(`${FIGHTS} fights at the ranch run to the end without errors`, async () => {
  const real = Math.random;
  const seen = { shots: 0, hits: 0, falls: 0, raised: 0, dead: 0, freed: 0, blasts: 0, reactions: 0, broken: 0, undone: 0, saved: 0, rounds: 0, computer: 0 };
  try {
    for ( let n = 1; n <= FIGHTS; n++ ) {
      const random = Math.random = seeded((n + Number(process.env.SEED ?? 0)) * 7919);
      const chance = p => random() < p;
      const { scene, ann } = await ranch();
      const team = d => scene.tokens.filter(t => t.disposition === d && t !== ann.token);
      // In every fifth fight the gang belongs to the AI, the heroes to the bots.
      if ( n % 5 === 0 ) await game.ultra.ai.setComputer(team(-1).map(t => t.actor), true);
      const combat = await fight(scene, [...scene.tokens].map(token => ({ token, actor: token.actor })).sort(() => random() - 0.5));
      let cards = game.messages.size;
      const over = () => ann.actor.system.condition === "dead" || !team(1).some(t => t.actor.canAct) || !team(-1).some(t => t.actor.canAct);

      /** The GM presses the buttons on every new card; sometimes changes their mind. */
      const settle = async () => {
        for ( const card of [...game.messages].slice(cards) ) {
          const { shot, blast, reaction } = card.flags?.ultra ?? {};
          cards = game.messages.size;
          if ( shot && isComputer(await fromUuid(shot.shooter)) ) seen.computer += shot.shots.length;
          else if ( shot ) {
            seen.shots += shot.shots.length;
            seen.hits += shot.shots.filter(s => s.outcome !== "miss").length;
            const target = await fromUuid(shot.target);
            const before = JSON.stringify([target.actor.system.healthState, [...target.actor.statuses].sort()]);
            await game.ultra.runAsGM("applyShot", { message: card.id });
            if ( chance(0.1) ) {
              await game.ultra.runAsGM("undoShot", { message: card.id });
              assert.equal(JSON.stringify([target.actor.system.healthState, [...target.actor.statuses].sort()]), before, "undo gives everything back");
              await game.ultra.runAsGM("applyShot", { message: card.id });
              seen.undone++;
            }
            if ( card.flags.ultra.shot.applied?.down ) seen.falls++;
          }
          if ( blast && !isComputer(await fromUuid(blast.shooter)) ) { seen.blasts++; await game.ultra.runAsGM("applyBlast", { message: card.id }); }
          if ( reaction ) {
            seen.reactions++;
            const shooter = await fromUuid(reaction.shooter);
            const target = await fromUuid(reaction.target);
            if ( shooter.actor.canAct && target.actor.canAct ) {
              env.answers.push(() => ({ cover: "none", crouched: false, elevation: 0, domain: "", distance: reaction.distance, manual: 0, coverTile: null }));
              await game.ultra.shoot(shooter.actor, { weapon: reaction.weapon, target, reaction: reaction.kind, distance: reaction.distance });
            }
            await game.ultra.runAsGM("reactionDone", { message: card.id, done: "fired" });
            env.answers.length = 0;
            return settle();
          }
        }
        cards = game.messages.size;
      };

      while ( !over() && combat.round <= ROUNDS ) {
        const { token, actor } = combat.combatant;
        if ( isComputer(token) ) {
          let acting = true;
          game.ultra.ai.idle().then(() => { acting = false; });
          // The people at the table answer their cards while the AI waits.
          while ( acting ) { await settle(); await new Promise(resolve => { setTimeout(resolve, 0); }); }
          if ( combat.combatant.token === token ) break;
          continue;
        }
        const { actions } = CONFIG.ULTRA;
        const foes = team(-token.disposition).filter(t => t.actor.canAct);
        for ( let k = 0; k < 6 && actor.canAct && actor.system.ap.value > 0 && !over(); k++ ) {
          const ap = actor.system.ap.value;
          env.answers.length = 0;
          game.user.targets.clear();
          const near = foes.map(t => ({ t, d: tokenDistance(token, t) })).sort((a, b) => a.d - b.d)[0];
          if ( near ) game.user.targets.add(near.t.object);
          const weapon = actor.mainWeapon;
          const grenade = actor.items.find(i => i.type === "gear" && i.system.config.action === "throw" && i.system.quantity > 0);
          const treat = actor.items.find(i => i.type === "gear" && i.system.config.action === "treat" && i.system.quantity > 0);

          if ( token === ann.token ) {
            if ( actor.statuses.has("tied") ) break;
            const steps = path(scene, token, map.centre(25, 48), actor.system.combat.speed);
            if ( !steps.length ) break;
            await walk({ token, actor }, ...steps);
            if ( steps.at(-1)[1] >= 47 ) { seen.saved++; break; }
          }
          else if ( actor.statuses.has("prone") && chance(0.7) ) await actions.prone.run(actor);
          else if ( actor.statuses.has("burning") ) await actions.extinguish.run(actor);
          else if ( token.disposition === 1 && actions.free.show(actor) ) { await actions.free.run(actor); seen.freed++; }
          else if ( actions.stabilize.show(actor) && chance(0.6) ) { await actions.stabilize.run(actor); seen.raised++; }
          else if ( treat && actor.system.health.value < actor.system.health.max / 2 && chance(0.6) ) await game.ultra.actions.treat(actor, treat.id);
          else if ( grenade && near?.d <= 7 && chance(0.6) ) {
            env.answers.push({ shapes: [{ ...centerOf(near.t) }] });
            await game.ultra.throwGrenade(actor, grenade.id);
          }
          else if ( weapon && !weapon.system.ammo.value ) await game.ultra.actions.reload(actor, weapon.id);
          else if ( near && weapon && near.d <= weapon.system.limit && chance(0.75) ) {
            const mark = markedCover(near.t, token);
            const domain = actor.items.find(i => i.type === "domain");
            env.answers.push(() => ({
              cover: mark?.tier ?? "none", crouched: !!mark, coverTile: mark?.id ?? null, elevation: 0, manual: 0, distance: near.d,
              domain: domain?.id ?? "", inspiration: false, mode: weapon.system.feature === "fan" && chance(0.5) ? "fan" : null
            }));
            await game.ultra.shoot(actor, { weapon: weapon.id });
          }
          else if ( weapon && chance(0.2) ) await game.ultra.actions.overwatch(actor, weapon.id);
          else if ( near && weapon?.system.ammo.value > 1 && near.d <= weapon.system.limit && chance(0.4) ) await game.ultra.actions.suppress(actor, weapon.id);
          else if ( chance(0.1) ) await actions.prone.run(actor);
          else {
            const goal = token.disposition === 1 ? centerOf(ann.token) : centerOf(near?.t ?? ann.token);
            const steps = path(scene, token, goal, 1 + Math.floor(random() * actor.system.combat.speed));
            if ( steps.length ) await walk({ token, actor }, ...steps);
          }
          await settle();
          check(scene, `fight ${n}, round ${combat.round}`);
          if ( actor.system.ap.value === ap && chance(0.5) ) break;
        }
        await combat.nextTurn();
        await settle();
        check(scene, `fight ${n}, round ${combat.round}`);
      }
      seen.rounds += combat.round;
      seen.dead += scene.tokens.filter(t => t.actor.system.condition === "dead").length;
      seen.broken += scene.tiles.filter(t => t.flags.ultra.cover.tier !== map.COVER.find(([c, r]) => { const p = map.centre(c, r); return Math.round(p.x) === t.x && Math.round(p.y) === t.y; })[2]).length;
      game.messages.clear();
    }
  } finally { Math.random = real; }
  if ( process.env.FIGHTS ) console.log(seen);
  assert.deepEqual([...env.missing], []);
  // The bots did get to every part of the rules
  for ( const [what, count] of Object.entries(seen) ) assert.ok(count > 0, `no ${what} in ${FIGHTS} fights`);
});

test(`${AI_FIGHTS} fights at the ranch are played by the AI alone`, async () => {
  const real = Math.random;
  const seen = { rounds: 0, shots: 0, freed: 0, heroes: 0, saved: 0 };
  let scene;
  let round = 0;
  const watcher = Hooks.on("ultra.startTurn", combat => { check(scene, `round ${round = combat.round}`); assert.ok(round <= 60, "the fight goes on for too long"); });
  await game.settings.set("ultra", "autoApply", true);
  try {
    for ( let n = 1; n <= AI_FIGHTS; n++ ) {
      const random = Math.random = seeded((n + Number(process.env.SEED ?? 0)) * 7919);
      const world = await ranch();
      ({ scene } = world);
      const { ann } = world;
      await game.ultra.ai.setComputer(scene.tokens.map(t => t.actor), true);
      env.warnings.length = 0;
      await fight(scene, [...scene.tokens].map(token => ({ token, actor: token.actor })).sort(() => random() - 0.5));
      await game.ultra.ai.idle();
      const up = d => scene.tokens.some(t => t.disposition === d && t !== ann.token && t.actor.canAct);
      const saved = env.warnings.some(w => w.includes("Цель сцены выполнена"));
      assert.ok(saved || !up(1) || !up(-1), `fight ${n} stopped too early: ${env.warnings.join("; ")}`);
      seen.rounds += round;
      seen.shots += [...game.messages].reduce((all, m) => all + (m.flags?.ultra?.shot?.shots.length ?? 0), 0);
      seen.freed += ann.actor.getFlag("ultra-western", "freed") ? 1 : 0;
      seen.saved += saved ? 1 : 0;
      seen.heroes += saved || up(1) ? 1 : 0;
      game.messages.clear();
    }
  }
  finally {
    Math.random = real;
    Hooks.off("ultra.startTurn", watcher);
    await game.settings.set("ultra", "autoApply", false);
  }
  if ( process.env.AI_FIGHTS ) console.log(seen);
  assert.ok(seen.freed > 0, "somebody has untied Ann");
  assert.deepEqual([...env.missing], []);
});
