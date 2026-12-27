import { quickShot } from "../combat/shot.mjs";
import { UltraCombat } from "../documents/combat.mjs";
import { flipSwitch, switchView } from "../ai/switch.mjs";
import { runCommand } from "./commands.mjs";
import { actionsView, apView, effectsView, gearView, healthView, weaponView } from "./view.mjs";

const { ApplicationV2, HandlebarsApplicationMixin } = foundry.applications.api;

/** Panel of the selected fighter: Health, action points, the weapon in hands and combat actions. */
export default class FighterPanel extends HandlebarsApplicationMixin(ApplicationV2) {
  static DEFAULT_OPTIONS = {
    id: "ultra-hud",
    classes: ["vitruvium", "ultra-hud"],
    tag: "aside",
    window: { frame: false, positioned: false },
    actions: {
      command: FighterPanel.#onCommand,
      swapWeapon: FighterPanel.#onSwapWeapon,
      openSheet: FighterPanel.#onOpenSheet,
      endTurn: FighterPanel.#onEndTurn,
      toggleAi: FighterPanel.#onToggleAi
    }
  };

  static PARTS = { body: { template: "systems/ultra/templates/apps/hud.hbs" } };

  /** The fighter on the panel: the only controlled token the user owns. */
  get token() {
    const controlled = canvas?.ready ? canvas.tokens.controlled : [];
    if ( controlled.length !== 1 ) return null;
    const token = controlled[0].document;
    return token.actor?.system.health && token.actor.isOwner ? token : null;
  }

  get actor() {
    return this.token?.actor ?? null;
  }

  /** @override */
  async _prepareContext(options) {
    const context = await super._prepareContext(options);
    const { token, actor } = this;
    if ( !actor ) return context;
    const weapon = actor.mainWeapon;
    const { aim, target } = this.#aimText();
    return Object.assign(context, {
      name: token.name, img: actor.img,
      health: healthView(actor), ap: apView(actor), effects: effectsView(actor),
      steps: actor.system.turn.steps || actor.system.combat.speed,
      weapon: weapon ? weaponView(weapon) : null,
      several: actor.weapons.filter(w => w.system.equipped).length > 1,
      gear: actor.items.filter(i => i.type === "gear").sort((a, b) => a.sort - b.sort).map(gearView).filter(g => g.usable),
      actions: actionsView(actor),
      myTurn: UltraCombat.isTurnOf(token),
      ai: switchView(actor),
      aim, target
    });
  }

  /** Chance against the hovered or targeted token. */
  #aimText() {
    const hovered = canvas.tokens.hover?.document;
    const target = hovered && (hovered !== this.token) ? hovered : game.user.targets.first()?.document;
    const quick = target ? quickShot(this.actor, target) : null;
    if ( !quick ) return { aim: "", target: "" };
    const { shot, damage } = quick;
    if ( !shot.possible ) return { aim: "—", target: game.i18n.format("ULTRA.Hud.tooFar", { name: target.name, n: shot.distance }) };
    return {
      aim: `${shot.chance}%`,
      target: game.i18n.format("ULTRA.Hud.target", { name: target.name, n: shot.distance, cover: game.i18n.localize(`ULTRA.Cover.${shot.cover}`), damage: damage.body })
    };
  }

  /** Show, refresh or hide the panel. Many hooks may ask for it at once, so calls are merged. */
  refresh = foundry.utils.debounce(() => {
    if ( this.actor && game.settings.get("ultra", "hud") ) this.render({ force: true });
    else if ( this.rendered ) this.close({ animate: false });
  }, 40);

  static #onCommand(event, target) {
    return runCommand(this.actor, target);
  }

  static #onSwapWeapon() {
    const { actor } = this;
    const armed = actor.weapons.filter(w => w.system.equipped);
    const next = armed[(armed.indexOf(actor.mainWeapon) + 1) % armed.length];
    return actor.update({ "system.lastWeapon": next.id });
  }

  static #onOpenSheet() {
    this.actor?.sheet.render({ force: true });
  }

  static #onToggleAi() {
    return flipSwitch(this.actor);
  }

  static #onEndTurn() {
    if ( UltraCombat.isTurnOf(this.token) ) return game.combat.nextTurn();
  }
}

export function registerPanelHooks(panel) {
  const refresh = () => panel.refresh();
  const mine = doc => {
    const actor = doc?.documentName === "Actor" ? doc : doc?.parent;
    // Someone else's change matters too when that fighter is the target.
    if ( panel.actor && ((actor === panel.actor) || game.user.targets.size || canvas.tokens.hover) ) panel.refresh();
  };
  for ( const hook of ["controlToken", "canvasReady", "targetToken", "hoverToken", "combatStart", "updateCombat", "deleteCombat"] ) Hooks.on(hook, refresh);
  Hooks.on("updateActor", mine);
  for ( const type of ["Item", "ActiveEffect"] ) for ( const op of ["create", "update", "delete"] ) Hooks.on(`${op}${type}`, mine);
  Hooks.on("updateToken", (token, changes) => { if ( ("x" in changes) || ("y" in changes) || ("elevation" in changes) ) refresh(); });
  Hooks.on("deleteToken", refresh);
}
