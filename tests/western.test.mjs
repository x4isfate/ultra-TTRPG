import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { createIn } from "./fake/foundry.mjs";

/** The Western module on the fake Foundry: its hooks have to be registered before the system starts. */
const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
await import("../modules/ultra-western/module/western.mjs");
const { env, fight, newScene } = await import("./fake/world.mjs");
Object.assign(env.lang, JSON.parse(readFileSync(path.join(root, "modules/ultra-western/lang/ru.json"), "utf8")));
const { packSources } = await import("../tools/lib/packs.mjs");
const map = await import("../modules/ultra-western/content/ranch-map.mjs");
const { elevationOf, markedCover, tokenDistance } = await import("../system/module/combat/scene.mjs");

const { adventures: [adventure], items } = packSources(root)["ultra-western"];

/** Import the adventure the way Foundry does: the same documents with the same ids. */
async function ranch() {
  await newScene();
  for ( const data of adventure.actors ) game.actors.set(data._id, await createIn("Actor", structuredClone(data), null));
  const scene = await createIn("Scene", structuredClone(adventure.scenes[0]), null);
  game.scenes.set(scene.id, scene);
  canvas.scene = scene;
  const by = name => { const token = scene.tokens.find(t => t.name === name); return { token, actor: token.actor }; };
  return { scene, by, coul: by("Шериф Коул"), may: by("Помощница Мэй"), ann: by("Энн Мэйсон"), sam: by("Бандит Сэм"), hank: by("Громила Хэнк") };
}
const place = async ({ token }, c, r) => { const { x, y } = map.centre(c, r); await token.update({ x: x - 50, y: y - (map.HEX_HEIGHT / 2) }); };

/** What the schema dropped or changed compared to the source. */
function differences(source, model, at = "") {
  return Object.entries(source).flatMap(([k, v]) => {
    if ( v !== null && typeof v === "object" ) return model?.[k] === undefined ? [`${at}${k}`] : differences(v, model[k], `${at}${k}.`);
    return model?.[k] === v ? [] : [`${at}${k}: ${v} → ${model?.[k]}`];
  });
}

test("fighters have the numbers of the simulation", async () => {
  const { by } = await ranch();
  // name, aim, defense, speed, Health (sim-rules.md, chapter 10; aim there includes the domain)
  const table = [
    ["Шериф Коул", 25, 5, 5, 200], ["Помощница Мэй", 25, 15, 7, 175], ["Охотник Бёрк", 20, 10, 6, 200], ["Энн Мэйсон", 5, 5, 5, 175],
    ["Главарь Ривз", 15, 5, 5, 175], ["Шулер Дюк", 15, 10, 6, 150], ["Громила Хэнк", 10, 5, 5, 175], ["Бандит Сэм", 15, 5, 5, 150]
  ];
  for ( const [name, aim, defense, speed, health] of table ) {
    const { actor } = by(name);
    const { combat } = actor.system;
    const level = Math.max(0, ...actor.items.filter(i => i.type === "domain").map(i => i.system.level));
    assert.deepEqual([combat.aim + (5 * level), combat.defense, combat.speed, actor.system.health.max], [aim, defense, speed, health], name);
    assert.equal(actor.system.health.value, health, name);
    assert.equal(actor.system.health.expected ?? health, health, `${name}: cells fit Physique`);
  }
});

test("nothing in the content is lost in the data models", async () => {
  await ranch();
  for ( const data of adventure.actors ) {
    const actor = game.actors.get(data._id);
    assert.deepEqual(differences(data.system, actor._source.system), [], data.name);
    for ( const item of data.items ) assert.deepEqual(differences(item.system, actor.items.get(item._id)._source.system), [], `${data.name}: ${item.name}`);
  }
  for ( const data of items.filter(i => i._key.startsWith("!items!")) ) {
    const item = await createIn("Item", structuredClone(data), null);
    assert.deepEqual(differences(data.system, item._source.system), [], data.name);
  }
});

test("the scene: tokens stand on free hexes, covers are marked, heights work", async () => {
  const { scene, coul, may, sam, hank } = await ranch();
  assert.equal(scene.tokens.size, 8);
  assert.equal(scene.tiles.size, 115);
  assert.equal(scene.walls.length, map.BUILDINGS.length * 4);
  const taken = new Set([...map.COVER, ...map.BUILDINGS.flatMap(b => { const [c0, r0, c1, r1] = b.hexes; const all = []; for ( let r = r0; r <= r1; r++ ) for ( let c = c0; c <= c1; c++ ) all.push([c, r]); return all; })].map(([c, r]) => `${c},${r}`));
  for ( const [id, [c, r]] of Object.entries(map.STARTS) ) assert.ok(!taken.has(`${c},${r}`), `${id} starts on a free hex`);
  for ( const token of scene.tokens ) {
    const { i, j } = scene.grid.getOffset(token.getCenterPoint());
    assert.ok(Object.values(map.STARTS).some(([c, r]) => c === j && r === i), `${token.name} is on its hex`);
  }

  // Hank is behind the firewood east of him: covered from the east, open from the west
  await place(hank, 15, 24);
  await place(may, 20, 24);
  assert.equal(markedCover(hank.token, may.token)?.tier, "half");
  await place(may, 9, 24);
  assert.equal(markedCover(hank.token, may.token), null);

  // Sam steps on the porch and is above the yard, on the ground he is not
  assert.equal(elevationOf(sam.token, coul.token), 0);
  await place(sam, 26, 13);
  assert.equal(elevationOf(sam.token, coul.token), 1);
  assert.equal(elevationOf(coul.token, sam.token), -1);
});

test("Ann is tied: a player can not move her, a neighbour frees her for a point", async () => {
  const { scene, coul, may, ann } = await ranch();
  assert.ok(ann.actor.statuses.has("tied"));
  const { actions } = CONFIG.ULTRA;
  assert.equal(actions.free.show(may.actor), false, "too far away");

  await place(may, 25, 18);
  assert.equal(tokenDistance(may.token, ann.token), 1);
  await fight(scene, [may, coul]);
  assert.equal(actions.free.show(may.actor), true);
  assert.equal(actions.free.show(ann.actor), false, "she can not free herself");

  const wasGM = game.user.isGM;
  try {
    game.user.isGM = false;
    assert.equal(Hooks.call("preMoveToken", ann.token, {}, {}), false);
    assert.equal(Hooks.call("preMoveToken", may.token, {}, {}), true);
  } finally { game.user.isGM = wasGM; }
  assert.equal(Hooks.call("preMoveToken", ann.token, {}, {}), true, "the GM may move her");

  await actions.free.run(may.actor);
  assert.equal(ann.actor.statuses.has("tied"), false);
  assert.equal(may.actor.system.ap.value, 1);
  assert.match([...game.messages].at(-1).content, /Энн Мэйсон/);
  assert.deepEqual([...env.missing], []);
});
