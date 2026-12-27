import { ULTRA } from "../config.mjs";
import { applyHits } from "../rules/health.mjs";
import { damageCover } from "../rules/geometry.mjs";
import { computeShot, resolveRoll } from "../rules/shot.mjs";
import { UltraCombat } from "../documents/combat.mjs";
import { spend, currentTarget } from "./actions.mjs";
import { runAsGM } from "./relay.mjs";
import { elevationOf, markedCover, tokenDistance, tokenOf } from "./scene.mjs";
import { aimPreview, shown } from "../fx/index.mjs";

const { DialogV2 } = foundry.applications.api;
const renderTemplate = (...args) => foundry.applications.handlebars.renderTemplate(...args);
const t = (key, data) => game.i18n.format(`ULTRA.${key}`, data ?? {});
const minus = n => String(n).replace("-", "−");
const signed = n => (n > 0 ? `+${n}` : minus(n));
const warn = (key, data) => { ui.notifications.warn(t(`Notify.${key}`, data)); return null; };

/* ---------------------------------------------------------------- */
/*  From documents and the form to the rule functions                 */
/* ---------------------------------------------------------------- */

/** What the scene already knows about a shot: the shooter can change all of it in the window. */
export function sceneDefaults(shooterToken, targetToken, { reaction = false, distance } = {}) {
  const target = targetToken.actor;
  const marked = reaction ? null : markedCover(targetToken, shooterToken);
  return {
    distance: distance ?? tokenDistance(shooterToken, targetToken),
    elevation: elevationOf(shooterToken, targetToken),
    // A fighter with the "in cover" status and no marked object: assume the middle tier.
    cover: marked?.tier ?? (!reaction && target?.statuses.has("cover") ? "half" : "none"),
    coverTile: marked?.id ?? null
  };
}

/** Abilities with combat mechanics that are ready now. */
export function combatAbilities(actor) {
  const round = game.combat?.started ? game.combat.round : 0;
  return actor.items.filter(i => i.type === "domain").flatMap(d => d.system.abilities.map((a, index) => ({ ...a, domainId: d.id, domain: d.name, index })))
    .filter(a => a.name && ((a.chance ?? 0) || a.advantage || (a.ap ?? 0)))
    .map(a => ({ ...a, id: `${a.domainId}.${a.index}`, waiting: a.ready && (a.ready > round) ? a.ready - round : 0 }));
}

/** Input for computeShot. `form` holds the choices of the shooter. */
export function shotInput(actor, weapon, target, form) {
  const domain = actor.items.get(form.domain);
  const domainLevel = domain?.type === "domain" ? domain.system.level : 0;
  const ability = combatAbilities(actor).find(a => a.id === form.ability && !a.waiting);
  const manual = Number(form.manual) || 0;
  const advantages = [];
  const hindrances = [];
  if ( form.inspiration ) advantages.push("ULTRA.Shot.reason.inspiration");
  if ( form.attribute ) advantages.push(actor.items.get(form.attribute)?.name ?? "ULTRA.Shot.reason.attribute");
  if ( ability?.advantage ) advantages.push(ability.name);
  for ( let i = 0; i < Math.abs(manual); i++ ) (manual > 0 ? advantages : hindrances).push("ULTRA.Shot.reason.gm");
  return {
    weapon: weapon.system,
    distance: Number(form.distance) || 0,
    cover: form.cover || "none",
    crouched: !!form.crouched,
    elevation: Number(form.elevation) || 0,
    moving: !!form.moving,
    reaction: !!form.reaction,
    mode: form.mode || undefined,
    advantages, hindrances,
    bonuses: ability?.chance ? [{ label: ability.name, value: ability.chance }] : [],
    shooter: {
      aim: actor.system.combat.aim + (ULTRA.rules.aimPerDomain * domainLevel),
      moved: actor.system.turn.moved > 0,
      suppressed: actor.statuses.has("suppressed"),
      fx: actor.system.fx
    },
    target: { defense: target?.system.combat?.defense ?? 0, prone: !!target?.statuses.has("prone") }
  };
}

/** Rows of the chance breakdown for the window and the chat card. */
export function describeShot(shot, { actor, form } = {}) {
  const say = key => (game.i18n.has(key) ? game.i18n.localize(key) : key);
  const domain = actor?.items.get(form?.domain);
  const rows = shot.parts.filter(p => p.key !== "advantage").map(p => {
    let label = p.data?.label ? say(p.data.label) : t(`Shot.part.${p.key}`, { n: shot.distance });
    if ( (p.key === "aim") && (domain?.type === "domain") ) label += ` (${t("Shot.withDomain", { name: domain.name, n: domain.system.level })})`;
    return { label, value: p.value };
  });
  if ( shot.advantages.length || shot.hindrances.length ) {
    const list = (key, reasons) => (reasons.length ? `${t(`Shot.part.${key}`)}: ${reasons.map(say).join(", ")}` : "");
    rows.push({
      label: [list("advantage", shot.advantages), list("hindrance", shot.hindrances)].filter(Boolean).join("; "),
      value: shot.net * ULTRA.rules.advantage
    });
  }
  return rows.map(r => ({ ...r, text: signed(r.value) }));
}

/** Expected damage of one shot by quality, for the preview. */
function damagePreview(shot, target) {
  const hit = multiplier => (target?.system.health
    ? applyHits(target.hitTarget, [{ raw: shot.damage * multiplier, absorb: shot.absorb }]).damage
    : Math.max(0, Math.round((shot.damage * multiplier) - shot.absorb)));
  const R = ULTRA.rules;
  return { crit: hit(R.critMultiplier), body: hit(1), graze: hit(R.grazeMultiplier) };
}

/** Chance of the main weapon against a token, for the hover line. Null when it makes no sense. */
export function quickShot(actor, targetToken) {
  const weapon = actor?.mainWeapon;
  const token = tokenOf(actor);
  if ( !weapon || !token || !targetToken?.actor?.system.health || (token === targetToken) ) return null;
  const scene = sceneDefaults(token, targetToken);
  const form = { ...scene, crouched: scene.cover !== "none", domain: actor.system.lastDomain };
  const shot = computeShot(shotInput(actor, weapon, targetToken.actor, form));
  return { shot, weapon, damage: damagePreview(shot, targetToken.actor) };
}

/* ---------------------------------------------------------------- */
/*  Window                                                            */
/* ---------------------------------------------------------------- */

/**
 * Open the shot window and shoot.
 * @param {Actor} actor
 * @param {object} [options]
 * @param {string} [options.weapon]     weapon id, the main weapon by default
 * @param {TokenDocument} [options.target]  the user's target by default
 * @param {"overwatch"|"suppressed"} [options.reaction]  out of turn, at a running target
 * @param {number} [options.distance]   distance measured on the way, for reactions
 * @param {object} [options.form]       choices made in advance: no window, the scene fills in the rest
 * @param {boolean} [options.apply]     apply the damage without the button, whatever the setting says
 */
export async function shoot(actor, { weapon: weaponId, target, reaction = null, distance, form: ready = null, apply = false } = {}) {
  const weapon = actor.items.get(weaponId) ?? actor.mainWeapon;
  if ( !weapon ) return warn("noWeapon", { name: actor.name });
  if ( !actor.canAct ) return warn(actor.system.condition === "dead" ? "dead" : "dying", { name: actor.name });
  if ( weapon.system.ammo.value < 1 ) return warn("noAmmo", { name: weapon.name });
  target ??= currentTarget();
  if ( !target ) return null;
  if ( !target.actor?.system.health ) return warn("badTarget", { name: target.name });
  const token = tokenOf(actor);
  if ( !token ) return warn("noToken", { name: actor.name });
  if ( token === target ) return warn("selfTarget");

  const form = ready ? { ...sceneForm(actor, token, target, { reaction, distance }), ...ready } : await promptShot({ actor, weapon, token, target, reaction, distance });
  if ( !form ) return null;
  return performShot({ actor, weapon, token, target, reaction, apply, form: { ...form, ...outOfTurn(reaction) } });
}

/** What the window would show before the shooter touches anything. */
export function sceneForm(actor, token, target, { reaction = null, distance } = {}) {
  const scene = sceneDefaults(token, target, { reaction: !!reaction, distance });
  return { ...scene, crouched: scene.cover !== "none", domain: actor.system.lastDomain, manual: 0 };
}

/** A reaction always catches a running target. */
const outOfTurn = reaction => ({ reaction: !!reaction, moving: !!reaction });

async function promptShot({ actor, weapon, token, target, reaction, distance }) {
  const scene = sceneDefaults(token, target, { reaction: !!reaction, distance });
  const domains = actor.items.filter(i => i.type === "domain").sort((a, b) => a.sort - b.sort);
  const feature = ULTRA.weaponFeatures[weapon.system.feature];
  const content = await renderTemplate("systems/ultra/templates/apps/shot-dialog.hbs", {
    shooter: { name: token.name, img: actor.img }, target: { name: target.name, img: target.actor.img },
    weapon: { name: weapon.name, img: weapon.img, ammo: weapon.system.ammo, limit: weapon.system.limit },
    reaction: reaction ? t(`Shot.${reaction}`) : null,
    scene,
    domains: domains.map(d => ({ id: d.id, name: d.name, level: d.system.level, selected: d.id === actor.system.lastDomain })),
    covers: Object.entries(ULTRA.cover).map(([id, c]) => ({ id, label: t(`Cover.${id}`) || c.label, hint: game.i18n.localize(c.hint), icon: c.icon, checked: id === scene.cover, absorb: c.absorb })),
    marked: scene.coverTile,
    elevations: [1, 0, -1].map(v => ({ value: v, label: t(`Shot.elevation.${v}`), checked: v === scene.elevation })),
    abilities: combatAbilities(actor).map(a => ({ id: a.id, name: a.name, disabled: a.waiting > 0, note: abilityNote(a) })),
    attributes: actor.items.filter(i => i.type === "attribute").map(i => ({ id: i.id, name: i.name })),
    inspiration: actor.system.inspiration.value,
    manual: [2, 1, 0, -1, -2].map(v => ({ value: v, label: t(`Shot.manual.${v}`), selected: v === 0 }))
  });

  const read = root => {
    const data = new foundry.applications.ux.FormDataExtended(root).object;
    return { ...data, ...outOfTurn(reaction), coverTile: data.cover === scene.cover ? scene.coverTile : null };
  };
  const refresh = async root => {
    // Before reading: a disabled field is not in the form data.
    const crouch = root.querySelector("[name=crouched]");
    if ( crouch ) crouch.disabled = root.querySelector("[name=cover]:checked")?.value === "none";
    const form = read(root);
    const shot = computeShot(shotInput(actor, weapon, target.actor, form));
    const preview = root.querySelector("[data-preview]");
    aim.update({ chance: shot.chance, flank: shot.flank, cover: shot.cover }, { reaction });
    if ( preview ) preview.innerHTML = await renderTemplate("systems/ultra/templates/apps/shot-preview.hbs", shotView(shot, {
      rows: describeShot(shot, { actor, form }), damage: damagePreview(shot, target.actor)
    }));
    for ( const b of root.querySelectorAll("button[data-action=shoot], button[data-action=mode]") ) b.disabled = !shot.possible;
  };

  const buttons = [{
    action: "shoot", icon: "fa-solid fa-crosshairs", default: true,
    label: t("Shot.shoot", { n: reaction ? 0 : ULTRA.rules.apCost.shoot }),
    callback: (event, button) => read(button.form)
  }];
  if ( feature?.mode && !reaction ) buttons.push({
    action: "mode", icon: "fa-solid fa-fan",
    label: t("Shot.mode", { name: game.i18n.localize(feature.label), n: Math.min(feature.shots, weapon.system.ammo.value), chance: minus(feature.chance) }),
    callback: (event, button) => ({ ...read(button.form), mode: weapon.system.feature })
  });
  buttons.push({ action: "cancel", label: game.i18n.localize("COMMON.Cancel") });

  const aim = aimPreview(token, target);
  const result = await DialogV2.wait({
    window: { title: t("Shot.title", { name: weapon.name }), icon: "fa-solid fa-crosshairs" },
    classes: ["vitruvium", "ultra-dialog", "ultra-shot"],
    position: { width: 480 },
    content, buttons, rejectClose: false,
    render: (event, dialog) => {
      const root = (dialog.element ?? dialog).querySelector("form") ?? dialog.form;
      if ( !root ) return;
      root.addEventListener("change", ev => {
        // Whoever stands behind cover crouches; without cover there is nothing to crouch behind.
        if ( ev.target.name === "cover" ) root.querySelector("[name=crouched]").checked = ev.target.value !== "none";
        refresh(root);
      });
      root.addEventListener("input", ev => { if ( ev.target.type === "number" ) refresh(root); });
      refresh(root);
    }
  }).finally(() => aim.close());
  return (result && (result !== "cancel")) ? result : null;
}

function abilityNote(a) {
  const bits = [];
  if ( a.chance ) bits.push(signed(a.chance));
  if ( a.advantage ) bits.push(t("Shot.part.advantage"));
  if ( a.ap ) bits.push(t("Unit.ap", { n: a.ap }));
  if ( a.waiting ) bits.push(t("Shot.waiting", { n: a.waiting }));
  return bits.join(", ");
}

/** Numbers and the d100 strip, shared by the window and the chat card. */
export function shotView(shot, extra = {}) {
  const z = shot.zones;
  return {
    ...extra,
    possible: shot.possible, chance: shot.chance, crit: z.crit, guaranteed: shot.guaranteed, raw: shot.raw,
    distance: shot.distance, band: t(`Shot.band.${shot.band}`), flank: shot.flank,
    zones: [["crit", z.crit], ["body", z.body], ["graze", z.graze], ["miss", z.miss]].filter(([, w]) => w > 0).map(([id, width]) => ({ id, width }))
  };
}

/* ---------------------------------------------------------------- */
/*  Roll                                                              */
/* ---------------------------------------------------------------- */

async function performShot({ actor, weapon, token, target, form, reaction, apply = false }) {
  const R = ULTRA.rules;
  const ability = combatAbilities(actor).find(a => (a.id === form.ability) && !a.waiting);
  if ( form.inspiration && (actor.system.inspiration.value < 1) ) return warn("noInspiration", { name: actor.name });
  if ( !await spend(actor, R.apCost.shoot + (ability?.ap ?? 0), { free: !!reaction }) ) return null;

  // Up to `shots` rounds for a fire mode, one otherwise. Stops when the target falls.
  const count = Math.min(weapon.system.ammo.value, form.mode ? (ULTRA.weaponFeatures[form.mode].shots ?? 1) : 1);
  const tile = form.coverTile ? target.parent.tiles.get(form.coverTile) : null;
  let cover = tile ? { tier: form.cover, durability: tile.flags.ultra.cover.durability ?? ULTRA.cover[form.cover].durability } : null;
  let state = target.actor.hitTarget;
  const rolls = [];
  const shots = [];
  let first = null;
  for ( let i = 0; i < count; i++ ) {
    const input = shotInput(actor, weapon, target.actor, { ...form, cover: cover?.tier ?? form.cover, crouched: form.crouched && (cover?.tier !== "none") });
    const shot = computeShot(input);
    first ??= shot;
    const roll = await new Roll("1d100").evaluate();
    rolls.push(roll);
    const result = resolveRoll(shot, roll.total);
    const entry = { roll: roll.total, outcome: result.outcome, chance: shot.chance, crit: shot.crit, raw: result.damage, damage: 0, absorb: result.damage ? shot.absorb : 0, zones: shot.zones, cover: shot.cover, flank: shot.flank, coverDamage: 0 };
    if ( result.damage ) {
      const hit = applyHits(state, [{ raw: result.damage, absorb: shot.absorb }]);
      entry.damage = hit.damage;
      entry.armor = hit.armorAbsorbed;
      entry.down = hit.down;
      state = { ...state, cells: hit.cells, value: hit.value, armor: state.armor ? { ...state.armor, durability: hit.armorDurability } : null };
    }
    // Cover takes what it absorbed; half of the misses hit it as well.
    if ( cover && (cover.tier !== "none") ) {
      const struck = result.damage || ((Math.random() * 100) < R.coverMissHit);
      if ( struck ) {
        entry.coverDamage = shot.absorb;
        cover = damageCover(cover, shot.absorb);
      }
    }
    shots.push(entry);
    if ( entry.down ) break;
  }

  await weapon.update({ "system.ammo.value": weapon.system.ammo.value - shots.length });
  await actor.update({
    "system.lastWeapon": weapon.id,
    "system.lastDomain": form.domain || "",
    ...(form.inspiration ? { "system.inspiration.value": actor.system.inspiration.value - 1 } : {})
  });
  if ( ability?.cooldown && UltraCombat.fightOf(token) ) await startCooldown(actor, ability);
  if ( reaction === "overwatch" ) await actor.removeStatus("overwatch");
  if ( reaction === "suppressed" ) await runAsGM("suppressFired", { target: target.uuid, missed: shots.every(s => s.outcome === "miss") });

  const message = await postShot({ actor, weapon, token, target, form, reaction, shot: first, shots, rolls, tile });
  if ( (apply || game.settings.get("ultra", "autoApply")) && shots.some(s => s.raw || s.coverDamage) ) {
    // Health drops when the marker has stopped, not before.
    await shown(message);
    await runAsGM("applyShot", { message: message.id });
  }
  return message;
}

async function startCooldown(actor, ability) {
  const domain = actor.items.get(ability.domainId);
  const abilities = domain.system.toObject().abilities;
  abilities[ability.index].ready = game.combat.round + ability.cooldown;
  await domain.update({ "system.abilities": abilities });
}

async function postShot({ actor, weapon, token, target, form, reaction, shot, shots, rolls, tile }) {
  const content = await renderTemplate("systems/ultra/templates/chat/shot-card.hbs", {
    shooter: token.name, target: target.name, targetImg: target.texture?.src || target.actor.img,
    weapon: { name: weapon.name, img: weapon.img },
    reaction: reaction ? t(`Shot.${reaction}`) : null,
    mode: form.mode ? game.i18n.localize(ULTRA.weaponFeatures[form.mode].label) : null,
    ...shotView(shot, { rows: describeShot(shot, { actor, form }) }),
    cover: t(`Cover.${shot.cover}`),
    shots: shots.map(s => ({
      ...s,
      label: t(`Outcome.${s.outcome}`),
      math: s.raw ? [
        `${s.raw}`,
        s.absorb ? t("Shot.minusCover", { n: Math.min(s.absorb, s.raw) }) : "",
        s.armor ? t("Shot.minusArmor", { n: s.armor }) : ""
      ].filter(Boolean).join(" ") : "",
      damage: s.raw ? minus(s.damage) : null,
      coverText: s.coverDamage ? t("Shot.coverHit", { n: s.coverDamage }) : ""
    })),
    total: shots.reduce((n, s) => n + (s.damage ?? 0), 0),
    several: shots.length > 1,
    ammo: weapon.system.ammo
  });
  const Message = ChatMessage.implementation;
  return Message.create({
    speaker: Message.getSpeaker({ token: token.object, actor }),
    content, rolls, sound: CONFIG.sounds.dice,
    flags: { ultra: { shot: {
      shooter: token.uuid, target: target.uuid, tile: tile?.uuid ?? null, weapon: weapon.id, reaction, mode: form.mode ?? null,
      // chance, zones, cover, flank and damage are for the show of the roll, the rest is for applying.
      shots: shots.map(({ roll, outcome, raw, absorb, coverDamage, damage, chance, zones, cover, flank }) => ({ roll, outcome, raw, absorb, coverDamage, damage, chance, zones, cover, flank })),
      applied: null
    } } }
  }, { messageMode: game.settings.get("core", "messageMode") });
}
