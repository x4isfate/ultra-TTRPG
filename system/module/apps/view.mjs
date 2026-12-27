import { ULTRA } from "../config.mjs";

/** Data shared by the sheet and the fighter panel, ready for templates. */

const signed = n => (n > 0 ? `+${n}` : String(n).replace("-", "−"));

export function healthView(actor) {
  const { health } = actor.system;
  return {
    value: health.value, max: health.max, dying: health.dying,
    condition: actor.system.condition,
    cells: actor.system.cellStates.map(c => ({ size: c.size, state: c.state, value: c.value, fill: Math.round((c.value / c.size) * 100) })),
    layout: health.cells.map(c => c.size).join(" "),
    burnt: health.cells.some(c => c.burnt)
  };
}

export function apView(actor) {
  const { value, max } = actor.system.ap;
  return { value, max, pips: Array.from({ length: Math.max(value, max) }, (_, i) => ({ n: i + 1, on: i < value, extra: i >= max })) };
}

/** Derived numbers in the order they are used in a fight. */
export function statsView(actor) {
  const c = actor.system.combat;
  const stat = (key, value) => ({ key, value, label: game.i18n.localize(`ULTRA.Stat.${key}`), hint: game.i18n.localize(`ULTRA.Stat.${key}Hint`) });
  const out = [stat("aim", signed(c.aim)), stat("defense", c.defense), stat("speed", c.speed), stat("initiative", signed(c.initiative))];
  const armor = actor.armor;
  if ( armor ) out.push({ ...stat("armor", armor.system.absorb), sub: `${armor.system.durability.value}/${armor.system.durability.max}` });
  return out;
}

export function weaponView(item) {
  const s = item.system;
  const feature = ULTRA.weaponFeatures[s.feature];
  return {
    id: item.id, name: item.name, img: item.img, damage: s.damage, crit: s.critDamage, effective: s.effective, limit: s.limit,
    ammo: { value: s.ammo.value, max: s.ammo.max, empty: s.ammo.value < 1, low: s.ammo.value === 1 },
    rounds: Array.from({ length: s.ammo.max }, (_, i) => ({ n: i + 1, on: i < s.ammo.value })),
    twoHanded: s.twoHanded, equipped: s.equipped,
    feature: feature ? { label: game.i18n.localize(feature.label), hint: game.i18n.localize(feature.hint) } : null
  };
}

export function gearView(item) {
  const c = item.system.config;
  return { id: item.id, name: item.name, img: item.img, quantity: item.system.quantity, usable: !!c.action && (item.system.quantity > 0), action: c.action, label: game.i18n.localize(c.label), hint: game.i18n.localize(c.hint) };
}

/** Effects on the fighter: statuses, injuries, anything a module or the GM has added. */
export function effectsView(actor) {
  return actor.effects.contents.filter(e => !e.disabled).map(e => ({
    id: e.id, name: e.name, img: e.img, injury: e.statuses.has("injury"),
    text: foundry.utils.getProperty(e, "flags.ultra.injury.fight") ?? statusHint(e)
  })).sort((a, b) => Number(b.injury) - Number(a.injury));
}

function statusHint(effect) {
  const id = [...effect.statuses][0];
  const key = `ULTRA.Status.${id}Hint`;
  if ( id && game.i18n.has(key) ) return game.i18n.localize(key);
  return CONFIG.statusEffects[id]?.hint ? game.i18n.localize(CONFIG.statusEffects[id].hint) : "";
}

/** Buttons of CONFIG.ULTRA.actions that fit the fighter now. */
export function actionsView(actor) {
  return Object.entries(CONFIG.ULTRA.actions).filter(([, a]) => !a.show || a.show(actor)).map(([id, a]) => {
    const cost = typeof a.cost === "function" ? a.cost(actor) : a.cost;
    return { id, label: game.i18n.localize(a.label), icon: a.icon, cost, showCost: Number.isInteger(cost) && (cost > 0), active: !!a.active?.(actor) };
  });
}
