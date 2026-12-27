import { isComputer, setComputer, sideOf } from "./runner.mjs";

/** The switch "the computer plays this fighter": in the combat tracker, on the sheet and on the fighter panel. */

/** A robot next to every fighter of the tracker. With Shift it switches the whole side. */
export function registerAiSwitch() {
  Hooks.on("renderCombatTracker", (tracker, element) => {
    const html = element instanceof HTMLElement ? element : element?.[0];
    const combat = tracker.viewed ?? game.combat;
    if ( !html || !combat || !game.user.isGM ) return;
    for ( const row of html.querySelectorAll("[data-combatant-id]") ) {
      const combatant = combat.combatants.get(row.dataset.combatantId);
      const controls = row.querySelector(".combatant-controls") ?? row.querySelector(".token-name");
      if ( !combatant?.actor?.system.ai || !controls || controls.querySelector(".ultra-ai") ) continue;
      const on = isComputer(combatant.actor);
      const button = document.createElement("button");
      button.type = "button";
      button.className = `inline-control combatant-control icon fa-solid fa-robot ultra-ai${on ? " active" : ""}`;
      button.dataset.tooltip = game.i18n.localize(on ? "ULTRA.Ai.trackerOff" : "ULTRA.Ai.trackerOn");
      button.setAttribute("aria-pressed", String(on));
      button.setAttribute("aria-label", game.i18n.localize("ULTRA.Ai.switch"));
      button.addEventListener("click", event => {
        event.preventDefault();
        event.stopPropagation();
        setComputer(event.shiftKey ? sideOf(combat, combatant) : [combatant.actor], !on);
      });
      controls.prepend(button);
    }
  });
  // The tracker draws itself again only when the fight changes, not the actor.
  Hooks.on("updateActor", (actor, changes) => { if ( changes.system?.ai && actor.inCombat ) ui.combat?.render(); });
}

/** For templates: is the switch shown and is it on. */
export const switchView = actor => ({ shown: game.user.isGM, on: isComputer(actor) });
export const flipSwitch = actor => (game.user.isGM ? setComputer([actor], !isComputer(actor)) : null);
