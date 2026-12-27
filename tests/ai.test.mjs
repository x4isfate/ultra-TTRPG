import { test } from "node:test";
import assert from "node:assert/strict";
import { env, fight, fighter, newScene, walk, WEAPONS } from "./fake/world.mjs";
import { Board } from "../system/module/ai/board.mjs";
import { decide } from "../system/module/ai/brain.mjs";
import { distanceBetween, centerOf } from "../system/module/combat/scene.mjs";

/** The computer fighter: single situations with one right answer, then the switch and the turn order. */
await game.settings.set("ultra", "aiPace", 0);
let seed = 1;
Math.random = () => ((seed = (seed * 48271) % 2147483647) - 1) / 2147483646;

const FRAG = { type: "gear", name: "Осколочная", system: { kind: "frag", quantity: 1 } };
const BANDAGE = { type: "gear", name: "Бинт", system: { kind: "bandage", quantity: 1 } };
const hero = (scene, data) => fighter(scene, { name: "Мэй", at: [10, 10], chars: { attention: 2, movement: 2 }, items: [WEAPONS.winchester], ...data });
const enemy = (scene, data) => fighter(scene, { name: "Сэм", at: [20, 10], type: "npc", items: [WEAPONS.colt], ...data });
const computer = (...list) => game.ultra.ai.setComputer(list.map(f => f.actor), true);
const cards = kind => [...game.messages].filter(m => m.flags?.ultra?.[kind]).map(m => m.flags.ultra[kind]);
const plan = f => decide(new Board(f.token));
const near = (a, b) => distanceBetween(centerOf(a.token), centerOf(b.token), a.token.parent.grid);

async function cover(scene, [c, r], tier = "half") {
  const { x, y } = scene.grid.getCenterPoint({ i: r, j: c });
  return scene.createEmbeddedDocuments("Tile", [{ x, y, width: 80, height: 80, texture: { src: "", anchorX: 0.5, anchorY: 0.5 }, flags: { ultra: { cover: { tier, durability: 100 } } } }]);
}
/** A wall along the left side of a column of hexes. Odd rows are shifted by half a hex. */
const wall = (scene, c, r0, r1) => {
  const x = (c * 100) + 25;
  const y = r => scene.grid.getCenterPoint({ i: r, j: 0 }).y;
  return scene.createEmbeddedDocuments("Wall", [{ c: [x, y(r0), x + 1, y(r1)] }]);
};
const clean = () => game.messages.clear();

test("the switch is off by default and a person's turn is left alone", async () => {
  clean();
  const scene = await newScene();
  const [a, b] = [await hero(scene), await enemy(scene)];
  const combat = await fight(scene, [a, b]);
  await game.ultra.ai.idle();
  assert.equal(a.actor.system.ai.enabled, false);
  assert.equal(combat.combatant.actor, a.actor);
  assert.equal(a.actor.system.ap.value, 2);
});

test("a computer fighter shoots by the rules, applies the damage and passes the turn", async () => {
  clean();
  const scene = await newScene();
  const [a, b] = [await hero(scene, { at: [14, 10] }), await enemy(scene, { cells: [200, 200, 200] })];
  await computer(a);
  env.dice.push(40, 40);
  const combat = await fight(scene, [a, b]);
  await game.ultra.ai.idle();
  const shots = cards("shot");
  assert.ok(shots.length >= 1, "at least one shot");
  assert.ok(shots.every(s => s.applied), "damage does not wait for a button");
  assert.ok(b.actor.system.health.value < 600);
  assert.equal(a.actor.weapons[0].system.ammo.value, 4 - shots.length, "ammo is spent");
  assert.equal(combat.combatant.actor, b.actor, "the turn has come to the person");
  assert.equal(b.actor.system.ap.value, 2);
  assert.deepEqual(env.warnings, []);
});

test("the turn starts when the switch is turned on and stops when it is turned off", async () => {
  clean();
  const scene = await newScene();
  const [a, b] = [await hero(scene), await enemy(scene, { cells: [200, 200, 200] })];
  const combat = await fight(scene, [a, b]);
  await computer(a);
  await game.ultra.ai.setComputer([a.actor], false);
  await game.ultra.ai.idle();
  assert.equal(combat.combatant.actor, a.actor, "switched off at once: the turn stays with the person");
  await computer(a);
  await game.ultra.ai.idle();
  assert.equal(combat.combatant.actor, b.actor);
});

test("two computer sides fight to the end, then the AI stops and says so", async () => {
  clean();
  const scene = await newScene();
  const fighters = [await hero(scene, { at: [8, 10] }), await enemy(scene), await hero(scene, { name: "Коул", at: [8, 13] }), await enemy(scene, { name: "Хэнк", at: [20, 13] })];
  await computer(...fighters);
  const combat = await fight(scene, fighters);
  await game.ultra.ai.idle();
  const up = side => fighters.filter(f => (f.token.disposition === side) && f.actor.canAct).length;
  assert.ok(!up(1) !== !up(-1), "one side is down");
  assert.ok(combat.round < 40);
  assert.match(env.warnings.at(-1), /врагов на ногах не осталось/);
});

test("without enemies the AI does not spin the rounds", async () => {
  const scene = await newScene();
  const [a, b] = [await hero(scene), await hero(scene, { name: "Коул", at: [12, 10] })];
  await computer(a, b);
  const combat = await fight(scene, [a, b]);
  await game.ultra.ai.idle();
  assert.equal(combat.round, 1);
  assert.match(env.warnings.at(-1), /врагов нет/);
});

test("when everyone is down the rounds do not go on for ever", async () => {
  const scene = await newScene();
  const [a, b] = [await hero(scene, { cells: [50] }), await enemy(scene, { cells: [50] })];
  await computer(a, b);
  const combat = await fight(scene, [a, b]);
  await a.actor.takeDamage(1000);
  await b.actor.takeDamage(1000);
  await game.ultra.ai.idle();
  assert.ok(combat.round <= 4);
  assert.match(env.warnings.at(-1), /ИИ остановился/);
});

test("under fire it goes behind cover, on the side away from the enemy", async () => {
  const scene = await newScene();
  const [a, b] = [await hero(scene, { at: [8, 10] }), await enemy(scene, { items: [WEAPONS.winchester] })];
  await cover(scene, [10, 12]);
  await fight(scene, [a, b]);
  const { cell } = plan(a).options.find(o => o.type === "move");
  const board = new Board(a.token);
  assert.ok(board.cover(board.cell(cell), board.enemies[0].cell), "the end of the best run is covered from the enemy");
});

test("it does not shoot or walk through walls and finds the way round", async () => {
  clean();
  const scene = await newScene();
  const [a, b] = [await hero(scene, { at: [8, 10] }), await enemy(scene, { at: [12, 10] })];
  await wall(scene, 10, 0, 14);
  await computer(a);
  await fight(scene, [a, b]);
  const { options } = plan(a);
  assert.ok(!options.some(o => o.type === "shoot"), "no shots through the wall");
  const crosses = (from, to) => (from.x < 1025) !== (to.x < 1025);
  for ( const { path } of options.filter(o => o.path) ) path.forEach((c, k) => {
    if ( k && crosses(path[k - 1], c) ) assert.ok(Math.max(c.i, path[k - 1].i) >= 14, "no steps through the wall");
  });
  const board = new Board(a.token);
  assert.ok(board.walk(board.me.cell, board.enemies[0].cell) > 4, "the way round is longer than the straight line");
});

test("friends in the line of fire and hidden enemies are not shot at", async () => {
  const scene = await newScene();
  const [a, b] = [await hero(scene), await enemy(scene, { at: [16, 10] })];
  await hero(scene, { name: "Коул", at: [13, 10] });
  const hidden = await enemy(scene, { name: "Дюк", at: [10, 14] });
  await hidden.token.update({ hidden: true });
  await fight(scene, [a, b]);
  const shots = plan(a).options.filter(o => o.type === "shoot");
  assert.deepEqual(shots, []);
});

test("an empty weapon is reloaded, a fighter without a weapon keeps away", async () => {
  const scene = await newScene();
  const [a, b] = [await hero(scene, { at: [10, 10] }), await enemy(scene, { at: [16, 10] })];
  const civilian = await hero(scene, { name: "Энн", at: [14, 14], items: [] });
  await fight(scene, [a, b, civilian]);
  await a.actor.weapons[0].update({ "system.ammo.value": 0 });
  assert.ok(plan(a).options.some(o => o.type === "reload"));
  await computer(a);
  await game.ultra.ai.idle();
  assert.ok(a.actor.weapons[0].system.ammo.value > 0);
  const p = plan(civilian);
  assert.ok(!p.options.some(o => ["shoot", "overwatch", "reload"].includes(o.type)));
  if ( p.type === "move" ) assert.ok(distanceBetween(p.cell, centerOf(b.token), scene.grid) >= near(civilian, b));
});

test("a fallen friend is brought round, a wounded one is bandaged", async () => {
  clean();
  const scene = await newScene();
  const [a, b] = [await hero(scene, { items: [WEAPONS.winchester, BANDAGE] }), await enemy(scene, { at: [40, 10] })];
  const c = await hero(scene, { name: "Коул", at: [13, 10] });
  await c.actor.takeDamage(1000);
  assert.equal(c.actor.system.condition, "dying");
  await computer(a);
  env.dice.push(3, 4); // the injury: a broken arm
  const combat = await fight(scene, [a, b, c]);
  await game.ultra.ai.idle();
  assert.equal(c.actor.system.condition, "up", "ran up and helped in one turn");
  assert.equal(combat.combatant.actor, b.actor);
});

test("a grenade goes into a crowd and never next to a friend", async () => {
  const scene = await newScene();
  const a = await hero(scene, { items: [WEAPONS.colt, FRAG] });
  const [b, c] = [await enemy(scene, { at: [15, 10] }), await enemy(scene, { name: "Хэнк", at: [16, 10] })];
  await fight(scene, [a, b, c]);
  assert.equal(plan(a).type, "throw");
  await hero(scene, { name: "Коул", at: [15, 11] });
  assert.ok(!plan(a).options.some(o => o.type === "throw" && distanceBetween(o.cell, scene.grid.getCenterPoint({ i: 11, j: 15 }), scene.grid) <= 1));
});

test("on overwatch it shoots at a runner by itself, without a card for people", async () => {
  clean();
  const scene = await newScene();
  const [a, b] = [await hero(scene), await enemy(scene, { at: [22, 10] })];
  const combat = await fight(scene, [a, b]);
  await game.ultra.actions.overwatch(a.actor);
  await a.actor.update({ "system.ai.enabled": true });
  await game.ultra.ai.idle();
  assert.equal(combat.combatant.actor, b.actor, "whoever watches has nothing else to do");
  await walk(b, [18, 10]);
  assert.equal(cards("reaction").length, 0);
  assert.equal(cards("shot").length, 1);
  assert.equal(cards("shot")[0].reaction, "overwatch");
});

test("characteristics, wounds and armor of any fighter change the choice", async () => {
  const scene = await newScene();
  const a = await hero(scene, { at: [10, 10], items: [WEAPONS.colt] });
  const tough = await enemy(scene, { name: "Броня", at: [15, 9], items: [WEAPONS.colt, { type: "armor", name: "Плита", system: { absorb: 40, durability: { value: 200, max: 200 } } }] });
  const weak = await enemy(scene, { name: "Раненый", at: [15, 11] });
  await weak.actor.takeDamage(110);
  await fight(scene, [a, tough, weak]);
  const shot = plan(a).options.find(o => o.type === "shoot");
  assert.equal(shot.target.name, "Раненый", "the one who can be felled now");
});

test("the AI waits for the card of a person on overwatch and goes on after the shot", async () => {
  clean();
  const scene = await newScene();
  const [a, b] = [await hero(scene, { at: [8, 10] }), await enemy(scene, { at: [26, 10], items: [WEAPONS.winchester] })];
  await b.actor.addStatus("overwatch", { flags: { weapon: b.actor.weapons[0].id } });
  await a.actor.weapons[0].update({ "system.effective": 4 });
  const answer = Hooks.on("createChatMessage", message => {
    const { reaction } = message.flags?.ultra ?? {};
    if ( reaction ) setTimeout(() => {
      ran = [a.token.x, a.token.y];
      game.ultra.runAsGM("reactionDone", { message: message.id, done: "skipped" });
    }, 300);
  });
  let ran = null;
  await computer(a);
  const combat = await fight(scene, [a, b]);
  await game.ultra.ai.idle();
  Hooks.off("createChatMessage", answer);
  assert.equal(cards("reaction").length, 1);
  assert.ok(ran, "the card was answered while the AI waited");
  assert.equal(combat.combatant.actor, b.actor);
  assert.ok(env.warnings.some(w => w.includes("ИИ ждёт")));
});

test("lang: every text of the AI exists", () => assert.deepEqual([...env.missing], []));
