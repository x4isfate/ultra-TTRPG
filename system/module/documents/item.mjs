import { VitruviumItem } from "../../core/module/documents/documents.mjs";
import { ULTRA } from "../config.mjs";

export class UltraItem extends VitruviumItem {
  static ULTRA_ICONS = {
    weapon: "systems/ultra/assets/gear/weapon.svg",
    armor: "systems/ultra/assets/gear/armor.svg"
  };

  /** @override */
  async _preCreate(data, options, user) {
    const allowed = await super._preCreate(data, options, user);
    if ( allowed === false ) return false;
    if ( data.img && (data.img !== Item.DEFAULT_ICON) ) return;
    const img = this.type === "gear" ? ULTRA.gear[this.system.kind]?.img : UltraItem.ULTRA_ICONS[this.type];
    if ( img ) this.updateSource({ img });
  }

  /** Name of the weapon feature for lists. */
  get featureLabel() {
    const f = ULTRA.weaponFeatures[this.system.feature];
    return f ? game.i18n.localize(f.label) : "";
  }
}
