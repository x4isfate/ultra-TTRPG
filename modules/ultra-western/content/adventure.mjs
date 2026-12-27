import { ARMOR, DOMAINS, GEAR, WEAPONS } from "./items.mjs";
import { FIGHTERS } from "./fighters.mjs";
import { JOURNAL } from "./journal.mjs";
import * as map from "./ranch-map.mjs";

/** "The hostage at the ranch" as one Adventure document: folders, fighters, the scene and the journal. */

const LEVEL = "defaultLevel0000";
const TYPES = { heroes: "character", hostage: "npc", gang: "npc" };
const SIDES = { heroes: 1, hostage: 1, gang: -1 };
const FOLDERS = { heroes: ["Герои", "#3f7fb0"], hostage: ["Заложница", "#c69a34"], gang: ["Банда Ривза", "#a8322c"] };
const COVER_NAMES = {
  crate: "Ящики", barrel: "Бочки", hay: "Сено", firewood: "Поленница", sacks: "Мешки", well: "Колодец", fence: "Изгородь", "fence-side": "Изгородь",
  trough: "Поилка", tree: "Дерево", rock: "Скала", boulder: "Валун", bush: "Куст", cactus: "Кактус", log: "Бревно",
  "wagon-left": "Повозка", "wagon-middle": "Повозка", "wagon-right": "Повозка"
};
const CHARACTERISTICS = ["physique", "movement", "attention", "thinking", "influence", "will"];
const DURABILITY = { light: 40, half: 90, full: 160 };

const token = id => `modules/ultra-western/assets/tokens/${id}.webp`;
const find = (list, id) => list.find(i => i.id === id);

/** Fixed id of the "tied" status, the same the system would give it. */
const TIED = "ultratied".padEnd(16, "0");

export function buildAdventure({ makeId, stats }) {
  const id = key => makeId(`western.${key}`);
  const folder = (key, name, type, color, parent = null, sort = 0) => ({ _id: id(`folder.${key}`), name, type, color, folder: parent, sorting: "m", sort, _stats: stats });

  const root = folder("actors", "Заложница на ранчо", "Actor", "#7d4a35");
  const folders = [root, ...Object.entries(FOLDERS).map(([side, [name, color]], i) => folder(side, name, "Actor", color, root._id, (i + 1) * 1000))];

  /* -------------------------------------------- */

  const actors = FIGHTERS.map((f, index) => {
    const actorId = id(`actor.${f.id}`);
    const items = [
      f.domain && { ...find(DOMAINS, f.domain[0]), level: f.domain[1] },
      f.weapon && find(WEAPONS, f.weapon),
      f.armor && find(ARMOR, f.armor),
      ...f.gear.map(g => find(GEAR, g))
    ].filter(Boolean).map(({ id: key, level, system, ...item }, i) => ({
      _id: id(`actor.${f.id}.${key}`), ...item, system: { ...system, ...(level ? { level } : {}) }, sort: (i + 1) * 1000, _stats: stats
    }));
    const hero = f.side === "heroes";
    const health = f.cells.reduce((a, b) => a + b, 0);
    return {
      _id: actorId, name: f.name, type: TYPES[f.side], img: token(f.id), folder: id(`folder.${f.side}`), sort: (index + 1) * 1000,
      system: {
        ...(hero ? { level: f.level } : {}),
        characteristics: Object.fromEntries(CHARACTERISTICS.map((key, i) => [key, { value: f.chars[i] }])),
        description: `<p>${f.text}</p>`,
        health: { cells: f.cells.map(size => ({ size, burnt: false })), value: health, dying: 0 },
        ...(f.weapon ? { lastWeapon: id(`actor.${f.id}.${f.weapon}`) } : {})
      },
      items,
      effects: f.side === "hostage" ? [{
        _id: TIED, name: "Связан", img: "modules/ultra-western/assets/status/tied.svg", type: "base", statuses: ["tied"], showIcon: 2, _stats: stats
      }] : [],
      prototypeToken: { ...tokenLook(f), actorLink: true },
      ownership: { default: 0 }, _stats: stats
    };
  });

  /* -------------------------------------------- */

  const journal = JOURNAL.map((entry, i) => ({
    _id: id(`journal.${entry.id}`), name: entry.name, sort: (i + 1) * 1000, folder: null,
    pages: entry.pages.map((p, n) => ({
      _id: id(`journal.${entry.id}.${p.id}`), name: p.name, type: "text", title: { show: true, level: 1 },
      text: { format: 1, content: p.html }, sort: (n + 1) * 1000, ownership: { default: -1 }, _stats: stats
    })),
    ownership: { default: entry.everyone ? 2 : 0 }, _stats: stats
  }));

  /* -------------------------------------------- */

  const at = ([c, r]) => map.centre(c, r);
  const polygon = hex => ({ type: "polygon", points: map.corners(...hex).flat().map(Math.round), hole: false });
  const region = (key, name, color, hexes, flags = {}, visibility = 0) => ({
    _id: id(`region.${key}`), name, color, visibility, shapes: hexes.map(polygon), elevation: { bottom: null, top: null }, behaviors: [], flags
  });

  const scene = {
    _id: id("scene.ranch"), name: "Ранчо Мэйсона", navigation: true, navOrder: 0, folder: null, sort: 0,
    thumb: "modules/ultra-western/assets/thumb/ranch.webp",
    width: map.WIDTH, height: map.HEIGHT, padding: 0,
    initial: { x: 2525, y: 2500, scale: 0.4 }, initialLevel: LEVEL,
    grid: { type: 2, size: map.HEX, style: "solidLines", thickness: 1, color: "#2a1808", alpha: 0.28, distance: 1.5, units: "м" },
    // Everything is visible: the first game is about shooting, not about fog
    tokenVision: false, fog: { mode: 0 },
    environment: { darknessLevel: 0, globalLight: { enabled: true, bright: true } },
    journal: id("journal.gm"),
    levels: [{
      _id: LEVEL, name: "Двор", elevation: { bottom: 0, top: 20 }, sort: 0,
      background: { src: "modules/ultra-western/assets/map/ranch.webp", color: "#8a7748" }
    }],
    tokens: FIGHTERS.map(f => {
      const [c, r] = map.STARTS[f.id];
      const { x, y } = map.centre(c, r);
      return {
        _id: id(`token.${f.id}`), ...tokenLook(f), actorId: id(`actor.${f.id}`), actorLink: true, level: LEVEL,
        x: Math.round(x - (map.HEX / 2)), y: Math.round(y - (map.HEX_HEIGHT / 2)), elevation: 0
      };
    }),
    tiles: map.COVER.map(([c, r, tier, kind]) => {
      const { x, y } = at([c, r]);
      return {
        _id: id(`tile.${c}.${r}`), name: COVER_NAMES[kind],
        texture: { src: `modules/ultra-western/assets/cover/${map.pictureOf(kind, r)}.webp`, anchorX: 0.5, anchorY: 0.5, fit: "fill" },
        x: Math.round(x), y: Math.round(y), width: map.HEX, height: Math.round(map.HEX_HEIGHT), elevation: 0, sort: 0, locked: false,
        flags: { ultra: { cover: { tier, durability: DURABILITY[tier] } } }
      };
    }),
    walls: map.BUILDINGS.flatMap(b => {
      const { x, y, w, h } = map.outline(b.hexes);
      const p = [[x, y], [x + w, y], [x + w, y + h], [x, y + h]];
      return p.map((a, i) => ({ _id: id(`wall.${b.id}.${i}`), c: [...a, ...p[(i + 1) % 4]], light: 20, move: 20, sight: 20, sound: 20, dir: 0, door: 0, ds: 0 }));
    }),
    regions: [
      ...map.HEIGHTS.map(h => region(h.id, h.name, "#5cc8ff", h.hexes, { ultra: { height: 1.5 } })),
      region(map.EXIT.id, map.EXIT.name, "#9ed36a", map.EXIT.hexes, { "ultra-western": { exit: true } })
    ],
    ownership: { default: 0 }, _stats: stats
  };

  return {
    _id: id("adventure.ranch"), name: "Заложница на ранчо", img: "modules/ultra-western/assets/thumb/ranch.webp",
    caption: "<p>Три героя против банды Ривза. Готовый бой для первой игры по Ultra.</p>",
    description: `<p>Банда держит Энн Мэйсон у столба перед домом. Герои подходят с юга, у них один вечер и три ствола.</p>
<p>Внутри: сцена с картой 50 на 50 гексов, где размечены 115 укрытий, восемь бойцов с листами и токенами, завязка для игроков и страница мастера.</p>`,
    actors, scenes: [scene], journal, folders, items: [], combats: [], tables: [], macros: [], cards: [], playlists: [],
    folder: null, sort: 0, flags: {}, _stats: stats
  };

  function tokenLook(f) {
    const hero = f.side === "heroes";
    return {
      name: f.name, width: 1, height: 1, disposition: SIDES[f.side],
      texture: { src: token(f.id), anchorX: 0.5, anchorY: 0.5, fit: "contain", scaleX: 1, scaleY: 1 },
      // 50 always for everyone, 20 on hover for the owner, 30 on hover for everyone, 40 always for the owner
      displayName: hero ? 50 : 30, displayBars: f.side === "gang" ? 40 : 50,
      bar1: { attribute: "health" }, bar2: { attribute: "ap" }
    };
  }
}
