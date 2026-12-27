/**
 * Loaded before the Vitruvium core. The core replaces Roll#evaluate with a version that allows
 * only six-sided dice; Ultra also rolls d100, so the original methods are kept here.
 */
const Roll = foundry.dice.Roll;
export const originalEvaluate = Roll.prototype.evaluate;
export const originalEvaluateSync = Roll.prototype.evaluateSync;
