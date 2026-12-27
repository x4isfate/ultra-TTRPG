import VitruviumItemSheet from "../../core/module/sheets/item-sheet.mjs";
import { ULTRA } from "../config.mjs";

/** The Vitruvium item sheet for domains with an extra block: combat mechanics of abilities. */
export class UltraDomainSheet extends VitruviumItemSheet {
  static DEFAULT_OPTIONS = { classes: ["ultra"], position: { width: 600, height: 720 } };

  static PARTS = {
    ...VitruviumItemSheet.PARTS,
    mechanics: { template: "systems/ultra/templates/item/abilities.hbs", scrollable: [""] }
  };
}

/** Weapon, armor and consumables. */
export class UltraGearSheet extends VitruviumItemSheet {
  static DEFAULT_OPTIONS = { classes: ["ultra"], position: { width: 560, height: 560 } };

  static PARTS = {
    sheet: { template: "systems/ultra/templates/item/gear-sheet.hbs", scrollable: [".v-item-body"] }
  };

  /** @override */
  async _prepareContext(options) {
    const context = await super._prepareContext(options);
    const { type, system } = this.item;
    const option = (value, label, selected) => ({ value, label: game.i18n.localize(label), selected });
    const R = ULTRA.rules;
    return Object.assign(context, {
      isWeapon: type === "weapon",
      isArmor: type === "armor",
      isGear: type === "gear",
      isGrenade: (type === "gear") && (system.config.action === "throw"),
      isFrag: system.kind === "frag",
      features: type === "weapon" ? [option("", "ULTRA.Feature.none", !system.feature), ...Object.entries(ULTRA.weaponFeatures).map(([id, f]) => option(id, f.label, id === system.feature))] : null,
      featureHint: ULTRA.weaponFeatures[system.feature] ? game.i18n.localize(ULTRA.weaponFeatures[system.feature].hint) : "",
      kinds: type === "gear" ? Object.entries(ULTRA.gear).map(([id, g]) => option(id, g.label, id === system.kind)) : null,
      kindHint: type === "gear" ? game.i18n.localize(system.config.hint) : "",
      defaults: { center: R.fragCenter, ring: R.fragRing, range: R.throwRange }
    });
  }

  /** The icon follows the kind of a consumable until someone picks their own. */
  _processFormData(event, form, formData) {
    const data = super._processFormData(event, form, formData);
    const kind = data.system?.kind;
    const icons = Object.values(ULTRA.gear).map(g => g.img);
    if ( kind && (kind !== this.item.system.kind) && icons.includes(this.item.img) ) data.img = ULTRA.gear[kind]?.img ?? this.item.img;
    return data;
  }
}
