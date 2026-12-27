import { ULTRA } from "../config.mjs";
import { extinguish, inspire, overwatch, reload, stabilize, suppress, toggleProne, treat } from "../combat/actions.mjs";
import { throwGrenade } from "../combat/grenade.mjs";
import { onReaction, reactionsDone } from "../combat/reactions.mjs";
import { centerOf, distanceBetween } from "../combat/scene.mjs";
import { sceneForm, shoot, shotInput } from "../combat/shot.mjs";
import { UltraCombat } from "../documents/combat.mjs";
import { allShown } from "../fx/index.mjs";
import { chargeMove } from "../rules/movement.mjs";
import { computeShot } from "../rules/shot.mjs";
import { Board, shootingDomain } from "./board.mjs";
import { decide, wantsInspiration, wantsToLie } from "./brain.mjs";

/**
 * Plays the turns of fighters with the AI switch on. Works on the active GM's client and uses the same
 * commands as the buttons, so points, ammo, chat cards and undo stay as they are for people.
 */
const t = (key, data) => game.i18n.format(`ULTRA.${key}`, data ?? {});
const sleep = ms => new Promise(resolve => { setTimeout(resolve, ms); });
const pace = () => Number(game.settings.get("ultra", "aiPace")) || 0;

/** Steps one fighter may take in a turn: a guard against going round in circles. */
const MAX_STEPS = 12;
/** How long to wait for people to press the buttons on their cards. */
const PATIENCE = 25000;

export const isComputer = actor => !!actor?.system.ai?.enabled;

/** The turn that is being played now. */
let current = null;

export function registerAi() {
  Hooks.on("ultra.startTurn", combat => { play(combat); });
  // The switch was turned on in the middle of the fighter's turn.
  Hooks.on("updateActor", (actor, changes) => { if ( changes.system?.ai?.enabled ) play(game.combat); });
  // The GM reloaded the page or came back to the scene.
  Hooks.on("canvasReady", () => play(game.combat));
  Hooks.on("createChatMessage", message => { if ( message.flags?.ultra?.shot || message.flags?.ultra?.blast ) lastShot = { combat: game.combat?.id, round: game.combat?.round }; });
  onReaction(react);
}

/* ---------------------------------------------------------------- */
/*  The turn                                                          */
/* ---------------------------------------------------------------- */

/** Resolves when no computer fighter is acting: the turn has come to a person or the fight is over. */
export async function idle() {
  while ( current ) await current.done;
}
export const acting = () => current?.token ?? null;

/** Play the current turn if it belongs to a computer fighter. */
export function play(combat) {
  if ( !game.user.isActiveGM || !combat?.started || (combat !== game.combat) ) return;
  const { combatant, round, turn } = combat;
  if ( !isComputer(combatant?.actor) || !combatant.token ) { idleTurns = 0; return; }
  const key = `${combat.id}.${round}.${turn}.${combatant.id}`;
  if ( current?.key === key ) return current.done;
  const mine = () => combat.started && (game.combat === combat) && (combat.round === round) && (combat.combatant?.id === combatant.id) && isComputer(combatant.actor);
  const state = { key, token: combatant.token, acted: false };
  state.done = takeTurn(combat, state, mine)
    .then(finished => { if ( finished && mine() && !stalled(combat, state) ) return combat.nextTurn(); })
    .catch(error => {
      console.error("Ultra | AI", error);
      ui.notifications.error(t("Ai.failed", { name: combatant.name }));
    })
    .finally(() => { if ( current === state ) current = null; });
  current = state;
  return state.done;
}

/** Returns true when the turn is over and the next fighter should act. */
async function takeTurn(combat, state, mine) {
  const { token } = state;
  const { actor } = token;
  if ( token.parent.grid.isGridless ) { ui.notifications.warn(t("Ai.gridless")); return false; }
  await sleep(pace());
  let stuck = 0;
  for ( let step = 0; step < MAX_STEPS; step++ ) {
    if ( !await ready(token, mine) ) return false;
    await settled(mine);
    if ( !mine() ) return false;
    if ( !actor.canAct || actor.statuses.has("overwatch") ) return true;

    const board = new Board(token, { quiet: quietRounds(combat) });
    if ( board.me.captive ) return true;
    if ( isOver(board, combat) ) return false;

    let plan = decide(board);
    if ( (plan.type === "end") || (actor.system.ap.value + actor.system.turn.steps <= 0) ) {
      if ( (actor.system.ap.value > 0) || (actor.system.turn.inspired === combat.round) || !wantsInspiration(board) ) break;
      plan = { type: "inspire" };
    }
    if ( CONFIG.debug.ultraAi ) report(board, plan);

    const before = fingerprint(token);
    await perform(actor, token, plan);
    // An action that changed nothing (a wall the board did not know about) must not be repeated forever.
    if ( fingerprint(token) !== before ) { stuck = 0; state.acted = true; }
    else if ( ++stuck > 1 ) break;
    await sleep(pace());
  }
  if ( !await ready(token, mine) ) return false;
  await settled(mine);
  if ( !mine() ) return false;
  if ( actor.canAct && !actor.statuses.has("overwatch") && wantsToLie(new Board(token)) ) await toggleProne(actor);
  return true;
}

/** A whole round in which nobody did anything: everyone is down or tied up. Do not turn the rounds in vain. */
let idleTurns = 0;
function stalled(combat, { acted }) {
  idleTurns = acted ? 0 : idleTurns + 1;
  if ( idleTurns <= combat.turns.length ) return false;
  idleTurns = 0;
  ui.notifications.info(t("Ai.stalled"));
  return true;
}

/** Everything an action of a fighter may change. */
function fingerprint(token) {
  const { ap, turn, inspiration } = token.actor.system;
  return JSON.stringify([token.x, token.y, ap.value, turn.steps, turn.moved, inspiration.value, [...token.actor.statuses]]);
}

/** Goals of a scene the GM already knows about. */
const announced = new Set();

/**
 * Is it time to stop and leave the word to the GM? Yes when there is nobody to fight and nobody to save,
 * otherwise the turns would go round for ever, and once when a goal of the scene is reached.
 */
function isOver({ me, units, enemies, allies, over }, combat) {
  if ( !enemies.length ) {
    if ( [me, ...allies].some(u => (u.state === "dying") || (u.burning && (u.state === "up"))) ) return false;
    ui.notifications.info(t(units.some(u => u.enemy) ? "Ai.won" : "Ai.noEnemies", { name: me.name }));
    return true;
  }
  const key = `${combat.id}|${over}`;
  if ( !over || announced.has(key) ) return false;
  announced.add(key);
  ui.notifications.info(over);
  return true;
}

/** The pause key stops computer fighters as well. False: the turn is no longer ours. */
async function ready(token, mine) {
  while ( mine() && (game.paused || (canvas.scene !== token.parent)) ) await sleep(400);
  return mine();
}

/* ---------------------------------------------------------------- */
/*  Actions                                                           */
/* ---------------------------------------------------------------- */

async function perform(actor, token, plan) {
  switch ( plan.type ) {
    case "move": return run(token, plan);
    case "stand": return toggleProne(actor);
    case "inspire": return inspire(actor);
    case "shoot": return shoot(actor, {
      weapon: plan.weapon.id, target: plan.target.token, apply: true,
      form: { domain: shootingDomain(actor), mode: plan.mode ?? undefined, ability: plan.ability?.id, inspiration: plan.inspiration }
    });
    case "throw": return throwGrenade(actor, plan.item.id, { point: { x: plan.cell.x, y: plan.cell.y }, apply: true });
    case "suppress": return suppress(actor, plan.weapon.id, { target: plan.target.token });
    case "overwatch": return overwatch(actor, plan.weapon.id);
    case "reload": return reload(actor, plan.weapon.id);
    case "task": {
      const target = plan.target.token;
      if ( plan.run ) return plan.run(actor, target);
      if ( plan.id === "stabilize" ) return stabilize(actor, { target });
      if ( plan.id === "extinguish" ) return extinguish(actor, { target });
      return treat(actor, plan.item.id, { target });
    }
  }
}

/** Run along the hexes of the plan and wait until the token gets there. */
async function run(token, { path }) {
  const { actor } = token;
  const start = centerOf(token);
  const before = { ap: actor.system.ap.value, steps: actor.system.turn.steps, moved: actor.system.turn.moved };
  const waypoints = path.map(c => ({ x: Math.round(token.x + c.x - start.x), y: Math.round(token.y + c.y - start.y) }));
  const arrived = await token.move(waypoints);
  await token.object?.movementAnimationPromise;
  const hexes = arrived ? path.length : distanceBetween(start, centerOf(token), token.parent.grid);
  if ( !hexes ) return;
  // The movement hook charges the points. When the GM has switched it off, the AI still plays by the rules.
  const charged = () => actor.system.turn.moved !== before.moved;
  for ( let i = 0; (i < 20) && !charged() && game.settings.get("ultra", "trackMovement"); i++ ) await sleep(50);
  if ( charged() ) return;
  const next = chargeMove(before, hexes, actor.system.combat.speed);
  await actor.update({ "system.ap.value": next.ap, "system.turn.moved": next.moved, "system.turn.steps": next.steps });
}

/* ---------------------------------------------------------------- */
/*  Waiting for people                                                */
/* ---------------------------------------------------------------- */

/** Cards nobody answered in time: do not wait for them again. */
const ignored = new Set();

/** Reactions are over, the show has ended, people have pressed their buttons. */
async function settled(mine) {
  await reactionsDone();
  await allShown();
  let told = false;
  for ( let waited = 0; waited < PATIENCE; waited += 250 ) {
    const open = openCards();
    if ( !open.length || !mine() ) return;
    if ( !told ) { told = true; ui.notifications.info(t("Ai.waiting")); }
    await sleep(250);
  }
  for ( const card of openCards() ) ignored.add(card.id);
}

/** Reaction shots not decided yet and damage not applied yet, from the last turns of this fight. */
function openCards() {
  const uuids = new Set(game.combat.combatants.map(c => c.token?.uuid));
  return [...game.messages].slice(-12).filter(m => {
    const { shot, blast, reaction } = m.flags?.ultra ?? {};
    if ( ignored.has(m.id) ) return false;
    if ( reaction ) return !reaction.done && uuids.has(reaction.target) && (reaction.turn === turnKey());
    if ( shot ) return !shot.applied && uuids.has(shot.target) && shot.shots.some(s => s.raw);
    return !!blast && !blast.applied && (blast.scene === canvas.scene?.id);
  });
}

const turnKey = () => UltraCombat.turnKey(game.combat);

/* ---------------------------------------------------------------- */
/*  Reactions                                                         */
/* ---------------------------------------------------------------- */

/** A computer fighter on overwatch shoots by itself. Returns false to leave the card to people. */
async function react({ shooter, actor, token, weapon, distance, reaction }) {
  if ( !isComputer(actor) ) return false;
  await token.object?.movementAnimationPromise;
  const form = { ...sceneForm(actor, shooter, token, { reaction, distance }), reaction: true, moving: true, domain: shootingDomain(actor) };
  const shot = computeShot(shotInput(actor, weapon, token.actor, form));
  if ( !shot.possible || (shot.chance < ULTRA.ai.minChance) ) return true;
  await shoot(actor, { weapon: weapon.id, target: token, reaction, distance, form, apply: true });
  return true;
}

/* ---------------------------------------------------------------- */
/*  Memory and debugging                                              */
/* ---------------------------------------------------------------- */

let lastShot = null;

/** Full rounds without a shot. After a reload of the page the count starts again. */
function quietRounds(combat) {
  if ( lastShot?.combat !== combat.id ) lastShot = { combat: combat.id, round: combat.round };
  return Math.max(0, combat.round - lastShot.round - 1);
}

/** CONFIG.debug.ultraAi = true: the best options of every step in the console. */
function report({ me }, { options = [] }) {
  const line = o => `${Math.round(o.value)} ${o.type}${o.target ? ` ${o.target.name}` : ""}${o.shot ? ` ${o.shot.chance}%` : ""}${o.cell ? ` ${o.cell.j},${o.cell.i}` : ""}`;
  console.log(`Ultra | AI ${me.name}, ${me.ap} AP: ${options.slice(0, 6).map(line).join(" | ")}`);
}

/** Turn computer control on or off for fighters. */
export async function setComputer(actors, enabled) {
  for ( const actor of new Set(actors) ) if ( actor?.system.ai && (actor.system.ai.enabled !== enabled) ) await actor.update({ "system.ai.enabled": enabled });
  ui.combat?.render();
  if ( enabled ) play(game.combat);
}

/** The combatants of the same side, for the switch with Shift. */
export const sideOf = (combat, combatant) => combat.combatants.filter(c => c.token && (c.token.disposition === combatant.token?.disposition)).map(c => c.actor);
