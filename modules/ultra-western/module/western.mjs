/**
 * Ultra: Western. The setting adds one status and one action and shows how a setting module plugs in:
 * everything goes through CONFIG.ULTRA and game.ultra inside the "ultra.init" hook.
 */
const ID = "ultra-western";
const ADVENTURE = `${ID}.adventures`;
const t = (key, data) => game.i18n.format(`ULTRA_WESTERN.${key}`, data ?? {});
const isTied = actor => !!actor?.statuses.has("tied");

Hooks.once("ultra.init", ultra => {
  const { statuses, actions, rules } = CONFIG.ULTRA;
  statuses.tied = { name: "ULTRA_WESTERN.Status.tied", img: `modules/${ID}/assets/status/tied.svg`, order: 20 };
  actions.free = {
    label: "ULTRA_WESTERN.Action.free", icon: "fa-solid fa-link-slash", cost: () => rules.apCost.interact,
    show: actor => !isTied(actor) && ultra.actions.nearby(actor, isTied, false),
    run: free
  };
  ultra.defineOperation("untie", async ({ target }) => {
    const actor = (await fromUuid(target))?.actor;
    await actor?.removeStatus("tied");
    await actor?.setFlag(ID, "freed", true);
  });
  game.settings.register(ID, "offered", { scope: "world", config: false, type: Boolean, default: false });
});

/** Untie a neighbour: one action point. */
async function free(actor, given = null) {
  const { pickNeighbour, spend } = game.ultra.actions;
  const target = await pickNeighbour(actor, isTied, { self: false, target: given });
  if ( !target || !await spend(actor, CONFIG.ULTRA.rules.apCost.interact) ) return null;
  await game.ultra.runAsGM("untie", { target: target.uuid });
  return game.ultra.postCard("ULTRA_WESTERN.Card.free", {
    actor, icon: "fa-solid fa-link-slash", lines: [{ name: target.name, img: target.texture?.src, text: t("Card.freeText") }]
  });
}

/** A tied fighter stays where it is. The GM may still move the token by hand. */
Hooks.on("preMoveToken", token => {
  if ( !isTied(token.actor) || game.user.isGM ) return;
  ui.notifications.warn(t("Notify.tied", { name: token.name }));
  return false;
});

/* ---------------------------------------------------------------- */
/*  Computer fighters                                                 */
/* ---------------------------------------------------------------- */

/** Somebody untied in this fight: friends lead them out, enemies want them back. */
const isFreed = actor => !!actor?.getFlag(ID, "freed");

/**
 * What the AI has to know about hostages. Nobody shoots at a tied one, friends come to untie, the gang
 * stays near. Once free, the hostage runs to the exit of the scene and the friends keep close.
 */
Hooks.on("ultra.aiBoard", board => {
  const { me } = board;
  const w = CONFIG.ULTRA.ai;
  const exit = board.scene.regions.filter(r => r.flags?.[ID]?.exit).flatMap(r => board.cellsOf(r));
  for ( const unit of board.units ) {
    unit.captive = isTied(unit.actor);
    if ( (unit.state === "dead") || !(unit.captive || isFreed(unit.actor)) ) continue;
    if ( !unit.captive && (unit.state === "up") && exit.includes(unit.cell) ) board.over = t("Notify.saved", { name: unit.name });
    if ( unit === me ) {
      if ( exit.length ) board.pulls.push({ cell: exit, within: 0, value: w.pull * 2 });
      continue;
    }
    if ( !unit.captive ) unit.worth = 1.6;
    if ( unit.token.disposition !== me.token.disposition ) {
      // The gang holds the place and goes hunting only when somebody is close.
      board.pulls.push({ cell: unit.cell, within: Math.round((me.main?.effective ?? 4) * 0.7), value: w.pull * 0.35 });
      board.huntWeight = 0.3;
    }
    else if ( unit.captive ) {
      const friends = board.allies.filter(u => (u.state === "up") && u.weapons.length);
      const nearest = friends.every(f => board.distance(f.cell, unit.cell) >= board.distance(me.cell, unit.cell));
      board.tasks.push({ target: unit, value: w.task, cost: CONFIG.ULTRA.rules.apCost.interact, run: free });
      board.pulls.push({ cell: unit.cell, within: 1, value: w.pull * (nearest ? 0.5 : 0.12) });
      if ( nearest ) board.huntWeight = 0.3;
    }
    else board.pulls.push({ cell: unit.cell, within: 7, value: w.pull * 0.5 });
  }
});

/* ---------------------------------------------------------------- */
/*  First start: offer the ready fight                                */
/* ---------------------------------------------------------------- */

const openAdventure = async () => {
  const [adventure] = await game.packs.get(ADVENTURE).getDocuments();
  return adventure?.sheet.render(true);
};

Hooks.once("ultra.ready", async () => {
  if ( (game.user !== game.users.activeGM) || game.settings.get(ID, "offered") ) return;
  await game.settings.set(ID, "offered", true);
  await game.ultra.postCard("ULTRA_WESTERN.Card.offer", {
    icon: "fa-solid fa-hat-cowboy", whisper: [game.user.id], flags: { westernOffer: true }, lines: [{ text: t("Card.offerText") }]
  });
});

Hooks.on("renderChatMessageHTML", (message, html) => {
  if ( !message.flags?.ultra?.westernOffer || !game.user.isGM ) return;
  const button = document.createElement("button");
  button.type = "button";
  button.className = "uc-button";
  button.textContent = t("Card.open");
  button.addEventListener("click", openAdventure);
  html.querySelector(".ultra-card")?.append(button);
});
