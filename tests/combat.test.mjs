import { test } from "node:test";
import assert from "node:assert/strict";
import { env, fight, fighter, newScene, walk, WEAPONS } from "./fake/world.mjs";

/** Whole flows through the real documents, windows and chat cards on a fake Foundry. */

const lastCard = () => [...game.messages].at(-1);
const aim = token => game.user.targets.add(token.object);
/** Answer to the shot window. Unset fields are what the window shows by default. */
const shotForm = (overrides = {}) => () => ({ cover: "none", crouched: false, elevation: 0, domain: "", distance: 5, manual: 0, coverTile: null, ...overrides });
const apply = card => game.ultra.runAsGM("applyShot", { message: card.id });
const undo = card => game.ultra.runAsGM("undoShot", { message: card.id });

async function duel({ shooter = {}, target = {} } = {}) {
  const scene = await newScene();
  const a = await fighter(scene, { name: "Мэй", at: [2, 2], chars: { attention: 1, movement: 1 }, items: [WEAPONS.colt], ...shooter });
  const b = await fighter(scene, { name: "Сэм", at: [7, 2], type: "npc", items: [WEAPONS.colt], ...target });
  aim(b.token);
  return { scene, a, b };
}

test("a body hit: chance, action point, ammo, damage and undo", async () => {
  const { scene, a, b } = await duel();
  await fight(scene, [a, b]);
  // 55 + 5 aim − 5 defense, distance 5 of effective 8: no range bonus. Chance 55, body zone 21..35.
  env.answers.push(shotForm());
  env.dice.push(30);
  await game.ultra.shoot(a.actor);
  const card = lastCard();
  const shot = card.flags.ultra.shot;
  assert.deepEqual(shot.shots.map(s => [s.roll, s.outcome, s.raw]), [[30, "hit", 65]]);
  assert.equal(a.actor.system.ap.value, 1);
  assert.equal(a.actor.weapons[0].system.ammo.value, 2);
  assert.equal(b.actor.system.health.value, 150, "nothing happens before the GM applies");
  await Promise.all([apply(card), apply(card)]);
  assert.equal(b.actor.system.health.value, 85, "two presses at once count as one");
  await apply(card);
  assert.equal(b.actor.system.health.value, 85, "the same card can not hit twice");
  await undo(card);
  assert.equal(b.actor.system.health.value, 150);
  assert.equal(card.flags.ultra.shot.applied, null);
  await apply(card);
  assert.equal(b.actor.system.health.value, 85, "after undo the card works again");
});

test("domain, inspiration and attribute from the window reach the chance", async () => {
  const { a, b } = await duel({ shooter: { chars: { attention: 3 }, items: [WEAPONS.colt, { type: "domain", name: "Стрелок", system: { level: 2 } }, { type: "attribute", name: "Меткий глаз" }] } });
  await a.actor.update({ "system.inspiration.value": 2 });
  const domain = a.actor.items.find(i => i.type === "domain");
  const attribute = a.actor.items.find(i => i.type === "attribute");
  env.answers.push(shotForm({ domain: domain.id, inspiration: true, attribute: attribute.id, cover: "half", crouched: true }));
  env.dice.push(90);
  await game.ultra.shoot(a.actor);
  // 55 + 15 + 10 − 5 + 30 − 10 = 95: a graze on 76..95.
  const [shot] = lastCard().flags.ultra.shot.shots;
  assert.equal(shot.outcome, "graze");
  assert.equal(shot.raw, 32.5);
  assert.equal(shot.absorb, 30);
  assert.match(lastCard().content, /95%/);
  assert.match(lastCard().content, /Стрелок, 2/);
  assert.equal(a.actor.system.inspiration.value, 1);
  assert.equal(a.actor.system.lastDomain, domain.id);
  await apply(lastCard());
  assert.equal(b.actor.system.health.value, 147, "32.5 − 30 rounds to 3");
});

test("armor absorbs, loses durability and gets it back on undo", async () => {
  const { a, b } = await duel({ target: { items: [{ type: "armor", name: "Кожаный плащ", system: { absorb: 10, durability: { value: 30, max: 30 } } }] } });
  env.answers.push(shotForm());
  env.dice.push(30);
  await game.ultra.shoot(a.actor);
  await apply(lastCard());
  assert.equal(b.actor.system.health.value, 95);
  assert.equal(b.actor.armor.system.durability.value, 20);
  await undo(lastCard());
  assert.equal(b.actor.armor.system.durability.value, 30);
});

test("marked cover is suggested, takes damage and breaks", async () => {
  const { scene, a, b } = await duel();
  const { x, y } = scene.grid.getCenterPoint({ i: 2, j: 6 });
  const [tile] = await scene.createEmbeddedDocuments("Tile", [{ x, y, width: 80, height: 80, texture: { src: "", anchorX: 0.5, anchorY: 0.5 }, flags: { ultra: { cover: { tier: "light", durability: 40 } } } }]);
  const seen = [];
  const answer = options => { seen.push(options.content); return shotForm({ cover: "light", crouched: true, coverTile: tile.id })(); };
  for ( const roll of [20, 20] ) {
    env.answers.push(answer);
    env.dice.push(roll);
    await game.ultra.shoot(a.actor);
    await apply(lastCard());
  }
  assert.match(seen[0], /value="light" checked/);
  assert.match(seen[0], /размечено на сцене/);
  assert.equal(tile.flags.ultra.cover.tier, "none", "two hits of 20 use up 40 durability");
  assert.equal(b.actor.system.health.value, 150 - 45 - 45);
  await undo(lastCard());
  assert.deepEqual([tile.flags.ultra.cover.tier, tile.flags.ultra.cover.durability], ["light", 20]);
});

test("fan fire: three shots, stops when the target falls", async () => {
  const { a, b } = await duel({ shooter: { items: [WEAPONS.schofield] }, target: { cells: [50, 25] } });
  await b.actor.addStatus("overwatch", { flags: { weapon: "w1" } });
  await b.actor.addStatus("cover");
  env.answers.push(shotForm({ mode: "fan", distance: 3 }));
  // 55 + 5 − 5 + 10 − 20 = 45, the open target gives crit 20.
  env.dice.push(10, 22, 1);
  await game.ultra.shoot(a.actor);
  const { shots } = lastCard().flags.ultra.shot;
  assert.deepEqual(shots.map(s => s.outcome), ["crit"], "100 damage fells a fighter with 75 Health");
  assert.equal(a.actor.weapons[0].system.ammo.value, 5);
  await apply(lastCard());
  assert.equal(b.actor.system.condition, "dying");
  assert.equal(b.actor.system.health.dying, 2);
  assert.deepEqual(b.actor.system.health.cells.map(c => c.burnt), [false, true]);
  assert.deepEqual([...b.actor.statuses], ["dying"]);
  await undo(lastCard());
  assert.equal(b.actor.system.condition, "up");
  assert.equal(b.actor.system.health.value, 75);
  assert.deepEqual([...b.actor.statuses].sort(), ["cover", "overwatch"], "statuses lost in the fall come back");
  assert.equal(b.actor.getStatus("overwatch").flags.ultra.weapon, "w1");
});

test("bringing round gives one cell and an injury", async () => {
  const { scene, a, b } = await duel({ target: { type: "character", at: [3, 2], cells: [50, 50, 50] } });
  await fight(scene, [a, b]);
  await b.actor.takeDamage(150);
  assert.equal(b.actor.system.condition, "dying");
  // D66: 3 and 4, a broken arm.
  env.dice.push(3, 4);
  await game.ultra.actions.stabilize(a.actor);
  assert.equal(b.actor.system.condition, "up");
  assert.equal(b.actor.system.health.value, 50);
  assert.equal(b.actor.system.health.max, 100);
  assert.equal(b.actor.system.fx.hindShot, 1);
  assert.match(lastCard().content, /Сломана рука/);
  assert.equal(a.actor.system.ap.value, 1);
});

test("a round: fire burns a cell, bleeding takes Health, dying counts down to death", async () => {
  const { scene, a, b } = await duel({ target: { at: [12, 2], cells: [50, 25] } });
  const c = await fighter(scene, { name: "Коул", at: [2, 6], cells: [50, 50, 50] });
  const combat = await fight(scene, [a, b, c]);
  await b.actor.takeDamage(75);
  await a.actor.addStatus("burning");
  await c.actor.addStatus("bleeding", { flags: { amount: 25 } });
  const round = async () => { for ( let i = 0; i < 3; i++ ) await combat.nextTurn(); };
  await round();
  assert.equal(combat.round, 2);
  assert.equal(a.actor.system.health.max, 100);
  assert.equal(c.actor.system.health.value, 125);
  assert.equal(b.actor.system.health.dying, 1);
  await round();
  assert.equal(b.actor.system.condition, "dead");
  assert.ok(combat.combatants.find(x => x.actor === b.actor).defeated);
  await c.actor.bandage();
  assert.equal(c.actor.system.health.value, 150, "100 left, the bandage fills the last cell");
  assert.ok(!c.actor.statuses.has("bleeding"));
});

test("movement: a run costs a point, the rest of it stays, undo gives everything back", async () => {
  const { scene, a, b } = await duel({ shooter: { chars: { movement: 2 } }, target: { at: [20, 10] } });
  await fight(scene, [a, b]);
  await walk(a, [6, 2]);
  assert.deepEqual([a.actor.system.ap.value, a.actor.system.turn.steps, a.actor.system.turn.moved], [1, 2, 4]);
  await walk(a, [8, 2]);
  assert.deepEqual([a.actor.system.ap.value, a.actor.system.turn.steps], [1, 0], "speed 6: two more hexes are free");
  await Hooks.callAsync("moveToken", a.token, { method: "undo", passed: {}, origin: {} }, {}, game.user);
  assert.equal(a.actor.system.turn.steps, 2);
  await walk(b, [19, 10]);
  assert.equal(b.actor.system.ap.value, 2, "someone else's turn costs nothing");
});

test("overwatch offers one shot at a running enemy, the shot has Hindrance and ignores cover", async () => {
  const { scene, a, b } = await duel({ target: { at: [12, 2] } });
  const combat = await fight(scene, [a, b]);
  await game.ultra.actions.overwatch(a.actor);
  assert.equal(a.actor.system.ap.value, 0);
  assert.ok(a.actor.statuses.has("overwatch"));
  await combat.nextTurn();
  await walk(b, [8, 2]);
  await walk(b, [7, 2]);
  const offers = [...game.messages].filter(m => m.flags.ultra?.reaction?.target === b.token.uuid);
  assert.equal(offers.length, 1);
  const { distance, kind } = offers[0].flags.ultra.reaction;
  assert.deepEqual([distance, kind], [6, "overwatch"], "measured at the closest hex of the first move");
  // 55 + 5 − 5 − 15 = 40
  env.answers.push(shotForm({ distance }));
  env.dice.push(41);
  await game.ultra.shoot(a.actor, { target: b.token, reaction: kind, distance });
  assert.equal(lastCard().flags.ultra.shot.shots[0].outcome, "miss");
  assert.match(lastCard().content, /40%/);
  assert.ok(!a.actor.statuses.has("overwatch"));
});

test("suppression: Hindrance, a response shot, a miss frees the target", async () => {
  const { scene, a, b } = await duel();
  const combat = await fight(scene, [a, b]);
  await game.ultra.actions.suppress(a.actor);
  assert.equal(a.actor.weapons[0].system.ammo.value, 1);
  assert.ok(b.actor.statuses.has("suppressed"));
  await combat.nextTurn();
  await walk(b, [8, 2]);
  const offer = lastCard().flags.ultra.reaction;
  assert.equal(offer.kind, "suppressed");
  env.answers.push(shotForm());
  env.dice.push(100);
  await game.ultra.shoot(a.actor, { target: b.token, reaction: "suppressed", distance: 5 });
  assert.ok(!b.actor.statuses.has("suppressed"));
});

test("suppression ends with the target's next turn and when the shooter falls", async () => {
  const { scene, a, b } = await duel();
  const combat = await fight(scene, [a, b]);
  await game.ultra.actions.suppress(a.actor);
  await combat.nextTurn();
  assert.ok(b.actor.statuses.has("suppressed"), "it lasts through the whole turn of the target");
  await combat.nextTurn();
  assert.ok(!b.actor.statuses.has("suppressed"));
  await a.actor.weapons[0].update({ "system.ammo.value": 3 });
  await game.ultra.actions.suppress(a.actor);
  await a.actor.takeDamage(1000);
  assert.ok(!b.actor.statuses.has("suppressed"));
});

test("a frag grenade ignores cover, respects armor, hits everyone near", async () => {
  const { scene, a, b } = await duel({
    shooter: { items: [WEAPONS.colt, { type: "gear", name: "Осколочная", system: { kind: "frag", quantity: 1 } }] },
    target: { items: [{ type: "armor", name: "Плащ", system: { absorb: 10, durability: { value: 30, max: 30 } } }] }
  });
  const c = await fighter(scene, { name: "Хэнк", at: [8, 2], type: "npc" });
  const { x, y } = scene.grid.getCenterPoint({ i: 2, j: 7 });
  env.answers.push({ shapes: [{ type: "circle", x, y }] });
  await game.ultra.throwGrenade(a.actor, a.actor.items.find(i => i.type === "gear").id);
  assert.equal(a.actor.items.find(i => i.type === "gear").system.quantity, 0);
  const card = lastCard();
  await game.ultra.runAsGM("applyBlast", { message: card.id });
  assert.equal(b.actor.system.health.value, 150 - 60);
  assert.equal(c.actor.system.health.value, 150 - 45);
  assert.equal(a.actor.system.health.value, 150);
  await game.ultra.runAsGM("undoBlast", { message: card.id });
  assert.equal(b.actor.system.health.value, 150);
  assert.equal(c.actor.system.health.value, 150);
});

test("a molotov sets fire to people and the ground, running through it burns", async () => {
  const { scene, a, b } = await duel({ shooter: { items: [{ type: "gear", name: "Молотов", system: { kind: "molotov" } }] } });
  const c = await fighter(scene, { name: "Дюк", at: [7, 6], type: "npc" });
  const combat = await fight(scene, [a, b, c]);
  const { x, y } = scene.grid.getCenterPoint({ i: 2, j: 7 });
  env.answers.push({ shapes: [{ type: "circle", x, y }] });
  await game.ultra.throwGrenade(a.actor, a.actor.items.contents[0].id);
  await game.ultra.runAsGM("applyBlast", { message: lastCard().id });
  assert.ok(b.actor.statuses.has("burning"));
  assert.ok(!c.actor.statuses.has("burning"));
  assert.equal(scene.regions.size, 1);
  assert.equal(scene.regions.contents[0].shapes.length, 7);
  await walk(c, [7, 0]);
  assert.ok(c.actor.statuses.has("burning"), "the path crosses the fire even if it ends behind it");
  for ( let i = 0; i < 6; i++ ) await combat.nextTurn();
  assert.equal(scene.regions.size, 0, "the fire is out after two rounds");
});

test("inspiration: one more point, once per round", async () => {
  const { scene, a, b } = await duel();
  await fight(scene, [a, b]);
  await a.actor.update({ "system.inspiration.value": 3 });
  await game.ultra.actions.inspire(a.actor);
  await game.ultra.actions.inspire(a.actor);
  assert.equal(a.actor.system.ap.value, 3);
  assert.equal(a.actor.system.inspiration.value, 2);
});

test("a stunned fighter gets one point, once", async () => {
  const { scene, a, b } = await duel();
  const combat = await fight(scene, [a, b]);
  await b.actor.addStatus("stunned");
  await combat.nextTurn();
  assert.equal(b.actor.system.ap.value, 1);
  assert.ok(!b.actor.statuses.has("stunned"));
});

test("initiative ties: Attention first, then an extra roll", async () => {
  const scene = await newScene();
  const slow = await fighter(scene, { name: "Slow", chars: { attention: 1 } });
  const sharp = await fighter(scene, { name: "Sharp", at: [1, 0], chars: { attention: 3 } });
  const twin = await fighter(scene, { name: "Twin", at: [2, 0], chars: { attention: 1 } });
  const combat = await fight(scene, [slow, sharp, twin]);
  env.dice.push(50, 40, 50, 12, 80);
  await combat.rollInitiative(combat.combatants.map(c => c.id));
  assert.deepEqual(combat.turns.map(c => c.name), ["Sharp", "Twin", "Slow"]);
});

test("cooldown and price of a domain ability", async () => {
  const { scene, a, b } = await duel({ shooter: { items: [WEAPONS.colt, { type: "domain", name: "Стрелок", system: { level: 1, abilities: [{ name: "Точный выстрел", chance: 10, ap: 1, cooldown: 2 }] } }] } });
  await fight(scene, [a, b]);
  const domain = a.actor.items.find(i => i.type === "domain");
  env.answers.push(shotForm({ ability: `${domain.id}.0` }));
  env.dice.push(64);
  await game.ultra.shoot(a.actor);
  assert.equal(lastCard().flags.ultra.shot.shots[0].outcome, "graze", "55 + 10 = 65");
  assert.equal(a.actor.system.ap.value, 0);
  assert.equal(domain.system.abilities[0].ready, 3);
});

test("sheets, panel and cards render, every text exists in both languages", async () => {
  const { scene, a, b } = await duel({ shooter: { chars: { physique: 3, attention: 2 }, items: [WEAPONS.sharps, WEAPONS.schofield, { type: "armor", name: "Плащ" }, { type: "gear", name: "Бинт", system: { kind: "bandage" } }, { type: "domain", name: "Стрелок", system: { level: 1, abilities: [{ name: "Приём" }] } }] } });
  await fight(scene, [a, b]);
  await a.actor.addInjury(34);
  await a.actor.addStatus("burning");
  canvas.tokens.controlled = [a.token.object];
  const { sheets } = foundry.applications.apps.DocumentSheetConfig;
  const { loadLang } = await import("./fake/world.mjs");
  for ( const lang of ["ru", "en"] ) {
    env.lang = loadLang(lang);
    for ( const doc of [a.actor, b.actor, ...a.actor.items] ) {
      const { cls } = sheets.find(s => (s.doc === doc.documentName) && s.types.includes(doc.type));
      const html = await new cls({ document: doc }).renderHTML();
      assert.ok(html.includes(doc.name), `${doc.type} sheet`);
    }
    const panel = await game.ultra.panel.renderHTML();
    assert.match(panel, /data-command="shoot"/);
    for ( const roll of [11, 14, 21, 24, 26, 31, 34, 36, 41, 44, 46, 51, 54, 56, 61, 64, 66] ) await b.actor.addInjury(roll);
    for ( const id of Object.keys(CONFIG.statusEffects) ) game.i18n.localize(CONFIG.statusEffects[id].name);
    for ( const key of Object.keys(CONFIG.ULTRA.gear) ) { game.i18n.localize(`ULTRA.Gear.${key}`); game.i18n.localize(`ULTRA.Gear.${key}Hint`); }
  }
  env.lang = loadLang("ru");
  assert.deepEqual([...env.missing], []);
});

test("import from the web sheet", async () => {
  const data = game.ultra.toActorData({
    name: "Коул", level: 6, ch: [3, 1, 3, 1, 1, 2], ins: 2, bio: "Шериф <b>", hp: { cells: [50, 50, 25], cur: 90 },
    domains: [{ n: "Служитель закона", lvl: 2, d: "", ab: [{ n: "Приказ", d: "Громко" }, { n: "", d: "" }] }, { n: "" }],
    attrs: [{ n: "Упрямый" }], items: [{ n: "Фляга", d: "Почти пустая" }], statuses: [], aspects: [{ n: "Долг", lvl: 2 }]
  });
  const actor = await Actor.implementation.create(data);
  assert.deepEqual(actor.items.map(i => i.type), ["domain", "attribute", "property", "aspect"]);
  assert.equal(actor.system.characteristics.attention.value, 3);
  assert.equal(actor.system.level, "rare");
  assert.deepEqual([actor.system.health.value, actor.system.health.max], [90, 125]);
  assert.equal(actor.system.description, "<p>Шериф &lt;b&gt;</p>");
  assert.throws(() => game.ultra.toActorData({ hello: 1 }));
});

test("only d6 and d100 are allowed", async () => {
  const { findForbiddenDie } = await import("../system/module/dice/guard.mjs");
  assert.equal(findForbiddenDie(new Roll("1d100")), null);
  assert.equal(findForbiddenDie(new Roll("3d6")), null);
  assert.equal(findForbiddenDie(new Roll("1d20")).faces, 20);
});
