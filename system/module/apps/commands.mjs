import { overwatch, reload, suppress, treat } from "../combat/actions.mjs";
import { throwGrenade } from "../combat/grenade.mjs";
import { shoot } from "../combat/shot.mjs";

/** Commands of buttons with data-command, the same on the sheet and on the fighter panel. */
export const COMMANDS = {
  shoot: (actor, id) => shoot(actor, { weapon: id }),
  reload,
  overwatch,
  suppress,
  use: (actor, id) => {
    const action = actor.items.get(id)?.system.config?.action;
    if ( action === "throw" ) return throwGrenade(actor, id);
    return action === "treat" ? treat(actor, id) : null;
  },
  action: (actor, id) => CONFIG.ULTRA.actions[id]?.run(actor)
};

export async function runCommand(actor, target) {
  if ( !actor?.isOwner ) return null;
  const id = target.dataset.actionId ?? target.closest("[data-item-id]")?.dataset.itemId;
  target.disabled = true;
  try { return await COMMANDS[target.dataset.command]?.(actor, id); }
  finally { target.disabled = false; }
}
