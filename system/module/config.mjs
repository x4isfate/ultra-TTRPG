/**
 * Everything Ultra adds on top of Vitruvium, available as CONFIG.ULTRA.
 * Setting modules change this object in their own "init" hook: add statuses, weapon features,
 * injuries, or replace numbers. All rule code reads the numbers from here.
 */
export const ULTRA = {
  /** Combat numbers. Source: sim-rules.md v3 and the decisions of 26.12.2026. */
  rules: {
    // Hit chance
    baseChance: 55,
    minChance: 0,
    maxChance: 100,
    overCrit: 101,
    advantage: 15,
    maxAdvantage: 2,
    aimPerAttention: 5,
    aimPerDomain: 5,
    defensePerMovement: 5,
    rangeClose: 10,
    rangeFar: -20,
    maxRangeFactor: 2,
    crouch: -10,
    proneFar: -20,
    proneClose: 10,
    // Hit quality
    baseCrit: 5,
    flankCrit: 15,
    critMultiplier: 2,
    grazeBand: 20,
    grazeMultiplier: 0.5,
    // Turn
    ap: 2,
    stunnedAp: 1,
    speedBase: 4,
    initiativePerAttention: 5,
    apCost: {
      move: 1, shoot: 1, reload: 1, overwatch: 1, suppress: 1, throw: 1,
      stabilize: 1, extinguish: 1, syringe: 1, bandage: 1, stand: 1, interact: 1
    },
    suppressAmmo: 2,
    // Cover
    coverSector: 120,
    coverMissHit: 50,
    // Health
    healthBase: 150,
    healthPerPhysique: 25,
    cellBig: 50,
    cellSmall: 25,
    dyingBase: 1,
    standCells: 1,
    // Grenades and fire
    throwRange: 8,
    blastRadius: 1,
    fragCenter: 70,
    fragRing: 45,
    fireRounds: 2,
    fireCoverDamage: 40
  },

  /** Cover tiers. next: what the cover becomes when its durability runs out. */
  cover: {
    none:  { label: "ULTRA.Cover.none",  hint: "ULTRA.Cover.noneHint",  absorb: 0,  durability: 0,   next: null,    icon: "fa-regular fa-circle" },
    light: { label: "ULTRA.Cover.light", hint: "ULTRA.Cover.lightHint", absorb: 20, durability: 40,  next: "none",  icon: "fa-solid fa-circle-half-stroke" },
    half:  { label: "ULTRA.Cover.half",  hint: "ULTRA.Cover.halfHint",  absorb: 30, durability: 90,  next: "light", icon: "fa-solid fa-shield-halved" },
    full:  { label: "ULTRA.Cover.full",  hint: "ULTRA.Cover.fullHint",  absorb: 50, durability: 160, next: "half",  icon: "fa-solid fa-shield" }
  },

  /**
   * Base statuses, shared by every setting. fx are the rule keys listed in EFFECT_KEYS below.
   * Modules add their own entries (for example "drunk" with fx: { aim: -10 }).
   */
  statuses: {
    dying:      { name: "ULTRA.Status.dying",      img: "systems/ultra/assets/status/dying.svg",      order: 1, overlay: true },
    suppressed: { name: "ULTRA.Status.suppressed", img: "systems/ultra/assets/status/suppressed.svg", order: 2 },
    overwatch:  { name: "ULTRA.Status.overwatch",  img: "systems/ultra/assets/status/overwatch.svg",  order: 3 },
    burning:    { name: "ULTRA.Status.burning",    img: "systems/ultra/assets/status/burning.svg",    order: 4 },
    stunned:    { name: "ULTRA.Status.stunned",    img: "systems/ultra/assets/status/stunned.svg",    order: 5 },
    bleeding:   { name: "ULTRA.Status.bleeding",   img: "systems/ultra/assets/status/bleeding.svg",   order: 6, amount: 10 },
    injury:     { name: "ULTRA.Status.injury",     img: "systems/ultra/assets/status/injury.svg",     order: 7 },
    cover:      { name: "ULTRA.Status.cover",      img: "systems/ultra/assets/status/cover.svg",      order: 8 },
    prone:      { name: "ULTRA.Status.prone",      img: "systems/ultra/assets/status/prone.svg",      order: 9 },
    dead:       { name: "ULTRA.Status.dead",       img: "systems/ultra/assets/status/dead.svg",       order: 10, overlay: true }
  },

  /**
   * Weapon features. chance and crit are added to the shot; stationary: works only if the shooter
   * has not moved this turn and it is not a reaction shot; shots: how many shots one action makes.
   */
  weaponFeatures: {
    brace: { label: "ULTRA.Feature.brace", hint: "ULTRA.Feature.braceHint", stationary: true, chance: 10, crit: 10 },
    fan:   { label: "ULTRA.Feature.fan",   hint: "ULTRA.Feature.fanHint",   mode: true, shots: 3, chance: -20 }
  },

  /** What a consumable does. */
  gear: {
    frag:     { label: "ULTRA.Gear.frag",     hint: "ULTRA.Gear.fragHint",     action: "throw", img: "systems/ultra/assets/gear/frag.svg" },
    molotov:  { label: "ULTRA.Gear.molotov",  hint: "ULTRA.Gear.molotovHint",  action: "throw", img: "systems/ultra/assets/gear/molotov.svg" },
    syringe:  { label: "ULTRA.Gear.syringe",  hint: "ULTRA.Gear.syringeHint",  action: "treat", img: "systems/ultra/assets/gear/syringe.svg" },
    bandage:  { label: "ULTRA.Gear.bandage",  hint: "ULTRA.Gear.bandageHint",  action: "treat", img: "systems/ultra/assets/gear/bandage.svg" },
    other:    { label: "ULTRA.Gear.other",    hint: "ULTRA.Gear.otherHint",    action: null,    img: "icons/svg/item-bag.svg" }
  },

  /**
   * Injuries, D66. lethal, fight and heal are i18n keys or plain text. fx keys:
   * stunned, bleed: applied as statuses; dead: kills at once; the rest are EFFECT_KEYS.
   */
  injuries: [
    { lo: 11, hi: 13, id: "winded",      fx: { stunned: 1 } },
    { lo: 14, hi: 16, id: "ankle",       fx: { speed: -2 } },
    { lo: 21, hi: 23, id: "concussion",  fx: { stunned: 1, aim: -10 } },
    { lo: 24, hi: 25, id: "fingers",     fx: { reload: 1 } },
    { lo: 26, hi: 26, id: "shoulder",    fx: { hindTwoHanded: 1 } },
    { lo: 31, hi: 33, id: "ribs",        fx: { defense: -5, speed: -1 } },
    { lo: 34, hi: 35, id: "arm",         fx: { hindShot: 1 } },
    { lo: 36, hi: 36, id: "eye",         fx: { aim: -15 } },
    { lo: 41, hi: 43, id: "leg",         fx: { halfSpeed: 1, noDash: 1 } },
    { lo: 44, hi: 45, id: "lung",        lethal: true, fx: { defense: -10, noDash: 1 } },
    { lo: 46, hi: 46, id: "knee",        lethal: true, fx: { halfSpeed: 1, noDash: 1 } },
    { lo: 51, hi: 53, id: "bleeding",    lethal: true, fx: { bleed: 10 } },
    { lo: 54, hi: 55, id: "internal",    lethal: true, fx: { extraDamage: 10 } },
    { lo: 56, hi: 56, id: "artery",      lethal: true, fx: { fragile: 1 } },
    { lo: 61, hi: 63, id: "elbow",       lethal: true, fx: { hindShot: 1 } },
    { lo: 64, hi: 65, id: "aorta",       lethal: true, fx: { bleed: 25 } },
    { lo: 66, hi: 66, id: "heart",       lethal: true, fx: { dead: 1 } }
  ],

  /**
   * How computer fighters weigh things. The unit is a point of expected damage: "kill: 45" means that
   * felling an enemy is worth 45 damage on top of the hit itself. Values come from the combat simulation.
   */
  ai: {
    minChance: 15,    // shots below this chance are not taken
    danger: 0.6,      // weight of the damage the fighter may take, grows when Health is low
    cover: 10,        // being covered from every enemy
    kill: 45,
    rescue: 120,      // bringing an ally round
    task: 110,        // a goal of the scene, for example to untie a hostage
    pull: 14,         // every hex closer to a goal
    hunt: 4,          // every hex closer to the range of the weapon
    quiet: 0.75,      // how fast the urge to attack grows when nobody shoots
    watch: 0.35,      // chance that an enemy runs into overwatch
    crowd: 6,         // every ally next to the fighter: one grenade would catch both
    fire: 60,         // running through fire or standing in it
    reload: 30,
    throwFee: 15,     // a grenade has to beat a shot by this much
    advantage: 12,    // what Inspiration has to add to a shot
    extraPoint: 35,   // what Inspiration has to give as an action point
    prone: 12         // price of lying down: the next run costs a point more
  },

  /** Dice Ultra may roll: Vitruvium's d6 and dv, and d100 for combat. */
  allowedDice: [6, 100]
};

/**
 * Rule keys an effect may carry in flags.ultra.fx. Numbers add up, switches are on when above zero.
 * aim, defense, speed, initiative, ap, reload (extra AP to reload), extraDamage (added to every hit taken),
 * hindShot, hindTwoHanded (Hindrance on shots), halfSpeed, noDash, fragile (any hit drops the fighter).
 */
export const EFFECT_KEYS = ["aim", "defense", "speed", "initiative", "ap", "reload", "extraDamage", "hindShot", "hindTwoHanded", "halfSpeed", "noDash", "fragile"];
