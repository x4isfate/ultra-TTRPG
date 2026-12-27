/** Pictures of the roll show on the ranch: aim line, running marker, tracer, hit, grenade. Called by render.mjs. */
export async function renderShow({ browser, open, out }) {
  const page = await browser.newPage({ viewport: { width: 1280, height: 800 }, deviceScaleFactor: 2 });
  const problems = await open(page, "map");
  const shot = name => page.screenshot({ path: `${out}/${name}.png` });
  const hold = t => page.evaluate(v => { preview.film.hold = v; }, t);
  const verdict = () => page.waitForFunction(() => document.querySelector("#ultra-roll .u-roll-verdict")?.classList.length > 1);

  await page.evaluate(async () => {
    preview.chat.style.cssText = "position:absolute;right:16px;bottom:16px;z-index:1";
    const place = async (name, c, r) => { const { x, y } = preview.scene.grid.getTopLeftPoint({ i: r, j: c }); await preview.token(name).update({ x, y }); };
    await place("Коул", 22, 28);
    await place("Ривз", 28, 25);
    await place("Хэнк", 29, 25);
    preview.look([27, 26], 1);
    globalThis.fire = (dice, options) => { preview.env.dice.push(...dice); return game.ultra.shoot(preview.token("Коул").actor, { target: preview.token("Ривз"), ...options }); };
  });
  await page.waitForLoadState("networkidle");
  await page.waitForTimeout(500);

  // The shot window is open: the line, the chance, the cover
  await page.evaluate(() => { globalThis.done = fire([12]); });
  await page.waitForSelector(".ultra-shot .u-chance");
  await page.waitForTimeout(300);
  await shot("show-1-aim");

  // The marker runs, the card keeps silent
  await page.click(".ultra-shot button[data-action=shoot], .ultra-shot button.default");
  await page.waitForFunction(() => document.querySelector("#ultra-roll.on .u-roll-mark b")?.textContent !== "?");
  await page.waitForTimeout(150);
  await shot("show-2-roll");

  await hold(0.7);
  await verdict();
  await page.waitForTimeout(400);
  await shot("show-3-tracer");
  await hold(null);
  await page.waitForTimeout(250);
  await shot("show-4-hit");
  await page.waitForTimeout(2200);

  await page.evaluate(() => {
    const coul = preview.token("Коул").actor;
    const frag = coul.items.find(i => i.type === "gear" && i.system.config.action === "throw");
    const { x, y } = preview.token("Хэнк").getCenterPoint();
    preview.chat.replaceChildren();
    preview.film.hold = 0.6;
    globalThis.done = game.ultra.throwGrenade(coul, frag.id, { point: { x, y } });
  });
  await page.waitForTimeout(700);
  await shot("show-5-grenade");
  await hold(null);
  await page.waitForTimeout(450);
  await hold(0.35);
  await page.waitForTimeout(300);
  await shot("show-6-blast");
  await page.close();
  return problems;
}
