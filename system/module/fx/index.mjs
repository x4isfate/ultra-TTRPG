import { ULTRA } from "../config.mjs";
import { centerOf } from "../combat/scene.mjs";
import { RollPanel } from "./panel.mjs";
import { aimLine, burst, COLORS, floatText, lob, ripple, tracer } from "./field.mjs";

/**
 * The show of a roll. Everyone who sees the chat card sees the same thing on their own screen: the show
 * starts from the card, so nothing is sent between the clients. The result in the card stays hidden
 * until the marker stops.
 */
const t = (key, data) => game.i18n.format(`ULTRA.${key}`, data ?? {});
const sleep = ms => new Promise(resolve => { setTimeout(resolve, ms); });

/** Milliseconds, the same as in the combat simulation. fan: every shot of a burst after the first. */
const PACE = {
  single: { before: 500, spins: 7, spin: 85, settle: 700, after: 1400 },
  fan: { before: 200, spins: 3, spin: 85, settle: 350, after: 900 }
};
const SPEEDS = { full: 1, fast: 0.45, off: 0 };

const panel = new RollPanel();
/** Cards that are being shown now: message id → promise. */
const playing = new Map();
let queue = Promise.resolve();

const speed = () => SPEEDS[game.settings.get("ultra", "rollShow")] ?? 1;
const calm = () => !!globalThis.matchMedia?.("(prefers-reduced-motion: reduce)").matches;

/** Resolves when this client has shown the card, at once when there is nothing to show. */
export const shown = message => playing.get(message?.id) ?? Promise.resolve();
/** Resolves when nothing is being shown. */
export const allShown = () => queue;

export function registerFx() {
  Hooks.on("createChatMessage", message => {
    const data = message.flags?.ultra;
    if ( data?.shot ) start(message, data.shot, playShot);
    else if ( data?.blast ) start(message, data.blast, playBlast);
  });
  Hooks.on("renderChatMessageHTML", (message, html) => { if ( playing.has(message.id) ) html.classList.add("ultra-rolling"); });
}

/** Cards on screen: the chat log and the pop-up next to it. */
const cardsOf = id => document.querySelectorAll(`[data-message-id="${id}"]`);

function start(message, data, play) {
  const factor = speed();
  if ( !factor || document.hidden || !canvas?.ready || (message.isContentVisible === false) || !panelRoom() ) return;
  const from = fromUuidSync(data.shooter);
  if ( (from?.parent ?? game.scenes.get(data.scene)) !== canvas.scene ) return;
  const show = queue.then(() => play(data, factor)).catch(error => console.error("Ultra | roll show", error)).then(() => {
    playing.delete(message.id);
    for ( const card of cardsOf(message.id) ) card.classList.remove("ultra-rolling");
  });
  queue = show;
  playing.set(message.id, show);
  for ( const card of cardsOf(message.id) ) card.classList.add("ultra-rolling");
}

/** The tests run the system without a page. */
const panelRoom = () => typeof document.createElement === "function";

/** Centre of a token if this user can see it. */
function visible(token) {
  if ( !token || (token.object && !token.object.visible && !game.user.isGM) ) return null;
  return centerOf(token);
}

async function playShot(shot, factor) {
  const [shooter, target] = [fromUuidSync(shot.shooter), fromUuidSync(shot.target)];
  if ( !shooter || !target ) return;
  const from = visible(shooter);
  const to = visible(target);
  const still = calm();
  const several = shot.shots.length > 1;
  const aim = to ? aimLine(from, to) : null;
  try {
    for ( const [i, one] of shot.shots.entries() ) {
      const pace = PACE[several ? "fan" : "single"];
      const note = [
        shot.reaction ? t(`Shot.${shot.reaction}`) : null,
        shot.mode ? game.i18n.localize(ULTRA.weaponFeatures[shot.mode]?.label ?? "") : null,
        several ? `${i + 1}/${shot.shots.length}` : null
      ].filter(Boolean).join(" · ");
      panel.show({ title: `${shooter.name} → ${target.name}`, note, chance: one.chance, zones: one.zones, waiting: t("Fx.rolling") });
      aim?.update({ chance: one.chance, flank: one.flank, cover: coverText(one, shot) });
      await sleep(pace.before * factor);
      if ( !still ) for ( let n = 0; n < pace.spins; n++ ) {
        panel.mark(1 + Math.floor(Math.random() * 100));
        await sleep(pace.spin * factor);
      }
      panel.mark(one.roll, { settle: true });
      await sleep(pace.settle * factor);
      panel.verdict(verdictText(one), one.outcome);
      panel.hide(pace.after * factor);

      if ( from && to && !still ) await tracer(from, to, { outcome: one.outcome, duration: 240 * Math.max(factor, 0.6) });
      aim?.quiet();
      if ( to ) {
        if ( one.outcome === "miss" ) floatText(to, t("Outcome.miss"), "#b9b4b6", { size: 30 });
        else {
          const crit = one.outcome === "crit";
          if ( !still ) ripple(to, { color: crit ? COLORS.crit : COLORS.shot });
          floatText(to, crit ? t("Fx.crit", { n: one.damage }) : `−${one.damage}`, crit ? "#ff3d77" : "#ffffff", { size: crit ? 54 : 44 });
        }
      }
      await sleep((several ? 250 : 350) * factor);
    }
  }
  finally { aim?.close(); }
}

export const coverText = (view, { reaction } = {}) => (reaction || view.moving ? t("Fx.running") : view.flank ? t("Fx.flank") : t("Fx.cover", { tier: t(`Cover.${view.cover}`).toLowerCase() }));

function verdictText({ roll, outcome, damage }) {
  if ( outcome === "miss" ) return t("Fx.miss", { roll });
  return t("Fx.hit", { roll, outcome: t(`Outcome.${outcome}`).toLowerCase(), n: damage });
}

async function playBlast(blast, factor) {
  if ( calm() ) return;
  const from = visible(fromUuidSync(blast.shooter));
  const color = blast.kind === "molotov" ? COLORS.fire : COLORS.crit;
  const radius = (blast.radius + 0.5) * canvas.grid.size;
  if ( from ) await lob(from, blast.point, { radius, color, duration: 650 * Math.max(factor, 0.6) });
  await burst(blast.point, { radius, color, duration: 500 });
}

/** The line and the chance while the shot window is open. Only the shooter sees it. */
export function aimPreview(shooter, target) {
  if ( !speed() ) return { update() {}, close() {} };
  const line = aimLine(centerOf(shooter), centerOf(target));
  return { update: (view, options) => line.update({ chance: view.chance, flank: view.flank, cover: coverText(view, options) }), close: () => line.close() };
}
