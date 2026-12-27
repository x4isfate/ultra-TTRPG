import { ULTRA } from "../config.mjs";
import { postCard } from "../chat.mjs";
import { UltraCombat } from "../documents/combat.mjs";
import { defineOperation, runAsGM } from "./relay.mjs";
import { adjacentTokens, tokenDistance, tokenOf } from "./scene.mjs";
import { rangeBand } from "../rules/shot.mjs";

const { DialogV2 } = foundry.applications.api;
const t = (key, data) => game.i18n.format(`ULTRA.${key}`, data ?? {});
const warn = (key, data) => { ui.notifications.warn(t(`Notify.${key}`, data)); return null; };

/* ---------------------------------------------------------------- */
/*  Action points                                                     */
/* ---------------------------------------------------------------- */

/**
 * Pay for an action. Outside a running fight everything is free. The system never forbids:
 * when it is someone else's turn or points are short, it asks once and lets the table decide.
 */
export async function spend(actor, cost, { free = false, endsTurn = false } = {}) {
  const token = tokenOf(actor);
  if ( free || !UltraCombat.fightOf(token) ) return true;
  const ap = actor.system.ap.value;
  const doubts = [];
  if ( !UltraCombat.isTurnOf(token) ) doubts.push(t("Confirm.notTurn", { name: actor.name }));
  if ( ap < cost ) doubts.push(t("Confirm.noAp", { cost, ap }));
  if ( doubts.length ) {
    const go = await DialogV2.confirm({
      window: { title: t("Confirm.title") },
      classes: ["vitruvium", "ultra-dialog"],
      content: `<p>${doubts.join("</p><p>")}</p>`,
      rejectClose: false
    });
    if ( !go ) return false;
  }
  await actor.update({ "system.ap.value": endsTurn ? 0 : Math.max(0, ap - cost), "system.turn.steps": 0 });
  return true;
}

function ready(actor) {
  if ( actor.canAct ) return true;
  warn(actor.system.condition === "dead" ? "dead" : "dying", { name: actor.name });
  return false;
}

/** The token the player targets. */
export function currentTarget({ quiet = false } = {}) {
  const target = game.user.targets.first()?.document ?? null;
  if ( !target && !quiet ) warn("noTarget");
  return target;
}

/** One of the neighbours that fits: the given one, the targeted one, the only one, or a choice. */
export async function pickNeighbour(actor, fits, { self = true, empty = null, target: given = null } = {}) {
  const token = tokenOf(actor);
  if ( !token ) return warn("noToken", { name: actor.name });
  const list = adjacentTokens(token, { self }).filter(x => x.actor?.system.health && fits(x.actor));
  if ( !list.length ) return empty ? warn(empty) : null;
  if ( given ) return list.includes(given) ? given : null;
  const target = game.user.targets.first()?.document;
  if ( list.includes(target) ) return target;
  if ( list.length === 1 ) return list[0];
  const picked = await DialogV2.wait({
    window: { title: t("Pick.title") },
    classes: ["vitruvium", "ultra-dialog"],
    content: `<p>${t("Pick.hint")}</p>`,
    rejectClose: false,
    buttons: list.map((x, i) => ({ action: `pick${i}`, label: x.name, default: i === 0 }))
  });
  return list[Number(/^pick(\d+)$/.exec(picked ?? "")?.[1] ?? -1)] ?? null;
}

const line = (token, text) => ({ name: token.name, img: token.texture?.src ?? token.actor?.img, text });

/* ---------------------------------------------------------------- */
/*  Weapon                                                            */
/* ---------------------------------------------------------------- */

export async function reload(actor, weaponId) {
  const weapon = actor.items.get(weaponId) ?? actor.mainWeapon;
  if ( !weapon || !ready(actor) ) return null;
  const { value, max } = weapon.system.ammo;
  if ( value >= max ) return warn("fullAmmo", { name: weapon.name });
  if ( !await spend(actor, actor.system.combat.reload) ) return null;
  await weapon.update({ "system.ammo.value": max });
  return postCard("ULTRA.Card.reload", { actor, icon: "fa-solid fa-rotate", lines: [{ name: weapon.name, img: weapon.img, text: `${value} → ${max}` }] });
}

/** Overwatch: one point, the turn is over, one shot with Hindrance at the first enemy who runs in range. */
export async function overwatch(actor, weaponId) {
  const weapon = actor.items.get(weaponId) ?? actor.mainWeapon;
  if ( !weapon ) return warn("noWeapon", { name: actor.name });
  if ( !ready(actor) ) return null;
  if ( weapon.system.ammo.value < 1 ) return warn("noAmmo", { name: weapon.name });
  if ( !await spend(actor, ULTRA.rules.apCost.overwatch, { endsTurn: true }) ) return null;
  await actor.addStatus("overwatch", { flags: { weapon: weapon.id } });
  await actor.update({ "system.lastWeapon": weapon.id });
  return postCard("ULTRA.Card.overwatch", { actor, icon: "fa-solid fa-eye", lines: [{ name: weapon.name, img: weapon.img, text: t("Card.overwatchText", { n: weapon.system.limit }) }] });
}

/** Suppression: one point and two rounds, the target shoots with Hindrance until the end of its next turn. */
export async function suppress(actor, weaponId, { target } = {}) {
  const weapon = actor.items.get(weaponId) ?? actor.mainWeapon;
  if ( !weapon ) return warn("noWeapon", { name: actor.name });
  target ??= currentTarget();
  const token = tokenOf(actor);
  if ( !target || !ready(actor) ) return null;
  if ( !token ) return warn("noToken", { name: actor.name });
  const ammo = weapon.system.ammo.value;
  if ( ammo < ULTRA.rules.suppressAmmo ) return warn("noAmmoSuppress", { name: weapon.name, n: ULTRA.rules.suppressAmmo });
  if ( rangeBand(tokenDistance(token, target), weapon.system.effective) === "out" ) return warn("outOfRange", { n: weapon.system.limit });
  if ( !await spend(actor, ULTRA.rules.apCost.suppress) ) return null;
  await weapon.update({ "system.ammo.value": ammo - ULTRA.rules.suppressAmmo });
  await runAsGM("suppress", { target: target.uuid, by: token.uuid, weapon: weapon.id });
  return postCard("ULTRA.Card.suppress", { actor, icon: "fa-solid fa-angles-down", lines: [line(target, t("Card.suppressText"))] });
}

defineOperation("suppress", async ({ target, by, weapon }) => {
  const token = await fromUuid(target);
  await token?.actor?.addStatus("suppressed", { flags: { by, weapon, fired: false } });
});

defineOperation("suppressFired", async ({ target, missed }) => {
  const actor = (await fromUuid(target))?.actor;
  const effect = actor?.getStatus("suppressed");
  if ( !effect ) return;
  // A miss of the reaction shot frees the target.
  if ( missed ) await actor.removeStatus("suppressed");
  else await effect.update({ "flags.ultra.fired": true });
});

/* ---------------------------------------------------------------- */
/*  Help                                                              */
/* ---------------------------------------------------------------- */

/** Bring a fallen ally round: one full cell and an injury. */
export async function stabilize(actor, { target: given } = {}) {
  if ( !ready(actor) ) return null;
  const target = await pickNeighbour(actor, a => a.system.condition === "dying", { self: false, empty: "nobodyDying", target: given });
  if ( target && !target.actor.canStandUp ) return warn("allBurnt", { name: target.name });
  if ( !target || !await spend(actor, ULTRA.rules.apCost.stabilize) ) return null;
  return runAsGM("stabilize", { target: target.uuid, by: actor.uuid });
}

defineOperation("stabilize", async ({ target, by }) => {
  const token = await fromUuid(target);
  if ( !token?.actor?.canStandUp ) return;
  const roll = await new Roll("1d6 * 10 + 1d6").evaluate();
  const injury = await token.actor.stabilize(roll.total);
  const lines = [line(token, injury.dead ? t("Card.heartText") : t("Card.stabilizeText", { hp: token.actor.system.health.value }))];
  lines.push({ name: `${roll.total} · ${injury.name}`, text: injury.fight });
  if ( injury.lethal ) lines.push({ name: t("Injury.lethal"), text: injury.lethal });
  if ( !injury.dead ) lines.push({ name: t("Injury.heal"), text: injury.heal });
  await postCard("ULTRA.Card.stabilize", { actor: await fromUuid(by), icon: "fa-solid fa-hand-holding-medical", rolls: [roll], lines });
});

export async function extinguish(actor, { target: given } = {}) {
  if ( !ready(actor) ) return null;
  const target = await pickNeighbour(actor, a => a.statuses.has("burning"), { empty: "nobodyBurning", target: given });
  if ( !target || !await spend(actor, ULTRA.rules.apCost.extinguish) ) return null;
  await runAsGM("removeStatus", { target: target.uuid, status: "burning" });
  return postCard("ULTRA.Card.extinguish", { actor, icon: "fa-solid fa-fire-extinguisher", lines: [line(target, t("Card.extinguishText"))] });
}

defineOperation("removeStatus", async ({ target, status }) => (await fromUuid(target))?.actor?.removeStatus(status));

/** Who can use a syringe or a bandage. */
export const TREATABLE = {
  syringe: a => a.system.health.cells.some(c => c.burnt) && (a.canAct || ((a.system.condition === "dying") && !a.canStandUp)),
  bandage: a => a.canAct && ((a.system.health.value < a.system.health.max) || a.statuses.has("bleeding"))
};

/**
 * Syringe and bandage: on yourself or a neighbour on their feet. A syringe also works on a fallen
 * fighter whose cells are all burnt, otherwise nobody could bring them round.
 */
export async function treat(actor, itemId, { target: given } = {}) {
  const item = actor.items.get(itemId);
  const kind = item?.system.kind;
  if ( !item || (item.system.config.action !== "treat") || !ready(actor) ) return null;
  if ( item.system.quantity < 1 ) return warn("noItem", { name: item.name });
  const target = await pickNeighbour(actor, TREATABLE[kind], { empty: kind === "syringe" ? "nothingBurnt" : "nothingToBandage", target: given });
  if ( !target || !await spend(actor, ULTRA.rules.apCost[kind]) ) return null;
  await item.update({ "system.quantity": item.system.quantity - 1 });
  const result = await runAsGM("treat", { target: target.uuid, kind });
  if ( !result ) return null;
  return postCard(`ULTRA.Card.${kind}`, { actor, icon: "fa-solid fa-kit-medical", lines: [line(target, t(`Card.${kind}Text`, result))] });
}

defineOperation("treat", async ({ target, kind }) => {
  const actor = (await fromUuid(target))?.actor;
  if ( !actor ) return null;
  await (kind === "syringe" ? actor.restoreCell() : actor.bandage());
  return { hp: actor.system.health.value, max: actor.system.health.max };
});

/* ---------------------------------------------------------------- */
/*  Posture, Inspiration, other                                       */
/* ---------------------------------------------------------------- */

/** Lying down is free, standing up costs a point. */
export async function toggleProne(actor) {
  if ( !ready(actor) ) return null;
  if ( actor.statuses.has("prone") ) {
    if ( await spend(actor, ULTRA.rules.apCost.stand) ) await actor.removeStatus("prone");
    return null;
  }
  await actor.removeStatus("cover");
  return actor.addStatus("prone");
}

export async function toggleCover(actor) {
  if ( !ready(actor) ) return null;
  if ( actor.statuses.has("cover") ) return actor.removeStatus("cover");
  return actor.addStatus("cover");
}

/** Inspiration in combat: one more action point, once per round. */
export async function inspire(actor) {
  if ( !ready(actor) ) return null;
  const combat = UltraCombat.fightOf(tokenOf(actor));
  if ( !combat ) return warn("onlyInCombat");
  const { value } = actor.system.inspiration;
  if ( value < 1 ) return warn("noInspiration", { name: actor.name });
  if ( actor.system.turn.inspired === combat.round ) return warn("inspiredThisRound");
  await actor.update({ "system.inspiration.value": value - 1, "system.ap.value": actor.system.ap.value + 1, "system.turn.inspired": combat.round });
  return postCard("ULTRA.Card.inspire", { actor, icon: "fa-solid fa-star", lines: [{ text: t("Card.inspireText", { ap: actor.system.ap.value, n: value - 1 }) }] });
}

/** Any other action for one point: open a door, untie a rope. The GM decides what it does. */
export async function interact(actor) {
  if ( !ready(actor) || !await spend(actor, ULTRA.rules.apCost.interact) ) return null;
  return postCard("ULTRA.Card.interact", { actor, icon: "fa-solid fa-hand", lines: [{ name: actor.name, img: actor.img, text: t("Card.interactText") }] });
}

/**
 * Buttons of the fighter panel. Modules add their own entries in the "init" hook:
 * CONFIG.ULTRA.actions.free = { label, icon, cost, show: actor => boolean, run: actor => Promise }.
 */
export const ACTIONS = {
  stabilize:  { label: "ULTRA.Action.stabilize",  icon: "fa-solid fa-hand-holding-medical", cost: a => ULTRA.rules.apCost.stabilize, show: a => nearby(a, x => x.system.condition === "dying", false), run: stabilize },
  extinguish: { label: "ULTRA.Action.extinguish", icon: "fa-solid fa-fire-extinguisher", cost: () => ULTRA.rules.apCost.extinguish, show: a => nearby(a, x => x.statuses.has("burning")), run: extinguish },
  cover:      { label: "ULTRA.Action.cover", active: a => a.statuses.has("cover"), icon: "fa-solid fa-shield-halved", cost: () => 0, run: toggleCover },
  prone:      { label: "ULTRA.Action.prone", active: a => a.statuses.has("prone"), icon: "fa-solid fa-person-falling", cost: a => (a.statuses.has("prone") ? ULTRA.rules.apCost.stand : 0), run: toggleProne },
  inspire:    { label: "ULTRA.Action.inspire", icon: "fa-solid fa-star", cost: () => null, show: a => a.system.inspiration.value > 0, run: inspire },
  interact:   { label: "ULTRA.Action.interact", icon: "fa-solid fa-hand", cost: () => ULTRA.rules.apCost.interact, run: interact }
};

/** Is there a suitable fighter next to this one? */
export function nearby(actor, fits, self = true) {
  if ( !canvas?.ready ) return false;
  const token = tokenOf(actor);
  return !!token && adjacentTokens(token, { self }).some(x => x.actor?.system.health && fits(x.actor));
}
