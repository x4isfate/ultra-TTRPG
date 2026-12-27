import { DomainModel } from "../../core/module/data/models.mjs";
import { ULTRA } from "../config.mjs";

const { fields } = foundry.data;
const int = (initial, options = {}) => new fields.NumberField({ required: true, nullable: false, integer: true, initial, ...options });
const optional = (options = {}) => new fields.NumberField({ required: true, nullable: true, integer: true, initial: null, ...options });
const description = () => new fields.HTMLField({ required: true, blank: true });

/**
 * Vitruvium domain. In Ultra an ability may also carry combat mechanics; all of them are optional,
 * an ability without them works by the GM's word, as in Vitruvium.
 */
export class UltraDomainModel extends DomainModel {
  static defineSchema() {
    return {
      ...super.defineSchema(),
      abilities: new fields.ArrayField(new fields.SchemaField({
        name: new fields.StringField({ required: true, blank: true, initial: "" }),
        description: new fields.StringField({ required: true, blank: true, initial: "" }),
        ap: optional({ min: 0 }),
        chance: optional(),
        advantage: new fields.BooleanField({ initial: false }),
        cooldown: optional({ min: 0 }),
        // Round from which the ability works again.
        ready: optional()
      }))
    };
  }
}

/** Weapon: damage, effective range in hexes, magazine, feature. The limit is twice the effective range. */
export class WeaponModel extends foundry.abstract.TypeDataModel {
  static defineSchema() {
    return {
      description: description(),
      damage: int(50, { min: 0 }),
      effective: int(10, { min: 1 }),
      ammo: new fields.SchemaField({ value: int(6, { min: 0 }), max: int(6, { min: 1 }) }),
      twoHanded: new fields.BooleanField({ initial: false }),
      feature: new fields.StringField({ required: true, blank: true, initial: "" }),
      equipped: new fields.BooleanField({ initial: true })
    };
  }

  /** @override */
  prepareDerivedData() {
    this.limit = this.effective * ULTRA.rules.maxRangeFactor;
    this.critDamage = this.damage * ULTRA.rules.critMultiplier;
    this.ammo.value = Math.min(this.ammo.value, this.ammo.max);
  }
}

/** Armor absorbs a part of every hit until its durability runs out. */
export class ArmorModel extends foundry.abstract.TypeDataModel {
  static defineSchema() {
    return {
      description: description(),
      absorb: int(10, { min: 0 }),
      durability: new fields.SchemaField({ value: int(30, { min: 0 }), max: int(30, { min: 1 }) }),
      equipped: new fields.BooleanField({ initial: true })
    };
  }
}

/** Consumable: grenades, a syringe, a bandage. Empty numbers mean the values from the rules. */
export class GearModel extends foundry.abstract.TypeDataModel {
  static defineSchema() {
    return {
      description: description(),
      kind: new fields.StringField({ required: true, blank: false, initial: "other" }),
      quantity: int(1, { min: 0 }),
      center: optional({ min: 0 }),
      ring: optional({ min: 0 }),
      range: optional({ min: 1 })
    };
  }

  get config() {
    return ULTRA.gear[this.kind] ?? ULTRA.gear.other;
  }

  /** Numbers of a grenade with the rule values filled in. */
  get blast() {
    const R = ULTRA.rules;
    return { center: this.center ?? R.fragCenter, ring: this.ring ?? R.fragRing, range: this.range ?? R.throwRange, radius: R.blastRadius };
  }
}
