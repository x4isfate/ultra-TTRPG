import { VitruviumActor } from "../../core/module/documents/documents.mjs";
import { ULTRA } from "../config.mjs";
import { applyHits, burnCell, fillNextCell, injuryFor, knockDown, restoreCell, standUp } from "../rules/health.mjs";

/** Fixed id of a status effect, so that a fighter never carries the same status twice. */
export const statusEffectId = id => `ultra${id}`.replace(/[^a-zA-Z0-9]/g, "").padEnd(16, "0").slice(0, 16);

export class UltraActor extends VitruviumActor {
  /** @override */
  async _preCreate(data, options, user) {
    const allowed = await super._preCreate(data, options, user);
    if ( allowed === false ) return false;
    // Health and action points on the token by default: seen by everyone for heroes, by the GM for others.
    const hero = this.type === "character";
    const token = data.prototypeToken ?? {};
    const updates = {};
    if ( !token.bar1 ) updates.bar1 = { attribute: "health" };
    if ( !token.bar2 ) updates.bar2 = { attribute: "ap" };
    if ( token.displayBars === undefined ) updates.displayBars = CONST.TOKEN_DISPLAY_MODES[hero ? "ALWAYS" : "OWNER"];
    if ( token.displayName === undefined ) updates.displayName = CONST.TOKEN_DISPLAY_MODES[hero ? "ALWAYS" : "HOVER"];
    if ( !hero && (token.disposition === undefined) ) updates.disposition = CONST.TOKEN_DISPOSITIONS.HOSTILE;
    if ( Object.keys(updates).length ) this.updateSource({ prototypeToken: updates });
  }

  /** @override */
  getRollData() {
    return { ...super.getRollData(), initiative: this.system.initiative ?? 0 };
  }

  /** @override */
  async modifyTokenAttribute(attribute, value, isDelta = false, isBar = true) {
    if ( attribute !== "health" ) return super.modifyTokenAttribute(attribute, value, isDelta, isBar);
    const current = this.system.health.value;
    const next = isDelta ? current + value : value;
    if ( next < current ) await this.takeDamage(current - next);
    else if ( next > current ) await this.setHealth(next);
    return this;
  }

  /* ------------------------------------------------------------ */
  /*  Shortcuts                                                     */
  /* ------------------------------------------------------------ */

  /** Worn armor that still has durability. */
  get armor() {
    return this.items.find(i => (i.type === "armor") && i.system.equipped && (i.system.durability.value > 0)) ?? null;
  }

  get weapons() {
    return this.items.filter(i => i.type === "weapon").sort((a, b) => a.sort - b.sort);
  }

  /** The weapon to preselect: the last one used, otherwise the first one in hands. */
  get mainWeapon() {
    const armed = this.weapons.filter(w => w.system.equipped);
    return armed.find(w => w.id === this.system.lastWeapon) ?? armed[0] ?? null;
  }

  get canAct() {
    return this.system.condition === "up";
  }

  /** Target data for the pure hit functions. */
  get hitTarget() {
    const armor = this.armor;
    return {
      ...this.system.healthState,
      armor: armor ? { id: armor.id, absorb: armor.system.absorb, durability: armor.system.durability.value } : null,
      fx: this.system.fx,
      physique: this.system.characteristics.physique.value
    };
  }

  /* ------------------------------------------------------------ */
  /*  Statuses                                                      */
  /* ------------------------------------------------------------ */

  /** The effect that carries a status. */
  getStatus(id) {
    return this.effects.get(statusEffectId(id)) ?? this.effects.find(e => e.statuses.has(id)) ?? null;
  }

  /**
   * Put a status on the fighter or update the one it has.
   * @param {string} id
   * @param {{name?: string, description?: string, flags?: object, fx?: object}} [data]
   */
  async addStatus(id, { name, description, flags = {}, fx } = {}) {
    const config = CONFIG.statusEffects[id];
    if ( !config ) return null;
    const ultra = { ...flags, ...(fx ? { fx } : {}) };
    const existing = this.effects.get(statusEffectId(id));
    if ( existing ) return existing.update({ ...(name ? { name } : {}), ...(description ? { description } : {}), flags: { ultra } });
    const [effect] = await this.createEmbeddedDocuments("ActiveEffect", [{
      _id: statusEffectId(id),
      name: name ?? game.i18n.localize(config.name),
      description: description ?? "",
      img: config.img,
      statuses: [id],
      showIcon: CONST.ACTIVE_EFFECT_SHOW_ICON.ALWAYS,
      flags: { ultra, ...(config.overlay ? { core: { overlay: true } } : {}) }
    }], { keepId: true });
    return effect ?? null;
  }

  /** Remove statuses. Injuries keep their own effects and go away one by one. */
  async removeStatus(...ids) {
    const doomed = this.effects.filter(e => ids.some(id => (e.id === statusEffectId(id)) || (e.statuses.has(id) && (e.statuses.size === 1))));
    if ( doomed.length ) await this.deleteEmbeddedDocuments("ActiveEffect", doomed.map(e => e.id));
    return doomed.length;
  }

  /**
   * The token HUD and the combat tracker switch statuses here. "Dying" and "dead" change Health,
   * so they go through the same path as a hit in combat.
   * @override
   */
  async toggleStatusEffect(statusId, options = {}) {
    const on = options.active ?? !this.statuses.has(statusId);
    if ( statusId === "dying" ) {
      if ( on ) return this.canAct ? this.takeDamage(this.system.health.value) : undefined;
      await this.update({ "system.health.dying": 0 });
      return !(await this.removeStatus("dying"));
    }
    if ( statusId === "dead" ) {
      if ( on ) return this.statuses.has("dead") ? undefined : this.die();
      return !(await this.removeStatus("dead"));
    }
    return super.toggleStatusEffect(statusId, options);
  }

  /* ------------------------------------------------------------ */
  /*  Health                                                        */
  /* ------------------------------------------------------------ */

  /** State to return to when the GM takes a hit back. */
  combatSnapshot() {
    const armor = this.armor;
    const statuses = {};
    for ( const id of UltraActor.UNDO_STATUSES ) {
      const effect = this.getStatus(id);
      if ( effect ) statuses[id] = effect.flags?.ultra ?? {};
    }
    return {
      health: { value: this.system.health.value, dying: this.system.health.dying, cells: this.system.healthState.cells },
      ap: this.system.ap.value,
      armor: armor ? { id: armor.id, value: armor.system.durability.value } : null,
      statuses
    };
  }

  /** Statuses a hit, a fall or fire may change. */
  static UNDO_STATUSES = ["dying", "burning", "overwatch", "suppressed", "cover", "stunned"];

  async restoreSnapshot(snapshot) {
    await this.update({
      "system.health.value": snapshot.health.value,
      "system.health.dying": snapshot.health.dying,
      "system.health.cells": snapshot.health.cells,
      "system.ap.value": snapshot.ap
    });
    if ( snapshot.armor ) await this.items.get(snapshot.armor.id)?.update({ "system.durability.value": snapshot.armor.value });
    await this.removeStatus(...UltraActor.UNDO_STATUSES.filter(id => !(id in snapshot.statuses)));
    for ( const [id, flags] of Object.entries(snapshot.statuses) ) {
      const name = id === "dying" ? this.#dyingName(snapshot.health.dying) : undefined;
      if ( !this.statuses.has(id) || name ) await this.addStatus(id, { name, flags });
    }
  }

  /** Apply hits already reduced to raw damage and cover. Returns the outcome of the pure function. */
  async applyHits(hits) {
    const target = this.hitTarget;
    const outcome = applyHits(target, hits);
    await this.#saveHealth(outcome);
    if ( target.armor && (outcome.armorDurability !== target.armor.durability) ) {
      await this.items.get(target.armor.id)?.update({ "system.durability.value": outcome.armorDurability });
    }
    if ( outcome.down ) await this.#fall(outcome.dying);
    return outcome;
  }

  /** Plain damage past cover and armor: bleeding, the GM's hand, the token bar. */
  async takeDamage(amount) {
    if ( this.system.condition !== "up" ) return null;
    const { cells, value, fx, physique } = this.hitTarget;
    const outcome = applyHits({ cells, value, fx: { ...fx, extraDamage: 0 }, physique, armor: null }, [{ raw: amount }]);
    await this.#saveHealth(outcome);
    if ( outcome.down ) await this.#fall(outcome.dying);
    return outcome;
  }

  /** Raise Health by hand. A dying fighter gets up without an injury: that is the GM's decision. */
  async setHealth(value) {
    const next = Math.clamp(value, 0, this.system.health.max);
    const revived = (next > 0) && (this.system.health.dying > 0);
    await this.update({ "system.health.value": next, ...(revived ? { "system.health.dying": 0 } : {}) });
    if ( revived ) await this.removeStatus("dying");
    return this;
  }

  /** The rightmost cell burns: fire at the start of a round. Returns the cell index or −1. */
  async burnCell() {
    const burnt = burnCell(this.system.healthState);
    if ( burnt.cell < 0 ) return burnt;
    const falls = (burnt.value <= 0) && (this.system.condition === "up");
    if ( falls ) {
      const down = knockDown(burnt, this.system.characteristics.physique.value, this.system.fx);
      await this.#saveHealth({ ...down, down: true });
      await this.#fall(down.dying);
      return { ...burnt, down: true };
    }
    await this.update({ "system.health.cells": burnt.cells, "system.health.value": burnt.value });
    return { ...burnt, down: false };
  }

  /** Bandage: one more cell is full, bleeding stops. */
  async bandage() {
    const next = fillNextCell(this.system.healthState);
    const bled = await this.removeStatus("bleeding");
    await this.update({ "system.health.cells": next.cells, "system.health.value": next.value });
    return { ...next, bled: bled > 0 };
  }

  /** Syringe: a burnt cell becomes an empty one. */
  async restoreCell() {
    const next = restoreCell(this.system.healthState);
    if ( next.cell >= 0 ) await this.update({ "system.health.cells": next.cells, "system.health.value": next.value });
    return next;
  }

  async #saveHealth({ cells, value, down, dying }) {
    await this.update({
      "system.health.cells": cells.map(c => ({ size: c.size, burnt: c.burnt })),
      "system.health.value": value,
      ...(down ? { "system.health.dying": dying, "system.ap.value": 0, "system.turn.steps": 0 } : {})
    });
  }

  /** Statuses after falling unconscious. Whoever this fighter suppressed is free. */
  async #fall(dying) {
    await this.removeStatus("overwatch", "suppressed", "cover", "stunned");
    await this.addStatus("dying", { name: this.#dyingName(dying) });
    await releaseSuppressed(this);
  }

  #dyingName(level) {
    return `${game.i18n.localize("ULTRA.Status.dying")} ${level}`;
  }

  /** Start of a round: the dying level drops by one, at zero the fighter dies. */
  async tickDying() {
    const level = this.system.health.dying - 1;
    if ( level <= 0 ) { await this.die(); return 0; }
    await this.update({ "system.health.dying": level });
    await this.addStatus("dying", { name: this.#dyingName(level) });
    return level;
  }

  async die() {
    await this.update({ "system.health.dying": 0, "system.health.value": 0, "system.health.cells": this.system.healthState.cells, "system.ap.value": 0 });
    await this.removeStatus("dying", "burning", "overwatch", "suppressed", "cover", "stunned", "bleeding");
    await this.addStatus("dead");
    for ( const combat of game.combats ) {
      for ( const c of combat.combatants ) if ( (c.actor === this) && !c.defeated ) await c.update({ defeated: true });
    }
  }

  /** Is there a cell left to stand up with? With every cell burnt a syringe has to come first. */
  get canStandUp() {
    return (this.system.condition === "dying") && (this.system.health.max > 0);
  }

  /** An ally brings the fighter round: one full cell and an injury from the table. */
  async stabilize(roll) {
    const next = standUp(this.system.healthState);
    await this.update({ "system.health.cells": next.cells, "system.health.value": next.value, "system.health.dying": 0 });
    await this.removeStatus("dying");
    return this.addInjury(roll);
  }

  /** Injury row for a D66 roll, put on the fighter as an effect. */
  async addInjury(roll) {
    const row = injuryFor(roll);
    const text = part => game.i18n.localize(`ULTRA.Injury.${row.id}.${part}`);
    const { stunned, bleed, dead, ...fx } = row.fx;
    const injury = {
      id: row.id, roll, name: row.name ?? text("name"), fight: row.fight ?? text("fight"),
      lethal: row.lethal ? (typeof row.lethal === "string" ? row.lethal : text("lethal")) : "", heal: row.heal ?? text("heal"), dead: !!dead
    };
    if ( dead ) { await this.die(); return injury; }
    const note = [injury.fight, injury.lethal && `${game.i18n.localize("ULTRA.Injury.lethal")}: ${injury.lethal}`, `${game.i18n.localize("ULTRA.Injury.heal")}: ${injury.heal}`]
      .filter(Boolean).map(s => `<p>${s}</p>`).join("");
    await this.createEmbeddedDocuments("ActiveEffect", [{
      name: injury.name,
      description: note,
      img: CONFIG.statusEffects.injury.img,
      statuses: ["injury"],
      showIcon: CONST.ACTIVE_EFFECT_SHOW_ICON.ALWAYS,
      flags: { ultra: { injury, fx } }
    }]);
    if ( stunned ) await this.addStatus("stunned");
    if ( bleed ) await this.addStatus("bleeding", { flags: { amount: bleed } });
    return injury;
  }

  /** Health lost to bleeding at the start of a round. */
  get bleedAmount() {
    const effect = this.getStatus("bleeding");
    if ( !effect ) return 0;
    return Number(effect.flags.ultra?.amount) || ULTRA.statuses.bleeding.amount;
  }

  /* ------------------------------------------------------------ */
  /*  Turn                                                          */
  /* ------------------------------------------------------------ */

  /** Fresh action points at the start of the turn. A stunned fighter gets one. */
  async startTurn() {
    const up = this.system.condition === "up";
    const stunned = this.statuses.has("stunned");
    const max = this.system.ap.max;
    const ap = up ? (stunned ? Math.min(max, ULTRA.rules.stunnedAp) : max) : 0;
    await this.update({ "system.ap.value": ap, "system.turn.moved": 0, "system.turn.steps": 0 });
    await this.removeStatus("overwatch", ...(up && stunned ? ["stunned"] : []));
    return { ap, stunned: up && stunned };
  }

  async endTurn() {
    if ( this.system.turn.steps ) await this.update({ "system.turn.steps": 0 });
    // Suppression lasts until the end of the target's next turn.
    return this.removeStatus("suppressed");
  }

  /** Forget everything a fight leaves behind except Health and injuries. */
  async endCombat() {
    await this.update({ "system.ap.value": this.system.ap.max, "system.turn.moved": 0, "system.turn.steps": 0, "system.turn.inspired": null });
    await this.removeStatus("overwatch", "suppressed", "stunned");
  }
}

/** Remove the suppression this fighter keeps on others: it fell, or its shot missed. */
export async function releaseSuppressed(actor) {
  const tokens = canvas?.scene?.tokens ?? [];
  const mine = new Set(actor.getActiveTokens(false, true).map(t => t.uuid));
  for ( const t of tokens ) {
    const effect = t.actor?.getStatus?.("suppressed");
    if ( effect && mine.has(effect.flags.ultra?.by) ) await t.actor.removeStatus("suppressed");
  }
}
