import { postCard } from "../chat.mjs";
import { UltraCombat } from "../documents/combat.mjs";
import { chargeMove } from "../rules/movement.mjs";
import { rangeBand } from "../rules/shot.mjs";
import { pointInFire } from "./fire.mjs";
import { areEnemies, centerOf, clearLine, distanceBetween } from "./scene.mjs";

/** Movements whose consequences are still being worked out, one after another. */
let pending = Promise.resolve();
export const reactionsDone = () => pending;

/** Someone who may take a reaction shot without asking: the AI. Returns true when it has dealt with it. */
let reactor = async () => false;
export const onReaction = fn => { reactor = fn; };

/**
 * What happens when a token walks: action points of the walker, fire on the ground,
 * shots of those who watch or suppress.
 */
export function registerMovementHooks() {
  Hooks.on("moveToken", (token, movement, operation, user) => {
    if ( !token.actor?.system.health ) return;
    const charged = user.isSelf ? chargeMovement(token, movement) : null;
    const path = game.user.isActiveGM && (movement.method !== "undo") ? walkedPoints(token, movement) : [];
    pending = Promise.all([pending, charged]).then(async () => {
      if ( !path.length ) return;
      await catchFire(token, path);
      await offerReactions(token, path);
    }).catch(error => console.error("Ultra | movement", error));
    return pending;
  });
}

/** Hexes walked in one movement. Teleports and movement the ruler does not record are free. */
export function hexesOf(token, movement) {
  if ( movement.recorded === false ) return 0;
  const { cost, spaces } = movement.passed;
  const unit = token.parent.grid.distance || 1;
  return Number.isFinite(cost) ? Math.round(cost / unit) : spaces;
}

async function chargeMovement(token, movement) {
  const actor = token.actor;
  if ( !game.settings.get("ultra", "trackMovement") || !UltraCombat.isTurnOf(token) || !actor.isOwner ) return;
  const { ap, turn, combat } = actor.system;

  // Ctrl+Z: give back what the last movement cost.
  if ( movement.method === "undo" ) {
    const last = actor.getFlag("ultra", "lastMove");
    if ( !last ) return;
    return actor.update({ "system.ap.value": last.ap, "system.turn.moved": last.moved, "system.turn.steps": last.steps, "flags.ultra.lastMove": null });
  }

  const hexes = hexesOf(token, movement);
  if ( hexes <= 0 ) return;
  const next = chargeMove({ ap: ap.value, steps: turn.steps, moved: turn.moved }, hexes, combat.speed);
  await actor.update({
    "system.ap.value": next.ap, "system.turn.moved": next.moved, "system.turn.steps": next.steps,
    "flags.ultra.lastMove": { ap: ap.value, moved: turn.moved, steps: turn.steps }
  });
  if ( next.lacking ) ui.notifications.warn(game.i18n.format("ULTRA.Notify.moveNoAp", { name: actor.name, n: next.cost, ap: ap.value }));
  else if ( (next.moved > combat.speed) && !combat.canDash ) ui.notifications.warn(game.i18n.format("ULTRA.Notify.noDash", { name: actor.name }));
}

/** Centres of every hex on the walked path, without the starting one. */
function walkedPoints(token, movement) {
  const grid = token.parent.grid;
  const centre = w => {
    const { x, y } = token.getCenterPoint({ x: w.x, y: w.y });
    return { x, y };
  };
  const points = [movement.origin, ...movement.passed.waypoints].map(centre);
  if ( points.length < 2 ) return [];
  if ( grid.isGridless ) return points.slice(1);
  return grid.getDirectPath(points).slice(1).map(o => grid.getCenterPoint(o));
}

/** Running through fire sets the runner on fire. */
async function catchFire(token, path) {
  const actor = token.actor;
  if ( actor.statuses.has("burning") || (actor.system.condition === "dead") ) return;
  if ( !path.some(p => pointInFire(token.parent, p)) ) return;
  await actor.addStatus("burning");
  await postCard("ULTRA.Card.ignite", { icon: "fa-solid fa-fire", lines: [{ name: token.name, img: token.texture?.src, text: game.i18n.localize("ULTRA.Card.igniteText") }] });
}

/** Shots already offered this turn, so that a move split in two does not ask twice. */
const offered = new Set();

async function offerReactions(token, path) {
  const combat = UltraCombat.fightOf(token);
  const runner = token.actor;
  if ( !combat || !path.length || token.hidden || !runner.canAct ) return;
  const turnKey = UltraCombat.turnKey(combat);
  for ( const key of offered ) if ( !key.startsWith(turnKey) ) offered.delete(key);

  const suppression = runner.getStatus("suppressed")?.flags.ultra;
  for ( const c of combat.combatants ) {
    const shooter = c.token;
    const actor = c.actor;
    if ( !shooter || (shooter === token) || !actor?.canAct || !runner.canAct || (shooter.parent !== token.parent) ) continue;
    const suppressing = suppression && (suppression.by === shooter.uuid) && !suppression.fired;
    const watching = actor.statuses.has("overwatch") && areEnemies(shooter, token);
    if ( !suppressing && !watching ) continue;

    const weapon = actor.items.get(suppressing ? suppression.weapon : actor.getStatus("overwatch")?.flags.ultra?.weapon) ?? actor.mainWeapon;
    if ( !weapon || (weapon.system.ammo.value < 1) ) continue;
    const from = centerOf(shooter);
    const seen = path.map(p => ({ p, d: distanceBetween(from, p, token.parent.grid) }))
      .filter(({ p, d }) => (rangeBand(d, weapon.system.effective) !== "out") && clearLine(from, p));
    if ( !seen.length ) continue;

    const key = `${turnKey}.${shooter.id}.${token.id}`;
    if ( offered.has(key) ) continue;
    offered.add(key);
    // The shot is taken at the closest visible hex of the path.
    const distance = Math.min(...seen.map(s => s.d));
    const offer = { shooter, actor, token, weapon, distance, reaction: suppressing ? "suppressed" : "overwatch" };
    if ( !await reactor(offer) ) await offerShot(offer, turnKey);
  }
}

async function offerShot({ shooter, actor, token, weapon, distance, reaction }, turn) {
  const content = await foundry.applications.handlebars.renderTemplate("systems/ultra/templates/chat/reaction-card.hbs", {
    title: game.i18n.localize(`ULTRA.Shot.${reaction}`),
    shooter: shooter.name, shooterImg: actor.img, runner: token.name, weapon: weapon.name, distance
  });
  const owners = game.users.filter(u => u.isGM || actor.testUserPermission(u, "OWNER")).map(u => u.id);
  return ChatMessage.implementation.create({
    speaker: ChatMessage.implementation.getSpeaker({ token: shooter.object, actor }),
    content, whisper: owners, sound: CONFIG.sounds.notification,
    flags: { ultra: { reaction: { shooter: shooter.uuid, target: token.uuid, weapon: weapon.id, distance, kind: reaction, turn, done: null } } }
  });
}

/** Points a planned path costs, for the ruler. */
export function apForPath(actor, hexes) {
  const { ap, turn, combat } = actor.system;
  return chargeMove({ ap: ap.value, steps: turn.steps, moved: turn.moved }, hexes, combat.speed);
}
