/**
 * Work on documents the player does not own (someone else's token, a cover tile, a chat card)
 * is done by the active GM. The player's client sends the name of an operation and its data.
 */
const operations = {};

/** Register an operation: an async function that gets plain JSON data. */
export function defineOperation(name, fn) {
  operations[name] = fn;
}

/** Run an operation here if this client is the active GM, otherwise ask the active GM. */
export async function runAsGM(name, data = {}) {
  const gm = game.users.activeGM;
  if ( !gm ) {
    ui.notifications.warn(game.i18n.localize("ULTRA.Notify.noGM"));
    return null;
  }
  if ( gm.isSelf ) return operations[name](data);
  return gm.query("ultra.run", { name, data }, { timeout: 15000 });
}

export function registerQueries() {
  CONFIG.queries["ultra.run"] = async ({ name, data }) => {
    if ( !game.user.isGM || !Object.hasOwn(operations, name) ) return null;
    return (await operations[name](data)) ?? null;
  };
}
