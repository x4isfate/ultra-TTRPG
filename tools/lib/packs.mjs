import { mkdirSync, mkdtempSync, readFileSync, readdirSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import { compilePack } from "@foundryvtt/foundryvtt-cli";
import { makeId, stats, withKeys } from "./documents.mjs";
import { versionOf } from "./manifest.mjs";
import { rulesPages } from "../../system/content/rules.mjs";
import { ARMOR, DOMAINS, GEAR, ITEMS, WEAPONS } from "../../modules/ultra-western/content/items.mjs";
import { buildAdventure } from "../../modules/ultra-western/content/adventure.mjs";

/** Sources of all compendiums: { package: { pack: documents } }. */
export function packSources(root) {
  const lang = JSON.parse(readFileSync(path.join(root, "system/lang/ru.json"), "utf8"));
  const s = stats(versionOf(root));

  const core = path.join(root, "system/core/packs/_source");
  const corePacks = Object.fromEntries(readdirSync(core).map(name => [name,
    readdirSync(path.join(core, name)).filter(f => f.endsWith(".json")).map(f => JSON.parse(readFileSync(path.join(core, name, f), "utf8")))
  ]));

  const rules = withKeys("journal", {
    _id: makeId("ultra.rules"), name: "Ultra: бой", sort: 0, folder: null, ownership: { default: 2 }, flags: {}, _stats: s,
    pages: rulesPages(lang).map((p, i) => ({
      _id: makeId(`ultra.rules.${p.id}`), name: p.name, type: "text", title: { show: true, level: 1 },
      text: { format: 1, content: p.html }, sort: (i + 1) * 1000, ownership: { default: -1 }, flags: {}, _stats: s
    }))
  });

  const groups = [["weapons", "Оружие", WEAPONS], ["gear", "Снаряжение", [...ARMOR, ...GEAR]], ["domains", "Домены: примеры", DOMAINS]];
  const folderOf = item => groups.find(g => g[2].includes(item))[0];
  const folders = groups.map(([key, name], i) => {
    const _id = makeId(`western.items.${key}`);
    return { _id, _key: `!folders!${_id}`, name, type: "Item", sorting: "m", sort: (i + 1) * 1000, color: null, folder: null, flags: {}, _stats: s };
  });
  const items = ITEMS.map((item, i) => {
    const { id, ...data } = item;
    return withKeys("items", { _id: makeId(`western.item.${id}`), ...data, folder: makeId(`western.items.${folderOf(item)}`), sort: (i + 1) * 1000, effects: [], ownership: { default: 0 }, flags: {}, _stats: s });
  });

  return {
    system: { ...corePacks, "ultra-rules": [rules] },
    "ultra-western": { items: [...folders, ...items], adventures: [withKeys("adventures", buildAdventure({ makeId, stats: s }))] }
  };
}

/** Compile documents into a LevelDB pack. */
export async function writePack(documents, dest) {
  const temp = mkdtempSync(path.join(tmpdir(), "ultra-pack-"));
  documents.forEach((d, i) => writeFileSync(path.join(temp, `${i}.json`), JSON.stringify(d)));
  rmSync(dest, { recursive: true, force: true });
  mkdirSync(path.dirname(dest), { recursive: true });
  await compilePack(temp, dest);
  rmSync(temp, { recursive: true, force: true });
}
