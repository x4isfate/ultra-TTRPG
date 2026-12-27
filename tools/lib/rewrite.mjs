// Rules that move Vitruvium code from the "vitruvium" package id to "ultra".
// Only things Foundry ties to a package id change: paths, settings, flags, packs, sheet scope.
// CSS classes, i18n keys, CONFIG.VITRUVIUM, game.vitruvium and "vitruvium.*" hooks stay as they are,
// so macros and themes written for Vitruvium keep working.

export const isText = file => /\.(mjs|js|json|hbs|css)$/.test(file);

const RULES = [
  // systems/vitruvium/templates/... -> systems/ultra/core/templates/...
  [/systems\/vitruvium\//g, "systems/ultra/core/"],
  [/modules\/vitruvium-dice\/textures/g, "systems/ultra/core/dice/textures"],
  // game.settings.get("vitruvium", ...)
  [/(settings\s*\.\s*(?:register|registerMenu|get|set)\(\s*)(["'`])vitruvium\2/g, "$1$2ultra$2"],
  // document.getFlag("vitruvium", ...)
  [/((?:get|set|unset)Flag\(\s*)(["'`])vitruvium\2/g, "$1$2ultra$2"],
  // flags: { vitruvium: {...} } in code and "flags": { "vitruvium": ... } in pack sources
  [/((["'`]?)flags\2\s*:\s*\{\s*)(["'`]?)vitruvium\3(\s*:)/g, "$1$3ultra$3$4"],
  // "flags.vitruvium.check"
  [/flags\.vitruvium\b/g, "flags.ultra"],
  // DocumentSheetConfig.registerSheet(Actor, "vitruvium", ...)
  [/((?:un)?registerSheet\(\s*[\w.]+\s*,\s*)(["'`])vitruvium\2/g, "$1$2ultra$2"],
  // game.packs.get("vitruvium.rules"), @UUID[Compendium.vitruvium.rules...]
  [/(packs\s*\.\s*get\(\s*)(["'`])vitruvium\./g, "$1$2ultra."],
  [/Compendium\.vitruvium\./g, "Compendium.ultra."],
  // game.system.id !== "vitruvium"
  [/(system\s*\.\s*id\s*[!=]==?\s*)(["'`])vitruvium\2/g, "$1$2ultra$2"]
];

export function rewrite(text) {
  return RULES.reduce((s, [re, to]) => s.replace(re, to), text);
}

// Where the bare string "vitruvium" is allowed to stay.
const ALLOWED = [
  /classes\s*:\s*\[[^\]]*["'`]vitruvium["'`]/,          // CSS class of a window
  /addSystem\(\{\s*id\s*:\s*["'`]vitruvium["'`]/,       // Dice So Nice dice set id
  /^\s*system\s*:\s*["'`]vitruvium["'`]\s*,?\s*$/,      // the same id in a dice preset
  /classList\.\w+\([^)]*["'`]vitruvium["'`]/
];

/** Lines that would still point to the vitruvium package after the rewrite. */
export function findLeftovers(file, text) {
  const out = [];
  text.split("\n").forEach((line, i) => {
    const bare = /(["'`])vitruvium\1/.test(line) && !ALLOWED.some(re => re.test(line));
    const path = /systems\/vitruvium\b|modules\/vitruvium/.test(line);
    const flag = /\bflags\b[^\n]*\bvitruvium\s*:/.test(line);
    const pack = /["'`]vitruvium\.rules/.test(line);
    if ( bare || path || flag || pack ) out.push(`${file}:${i + 1}: ${line.trim().slice(0, 140)}`);
  });
  return out;
}
