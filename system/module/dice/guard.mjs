import { originalEvaluate, originalEvaluateSync } from "../early.mjs";
import { ULTRA } from "../config.mjs";

/**
 * Same idea as the Vitruvium guard, but the list of allowed dice comes from CONFIG.ULTRA.allowedDice:
 * d6 and dv for checks, d100 for combat.
 */
export function findForbiddenDie(roll) {
  const { DiceTerm, Die, PoolTerm, ParentheticalTerm, FunctionTerm } = foundry.dice.terms;
  const stack = [...roll.terms];
  while ( stack.length ) {
    const term = stack.pop();
    if ( term instanceof DiceTerm ) {
      if ( !(term instanceof Die) || !ULTRA.allowedDice.includes(Number(term.faces)) ) return term;
    }
    else if ( (term instanceof PoolTerm) || (FunctionTerm && (term instanceof FunctionTerm)) ) {
      for ( const r of term.rolls ?? [] ) stack.push(...r.terms);
    }
    else if ( term instanceof ParentheticalTerm ) {
      if ( term.roll ) stack.push(...term.roll.terms);
    }
  }
  return null;
}

function assertAllowed(roll) {
  const bad = findForbiddenDie(roll);
  if ( !bad ) return;
  const message = game.i18n.format("ULTRA.Dice.forbidden", { die: bad.expression ?? "" });
  ui.notifications?.error(message);
  throw new Error(message);
}

/** Runs after the core "init": puts the original methods back and adds the Ultra check. */
export function registerUltraDiceGuard() {
  const Roll = foundry.dice.Roll;
  Roll.prototype.evaluate = function(...args) {
    assertAllowed(this);
    return originalEvaluate.apply(this, args);
  };
  if ( !originalEvaluateSync ) return;
  Roll.prototype.evaluateSync = function(...args) {
    assertAllowed(this);
    return originalEvaluateSync.apply(this, args);
  };
}
