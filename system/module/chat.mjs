/** Chat cards of Ultra. All cards use one template, so new events need only a title and lines. */

/**
 * Post a short card.
 * @param {string} title      i18n key
 * @param {object} options
 * @param {{name?: string, img?: string, text: string}[]} [options.lines]
 * @param {object} [options.titleData]
 * @param {string} [options.icon]       Font Awesome classes
 * @param {object} [options.flags]      stored in flags.ultra
 * @param {Actor} [options.actor]       speaker
 * @param {Roll[]} [options.rolls]
 * @param {string[]} [options.whisper]
 */
export async function postCard(title, { lines = [], titleData = {}, icon = "", flags = {}, actor = null, rolls = [], whisper = [] } = {}) {
  const content = await foundry.applications.handlebars.renderTemplate("systems/ultra/templates/chat/event.hbs", {
    title: game.i18n.format(title, titleData), icon, lines
  });
  const Message = ChatMessage.implementation;
  return Message.create({
    speaker: actor ? Message.getSpeaker({ actor }) : { alias: game.i18n.localize("ULTRA.Chat.speaker") },
    content, rolls, whisper,
    flags: { ultra: flags },
    ...(rolls.length ? { sound: CONFIG.sounds.dice } : {})
  });
}
