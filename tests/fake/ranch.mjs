import { readFileSync } from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { createIn } from "./foundry.mjs";

/** The Western module on the fake Foundry: its hooks have to be registered before the system starts. */
const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "../..");
await import("../../modules/ultra-western/module/western.mjs");
const world = await import("./world.mjs");
Object.assign(world.env.lang, JSON.parse(readFileSync(path.join(root, "modules/ultra-western/lang/ru.json"), "utf8")));
const { packSources } = await import("../../tools/lib/packs.mjs");
export const map = await import("../../modules/ultra-western/content/ranch-map.mjs");
export const packs = packSources(root)["ultra-western"];
export const adventure = packs.adventures[0];

/** Import the adventure the way Foundry does: the same documents with the same ids. */
export async function ranch() {
  await world.newScene();
  for ( const data of adventure.actors ) game.actors.set(data._id, await createIn("Actor", structuredClone(data), null));
  const scene = await createIn("Scene", structuredClone(adventure.scenes[0]), null);
  game.scenes.set(scene.id, scene);
  canvas.scene = scene;
  const by = name => { const token = scene.tokens.find(t => t.name === name); return { token, actor: token.actor }; };
  return { scene, by, coul: by("Шериф Коул"), may: by("Помощница Мэй"), ann: by("Энн Мэйсон"), sam: by("Бандит Сэм"), hank: by("Громила Хэнк") };
}

/** Put a token on a hex without a move. */
export const place = async ({ token }, c, r) => { const { x, y } = map.centre(c, r); await token.update({ x: x - 50, y: y - (map.HEX_HEIGHT / 2) }); };
