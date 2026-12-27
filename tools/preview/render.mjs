/**
 * Pictures of the windows without Foundry: node tools/preview/render.mjs <output folder>
 * CHROME=/path/to/chrome picks a browser, LANG_CODE=en draws the English texts.
 */
import { mkdirSync, readFileSync } from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { chromium } from "playwright-core";
import { renderShow } from "./show.mjs";

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "../..");
const out = path.resolve(process.argv[2] ?? "dist/preview");
mkdirSync(out, { recursive: true });
const TYPES = { ".html": "text/html", ".mjs": "text/javascript", ".js": "text/javascript", ".css": "text/css", ".svg": "image/svg+xml", ".json": "application/json", ".png": "image/png", ".woff2": "font/woff2", ".webp": "image/webp" };

const browser = await chromium.launch({ executablePath: process.env.CHROME ?? "/usr/bin/google-chrome" });
const stop = async problems => { if ( problems.length ) { console.error(problems.join("\n")); await browser.close(); process.exit(1); } };

/** Open the preview page. Returns the list its errors are collected in. */
async function open(page, mode = "") {
  const problems = [];
  page.on("pageerror", e => problems.push(e.stack ?? e.message));
  page.on("console", m => { if ( m.type() === "error" ) problems.push(`${m.text()} ${m.location().url}`); });
  await page.route("http://ultra.test/**", route => {
    const url = decodeURIComponent(new URL(route.request().url()).pathname);
    const file = path.join(root, url.replace(/^\/systems\/ultra\//, "/system/"));
    try { route.fulfill({ body: readFileSync(file), contentType: TYPES[path.extname(file)] }); }
    catch { route.fulfill({ status: 404 }); }
  });
  await page.goto(`http://ultra.test/tools/preview/page.html?lang=${process.env.LANG_CODE ?? "ru"}&${mode}`);
  await page.waitForFunction(() => globalThis.previewReady, null, { timeout: 15000 }).catch(() => {});
  await stop(problems);
  return problems;
}

const page = await browser.newPage({ viewport: { width: 1280, height: 940 } });
const problems = await open(page);

const clear = () => page.evaluate(() => { document.querySelectorAll(".application").forEach(e => e.remove()); preview.chat.replaceChildren(); });
const shot = (name, selector) => (selector ? page.locator(selector).first() : page).screenshot({ path: path.join(out, `${name}.png`) });

for ( const [name, tab] of [["sheet-combat", "combat"], ["sheet-domains", "domains"]] ) {
  await page.evaluate(async t => { const s = preview.sheetFor(preview.hero.actor); s.tabGroups.primary = t; await s.render(); }, tab);
  await page.waitForTimeout(250);
  await shot(name, ".vitruvium-sheet");
  await clear();
}
await page.evaluate(async () => { const s = preview.sheetFor(preview.hero.actor); s.setMode("brief", { render: false }); await s.render(); s.setMode("full", { render: false }); });
await shot("sheet-brief", ".vitruvium-sheet");
await clear();
for ( const [name, find] of [["item-weapon", "Скофилд"], ["item-gear", "Осколочная граната"], ["item-domain", "Стрелок"]] ) {
  await page.evaluate(async n => preview.sheetFor(preview.hero.actor.items.find(i => i.name === n)).render(), find);
  await shot(name, ".vitruvium-sheet");
  await clear();
}

await page.evaluate(async () => {
  canvas.tokens.controlled = [preview.hero.token.object];
  await preview.hero.actor.addStatus("burning");
  await preview.hero.actor.addInjury(34);
  await game.ultra.panel.render();
});
await page.waitForTimeout(150);
await page.evaluate(() => { document.body.style.background = "#5b4b35"; });
await shot("panel", "#ultra-hud");
await clear();

await page.evaluate(() => { globalThis.shotDone = game.ultra.shoot(preview.hero.actor); });
await page.waitForSelector(".ultra-shot .u-chance");
await shot("shot-window", ".ultra-shot");
await page.click(".ultra-shot .u-covers label:nth-of-type(3)");
await page.waitForTimeout(150);
await shot("shot-window-cover", ".ultra-shot");
await page.evaluate(() => preview.env.dice.push(12, 40, 77));
await page.click(".ultra-shot button[data-action=mode]");
await page.waitForSelector(".uc-button");
await page.click(".uc-button");
await page.waitForSelector(".uc-result");
await page.evaluate(async () => {
  const p = preview.scene.grid.getCenterPoint({ i: 2, j: 8 });
  preview.env.answers.push({ shapes: [{ type: "circle", x: p.x, y: p.y }] });
  await game.ultra.throwGrenade(preview.hero.actor, preview.hero.actor.items.find(i => i.system.kind === "frag").id);
  await preview.enemy.actor.addStatus("burning");
  await preview.combat.nextTurn();
  await preview.combat.nextTurn();
});
await page.waitForTimeout(200);
await page.evaluate(() => { document.querySelectorAll(".uc-details").forEach(d => { d.open = true; }); });
await shot("chat", "#chat");
await stop(problems);
await stop(await renderShow({ browser, open, out }));
await browser.close();
console.log(`Saved to ${out}`);
