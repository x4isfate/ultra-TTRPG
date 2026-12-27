import VitruviumActorSheet from "../../core/module/sheets/actor-sheet.mjs";
import { cellsTotal, parseLayout } from "../rules/health.mjs";
import { flipSwitch, switchView } from "../ai/switch.mjs";
import { runCommand } from "../apps/commands.mjs";
import { actionsView, apView, effectsView, gearView, healthView, statsView, weaponView } from "../apps/view.mjs";

const { DialogV2 } = foundry.applications.api;
const t = (key, data) => game.i18n.format(`ULTRA.${key}`, data ?? {});

/** The Vitruvium sheet with Health, action points and a combat tab. */
export default class UltraActorSheet extends VitruviumActorSheet {
  static DEFAULT_OPTIONS = {
    classes: ["ultra"],
    position: { width: 860, height: 900 },
    actions: {
      command: UltraActorSheet.#onCommand,
      setAp: UltraActorSheet.#onSetAp,
      changeHealth: UltraActorSheet.#onChangeHealth,
      editCells: UltraActorSheet.#onEditCells,
      toggleEquipped: UltraActorSheet.#onToggleEquipped,
      setAmmo: UltraActorSheet.#onSetAmmo,
      stepQuantity: UltraActorSheet.#onStepQuantity,
      deleteEffect: UltraActorSheet.#onDeleteEffect,
      toggleAi: UltraActorSheet.#onToggleAi
    }
  };

  static PARTS = Object.fromEntries(Object.entries(VitruviumActorSheet.PARTS).flatMap(([id, part]) => {
    // Health and action points stay above both modes of the sheet, the combat tab opens the list of tabs.
    if ( id === "strip" ) return [["vitals", { template: "systems/ultra/templates/actor/vitals.hbs" }], [id, part]];
    if ( id === "description" ) return [["combat", { template: "systems/ultra/templates/actor/tab-combat.hbs", scrollable: [""] }], [id, part]];
    return [[id, part]];
  }));

  static TABS = {
    primary: {
      ...VitruviumActorSheet.TABS.primary,
      tabs: [{ id: "combat", label: "ULTRA.Tab.combat" }, ...VitruviumActorSheet.TABS.primary.tabs],
      initial: "combat"
    }
  };

  /** @override */
  async _prepareContext(options) {
    const context = await super._prepareContext(options);
    const actor = this.actor;
    const enrich = html => foundry.applications.ux.TextEditor.implementation.enrichHTML(html ?? "", { secrets: actor.isOwner, relativeTo: actor });
    const items = type => actor.items.filter(i => i.type === type).sort((a, b) => (a.sort || 0) - (b.sort || 0));
    const rows = async (type, view) => Promise.all(items(type).map(async i => ({
      ...view(i), expanded: this._expanded.has(i.id), description: await enrich(i.system.description)
    })));
    return Object.assign(context, {
      health: healthView(actor),
      ap: apView(actor),
      ai: switchView(actor),
      stats: statsView(actor),
      weapons: await rows("weapon", weaponView),
      armors: await rows("armor", i => ({ id: i.id, name: i.name, img: i.img, absorb: i.system.absorb, durability: i.system.durability, equipped: i.system.equipped })),
      gear: await rows("gear", gearView),
      effects: effectsView(actor),
      actions: actionsView(actor)
    });
  }

  static #onCommand(event, target) {
    return runCommand(this.actor, target);
  }

  static #onToggleAi() {
    return flipSwitch(this.actor);
  }

  static #onSetAp(event, target) {
    if ( !this.isEditable ) return;
    const n = Number(target.dataset.value);
    const current = this.actor.system.ap.value;
    return this.actor.update({ "system.ap.value": current === n ? n - 1 : n });
  }

  /** Damage and healing by hand: past cover and armor. */
  static async #onChangeHealth(event, target) {
    if ( !this.isEditable ) return;
    const input = this.element.querySelector("[data-health-amount]");
    const amount = Math.abs(Math.round(Number(input?.value) || 0));
    if ( !amount ) return input?.focus();
    input.value = "";
    if ( target.dataset.sign === "-" ) return this.actor.takeDamage(amount);
    return this.actor.setHealth(this.actor.system.health.value + amount);
  }

  /** Cells: the player divides Health into 50 and 25 when the fighter is created. */
  static async #onEditCells() {
    if ( !this.isEditable ) return;
    const { health } = this.actor.system;
    const text = await DialogV2.wait({
      window: { title: t("Cells.title"), icon: "fa-solid fa-heart-pulse" },
      classes: ["vitruvium", "ultra-dialog"],
      position: { width: 420 },
      content: `<div class="v-dialog"><p>${t("Cells.hint", { total: health.total })}</p>
        <input type="text" name="layout" value="${health.cells.map(c => c.size).join(" ")}" autofocus></div>`,
      rejectClose: false,
      buttons: [
        { action: "save", label: t("Cells.save"), icon: "fa-solid fa-check", default: true, callback: (event, button) => button.form.elements.layout.value },
        { action: "reset", label: t("Cells.reset"), icon: "fa-solid fa-rotate-left" }
      ]
    });
    if ( !text ) return;
    if ( text === "reset" ) return this.actor.update({ "system.health.cells": [], "system.health.value": null });
    const cells = parseLayout(text);
    if ( !cells ) return ui.notifications.warn(t("Cells.wrong"));
    const total = cellsTotal(cells);
    if ( total !== health.total ) ui.notifications.warn(t("Cells.mismatch", { sum: total, total: health.total }));
    return this.actor.update({ "system.health.cells": cells, "system.health.value": total });
  }

  static #item(sheet, target) {
    return sheet.actor.items.get(target.closest("[data-item-id]")?.dataset.itemId);
  }

  static #onToggleEquipped(event, target) {
    if ( !this.isEditable ) return;
    const item = UltraActorSheet.#item(this, target);
    return item?.update({ "system.equipped": !item.system.equipped });
  }

  static #onSetAmmo(event, target) {
    if ( !this.isEditable ) return;
    const item = UltraActorSheet.#item(this, target);
    const n = Number(target.dataset.value);
    return item?.update({ "system.ammo.value": item.system.ammo.value === n ? n - 1 : n });
  }

  static #onStepQuantity(event, target) {
    if ( !this.isEditable ) return;
    const item = UltraActorSheet.#item(this, target);
    return item?.update({ "system.quantity": Math.max(0, item.system.quantity + Number(target.dataset.delta)) });
  }

  static #onDeleteEffect(event, target) {
    if ( !this.isEditable ) return;
    return this.actor.effects.get(target.closest("[data-effect-id]")?.dataset.effectId)?.delete();
  }
}
