import { apForPath } from "../combat/reactions.mjs";
import { UltraCombat } from "../documents/combat.mjs";

const COLORS = { one: 0x5cc8ff, two: 0xf2b84b, over: 0xff3b5c };

/** Token ruler: hexes as usual, plus the action points the path costs in a fight. */
export default class UltraTokenRuler extends foundry.canvas.placeables.tokens.TokenRuler {
  /** Cost of the path up to a waypoint, or null when it should not be shown. */
  #cost(waypoint) {
    const { document, actor } = this.token;
    if ( (waypoint.stage === "passed") || !(game.user.id in this.token._plannedMovement) ) return null;
    if ( !actor?.system.health || !UltraCombat.fightOf(document) ) return null;
    if ( CONFIG.Token.movement.actions[waypoint.action]?.teleport ) return null;
    // Hexes already walked this turn are in the actor data, the ruler counts them as "passed".
    let passed = 0;
    for ( let w = waypoint; w; w = w.previous ) if ( w.stage === "passed" ) { passed = hexes(w); break; }
    const own = hexes(waypoint) - passed;
    return Number.isFinite(own) ? apForPath(actor, Math.max(0, own)) : { cost: Infinity, lacking: 1 };
  }

  /** @override */
  _getWaypointLabelContext(waypoint, state) {
    const context = super._getWaypointLabelContext(waypoint, state);
    if ( !context ) return context;
    const cost = this.#cost(waypoint);
    if ( cost && context.cost ) {
      const ap = Number.isFinite(cost.cost) ? cost.cost : "∞";
      context.cost.units = `${context.cost.units ?? ""} · ${game.i18n.format("ULTRA.Unit.ap", { n: ap })}`;
    }
    return context;
  }

  /** @override */
  _getSegmentStyle(waypoint) {
    return this.#tint(waypoint, super._getSegmentStyle(waypoint));
  }

  /** @override */
  _getGridHighlightStyle(waypoint, offset) {
    return this.#tint(waypoint, super._getGridHighlightStyle(waypoint, offset));
  }

  #tint(waypoint, style) {
    const cost = this.#cost(waypoint);
    if ( !cost ) return style;
    const color = cost.lacking > 0 ? COLORS.over : (cost.cost > 1 ? COLORS.two : COLORS.one);
    return { ...style, color };
  }
}

/** Length of the path up to a waypoint in hexes: difficult terrain counts more. */
function hexes(waypoint) {
  const { cost, spaces } = waypoint.measurement;
  const unit = canvas.grid.distance || 1;
  return Number.isFinite(cost) ? Math.round(cost / unit) : (cost === Infinity ? Infinity : spaces);
}
