/**
 * Pictures of the Western module, drawn by code: node tools/art/western.mjs [map] [cover] [tokens] [thumb]
 * The background is built from the same layout file as the scene, so the picture and the hexes always match.
 */
import { mkdirSync, readFileSync, writeFileSync } from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { chromium } from "playwright-core";

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "../..");
const assets = path.join(root, "modules/ultra-western/assets");
const wanted = process.argv.slice(2);

const browser = await chromium.launch({ executablePath: process.env.CHROME ?? "/usr/bin/google-chrome" });
const page = await browser.newPage();
page.on("pageerror", e => { console.error(e.stack ?? e.message); process.exitCode = 1; });
await page.route("http://art.test/**", route => {
  const url = new URL(route.request().url()).pathname;
  if ( url === "/" ) return route.fulfill({ contentType: "text/html", body: `<!doctype html><meta charset="utf-8"><script type="module" src="/tools/art/western-page.mjs"></script>` });
  return route.fulfill({ contentType: "text/javascript", body: readFileSync(path.join(root, url)) });
});
await page.goto("http://art.test/");
await page.waitForFunction(() => globalThis.pictures, null, { timeout: 15000 });

for ( const name of await page.evaluate(() => Object.keys(globalThis.pictures)) ) {
  const [group] = name.split("/");
  if ( wanted.length && !wanted.includes(group) ) continue;
  const data = await page.evaluate(n => globalThis.pictures[n](), name);
  const file = path.join(assets, `${name}.webp`);
  mkdirSync(path.dirname(file), { recursive: true });
  writeFileSync(file, Buffer.from(data.split(",")[1], "base64"));
  console.log(`${name}.webp`, Math.round(data.length * 0.75 / 1024), "KB");
}
await browser.close();
