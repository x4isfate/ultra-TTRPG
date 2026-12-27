import { ULTRA } from "../config.mjs";
import { damageCover } from "../rules/geometry.mjs";
import { defineOperation } from "./relay.mjs";
import { createFire } from "./fire.mjs";
import { distanceBetween } from "./scene.mjs";

/**
 * Applying the results of chat cards and taking them back. Runs on the active GM's client.
 * A card stores what it did (flags.ultra.*.applied), so the same hit can not be applied twice.
 */

/** Cards being worked on now: a second press, or the GM and the AI at once, must not hit twice. */
const busy = new Set();
const cardOperation = (name, run) => defineOperation(name, async data => {
  if ( busy.has(data.message) ) return;
  busy.add(data.message);
  try { return await run(data); }
  finally { busy.delete(data.message); }
});

/** Take durability off a cover tile. Returns the change for undo and for the card. */
async function hitTile(tile, damage) {
  const mark = tile?.flags?.ultra?.cover;
  if ( !mark || (mark.tier === "none") || !(damage > 0) ) return null;
  const before = { tier: mark.tier, durability: mark.durability ?? ULTRA.cover[mark.tier].durability };
  const after = damageCover(before, damage);
  await setTileCover(tile, after);
  return { uuid: tile.uuid, before, after };
}

/** Write a tier to a tile. A broken cover fades but stays on the map. */
export async function setTileCover(tile, { tier, durability }) {
  const images = tile.flags?.ultra?.cover?.images;
  await tile.update({
    "flags.ultra.cover.tier": tier,
    "flags.ultra.cover.durability": durability ?? ULTRA.cover[tier].durability,
    alpha: tier === "none" ? 0.35 : 1,
    ...(images?.[tier] ? { "texture.src": images[tier] } : {})
  });
}

async function undoTiles(changes) {
  for ( const c of changes ?? [] ) {
    const tile = await fromUuid(c.uuid);
    if ( tile ) await setTileCover(tile, c.before);
  }
}

cardOperation("applyShot", async ({ message: id }) => {
  const message = game.messages.get(id);
  const shot = message?.flags.ultra?.shot;
  if ( !shot || shot.applied ) return;
  const token = await fromUuid(shot.target);
  const actor = token?.actor;
  if ( !actor ) return ui.notifications.warn(game.i18n.localize("ULTRA.Notify.targetGone"));

  const undo = actor.combatSnapshot();
  const hits = shot.shots.filter(s => s.raw > 0);
  // A target that is already down takes no more damage: the shot is only marked as applied.
  const outcome = hits.length && actor.canAct ? await actor.applyHits(hits) : null;
  const tiles = [];
  if ( shot.tile ) {
    const change = await hitTileSeries(await fromUuid(shot.tile), shot.shots.map(s => s.coverDamage));
    if ( change ) tiles.push(change);
  }
  await message.update({ "flags.ultra.shot.applied": {
    damage: outcome?.damage ?? 0, armor: outcome?.armorAbsorbed ?? 0, hp: actor.system.health.value, max: actor.system.health.max,
    down: outcome?.down ?? false, dying: actor.system.health.dying, tiles, undo
  } });
});

/** Several blows in a row: every one works against the tier left by the previous one. */
async function hitTileSeries(tile, blows) {
  let change = null;
  for ( const blow of blows ) {
    const next = await hitTile(tile, blow);
    if ( next ) change = { ...next, before: change?.before ?? next.before };
  }
  return change;
}

cardOperation("undoShot", async ({ message: id }) => {
  const message = game.messages.get(id);
  const applied = message?.flags.ultra?.shot?.applied;
  if ( !applied ) return;
  const token = await fromUuid(message.flags.ultra.shot.target);
  if ( applied.undo ) await token?.actor?.restoreSnapshot(applied.undo);
  await undoTiles(applied.tiles);
  await message.update({ "flags.ultra.shot.applied": null });
});

/** Marked cover tiles within a radius, with the distance from the centre. */
function tilesAround(scene, point, radius) {
  return scene.tiles.filter(t => t.flags?.ultra?.cover && (t.flags.ultra.cover.tier !== "none"))
    .map(tile => ({ tile, distance: distanceBetween(point, tileCentre(tile), scene.grid) }))
    .filter(t => t.distance <= radius);
}

function tileCentre(tile) {
  if ( tile.object ) return { x: tile.object.center.x, y: tile.object.center.y };
  return { x: tile.x + (tile.width * (0.5 - (tile.texture?.anchorX ?? 0.5))), y: tile.y + (tile.height * (0.5 - (tile.texture?.anchorY ?? 0.5))) };
}

cardOperation("applyBlast", async ({ message: id }) => {
  const message = game.messages.get(id);
  const blast = message?.flags.ultra?.blast;
  if ( !blast || blast.applied ) return;
  const scene = game.scenes.get(blast.scene);
  if ( !scene ) return;
  const R = ULTRA.rules;
  const victims = [];
  for ( const v of blast.victims ) {
    const actor = (await fromUuid(v.uuid))?.actor;
    if ( !actor ) continue;
    const entry = { uuid: v.uuid, undo: actor.combatSnapshot(), damage: 0, lit: false, down: false };
    if ( blast.kind === "frag" ) {
      // Cover does not help against a blast, armor does.
      if ( !actor.canAct ) continue;
      const outcome = await actor.applyHits([{ raw: v.raw, absorb: 0 }]);
      Object.assign(entry, { damage: outcome.damage, down: outcome.down, armor: outcome.armorAbsorbed });
    } else {
      if ( (actor.system.condition === "dead") || actor.statuses.has("burning") ) continue;
      await actor.addStatus("burning");
      entry.lit = true;
    }
    entry.hp = actor.system.health.value;
    victims.push(entry);
  }

  const tiles = [];
  for ( const { tile, distance } of tilesAround(scene, blast.point, blast.radius) ) {
    const tier = tile.flags.ultra.cover.tier;
    // Fire eats light cover at once and does not touch stone.
    const damage = blast.kind === "frag"
      ? (distance === 0 ? blast.center : blast.ring)
      : { light: Infinity, half: R.fireCoverDamage }[tier] ?? 0;
    const change = await hitTile(tile, damage);
    if ( change ) tiles.push(change);
  }
  const region = blast.kind === "molotov" ? await createFire(scene, blast.point, { radius: blast.radius, rounds: R.fireRounds }) : null;
  await message.update({ "flags.ultra.blast.applied": { victims, tiles, region: region?.uuid ?? null } });
});

cardOperation("undoBlast", async ({ message: id }) => {
  const message = game.messages.get(id);
  const applied = message?.flags.ultra?.blast?.applied;
  if ( !applied ) return;
  for ( const v of applied.victims ) await (await fromUuid(v.uuid))?.actor?.restoreSnapshot(v.undo);
  await undoTiles(applied.tiles);
  if ( applied.region ) await (await fromUuid(applied.region))?.delete();
  await message.update({ "flags.ultra.blast.applied": null });
});

/** Tokens a grenade touches, with raw damage for a frag. */
export function blastVictims(tokens, { kind, center, ring }) {
  return tokens.map(({ token, distance }) => ({ uuid: token.uuid, name: token.name, img: token.texture?.src, distance, raw: kind === "frag" ? (distance === 0 ? center : ring) : 0 }));
}

