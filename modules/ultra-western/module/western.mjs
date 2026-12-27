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
  game.settings.register(ID, "offered", { scope: "world", config: false, type: Boolean, default: false });
});

/** Untie a neighbour: one action point. */
async function free(actor) {
  const { pickNeighbour, spend } = game.ultra.actions;
  const target = await pickNeighbour(actor, isTied, { self: false });
  if ( !target || !await spend(actor, CONFIG.ULTRA.rules.apCost.interact) ) return null;
  await game.ultra.runAsGM("removeStatus", { target: target.uuid, status: "tied" });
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
