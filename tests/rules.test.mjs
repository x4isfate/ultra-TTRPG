import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import test from "node:test";
import { ULTRA } from "../system/module/config.mjs";
import { coverFrom, damageCover } from "../system/module/rules/geometry.mjs";
import * as H from "../system/module/rules/health.mjs";
import { chargeMove } from "../system/module/rules/movement.mjs";
import { computeShot, deriveCombat, resolveRoll } from "../system/module/rules/shot.mjs";

const cells = (...sizes) => sizes.map(size => ({ size, burnt: false }));
const show = ({ cells: c, value }) => H.fillCells(c, value).map(x => (x.burnt ? "x" : x.value)).join(" ");

test("shot: same numbers as the simulation engine", () => {
  const { weapons, shots } = JSON.parse(readFileSync(new URL("./fixtures/engine-shots.json", import.meta.url), "utf8"));
  for ( const [i, { in: c, out }] of shots.entries() ) {
    const s = computeShot({
      weapon: weapons[c.weapon], distance: c.distance, cover: c.cover, elevation: c.elevation,
      reaction: c.reaction, moving: c.moving, mode: c.fan ? "fan" : undefined,
      shooter: { aim: c.aim + c.fx.aim, moved: c.moved, suppressed: c.suppressed, fx: c.fx },
      target: { defense: c.defense }
    });
    if ( !out ) { assert.equal(s.possible, false, `case ${i}`); continue; }
    assert.deepEqual(
      { chance: s.chance, raw: s.raw, crit: s.crit, absorb: s.absorb, net: s.net, flank: s.flank, over: s.guaranteed },
      out, `case ${i}: ${JSON.stringify(c)}`);
    const z = s.zones;
    assert.equal(z.crit + z.body + z.graze + z.miss, 100);
  }
});

test("shot: roll zones", () => {
  const shot = computeShot({ weapon: { damage: 80, effective: 20 }, distance: 15, cover: "half", shooter: { aim: 20 }, target: { defense: 5 } });
  assert.equal(shot.chance, 60);
  assert.equal(shot.crit, 5);
  const at = r => { const x = resolveRoll(shot, r); return `${x.outcome} ${x.damage}`; };
  assert.deepEqual([1, 5, 6, 40, 41, 60, 61, 100].map(at),
    ["crit 160", "crit 160", "hit 80", "hit 80", "graze 40", "graze 40", "miss 0", "miss 0"]);
});

test("shot: 101% is a sure critical hit, 0% never hits", () => {
  const sure = computeShot({ weapon: { damage: 50, effective: 10 }, distance: 1, shooter: { aim: 30 }, target: { defense: 5 }, elevation: 1 });
  assert.equal(sure.raw, 105);
  assert.equal(resolveRoll(sure, 100).outcome, "crit");
  const none = computeShot({ weapon: { damage: 50, effective: 10 }, distance: 20, shooter: { aim: 0 }, target: { defense: 15 }, elevation: -1, reaction: true });
  assert.equal(none.chance, 0);
  assert.equal(resolveRoll(none, 1).outcome, "miss");
});

test("shot: a prone target is harder to hit from far and easier up close", () => {
  const chance = distance => computeShot({ weapon: { damage: 50, effective: 10 }, distance, shooter: { aim: 10 }, target: { defense: 5, prone: true } }).chance;
  assert.deepEqual([4, 8, 15].map(chance), [60 + 10 + 10, 60, 60 - 20 - 20]);
});

test("shot: advantages and hindrances cancel out, two at most", () => {
  const net = (advantages, hindrances) => computeShot({ weapon: { damage: 50, effective: 10 }, distance: 8, shooter: { aim: 0 }, target: { defense: 0 }, advantages, hindrances }).net;
  assert.equal(net(["a", "b", "c"], []), 2);
  assert.equal(net(["a"], ["b", "c"]), -1);
  assert.equal(net([], ["a", "b", "c"]), -2);
});

test("derived numbers", () => {
  const mei = deriveCombat({ physique: 2, movement: 3, attention: 3 });
  assert.deepEqual([mei.aim, mei.defense, mei.speed, mei.initiative, mei.ap, mei.reload], [15, 15, 7, 15, 2, 1]);
  const hurt = deriveCombat({ physique: 2, movement: 3, attention: 3 }, { halfSpeed: 1, noDash: 1, reload: 1, aim: -10, defense: -5 });
  assert.deepEqual([hurt.aim, hurt.defense, hurt.speed, hurt.reload, hurt.canDash], [5, 10, 3, 2, false]);
});

test("health: the example of sheriff Cole from the rules", () => {
  assert.equal(H.healthTotal(3), 200);
  let s = { cells: cells(50, 50, 50, 25, 25), value: 200 };
  assert.equal(show(s), "50 50 50 25 25");
  s = H.takeHit(s, 120);
  assert.equal(show(s), "50 30 0 0 0");
  assert.equal(s.down, false);
  s = H.takeHit(s, 90);
  assert.equal(s.down, true);
  s = H.knockDown(s, 3);
  assert.equal(s.dying, 4);
  assert.equal(show(s), "0 0 0 0 x");
  s = H.standUp(s);
  assert.equal(show(s), "50 0 0 0 x");
  s = H.restoreCell(s);
  assert.equal(show(s), "50 0 0 0 0");
  s = H.fillNextCell(s);
  assert.equal(show(s), "50 50 0 0 0");
});

test("health: layouts", () => {
  assert.deepEqual(H.layoutCells(175).map(c => c.size), [50, 50, 50, 25]);
  assert.deepEqual(H.parseLayout("50 50, 25/25").map(c => c.size), [50, 50, 25, 25]);
  assert.equal(H.parseLayout("50 40"), null);
  assert.equal(H.parseLayout(""), null);
});

test("health: fire burns cells from the right and can drop a fighter", () => {
  let s = { cells: cells(50, 50), value: 60 };
  s = H.burnCell(s);
  assert.deepEqual([show(s), s.value], ["50 x", 50]);
  s = H.burnCell(s);
  assert.deepEqual([show(s), s.value, H.liveMax(s.cells)], ["x x", 0, 0]);
  assert.equal(H.burnCell(s).cell, -1);
});

test("damage: weapon × quality − cover − armor", () => {
  const coat = { absorb: 10, durability: 30 };
  assert.deepEqual(H.hitDamage(80, { absorb: 30, armor: coat }), { damage: 40, armorAbsorbed: 10, coverAbsorbed: 30 });
  assert.deepEqual(H.hitDamage(40, { absorb: 50, armor: coat }), { damage: 0, armorAbsorbed: 0, coverAbsorbed: 40 });
  assert.equal(H.hitDamage(47.5, { armor: { absorb: 10, durability: 4 } }).damage, 44);
  assert.equal(H.hitDamage(32.5).damage, 33);
  assert.equal(H.hitDamage(50, { fx: { extraDamage: 10 } }).damage, 60);
  assert.equal(H.hitDamage(20, { absorb: 20, fx: { extraDamage: 10 } }).damage, 0);
  assert.equal(H.takeHit({ cells: cells(50), value: 50 }, 5, { fragile: 1 }).value, 0);
});

test("injuries cover every D66 result once", () => {
  for ( let a = 1; a <= 6; a++ ) for ( let b = 1; b <= 6; b++ ) {
    const roll = (a * 10) + b;
    assert.equal(ULTRA.injuries.filter(i => roll >= i.lo && roll <= i.hi).length, 1, String(roll));
  }
  assert.equal(H.injuryFor(66).id, "heart");
});

test("movement: one point buys a run, leftovers wait for the next step", () => {
  let s = chargeMove({ ap: 2 }, 3, 5);
  assert.deepEqual([s.ap, s.steps, s.moved, s.cost], [1, 2, 3, 1]);
  s = chargeMove(s, 2, 5);
  assert.deepEqual([s.ap, s.steps, s.moved, s.cost], [1, 0, 5, 0]);
  s = chargeMove(s, 6, 5);
  assert.deepEqual([s.ap, s.lacking, s.cost], [0, 1, 2]);
});

test("cover: only objects in the 120° sector facing the shooter count", () => {
  const around = [0, 60, 120, 180, 240, 300].map(d => ({ x: Math.cos(d * Math.PI / 180) * 100, y: Math.sin(d * Math.PI / 180) * 100 }));
  const at = (i, tier, id = tier) => ({ id, tier, contains: p => p === around[i] });
  const target = { x: 0, y: 0 };
  const shooter = { x: 1000, y: 0 };
  assert.equal(coverFrom(target, shooter, around, [at(3, "full")]), null);
  assert.deepEqual(coverFrom(target, shooter, around, [at(0, "light"), at(1, "half"), at(2, "full")]), { id: "half", tier: "half" });
});

test("cover: breaks tier by tier", () => {
  assert.deepEqual(damageCover({ tier: "half", durability: 90 }, 30), { tier: "half", durability: 60, broken: false });
  assert.deepEqual(damageCover({ tier: "full", durability: 45 }, 50), { tier: "half", durability: 90, broken: true });
  assert.deepEqual(damageCover({ tier: "light", durability: 20 }, 20), { tier: "none", durability: 0, broken: true });
});
