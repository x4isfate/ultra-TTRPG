import { runAsGM, defineOperation } from "./relay.mjs";
import { shoot } from "./shot.mjs";

/**
 * Live parts of chat cards: "Apply", "Undo" and "Shoot" buttons. The card text never changes,
 * only this block does, following the flags of the message.
 */
export function registerChatHooks() {
  Hooks.on("renderChatMessageHTML", (message, html) => {
    const data = message.flags?.ultra;
    if ( !data ) return;
    const slot = html.querySelector("[data-ultra-tools]");
    if ( !slot ) return;
    if ( data.shot ) decorateShot(message, slot, data.shot);
    else if ( data.blast ) decorateBlast(message, slot, data.blast);
    else if ( data.reaction ) decorateReaction(message, slot, data.reaction);
  });
}

const t = (key, data) => game.i18n.format(`ULTRA.${key}`, data ?? {});

function button(label, icon, run) {
  const b = document.createElement("button");
  b.type = "button";
  b.className = "uc-button";
  const i = document.createElement("i");
  i.className = icon;
  b.append(i, ` ${label}`);
  b.addEventListener("click", async ev => {
    ev.preventDefault();
    b.disabled = true;
    try { await run(); } finally { b.disabled = false; }
  });
  return b;
}

function note(text, css = "") {
  const p = document.createElement("p");
  p.className = `uc-result ${css}`;
  p.textContent = text;
  return p;
}

/** The GM and the owner of the target may apply damage. */
const mayApply = uuid => game.user.isGM || !!fromUuidSync(uuid)?.actor?.isOwner;

function decorateShot(message, slot, shot) {
  if ( !shot.shots.some(s => s.raw || s.coverDamage) ) return slot.remove();
  const nodes = [];
  const a = shot.applied;
  if ( a ) {
    if ( a.damage || shot.shots.some(s => s.raw) ) nodes.push(note(t("Card.applied", { n: a.damage, hp: a.hp, max: a.max })));
    if ( a.down ) nodes.push(note(t("Card.fell", { n: a.dying }), "down"));
    nodes.push(...tileNotes(a.tiles));
    if ( game.user.isGM ) nodes.push(button(t("Card.undo"), "fa-solid fa-rotate-left", () => runAsGM("undoShot", { message: message.id })));
  }
  else if ( mayApply(shot.target) ) nodes.push(button(t("Card.apply"), "fa-solid fa-check", () => runAsGM("applyShot", { message: message.id })));
  slot.replaceChildren(...nodes);
}

function decorateBlast(message, slot, blast) {
  const nodes = [];
  const a = blast.applied;
  if ( a ) {
    for ( const v of a.victims ) {
      const name = fromUuidSync(v.uuid)?.name ?? "?";
      nodes.push(note(v.lit ? t("Card.lit", { name }) : t("Card.blastDamage", { name, n: v.damage, hp: v.hp }), v.down ? "down" : ""));
    }
    nodes.push(...tileNotes(a.tiles));
    if ( !nodes.length ) nodes.push(note(t("Card.nobodyHurt")));
    if ( game.user.isGM ) nodes.push(button(t("Card.undo"), "fa-solid fa-rotate-left", () => runAsGM("undoBlast", { message: message.id })));
  }
  else if ( game.user.isGM ) nodes.push(button(t("Card.apply"), "fa-solid fa-check", () => runAsGM("applyBlast", { message: message.id })));
  slot.replaceChildren(...nodes);
}

/** What happened to marked cover: durability left or a lower tier. */
function tileNotes(tiles) {
  return (tiles ?? []).map(({ before, after }) => note(after.broken
    ? t("Card.coverBroken", { from: t(`Cover.${before.tier}`), to: t(`Cover.${after.tier}`) })
    : t("Card.coverLeft", { tier: t(`Cover.${after.tier}`), n: after.durability })));
}

function decorateReaction(message, slot, reaction) {
  const token = fromUuidSync(reaction.shooter);
  if ( reaction.done ) return slot.replaceChildren(note(t(`Card.reaction.${reaction.done}`)));
  if ( !token?.actor?.isOwner ) return slot.remove();
  slot.replaceChildren(
    button(t("Card.reaction.shoot"), "fa-solid fa-crosshairs", async () => {
      const target = await fromUuid(reaction.target);
      if ( !target ) return ui.notifications.warn(t("Notify.targetGone"));
      const result = await shoot(token.actor, { weapon: reaction.weapon, target, reaction: reaction.kind, distance: reaction.distance });
      if ( result ) await runAsGM("reactionDone", { message: message.id, done: "fired" });
    }),
    button(t("Card.reaction.skip"), "fa-solid fa-xmark", () => runAsGM("reactionDone", { message: message.id, done: "skipped" }))
  );
}

defineOperation("reactionDone", async ({ message, done }) => game.messages.get(message)?.update({ "flags.ultra.reaction.done": done }));
