import { ULTRA } from "../config.mjs";

/**
 * Hit chance and hit quality. Pure functions: no Foundry calls, the same numbers as the
 * simulation engine (tests/shot.test.mjs compares them case by case).
 */

const clamp = (n, lo, hi) => Math.min(Math.max(n, lo), hi);

/** Range band: close up to half of the effective range, far beyond it, none past the limit. */
export function rangeBand(distance, effective, R = ULTRA.rules) {
  if ( distance > effective * R.maxRangeFactor ) return "out";
  if ( distance <= effective / 2 ) return "close";
  return distance > effective ? "far" : "normal";
}

/**
 * @typedef {object} ShotInput
 * @property {{damage: number, effective: number, twoHanded?: boolean, feature?: string}} weapon
 * @property {number} distance                       in hexes
 * @property {{aim: number, moved?: boolean, suppressed?: boolean, fx?: object}} shooter
 * @property {{defense: number, prone?: boolean}} target   defense already includes effects
 * @property {"none"|"light"|"half"|"full"} [cover]  "none" is a flanked or open target
 * @property {boolean} [crouched]                    the target crouches behind the cover
 * @property {boolean} [moving]                      the target is running: no cover, no posture
 * @property {boolean} [reaction]                    overwatch or suppression, out of turn
 * @property {string} [mode]                         weapon feature used as a fire mode ("fan")
 * @property {-1|0|1} [elevation]                    1: the shooter is higher
 * @property {string[]} [advantages]                 extra reasons (i18n keys or text)
 * @property {string[]} [hindrances]
 * @property {{label: string, value: number}[]} [bonuses]  flat additions to the chance
 */

/** Everything about a shot before the die is rolled. */
export function computeShot(input, config = ULTRA) {
  const R = config.rules;
  const { weapon, shooter, target } = input;
  const distance = Math.max(0, Number(input.distance) || 0);
  const band = rangeBand(distance, weapon.effective, R);
  const fx = shooter.fx ?? {};
  const moving = !!input.moving;
  const cover = moving ? "none" : (input.cover ?? "none");
  const flank = !moving && cover === "none";
  const parts = [];
  const add = (key, value, data) => { if ( value ) parts.push({ key, value, ...(data ? { data } : {}) }); return value; };

  let chance = add("base", R.baseChance);
  chance += add("aim", shooter.aim);
  chance += add("defense", -target.defense);
  if ( band === "close" ) chance += add("close", R.rangeClose);
  if ( band === "far" ) chance += add("far", R.rangeFar);

  // Weapon features: passive ones (brace) work on their own, fire modes (fan) are chosen.
  let critBonus = 0;
  let feature = null;
  const passive = config.weaponFeatures[weapon.feature];
  if ( passive && !passive.mode && !(passive.stationary && (shooter.moved || input.reaction)) ) feature = weapon.feature;
  if ( input.mode && config.weaponFeatures[input.mode]?.mode && (weapon.feature === input.mode) ) feature = input.mode;
  if ( feature ) {
    const f = config.weaponFeatures[feature];
    chance += add("feature", f.chance ?? 0, { label: f.label });
    critBonus = f.crit ?? 0;
  }

  // Advantage and Hindrance: up to two on a roll, they cancel each other.
  const advantages = [...(input.advantages ?? [])];
  const hindrances = [...(input.hindrances ?? [])];
  if ( input.elevation > 0 ) advantages.push("ULTRA.Shot.reason.higher");
  if ( input.elevation < 0 ) hindrances.push("ULTRA.Shot.reason.lower");
  if ( input.reaction ) hindrances.push("ULTRA.Shot.reason.reaction");
  if ( shooter.suppressed ) hindrances.push("ULTRA.Shot.reason.suppressed");
  if ( fx.hindShot ) hindrances.push("ULTRA.Shot.reason.injury");
  else if ( fx.hindTwoHanded && weapon.twoHanded ) hindrances.push("ULTRA.Shot.reason.twoHanded");
  const net = clamp(advantages.length - hindrances.length, -R.maxAdvantage, R.maxAdvantage);
  chance += add("advantage", net * R.advantage, { net });

  const crouched = !moving && cover !== "none" && input.crouched !== false;
  if ( crouched ) chance += add("crouch", R.crouch);
  if ( target.prone && !moving ) {
    if ( band === "far" ) chance += add("proneFar", R.proneFar);
    if ( band === "close" ) chance += add("proneClose", R.proneClose);
  }
  for ( const b of input.bonuses ?? [] ) chance += add("bonus", b.value, { label: b.label });

  const raw = chance;
  const guaranteed = raw >= R.overCrit;
  chance = clamp(raw, R.minChance, R.maxChance);
  const crit = guaranteed ? 100 : Math.min(chance, R.baseCrit + (flank ? R.flankCrit : 0) + critBonus);
  const critZone = Math.min(crit, chance);
  const graze = Math.min(R.grazeBand, chance - critZone);

  return {
    possible: band !== "out",
    band, distance, chance, raw, guaranteed, crit, parts, net, advantages, hindrances,
    cover, flank, moving, crouched, feature,
    absorb: config.cover[cover]?.absorb ?? 0,
    damage: weapon.damage,
    zones: { crit: critZone, body: chance - critZone - graze, graze, miss: 100 - chance }
  };
}

/** What a d100 roll means for this shot. */
export function resolveRoll(shot, roll, config = ULTRA) {
  const R = config.rules;
  if ( (shot.chance <= 0) || (roll > shot.chance) ) return { outcome: "miss", multiplier: 0, damage: 0 };
  let outcome = "hit";
  let multiplier = 1;
  if ( shot.guaranteed || (roll <= shot.crit) ) { outcome = "crit"; multiplier = R.critMultiplier; }
  else if ( roll > shot.chance - R.grazeBand ) { outcome = "graze"; multiplier = R.grazeMultiplier; }
  return { outcome, multiplier, damage: shot.damage * multiplier };
}

/** Aim without a domain, defense, speed and initiative bonus from Vitruvium characteristics. */
export function deriveCombat(chars, fx = {}, R = ULTRA.rules) {
  let speed = Math.max(1, R.speedBase + chars.movement + (fx.speed ?? 0));
  if ( fx.halfSpeed ) speed = Math.max(1, Math.floor(speed / 2));
  return {
    aim: (R.aimPerAttention * chars.attention) + (fx.aim ?? 0),
    defense: (R.defensePerMovement * chars.movement) + (fx.defense ?? 0),
    speed,
    initiative: (R.initiativePerAttention * chars.attention) + (fx.initiative ?? 0),
    ap: Math.max(0, R.ap + (fx.ap ?? 0)),
    reload: R.apCost.reload + (fx.reload ?? 0),
    canDash: !fx.noDash
  };
}
