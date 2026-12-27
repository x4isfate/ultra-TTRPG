import "./early.mjs";
import "../core/module/vitruvium.mjs";
import "../core/dice/scripts/dsn.mjs";

import { ULTRA } from "./config.mjs";
import { UltraActor, statusEffectId } from "./documents/actor.mjs";
import { UltraItem } from "./documents/item.mjs";
import { UltraCombat } from "./documents/combat.mjs";
import { UltraCharacterModel, UltraNpcModel } from "./data/actor-models.mjs";
import { ArmorModel, GearModel, UltraDomainModel, WeaponModel } from "./data/item-models.mjs";
import { registerUltraDiceGuard } from "./dice/guard.mjs";
import { registerQueries, runAsGM, defineOperation } from "./combat/relay.mjs";
import * as actions from "./combat/actions.mjs";
import { shoot, quickShot } from "./combat/shot.mjs";
import { throwGrenade } from "./combat/grenade.mjs";
import { registerChatHooks } from "./combat/cards.mjs";
import { registerMovementHooks } from "./combat/reactions.mjs";
import { computeShot, resolveRoll } from "./rules/shot.mjs";
import UltraActorSheet from "./sheets/actor-sheet.mjs";
import { UltraDomainSheet, UltraGearSheet } from "./sheets/item-sheet.mjs";
import VitruviumActorSheet from "../core/module/sheets/actor-sheet.mjs";
import VitruviumItemSheet from "../core/module/sheets/item-sheet.mjs";
import FighterPanel, { registerPanelHooks } from "./apps/hud.mjs";
import UltraTokenRuler from "./canvas/ruler.mjs";
import { registerTileHud } from "./canvas/tile-hud.mjs";
import { importCharacter, registerImportButton, toActorData } from "./import.mjs";
import { postCard } from "./chat.mjs";
import { registerFx } from "./fx/index.mjs";
import { idle, play, registerAi, setComputer } from "./ai/runner.mjs";
import { registerAiSwitch } from "./ai/switch.mjs";

const TEMPLATES = [
  "parts/cells", "parts/zones",
  "actor/vitals", "actor/tab-combat",
  "item/gear-sheet", "item/abilities",
  "apps/shot-dialog", "apps/shot-preview", "apps/hud",
  "chat/event", "chat/shot-card", "chat/blast-card", "chat/reaction-card"
].map(path => `systems/ultra/templates/${path}.hbs`);

/** The core registers its own "init" hook first, so everything here may replace what it set. */
Hooks.once("init", () => {
  console.log("Ultra | init");
  ULTRA.actions = actions.ACTIONS;
  CONFIG.ULTRA = ULTRA;

  CONFIG.Actor.documentClass = UltraActor;
  CONFIG.Item.documentClass = UltraItem;
  CONFIG.Combat.documentClass = UltraCombat;
  Object.assign(CONFIG.Actor.dataModels, { character: UltraCharacterModel, npc: UltraNpcModel });
  Object.assign(CONFIG.Item.dataModels, { domain: UltraDomainModel, weapon: WeaponModel, armor: ArmorModel, gear: GearModel });
  const attributes = { bar: ["health", "ap", "inspiration"], value: ["initiative"] };
  CONFIG.Actor.trackableAttributes = { character: attributes, npc: attributes };

  // d100 + 5 × Attention, rolled once per fight.
  CONFIG.Combat.initiative = { formula: "1d100 + @initiative", decimals: 0 };
  registerUltraDiceGuard();
  registerQueries();

  const DSC = foundry.applications.apps.DocumentSheetConfig;
  DSC.unregisterSheet(Actor, "ultra", VitruviumActorSheet);
  DSC.registerSheet(Actor, "ultra", UltraActorSheet, { types: ["character", "npc"], makeDefault: true, label: "ULTRA.Sheet.actor" });
  DSC.unregisterSheet(Item, "ultra", VitruviumItemSheet, { types: ["domain"] });
  DSC.registerSheet(Item, "ultra", UltraDomainSheet, { types: ["domain"], makeDefault: true, label: "ULTRA.Sheet.item" });
  DSC.registerSheet(Item, "ultra", UltraGearSheet, { types: ["weapon", "armor", "gear"], makeDefault: true, label: "ULTRA.Sheet.item" });

  CONFIG.Token.rulerClass = UltraTokenRuler;

  registerSettings();
  registerChatHooks();
  registerMovementHooks();
  registerTileHud();
  registerImportButton();
  registerFx();
  registerAi();
  registerAiSwitch();
  foundry.applications.handlebars.loadTemplates(TEMPLATES);

  const panel = new FighterPanel();
  registerPanelHooks(panel);

  /** Public API for macros and setting modules. */
  game.ultra = {
    config: ULTRA, actions, shoot, quickShot, throwGrenade, postCard,
    computeShot, resolveRoll,
    defineOperation, runAsGM,
    importCharacter, toActorData,
    /** Computer fighters: play() takes the current turn, idle() waits until nobody is acting. */
    ai: { play: () => play(game.combat), idle, setComputer },
    panel,
    apps: { UltraActorSheet, UltraDomainSheet, UltraGearSheet, FighterPanel }
  };
  Hooks.callAll("ultra.init", game.ultra);
});

/** Modules have added their statuses in "init" by now. */
Hooks.once("setup", () => {
  CONFIG.statusEffects = Object.fromEntries(Object.entries(ULTRA.statuses).map(([id, s]) => [id, {
    ...s, id, _id: statusEffectId(id), showIcon: CONST.ACTIVE_EFFECT_SHOW_ICON.ALWAYS
  }]));
  CONFIG.specialStatusEffects.DEFEATED = "dead";
});

Hooks.once("ready", () => {
  document.body.classList.add("ultra-system");
  Hooks.callAll("ultra.ready", game.ultra);
});

function registerSettings() {
  const setting = (key, scope, value, onChange) => game.settings.register("ultra", key, {
    name: `ULTRA.Settings.${key}`, hint: `ULTRA.Settings.${key}Hint`, scope, config: true, type: Boolean, default: value, onChange
  });
  setting("autoApply", "world", false);
  setting("trackMovement", "world", true);
  setting("hud", "client", true, () => game.ultra.panel.refresh());
  game.settings.register("ultra", "rollShow", {
    name: "ULTRA.Settings.rollShow", hint: "ULTRA.Settings.rollShowHint", scope: "client", config: true, type: String, default: "full",
    choices: { full: "ULTRA.Settings.rollShowFull", fast: "ULTRA.Settings.rollShowFast", off: "ULTRA.Settings.rollShowOff" }
  });
  game.settings.register("ultra", "aiPace", {
    name: "ULTRA.Settings.aiPace", hint: "ULTRA.Settings.aiPaceHint", scope: "world", config: true, type: Number, default: 800,
    range: { min: 200, max: 3000, step: 100 }
  });
}
