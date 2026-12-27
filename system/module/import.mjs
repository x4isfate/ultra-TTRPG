import { liveMax } from "./rules/health.mjs";

/**
 * Import of a character from the Ultra web sheet: the JSON its "Copy JSON" button gives.
 * toActorData is a pure function, importCharacter is the window around it.
 */

/** Order of characteristics in the web sheet. */
const CHARACTERISTICS = ["physique", "movement", "attention", "thinking", "influence", "will"];
const LEVELS = { 3: "common", 6: "rare", 9: "outstanding", 12: "legendary" };

const ICONS = { domain: "book", attribute: "aura", property: "chest", status: "daze", aspect: "target" };

const clamp = (n, lo, hi) => Math.min(Math.max(Math.round(Number(n)) || 0, lo), hi);
const text = v => (typeof v === "string" ? v.trim() : "");
const list = v => (Array.isArray(v) ? v : []);

const escape = s => s.replace(/[&<>"']/g, c => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]));
/** Plain text to HTML: the web sheet stores text without markup. */
const html = s => text(s).split(/\n{2,}/).filter(Boolean).map(p => `<p>${escape(p).replace(/\n/g, "<br>")}</p>`).join("");
const section = (title, body) => (text(body) ? `<h3>${escape(title)}</h3>${html(body)}` : "");

/** Actor creation data from a parsed web sheet. Throws when it is something else. */
export function toActorData(sheet, titles = {}) {
  if ( !sheet || (typeof sheet !== "object") || !Array.isArray(sheet.ch) || !Array.isArray(sheet.domains) ) throw new Error("not a web sheet");
  const cells = list(sheet.hp?.cells).map(c => ({ size: Number(c) === 25 ? 25 : 50, burnt: false }));
  const max = liveMax(cells);
  const items = [
    ...sheet.domains.filter(d => text(d?.n)).map(d => ({
      type: "domain", name: text(d.n),
      system: {
        level: clamp(d.lvl ?? 1, 1, 3), description: html(d.d),
        abilities: list(d.ab).filter(a => text(a?.n)).map(a => ({ name: text(a.n), description: text(a.d) }))
      }
    })),
    ...list(sheet.attrs).filter(a => text(a?.n)).map(a => ({ type: "attribute", name: text(a.n), system: { description: html(a.d) } })),
    ...list(sheet.items).filter(a => text(a?.n)).map(a => ({ type: "property", name: text(a.n), system: { description: html(a.d) } })),
    ...list(sheet.statuses).filter(a => text(a?.n)).map(a => ({ type: "status", name: text(a.n), system: { description: html(a.d) } })),
    ...list(sheet.aspects).filter(a => text(a?.n)).map(a => ({ type: "aspect", name: text(a.n), system: { description: html(a.d), value: clamp(a.lvl, -6, 6) } }))
  ];
  return {
    type: "character",
    name: text(sheet.name) || titles.unnamed || "Ultra",
    system: {
      level: LEVELS[sheet.level] ?? "common",
      player: text(sheet.player),
      characteristics: Object.fromEntries(CHARACTERISTICS.map((key, i) => [key, { value: clamp(sheet.ch[i] ?? 1, 1, 3) }])),
      inspiration: { value: clamp(sheet.ins, 0, 6) },
      description: html(sheet.bio) + section(titles.story ?? "Story", sheet.story) + section(titles.traits ?? "Traits", sheet.traits),
      notes: html(sheet.notes),
      health: cells.length ? { cells, value: clamp(sheet.hp?.cur ?? max, 0, max), dying: 0 } : {}
    },
    items: items.map(i => ({ ...i, img: `icons/svg/${ICONS[i.type]}.svg` }))
  };
}

/** Window: paste the JSON, get an actor. Portraits stay in the web sheet, they are too big for a world database. */
export async function importCharacter() {
  const t = key => game.i18n.localize(`ULTRA.Import.${key}`);
  const json = await foundry.applications.api.DialogV2.wait({
    window: { title: t("title"), icon: "fa-solid fa-file-import" },
    classes: ["vitruvium", "ultra-dialog"],
    position: { width: 520 },
    content: `<div class="v-dialog"><p>${t("hint")}</p><textarea name="json" rows="10" autofocus></textarea></div>`,
    rejectClose: false,
    buttons: [{ action: "import", label: t("button"), icon: "fa-solid fa-check", default: true, callback: (event, button) => button.form.elements.json.value }]
  });
  if ( !json ) return null;
  let data;
  try {
    data = toActorData(JSON.parse(json), { unnamed: t("unnamed"), story: t("story"), traits: t("traits") });
  } catch {
    ui.notifications.error(t("failed"));
    return null;
  }
  const actor = await Actor.implementation.create(data);
  actor?.sheet.render({ force: true });
  return actor;
}

/** Button in the actor directory for those who may create actors. */
export function registerImportButton() {
  Hooks.on("renderActorDirectory", (app, element) => {
    if ( !game.user.can("ACTOR_CREATE") ) return;
    const root = element instanceof HTMLElement ? element : element?.[0];
    const place = root?.querySelector(".directory-header .header-actions") ?? root?.querySelector(".header-actions");
    if ( !place || place.querySelector(".ultra-import") ) return;
    const button = document.createElement("button");
    button.type = "button";
    button.className = "ultra-import";
    const icon = document.createElement("i");
    icon.className = "fa-solid fa-file-import";
    button.append(icon, ` ${game.i18n.localize("ULTRA.Import.open")}`);
    button.addEventListener("click", () => importCharacter());
    place.append(button);
  });
}
