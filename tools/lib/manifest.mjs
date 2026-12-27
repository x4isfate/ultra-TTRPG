import { readFileSync } from "node:fs";
import path from "node:path";

/**
 * Manifests of the packages. The system manifest is the Vitruvium one moved into system/core plus the
 * Ultra part, so a new sheet, language or document type of Vitruvium gets here with the next sync.
 */
const REPO = "https://github.com/x4isfate/ultra-TTRPG";
const read = file => JSON.parse(readFileSync(file, "utf8"));
const release = (version, zip, manifest) => ({
  url: REPO,
  manifest: `${REPO}/releases/latest/download/${manifest}`,
  download: `${REPO}/releases/download/v${version}/${zip}`
});

export const versionOf = root => read(path.join(root, "package.json")).version;

export function systemManifest(root) {
  const version = versionOf(root);
  const base = read(path.join(root, "system/core/upstream-system.json"));
  const html = { htmlFields: ["description"] };
  return {
    id: "ultra",
    title: "Ultra",
    description: `Тактический бой на гексах поверх системы «ВИТРУВИЙ» ${base.version}: очки действий, укрытия с прочностью, фланг, ячейки Здоровья, травмы, гранаты. Проверки и персонажи по правилам «ВИТРУВИЯ».`,
    version,
    compatibility: base.compatibility,
    authors: [{ name: "4isfate", url: "https://github.com/x4isfate", flags: {} }],
    media: [{ type: "icon", url: "systems/ultra/assets/logo.svg", loop: false, flags: {} }],
    esmodules: ["module/ultra.mjs"],
    styles: [...base.styles.map(s => `core/${s}`), "styles/ultra.css"],
    // Ultra texts load after the core ones and may replace them
    languages: base.languages.flatMap(l => [{ ...l, path: `core/${l.path}` }, l]),
    documentTypes: {
      ...base.documentTypes,
      Item: { ...base.documentTypes.Item, weapon: html, armor: html, gear: html }
    },
    packs: [
      { name: "ultra-rules", label: "ULTRA.Pack.rules", path: "packs/ultra-rules", type: "JournalEntry", ownership: { PLAYER: "OBSERVER", ASSISTANT: "OWNER" }, flags: {} },
      ...base.packs
    ],
    packFolders: [{ name: "Ultra", sorting: "m", color: "#ca0147", packs: ["ultra-rules", ...base.packs.map(p => p.name)] }],
    grid: { type: 2, distance: 1.5, units: "м" },
    initiative: "1d100 + @initiative",
    primaryTokenAttribute: "health",
    secondaryTokenAttribute: "ap",
    ...release(version, "ultra.zip", "system.json"),
    license: "LICENSE",
    readme: "README.md",
    changelog: "CHANGELOG.md",
    flags: { ultra: { core: { id: base.id, version: base.version } } }
  };
}

export function westernManifest(root) {
  const version = versionOf(root);
  const { compatibility } = read(path.join(root, "system/core/upstream-system.json"));
  return {
    id: "ultra-western",
    title: "Ultra: Вестерн",
    description: "Сеттинг для системы Ultra: пять видов оружия, снаряжение, домены и готовый бой «Заложница на ранчо».",
    version,
    compatibility,
    authors: [{ name: "4isfate", url: "https://github.com/x4isfate", flags: {} }],
    relationships: { systems: [{ id: "ultra", type: "system", compatibility: { minimum: version } }] },
    esmodules: ["module/western.mjs"],
    languages: [
      { lang: "ru", name: "Русский", path: "lang/ru.json" },
      { lang: "en", name: "English", path: "lang/en.json" }
    ],
    packs: [
      { name: "adventures", label: "ULTRA_WESTERN.Pack.adventures", path: "packs/adventures", type: "Adventure", system: "ultra", ownership: { PLAYER: "NONE", ASSISTANT: "OWNER" }, flags: {} },
      { name: "items", label: "ULTRA_WESTERN.Pack.items", path: "packs/items", type: "Item", system: "ultra", ownership: { PLAYER: "OBSERVER", ASSISTANT: "OWNER" }, flags: {} }
    ],
    packFolders: [{ name: "Ultra: Вестерн", sorting: "m", color: "#a8322c", packs: ["adventures", "items"] }],
    ...release(version, "ultra-western.zip", "module.json"),
    flags: {}
  };
}

/** Where every manifest is written: they are generated, but committed so that a checkout runs as is. */
export const manifests = root => [
  [path.join(root, "system/system.json"), systemManifest(root)],
  [path.join(root, "modules/ultra-western/module.json"), westernManifest(root)]
].map(([file, data]) => [file, `${JSON.stringify(data, null, 2)}\n`]);
