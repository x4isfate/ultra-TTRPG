import { ULTRA } from "../config.mjs";
import { postCard } from "../chat.mjs";
import { tickFire } from "../combat/fire.mjs";

/**
 * Order of a round: fire on the ground burns down, burning fighters lose a cell, bleeding ones lose
 * Health, the dying level drops. Then everyone acts by initiative: d100 + 5 × Attention, rolled once.
 */
export class UltraCombat extends Combat {
  /** Higher initiative first, then higher Attention, then the extra roll. */
  _sortCombatants(a, b) {
    const ia = Number.isNumeric(a.initiative) ? a.initiative : -Infinity;
    const ib = Number.isNumeric(b.initiative) ? b.initiative : -Infinity;
    const attention = c => c.actor?.system.characteristics?.attention?.value ?? 0;
    const extra = c => c.flags?.ultra?.tiebreak ?? 0;
    return (ib - ia) || (attention(b) - attention(a)) || (extra(b) - extra(a)) || ((a.id > b.id) ? 1 : -1);
  }

  /** @override */
  async rollInitiative(ids, options = {}) {
    await super.rollInitiative(ids, options);
    await this.#breakTies();
    return this;
  }

  /** Fighters equal in initiative and Attention roll d100 until the results differ. */
  async #breakTies() {
    const groups = new Map();
    for ( const c of this.combatants ) {
      if ( c.initiative === null ) continue;
      const key = `${c.initiative}/${c.actor?.system.characteristics?.attention?.value ?? 0}`;
      groups.set(key, [...(groups.get(key) ?? []), c]);
    }
    const updates = [];
    for ( const group of groups.values() ) {
      if ( group.length < 2 ) continue;
      const known = group.map(c => c.flags?.ultra?.tiebreak);
      if ( known.every(Boolean) && (new Set(known).size === known.length) ) continue;
      const seen = new Set();
      const results = [];
      for ( const c of group ) {
        let total;
        do { total = (await new Roll("1d100").evaluate()).total; } while ( seen.has(total) );
        seen.add(total);
        updates.push({ _id: c.id, "flags.ultra.tiebreak": total });
        results.push({ text: `${c.name}: ${total}` });
      }
      await postCard("ULTRA.Combat.tie", { lines: results });
    }
    if ( updates.length && this.isOwner ) await this.updateEmbeddedDocuments("Combatant", updates, { turnEvents: false });
  }

  /** @override */
  async _onStartRound(context) {
    await super._onStartRound(context);
    const lines = [];
    const scene = this.scene ?? canvas?.scene;
    if ( scene ) lines.push(...await tickFire(scene));

    for ( const combatant of this.combatants ) {
      const actor = combatant.actor;
      if ( !actor?.system.health ) continue;
      const line = (key, data = {}) => lines.push({ name: combatant.name, img: combatant.img, text: game.i18n.format(`ULTRA.Tick.${key}`, data) });

      if ( actor.statuses.has("burning") && (actor.system.condition !== "dead") ) {
        const burnt = await actor.burnCell();
        if ( burnt.cell >= 0 ) line("burn", { hp: burnt.value });
        if ( burnt.down ) line("down");
      }
      if ( actor.statuses.has("bleeding") && actor.canAct ) {
        const amount = actor.bleedAmount;
        const result = await actor.takeDamage(amount);
        line("bleed", { n: amount, hp: actor.system.health.value });
        if ( result?.down ) line("down");
      }
      if ( actor.system.condition === "dying" ) {
        const level = await actor.tickDying();
        if ( level > 0 ) line("dying", { n: level });
        else line("dead");
      }
    }
    if ( lines.length ) await postCard("ULTRA.Tick.title", { lines, titleData: { n: this.round } });
  }

  /** @override */
  async _onStartTurn(combatant, context) {
    await super._onStartTurn(combatant, context);
    const actor = combatant.actor;
    if ( !actor?.system.health ) return;
    const { stunned } = await actor.startTurn();
    if ( stunned ) await postCard("ULTRA.Tick.stunnedTitle", {
      lines: [{ name: combatant.name, img: combatant.img, text: game.i18n.format("ULTRA.Tick.stunned", { n: ULTRA.rules.stunnedAp }) }]
    });
    Hooks.callAll("ultra.startTurn", this, combatant);
  }

  /** @override */
  async _onEndTurn(combatant, context) {
    await super._onEndTurn(combatant, context);
    if ( combatant.actor?.system.health ) await combatant.actor.endTurn();
  }

  /** @override */
  async _preDelete(options, user) {
    const allowed = await super._preDelete(options, user);
    if ( allowed === false ) return false;
    for ( const c of this.combatants ) if ( c.actor?.system.health && c.actor.isOwner ) await c.actor.endCombat();
  }

  /** One turn of one round: tells whether something belongs to the turn that goes on now. */
  static turnKey(combat) {
    return combat ? `${combat.id}.${combat.round}.${combat.turn}` : "";
  }

  /** Is it this token's turn in the running fight? */
  static isTurnOf(token) {
    const combat = game.combat;
    return !!combat?.started && !!token && (combat.combatant?.tokenId === token.id);
  }

  /** The fight the token takes part in, if it has started. */
  static fightOf(token) {
    const combat = game.combat;
    if ( !combat?.started || !token ) return null;
    return combat.combatants.some(c => c.tokenId === token.id) ? combat : null;
  }
}
