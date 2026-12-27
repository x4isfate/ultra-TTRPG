import { ULTRA } from "../config.mjs";
import { spend } from "./actions.mjs";
import { blastVictims } from "./apply.mjs";
import { runAsGM } from "./relay.mjs";
import { shown } from "../fx/index.mjs";
import { centerOf, distanceBetween, tokenOf, tokensAround } from "./scene.mjs";

const t = (key, data) => game.i18n.format(`ULTRA.${key}`, data ?? {});
const warn = (key, data) => { ui.notifications.warn(t(`Notify.${key}`, data)); return null; };

/**
 * Throw a grenade: the player picks a hex on the scene, everyone within one hex is hit, allies too.
 * Cover does not help, armor works.
 * @param {Actor} actor
 * @param {string} itemId
 * @param {object} [options]
 * @param {{x: number, y: number}} [options.point]  centre of the blast chosen in advance
 * @param {boolean} [options.apply]                 apply the result without the button
 */
export async function throwGrenade(actor, itemId, { point: given = null, apply = false } = {}) {
  const item = actor.items.get(itemId);
  if ( item?.system.config.action !== "throw" ) return null;
  if ( !actor.canAct ) return warn(actor.system.condition === "dead" ? "dead" : "dying", { name: actor.name });
  if ( item.system.quantity < 1 ) return warn("noItem", { name: item.name });
  const token = tokenOf(actor);
  if ( !token || (token.parent !== canvas.scene) ) return warn("noToken", { name: actor.name });

  const blast = item.system.blast;
  const point = given ? { ...given, distance: distanceBetween(centerOf(token), given) } : await pickPoint(token, blast);
  if ( !point ) return null;
  if ( !await spend(actor, ULTRA.rules.apCost.throw) ) return null;
  await item.update({ "system.quantity": item.system.quantity - 1 });

  const kind = item.system.kind;
  const victims = blastVictims(tokensAround(point, blast.radius).filter(v => v.token.actor.system.health && (v.token.actor.system.condition !== "dead")), { kind, ...blast });
  const content = await foundry.applications.handlebars.renderTemplate("systems/ultra/templates/chat/blast-card.hbs", {
    item: { name: item.name, img: item.img }, thrower: token.name, kind, frag: kind === "frag",
    distance: point.distance, victims, rounds: ULTRA.rules.fireRounds, ...blast
  });
  const Message = ChatMessage.implementation;
  const message = await Message.create({
    speaker: Message.getSpeaker({ token: token.object, actor }),
    content,
    flags: { ultra: { blast: {
      kind, scene: canvas.scene.id, shooter: token.uuid, point: { x: point.x, y: point.y }, radius: blast.radius, center: blast.center, ring: blast.ring,
      victims: victims.map(({ uuid, raw }) => ({ uuid, raw })), applied: null
    } } }
  });
  if ( apply || game.settings.get("ultra", "autoApply") ) {
    await shown(message);
    await runAsGM("applyBlast", { message: message.id });
  }
  return message;
}

/** Let the player choose a hex within the throwing range. Returns its centre or null. */
async function pickPoint(token, { radius, range }) {
  const grid = canvas.grid;
  const from = centerOf(token);
  const snap = p => (grid.isGridless ? { x: p.x, y: p.y } : grid.getCenterPoint({ x: p.x, y: p.y }));
  ui.notifications.info(t("Notify.pickHex", { n: range }));
  const region = await canvas.regions.placeRegion({
    name: t("Action.throw"),
    color: "#ca0147",
    shapes: [{ type: "circle", x: from.x, y: from.y, radius: grid.isGridless ? (radius + 0.5) * grid.size : radius * grid.size, gridBased: !grid.isGridless }],
    levels: canvas.level ? [canvas.level.id] : [],
    highlightMode: "coverage",
    visibility: CONST.REGION_VISIBILITY.ALWAYS
  }, {
    create: false,
    allowRotation: false,
    preConfirm: ({ document }) => {
      const s = document.shapes.at(-1);
      const distance = distanceBetween(from, snap(s), grid);
      if ( distance <= range ) return;
      warn("tooFar", { n: distance, max: range });
      return false;
    }
  });
  canvas.tokens.activate();
  const shape = region?.shapes?.at(-1);
  if ( !shape ) return null;
  const point = snap(shape);
  return { ...point, distance: distanceBetween(from, point, grid) };
}
