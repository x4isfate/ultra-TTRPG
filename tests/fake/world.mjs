import { readFileSync } from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import Handlebars from "handlebars";
import { base, createIn, env, registerHelpers } from "./foundry.mjs";

/** Loads the real system into the fake Foundry and builds small worlds for tests. */
const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "../..");
const read = p => readFileSync(path.join(root, "system", p.replace(/^systems\/ultra\//, "")), "utf8");

const deepMerge = (a, b) => { for ( const [k, v] of Object.entries(b) ) a[k] = v && typeof v === "object" ? deepMerge(a[k] ?? {}, v) : v; return a; };
export const loadLang = lang => [`core/lang/${lang}.json`, `lang/${lang}.json`].reduce((all, p) => deepMerge(all, JSON.parse(read(p))), {});

env.loadText = async p => read(p);
env.lang = loadLang("ru");
globalThis.Handlebars = Handlebars;
registerHelpers(Handlebars);

globalThis.document ??= { body: { classList: { add() {}, remove() {} } } };
await import("../../system/module/ultra.mjs");
for ( const hook of ["init", "setup"] ) await Hooks.callAsync(hook);

export { env };

/** A scene with a hex grid as the current one. */
export async function newScene() {
  for ( const c of game.combats.splice(0) ) game.combat = null;
  game.combat = null;
  game.user.targets.clear();
  env.answers.length = env.dice.length = env.warnings.length = 0;
  const scene = await createIn("Scene", { name: "Test", grid: { size: 100 } }, null);
  game.scenes.set(scene.id, scene);
  canvas.scene = scene;
  canvas.tokens.controlled = [];
  return scene;
}

/** An actor with a token on a hex. */
export async function fighter(scene, { name, at = [0, 0], type = "character", chars = {}, items = [], cells, elevation = 0 }) {
  const actor = await base.Actor.implementation.create({
    name, type, img: "icons/svg/mystery-man.svg", items,
    system: {
      characteristics: Object.fromEntries(Object.entries(chars).map(([k, value]) => [k, { value }])),
      ...(cells ? { health: { cells: cells.map(size => ({ size })) } } : {})
    }
  });
  const { x, y } = scene.grid.getTopLeftPoint({ i: at[1], j: at[0] });
  const [token] = await scene.createEmbeddedDocuments("Token", [{ name, actorId: actor.id, x, y, width: 1, height: 1, elevation, disposition: type === "character" ? 1 : -1, texture: { src: actor.img } }]);
  return { actor, token };
}

/** A running fight in the given order. */
export async function fight(scene, fighters) {
  const combat = await createIn("Combat", { scene: scene.id }, null);
  game.combats.push(combat);
  game.combat = combat;
  await combat.createEmbeddedDocuments("Combatant", fighters.map((f, i) => ({ tokenId: f.token.id, initiative: 100 - i })));
  await combat.startCombat();
  return combat;
}

/** Walk a token through hexes and fire the hook Foundry fires after a move. */
export async function walk(fighter, ...hexes) {
  const { token } = fighter;
  const grid = token.parent.grid;
  const origin = { x: token.x, y: token.y };
  const waypoints = hexes.map(([j, i]) => grid.getTopLeftPoint({ i, j }));
  const centres = [origin, ...waypoints].map(p => token.getCenterPoint(p));
  const { spaces, cost } = grid.measurePath(centres);
  await token.update(waypoints.at(-1));
  await Hooks.callAsync("moveToken", token, { origin, passed: { waypoints, spaces, cost }, recorded: true, method: "dragging" }, {}, game.user);
}

export const WEAPONS = {
  winchester: { type: "weapon", name: "Винчестер", system: { damage: 80, effective: 20, ammo: { value: 4, max: 4 }, twoHanded: true } },
  colt: { type: "weapon", name: "Кольт", system: { damage: 65, effective: 8, ammo: { value: 3, max: 3 } } },
  schofield: { type: "weapon", name: "Скофилд", system: { damage: 50, effective: 7, ammo: { value: 6, max: 6 }, feature: "fan" } },
  sharps: { type: "weapon", name: "Шарпс", system: { damage: 105, effective: 28, ammo: { value: 1, max: 1 }, twoHanded: true, feature: "brace" } }
};
