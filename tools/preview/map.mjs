/**
 * The ranch on a real PIXI canvas for the preview: the picture, covers and tokens, and as much of the
 * Foundry canvas as the roll show needs. Loaded by page.mjs before the system when ?map is in the address.
 */
import { createIn, env } from "/tests/fake/foundry.mjs";
import { buildAdventure } from "/modules/ultra-western/content/adventure.mjs";

const app = new PIXI.Application({ width: innerWidth, height: innerHeight, antialias: true, resolution: devicePixelRatio, autoDensity: true, background: "#8a7748" });
Object.assign(app.view.style, { position: "absolute", left: 0, top: 0 });
document.body.append(app.view);
const world = app.stage.addChild(new PIXI.Container());

/** Set `hold` to a number from 0 to 1 and every animation stops there until it is null again. */
export const film = { hold: null };

const animation = {
  /** The same call as in Foundry: attributes run from `from` to `to`, `ontick` after every frame. */
  animate(attributes, { duration = 1000, ontick, context } = {}) {
    return new Promise(resolve => {
      let time = 0;
      const tick = () => {
        if ( context?.destroyed ) return finish(false);
        if ( (film.hold === null) || (time / duration < film.hold) ) time += app.ticker.deltaMS;
        const t = Math.min(time / duration, film.hold ?? 1, 1);
        for ( const a of attributes ) a.parent[a.attribute] = a.from + ((a.to - a.from) * t);
        ontick?.();
        if ( t >= 1 ) finish(true);
      };
      const finish = done => { app.ticker.remove(tick); resolve(done); };
      app.ticker.add(tick);
    });
  }
};

class PreciseText extends PIXI.Text {
  static getTextStyle(options) { return new PIXI.TextStyle({ fontFamily: "Signika, sans-serif", align: "center", ...options }); }
}

const layer = new PIXI.Container();
layer.createScrollingText = async (at, content, { duration = 2000, distance = 100, anchor, direction, ...style }) => {
  const node = layer.addChild(new PreciseText(content, PreciseText.getTextStyle(style)));
  node.anchor.set(0.5, 1);
  await animation.animate([{ parent: { t: 0 }, attribute: "t", from: 0, to: 1 }], { duration, context: node, ontick: () => {
    node.time = Math.min(1, (node.time ?? 0) + (app.ticker.deltaMS / duration));
    node.position.set(at.x, at.y - (distance * node.time));
    node.alpha = node.time < 0.7 ? 1 : (1 - node.time) / 0.3;
  } });
  node.destroy();
};

foundry.canvas.animation = { CanvasAnimation: animation };
foundry.canvas.containers = { PreciseText };
CONST.TEXT_ANCHOR_POINTS = { CENTER: 0, BOTTOM: 1, TOP: 2, LEFT: 3, RIGHT: 4 };
Object.assign(canvas, { stage: world, interface: layer, dimensions: { uiScale: 1, size: 100 } });

const picture = (src, x, y, width, height) => {
  const sprite = PIXI.Sprite.from(`/${src}`);
  sprite.anchor.set(0.5);
  sprite.position.set(x, y);
  Object.assign(sprite, { width, height });
  return sprite;
};

export async function openRanch() {
  let n = 0;
  const ids = new Map();
  const makeId = key => { if ( !ids.has(key) ) ids.set(key, `ranch${String(++n).padStart(11, "0")}`); return ids.get(key); };
  const adventure = buildAdventure({ makeId, stats: {} });
  Object.assign(env.lang, await (await fetch(`/modules/ultra-western/lang/${new URLSearchParams(location.search).get("lang") ?? "ru"}.json`)).json());
  for ( const data of adventure.actors ) game.actors.set(data._id, await createIn("Actor", structuredClone(data), null));
  const scene = await createIn("Scene", structuredClone(adventure.scenes[0]), null);
  game.scenes.set(scene.id, scene);
  canvas.scene = scene;

  world.addChild(Object.assign(PIXI.Sprite.from("/modules/ultra-western/assets/map/ranch.webp"), { width: scene.width, height: scene.height }));
  for ( const t of scene.tiles ) world.addChild(picture(t.texture.src, t.x, t.y, t.width, t.height));
  const sprites = new Map(scene.tokens.map(t => [t.id, world.addChild(picture(t.texture.src, 0, 0, 100, 100))]));
  const settle = t => {
    const { x, y } = t.getCenterPoint();
    sprites.get(t.id).position.set(x, y);
    sprites.get(t.id).alpha = t.actor.canAct ? 1 : 0.4;
  };
  for ( const t of scene.tokens ) settle(t);
  Hooks.on("updateToken", settle);
  /** Tokens run along the hexes of the path, as they do in Foundry. */
  Hooks.on("moveToken", (t, { origin, passed }) => {
    const path = [origin, ...passed.waypoints].map(p => t.getCenterPoint(p));
    const state = { at: 0 };
    const run = () => {
      const i = Math.min(Math.floor(state.at), path.length - 2);
      const [a, b, part] = [path[i], path[i + 1], state.at - i];
      sprites.get(t.id).position.set(a.x + ((b.x - a.x) * part), a.y + ((b.y - a.y) * part));
    };
    run();
    t.object.movementAnimationPromise = animation.animate([{ parent: state, attribute: "at", from: 0, to: path.length - 1 }], { duration: 110 * (path.length - 1), ontick: run });
  });
  Hooks.on("updateActor", actor => scene.tokens.filter(t => t.actor === actor).forEach(settle));
  world.addChild(layer);
  return scene;
}

/** Point the camera at a hex. */
export function look([column, row], scale = 0.8) {
  const { x, y } = canvas.scene.grid.getCenterPoint({ i: row, j: column });
  world.scale.set(scale);
  world.position.set((innerWidth / 2) - (x * scale), (innerHeight / 2) - (y * scale));
}
