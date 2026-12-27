import { ULTRA } from "../config.mjs";
import { setTileCover } from "../combat/apply.mjs";

/** Buttons on the tile HUD that mark a tile as cover: none, light, half, full. */
export function registerTileHud() {
  Hooks.on("renderTileHUD", (hud, element) => {
    const tile = hud.object?.document;
    const column = (element instanceof HTMLElement ? element : element?.[0])?.querySelector(".col.left");
    if ( !tile || !column || !game.user.isGM || column.querySelector(".ultra-cover-mark") ) return;
    const current = tile.flags.ultra?.cover?.tier ?? "none";
    for ( const [tier, config] of Object.entries(ULTRA.cover) ) {
      const button = document.createElement("button");
      button.type = "button";
      button.className = `control-icon ultra-cover-mark${tier === current ? " active" : ""}`;
      button.dataset.tooltip = game.i18n.format("ULTRA.TileHud.mark", { tier: game.i18n.localize(config.label) });
      const icon = document.createElement("i");
      icon.className = config.icon;
      button.append(icon);
      button.addEventListener("click", async event => {
        event.preventDefault();
        event.stopPropagation();
        if ( tier === "none" ) await tile.update({ "flags.ultra.cover": _del, alpha: 1 });
        else await setTileCover(tile, { tier });
        hud.render();
      });
      column.append(button);
    }
  });
}
