/** Runs the real system in the browser on the fake Foundry from tests/fake and draws its windows. */
import { base, createIn, env, registerHelpers } from "/tests/fake/foundry.mjs";

const text = async p => (await fetch(p.startsWith("systems/") ? `/${p}` : p)).text();
const deepMerge = (a, b) => { for ( const [k, v] of Object.entries(b) ) a[k] = v && typeof v === "object" ? deepMerge(a[k] ?? {}, v) : v; return a; };
const lang = new URLSearchParams(location.search).get("lang") ?? "ru";
for ( const p of [`core/lang/${lang}.json`, `lang/${lang}.json`] ) deepMerge(env.lang, JSON.parse(await text(`systems/ultra/${p}`)));
env.lang.COMMON = { Cancel: lang === "ru" ? "Отмена" : "Cancel" };
env.loadText = text;
registerHelpers(Handlebars);
document.head.append(Object.assign(document.createElement("base"), { href: "/" }));

/** Real form values, as FormDataExtended gives them. */
env.readForm = form => {
  const out = {};
  for ( const el of form.elements ) {
    if ( !el.name || el.disabled ) continue;
    if ( el.type === "radio" ) { if ( el.checked ) out[el.name] = el.value; }
    else if ( el.type === "checkbox" ) out[el.name] = el.checked;
    else if ( el.type === "number" ) out[el.name] = el.value === "" ? null : Number(el.value);
    else out[el.name] = el.value;
  }
  return out;
};

function frame(title, classes, tag = "div") {
  const el = document.createElement(tag);
  el.className = `application window ${classes.join(" ")}`;
  el.innerHTML = '<header class="window-header"><h1 class="window-title" style="font-size:14px;margin:0"></h1></header>';
  el.querySelector("h1").textContent = title;
  return el;
}

env.mount = async app => {
  const html = await app.renderHTML();
  await app._preRender({}, {});
  let el = app.element;
  if ( app.options.window?.frame === false ) {
    el ??= document.createElement(app.options.tag);
    el.id = app.options.id; el.className = ["application", ...app.options.classes].join(" ");
    el.innerHTML = html;
  }
  else {
    el ??= frame(app.document?.name ?? "", app.options.classes, "form");
    Object.assign(el.style, { width: `${app.options.position.width}px`, height: `${app.options.position.height}px` });
    el.querySelector(".window-content")?.remove();
    const content = document.createElement("div");
    content.className = "window-content standard-form";
    content.innerHTML = html;
    el.append(content);
  }
  if ( !app.element ) {
    el.addEventListener("click", ev => {
      const target = ev.target.closest("[data-action]");
      if ( target?.dataset.action === "tab" ) return app.changeTab?.(target.dataset.tab, target.dataset.group);
      app.options.actions[target?.dataset.action]?.call(app, ev, target);
    });
  }
  app.element = el;
  if ( !el.isConnected ) document.body.append(el);
  app._onRender({}, {});
  return app;
};

env.dialog = options => new Promise(resolve => {
  const el = frame(options.window.title, ["dialog", ...(options.classes ?? [])]);
  Object.assign(el.style, { width: `${options.position?.width ?? 400}px`, left: "40px", top: "20px", zIndex: 5 });
  const form = document.createElement("form");
  form.className = "window-content dialog-form standard-form";
  form.innerHTML = `<div class="dialog-content standard-form">${options.content}</div><footer class="form-footer"></footer>`;
  const buttons = options.buttons ?? [{ action: "yes", label: "Да", callback: () => true }, { action: "no", label: "Нет", callback: () => false }];
  for ( const b of buttons ) {
    const btn = document.createElement("button");
    btn.type = "button"; btn.dataset.action = b.action; btn.className = b.default ? "default" : "";
    btn.innerHTML = `${b.icon ? `<i class="${b.icon}"></i> ` : ""}<span>${b.label}</span>`;
    btn.addEventListener("click", ev => { const r = b.callback ? b.callback(ev, Object.assign(btn, {})) : b.action; el.remove(); resolve(r); });
    form.querySelector("footer").append(btn);
  }
  el.append(form);
  document.body.append(el);
  options.render?.({}, { element: el });
});

Object.defineProperty(foundry.applications.apps, "ready", { value: true });
const map = new URLSearchParams(location.search).has("map") ? await import("/tools/preview/map.mjs") : null;
if ( map ) await import("/modules/ultra-western/module/western.mjs");
await import("/systems/ultra/module/ultra.mjs");
for ( const hook of ["init", "setup"] ) await Hooks.callAsync(hook);

const chat = document.createElement("div");
chat.id = "chat";
document.body.append(chat);
Hooks.on("createChatMessage", message => draw(message));
Hooks.on("updateChatMessage", message => draw(message));
function draw(message) {
  const li = document.getElementById(message.id) ?? chat.appendChild(Object.assign(document.createElement("div"), { id: message.id, className: "chat-message" }));
  li.dataset.messageId = message.id;
  li.innerHTML = `<div class="message-content">${message.content}</div>`;
  Hooks.callAll("renderChatMessageHTML", message, li);
}

if ( map ) {
  const scene = await map.openRanch();
  globalThis.preview = { env, scene, chat, film: map.film, look: map.look, token: name => scene.tokens.find(t => t.name.includes(name)) };
}
else await smallScene();
globalThis.previewReady = true;

/** Two fighters eight hexes apart. */
async function smallScene() {
  const scene = await createIn("Scene", { name: "Test", grid: { size: 100 } }, null);
  game.scenes.set(scene.id, scene);
  canvas.scene = scene;
  async function put(name, at, type, chars, items, icon) {
    const actor = await base.Actor.implementation.create({ name, type, img: icon, items, system: { characteristics: Object.fromEntries(Object.entries(chars).map(([k, value]) => [k, { value }])) } });
    const { x, y } = scene.grid.getTopLeftPoint({ i: at[1], j: at[0] });
    const [token] = await scene.createEmbeddedDocuments("Token", [{ name, actorId: actor.id, x, y, width: 1, height: 1, elevation: 0, disposition: type === "character" ? 1 : -1, texture: { src: icon } }]);
    return { actor, token };
  }
  const icon = kind => `systems/ultra/assets/gear/${kind}.svg`;
  const weapon = (name, damage, effective, ammo, more = {}) => ({ type: "weapon", name, img: icon("weapon"), system: { damage, effective, ammo: { value: ammo, max: ammo }, ...more } });
  const hero = await put("Помощница Мэй", [2, 2], "character", { physique: 2, movement: 3, attention: 3, thinking: 1, influence: 2, will: 2 }, [
    weapon("Скофилд", 50, 7, 6, { feature: "fan" }), weapon("Шарпс", 105, 28, 1, { feature: "brace", twoHanded: true, equipped: false }),
    { type: "armor", name: "Кожаный плащ", img: icon("armor"), system: { absorb: 10, durability: { value: 20, max: 30 } } },
    { type: "gear", name: "Осколочная граната", img: icon("frag"), system: { kind: "frag" } }, { type: "gear", name: "Шприц", img: icon("syringe"), system: { kind: "syringe" } }, { type: "gear", name: "Бинт", img: icon("bandage"), system: { kind: "bandage", quantity: 2 } },
    { type: "domain", name: "Стрелок", img: icon("weapon"), system: { level: 2, abilities: [{ name: "Навскидку", chance: 10, ap: 0, cooldown: 2 }, { name: "Второе дыхание", description: "По слову мастера" }] } },
    { type: "attribute", name: "Меткий глаз" }
  ], "/systems/ultra/assets/logo.svg");
  const enemy = await put("Главарь Ривз", [8, 2], "npc", { physique: 2, movement: 1, attention: 2 }, [weapon("Винчестер", 80, 20, 4, { twoHanded: true })], "/systems/ultra/assets/gear/weapon.svg");
  await hero.actor.update({ "system.inspiration.value": 3, "system.lastDomain": hero.actor.items.find(i => i.type === "domain").id });
  await hero.actor.takeDamage(60);
  const combat = await createIn("Combat", { scene: scene.id }, null);
  game.combat = combat;
  await combat.createEmbeddedDocuments("Combatant", [hero, enemy].map((f, i) => ({ tokenId: f.token.id, initiative: 50 - i })));
  await combat.startCombat();
  game.user.targets.add(enemy.token.object);

  const sheetFor = doc => new (foundry.applications.apps.DocumentSheetConfig.sheets.find(s => (s.doc === doc.documentName) && s.types.includes(doc.type)).cls)({ document: doc });
  globalThis.preview = { env, scene, hero, enemy, combat, chat, sheetFor };
}
