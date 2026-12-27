import { CharacterModel, NpcModel } from "../../core/module/data/models.mjs";
import { ULTRA, EFFECT_KEYS } from "../config.mjs";
import { cellsTotal, fillCells, healthTotal, layoutCells, liveMax } from "../rules/health.mjs";
import { deriveCombat } from "../rules/shot.mjs";

const { fields } = foundry.data;
const int = (initial, options = {}) => new fields.NumberField({ required: true, nullable: false, integer: true, initial, ...options });

/** What Ultra stores on top of a Vitruvium character. */
function combatSchema() {
  return {
    health: new fields.SchemaField({
      // null: not touched yet, the fighter is at full Health.
      value: new fields.NumberField({ required: true, nullable: true, integer: true, min: 0, initial: null }),
      // Empty list: the default layout for the current Physique.
      cells: new fields.ArrayField(new fields.SchemaField({
        size: int(50, { min: 1 }),
        burnt: new fields.BooleanField({ initial: false })
      })),
      dying: int(0, { min: 0 })
    }),
    ap: new fields.SchemaField({ value: int(2, { min: 0 }) }),
    turn: new fields.SchemaField({
      moved: int(0, { min: 0 }),
      steps: int(0, { min: 0 }),
      // Round in which Inspiration was already spent on an extra action point.
      inspired: new fields.NumberField({ required: true, nullable: true, integer: true, initial: null })
    }),
    // Flat modifiers. Active effects may change them: system.mods.aim, system.mods.speed and so on.
    mods: new fields.SchemaField({ aim: int(0), defense: int(0), speed: int(0), initiative: int(0), ap: int(0) }),
    // The domain and the weapon used last, preselected in the shot window.
    lastDomain: new fields.StringField({ required: true, blank: true, initial: "" }),
    lastWeapon: new fields.StringField({ required: true, blank: true, initial: "" }),
    // The computer plays the turns of this fighter.
    ai: new fields.SchemaField({ enabled: new fields.BooleanField({ initial: false }) })
  };
}

/** Sum of the rule keys carried by the actor's effects and by the configured statuses. */
export function collectFx(actor) {
  const fx = Object.fromEntries(EFFECT_KEYS.map(k => [k, 0]));
  const add = source => {
    for ( const [k, v] of Object.entries(source ?? {}) ) if ( k in fx ) fx[k] += Number(v) || 0;
  };
  for ( const effect of actor?.effects ?? [] ) {
    if ( effect.disabled || effect.isSuppressed ) continue;
    add(effect.flags?.ultra?.fx);
    for ( const id of effect.statuses ?? [] ) add(ULTRA.statuses[id]?.fx);
  }
  return fx;
}

const withCombat = Base => class extends Base {
  static defineSchema() {
    return { ...super.defineSchema(), ...combatSchema() };
  }

  /** @override */
  prepareDerivedData() {
    super.prepareDerivedData();
    const chars = this.characteristics;
    const fx = collectFx(this.parent);
    for ( const [k, v] of Object.entries(this.mods) ) fx[k] += v;
    this.fx = fx;
    this.combat = deriveCombat({
      physique: chars.physique.value, movement: chars.movement.value, attention: chars.attention.value
    }, fx);

    const health = this.health;
    health.total = healthTotal(chars.physique.value);
    health.custom = health.cells.length > 0;
    if ( !health.custom ) health.cells = layoutCells(health.total);
    health.layout = cellsTotal(health.cells);
    health.max = liveMax(health.cells);
    health.value = Math.clamp(health.value ?? health.max, 0, health.max);

    this.ap.max = this.combat.ap;
    this.initiative = this.combat.initiative;
  }

  /** Cells with their current content: full, part, empty or burnt. */
  get cellStates() {
    return fillCells(this.health.cells, this.health.value);
  }

  /** The state pure rule functions work with. */
  get healthState() {
    return { cells: this.health.cells.map(c => ({ size: c.size, burnt: c.burnt })), value: this.health.value };
  }

  /** "up", "dying" or "dead". */
  get condition() {
    if ( this.parent?.statuses?.has("dead") ) return "dead";
    return this.health.dying > 0 ? "dying" : "up";
  }
};

export class UltraCharacterModel extends withCombat(CharacterModel) {
  /** Weapons, armor and consumables are property too. */
  get budget() {
    const budget = super.budget;
    budget.property += this.parent.items.filter(i => ["weapon", "armor", "gear"].includes(i.type)).length;
    return budget;
  }
}
export class UltraNpcModel extends withCombat(NpcModel) {}
