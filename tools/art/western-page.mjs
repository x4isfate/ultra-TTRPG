/** Runs inside Chrome, see western.mjs. Every entry of `pictures` draws one image and returns a data URL. */
import * as map from "/modules/ultra-western/content/ranch-map.mjs";
import { FACES, drawFace } from "/tools/art/western-faces.mjs";
import { COVER_ART, noise, random, shade } from "/tools/art/western-cover.mjs";

const SCALE = 0.7;
const canvas = (w, h) => Object.assign(document.createElement("canvas"), { width: w, height: h });
const TAU = Math.PI * 2;

/* ---------------------------------------------------------------- */
/*  Background                                                        */
/* ---------------------------------------------------------------- */

/** Soft mask of a set of hexes, drawn small and scaled up. */
function mask(hexes, grow, blur) {
  const k = 0.25;
  const m = canvas(Math.ceil(map.WIDTH * k), Math.ceil(map.HEIGHT * k));
  const g = m.getContext("2d");
  g.filter = `blur(${blur * k}px)`;
  g.scale(k, k);
  g.beginPath();
  for ( const [c, r] of hexes ) { const p = map.centre(c, r); g.moveTo(p.x + 58 + grow, p.y); g.arc(p.x, p.y, 58 + grow, 0, TAU); }
  g.fill();
  return m;
}

/** A layer of colour with a noisy surface, cut by a mask. */
function ground(ctx, color, { cut = null, seed = 1, strength = 0.35, fine = 0.2 } = {}) {
  const w = map.WIDTH;
  const h = map.HEIGHT;
  const layer = canvas(Math.round(w * SCALE), Math.round(h * SCALE));
  const g = layer.getContext("2d");
  g.scale(SCALE, SCALE);
  g.fillStyle = color;
  g.fillRect(0, 0, w, h);
  g.globalCompositeOperation = "soft-light";
  g.globalAlpha = strength;
  g.drawImage(noise(126, 109, 9, seed), 0, 0, w, h);
  g.globalAlpha = fine;
  g.drawImage(noise(1000, 864, 3, seed + 7), 0, 0, w, h);
  g.globalAlpha = 1;
  if ( cut ) { g.globalCompositeOperation = "destination-in"; g.drawImage(cut, 0, 0, w, h); }
  ctx.drawImage(layer, 0, 0, w, h);
}

function creekPath(shift = 0) {
  const points = [];
  for ( let c = -1; c <= map.COLS; c++ ) {
    const r = 37.5 + (Math.sin(c / 6) * 1.4);
    points.push([(c + 0.5) * map.HEX + 25, (r * map.ROW) + (map.HEX_HEIGHT / 2) + shift + (Math.sin(c * 1.3) * 14)]);
  }
  const p = new Path2D();
  p.moveTo(...points[0]);
  for ( let i = 1; i < points.length - 1; i++ ) {
    const [x, y] = points[i];
    p.quadraticCurveTo(x, y, (x + points[i + 1][0]) / 2, (y + points[i + 1][1]) / 2);
  }
  p.lineTo(...points.at(-1));
  return p;
}

function creek(ctx) {
  ctx.lineCap = ctx.lineJoin = "round";
  for ( const [width, color] of [[205, "rgba(92,78,44,.35)"], [178, "#7d6a40"], [150, "#466e70"], [112, "#548488"]] ) {
    ctx.strokeStyle = color; ctx.lineWidth = width; ctx.stroke(creekPath());
  }
  const next = random(5);
  ctx.lineWidth = 3;
  ctx.setLineDash([60, 130, 24, 170]);
  for ( const shift of [-44, -26, -6, 14, 32, 48] ) {
    ctx.strokeStyle = `rgba(214,236,232,${0.18 + (next() * 0.2)})`;
    ctx.lineDashOffset = next() * 400;
    ctx.stroke(creekPath(shift));
  }
  ctx.setLineDash([]);
  // The ford where the road crosses the water
  ctx.save();
  ctx.fillStyle = "#b39a70";
  for ( let i = 0; i < 46; i++ ) {
    const x = 2240 + (next() * 520);
    const y = 3170 + (next() * 200);
    ctx.globalAlpha = 0.75;
    ctx.beginPath(); ctx.ellipse(x, y, 10 + (next() * 16), 7 + (next() * 10), next() * 3, 0, TAU); ctx.fill();
  }
  ctx.restore();
}

/** Tufts of grass and pebbles, so that the ground does not look flat. */
function litter(ctx, inside) {
  const next = random(11);
  for ( let i = 0; i < 9000; i++ ) {
    const x = next() * map.WIDTH;
    const y = next() * map.HEIGHT;
    const dirt = inside(x, y);
    if ( dirt === null ) continue;
    if ( dirt ) {
      if ( next() > 0.35 ) continue;
      const r = 1.5 + (next() * 4);
      ctx.fillStyle = next() < 0.5 ? "rgba(86,62,38,.35)" : "rgba(240,218,180,.3)";
      ctx.beginPath(); ctx.ellipse(x, y, r * 1.4, r, next() * 3, 0, TAU); ctx.fill();
      continue;
    }
    ctx.strokeStyle = ["rgba(92,96,44,.55)", "rgba(128,120,58,.6)", "rgba(206,184,118,.55)"][Math.floor(next() * 3)];
    ctx.lineWidth = 2;
    ctx.beginPath();
    for ( let k = 0; k < 4; k++ ) { ctx.moveTo(x + (k * 3), y); ctx.lineTo(x + (k * 3) + ((k - 1.5) * 4), y - 9 - (next() * 10)); }
    ctx.stroke();
  }
}

function ruts(ctx) {
  const next = random(3);
  ctx.lineCap = "round";
  for ( const dx of [-46, 46] ) {
    for ( const [w, a] of [[22, 0.12], [10, 0.16]] ) {
      ctx.strokeStyle = `rgba(70,46,26,${a})`; ctx.lineWidth = w;
      ctx.beginPath(); ctx.moveTo(2510 + dx, 2560);
      for ( let y = 2620; y < 4360; y += 60 ) ctx.lineTo(2510 + dx + (Math.sin(y / 260) * 26) + (next() * 6), y);
      ctx.stroke();
    }
  }
}

function shadowed(ctx, blur, dx, dy, draw, color = "rgba(30,18,8,.55)") {
  ctx.save();
  // Canvas shadows ignore the transform
  Object.assign(ctx, { shadowColor: color, shadowBlur: blur * SCALE, shadowOffsetX: dx * SCALE, shadowOffsetY: dy * SCALE });
  draw();
  ctx.restore();
}

function boards(ctx, x, y, w, h, color, { step = 22, vertical = true, seed = 1 } = {}) {
  const next = random(seed);
  ctx.fillStyle = color;
  ctx.fillRect(x, y, w, h);
  const length = vertical ? w : h;
  for ( let d = 0; d < length; d += step ) {
    const size = Math.min(step, length - d);
    ctx.fillStyle = next() < 0.5 ? `rgba(255,235,200,${next() * 0.13})` : `rgba(30,14,4,${next() * 0.17})`;
    vertical ? ctx.fillRect(x + d, y, size, h) : ctx.fillRect(x, y + d, w, size);
    ctx.fillStyle = "rgba(24,12,4,.42)";
    vertical ? ctx.fillRect(x + d, y, 2.5, h) : ctx.fillRect(x, y + d, w, 2.5);
  }
}

function label(ctx, text, x, y, size = 46, color = "rgba(255,246,226,.92)") {
  ctx.save();
  ctx.font = `600 ${size}px "Oswald", "Roboto Condensed", "Arial Narrow", "DejaVu Sans Condensed", sans-serif`;
  ctx.textAlign = "center"; ctx.textBaseline = "middle";
  ctx.lineWidth = size / 6; ctx.lineJoin = "round"; ctx.strokeStyle = "rgba(32,18,8,.7)";
  ctx.strokeText(text, x, y);
  ctx.fillStyle = color; ctx.fillText(text, x, y);
  ctx.restore();
}

function building(ctx, b, seed) {
  const { x, y, w, h } = map.outline(b.hexes);
  shadowed(ctx, 46, 22, 30, () => { ctx.fillStyle = b.roof; ctx.fillRect(x, y, w, h); });
  const wide = w >= h;
  // Two slopes of the roof with the ridge along the longer side
  if ( wide ) {
    boards(ctx, x, y, w, h / 2, shade(b.roof, 0.1), { step: 26, seed });
    boards(ctx, x, y + (h / 2), w, h / 2, shade(b.roof, -0.16), { step: 26, seed: seed + 1 });
    ctx.fillStyle = shade(b.roof, -0.45); ctx.fillRect(x, y + (h / 2) - 7, w, 14);
  }
  else {
    boards(ctx, x, y, w / 2, h, shade(b.roof, 0.1), { step: 26, vertical: false, seed });
    boards(ctx, x + (w / 2), y, w / 2, h, shade(b.roof, -0.16), { step: 26, vertical: false, seed: seed + 1 });
    ctx.fillStyle = shade(b.roof, -0.45); ctx.fillRect(x + (w / 2) - 7, y, 14, h);
  }
  ctx.strokeStyle = shade(b.roof, -0.6); ctx.lineWidth = 9; ctx.strokeRect(x + 4, y + 4, w - 8, h - 8);
  if ( ["house", "smokehouse"].includes(b.id) ) {
    const cx = x + (w * 0.8);
    const cy = y + (h * 0.24);
    shadowed(ctx, 16, 10, 14, () => { ctx.fillStyle = "#6f625a"; ctx.fillRect(cx, cy, 62, 62); });
    ctx.fillStyle = "#241c18"; ctx.fillRect(cx + 14, cy + 14, 34, 34);
  }
  label(ctx, b.name.toUpperCase(), x + (w / 2), y + (h * 0.32), Math.min(74, w / 7));
}

function box(hexes) {
  const p = hexes.map(([c, r]) => map.centre(c, r));
  const x = Math.min(...p.map(q => q.x)) - 50;
  const y = Math.min(...p.map(q => q.y)) - 46;
  return { x, y, w: Math.max(...p.map(q => q.x)) + 50 - x, h: Math.max(...p.map(q => q.y)) + 46 - y };
}

function heights(ctx) {
  const of = id => map.HEIGHTS.find(h => h.id === id).hexes;

  const hill = map.centre(5, 33);
  for ( const [r, a] of [[285, 0.22], [215, 0.24], [140, 0.26]] ) {
    shadowed(ctx, 40, 12, 18, () => {
      ctx.fillStyle = `rgba(196,172,108,${a + 0.25})`;
      ctx.beginPath(); ctx.ellipse(hill.x, hill.y, r, r * 0.92, 0.2, 0, TAU); ctx.fill();
    }, "rgba(40,28,8,.5)");
  }
  label(ctx, "ХОЛМ +1", hill.x, hill.y, 34);

  const porch = box(of("porch"));
  shadowed(ctx, 18, 8, 12, () => ctx.fillRect(porch.x, porch.y, porch.w, porch.h - 6));
  boards(ctx, porch.x, porch.y, porch.w, porch.h - 6, "#a57c50", { step: 24, seed: 21 });
  ctx.fillStyle = "#5d4027"; ctx.fillRect(porch.x, porch.y + porch.h - 16, porch.w, 10);
  label(ctx, "КРЫЛЬЦО +1", porch.x + (porch.w / 2), porch.y + (porch.h / 2), 34);

  const loft = box(of("hayloft"));
  shadowed(ctx, 26, 14, 18, () => ctx.fillRect(loft.x + 20, loft.y, loft.w - 40, loft.h));
  boards(ctx, loft.x + 20, loft.y, loft.w - 40, loft.h, "#94703f", { step: 26, vertical: false, seed: 31 });
  const next = random(8);
  ctx.strokeStyle = "rgba(226,190,96,.75)"; ctx.lineWidth = 3;
  ctx.beginPath();
  for ( let i = 0; i < 420; i++ ) {
    const x = loft.x + 40 + (next() * (loft.w - 80));
    const y = loft.y + 16 + (next() * (loft.h - 32));
    const a = next() * TAU;
    ctx.moveTo(x, y); ctx.lineTo(x + (Math.cos(a) * 20), y + (Math.sin(a) * 20));
  }
  ctx.stroke();
  label(ctx, "СЕНОВАЛ +1", loft.x + (loft.w / 2), loft.y + (loft.h / 2), 32);

  const points = of("tower").map(h => map.centre(...h));
  const tower = { x: points.reduce((n, p) => n + p.x, 0) / 3, y: points.reduce((n, p) => n + p.y, 0) / 3 };
  shadowed(ctx, 40, 26, 34, () => { ctx.fillStyle = "#8b6a45"; ctx.beginPath(); ctx.arc(tower.x, tower.y, 118, 0, TAU); ctx.fill(); });
  ctx.save();
  ctx.beginPath(); ctx.arc(tower.x, tower.y, 118, 0, TAU); ctx.clip();
  boards(ctx, tower.x - 118, tower.y - 118, 236, 236, "#8b6a45", { step: 24, seed: 41 });
  ctx.restore();
  ctx.lineWidth = 9; ctx.strokeStyle = "#4a3320"; ctx.beginPath(); ctx.arc(tower.x, tower.y, 116, 0, TAU); ctx.stroke();
  label(ctx, "БАШНЯ +1", tower.x, tower.y, 30);
}

function horse(ctx, x, y, angle, coat) {
  ctx.save();
  ctx.translate(x, y); ctx.rotate(angle);
  shadowed(ctx, 16, 10, 12, () => { ctx.fillStyle = coat; ctx.beginPath(); ctx.ellipse(0, 0, 74, 28, 0, 0, TAU); ctx.fill(); });
  ctx.fillStyle = coat;
  ctx.beginPath(); ctx.ellipse(-44, 0, 34, 31, 0, 0, TAU); ctx.fill();
  ctx.beginPath(); ctx.moveTo(48, -17); ctx.quadraticCurveTo(96, -14, 112, -9); ctx.lineTo(112, 9); ctx.quadraticCurveTo(96, 14, 48, 17); ctx.fill();
  ctx.beginPath(); ctx.ellipse(126, 0, 24, 12, 0, 0, TAU); ctx.fill();
  ctx.strokeStyle = shade(coat, -0.55); ctx.lineCap = "round";
  ctx.lineWidth = 9; ctx.beginPath(); ctx.moveTo(40, 0); ctx.lineTo(112, 0); ctx.stroke();
  ctx.lineWidth = 12; ctx.beginPath(); ctx.moveTo(-76, 0); ctx.quadraticCurveTo(-100, 6, -112, -4); ctx.stroke();
  ctx.fillStyle = "#5a2f1c"; ctx.beginPath(); ctx.ellipse(-2, 0, 25, 23, 0, 0, TAU); ctx.fill();
  ctx.fillStyle = "#7c4527"; ctx.beginPath(); ctx.ellipse(-2, 0, 15, 14, 0, 0, TAU); ctx.fill();
  ctx.restore();
}

function exit(ctx) {
  const area = box(map.EXIT.hexes);
  ctx.save();
  ctx.strokeStyle = "rgba(196,226,150,.8)"; ctx.lineWidth = 9; ctx.setLineDash([34, 24]);
  ctx.strokeRect(area.x + 20, area.y + 10, area.w - 40, area.h - 26);
  ctx.restore();
  const y = area.y + 200;
  boards(ctx, area.x + 170, y - 7, 560, 14, "#6a4a2d", { step: 80 });
  boards(ctx, area.x + 1290, y - 7, 560, 14, "#6a4a2d", { step: 80 });
  [["#6d4326", 250], ["#3a2a20", 430], ["#a8794a", 620], ["#7a5236", 1390], ["#c9b08a", 1580], ["#4c3424", 1770]]
    .forEach(([coat, dx], i) => horse(ctx, area.x + dx, y - 118, (Math.PI / 2) + ((i % 3) - 1) * 0.09, coat));
  label(ctx, "ЛОШАДИ", area.x + (area.w / 2), area.y + 150, 76, "#e3f2c4");
}

function post(ctx) {
  const { x, y } = map.centre(24, 18);
  ctx.strokeStyle = "rgba(120,30,24,.55)"; ctx.lineWidth = 6; ctx.setLineDash([16, 12]);
  ctx.beginPath(); ctx.arc(x, y, 62, 0, TAU); ctx.stroke(); ctx.setLineDash([]);
  shadowed(ctx, 12, 14, 18, () => { ctx.fillStyle = "#6a4a2d"; ctx.beginPath(); ctx.arc(x + 32, y - 30, 15, 0, TAU); ctx.fill(); });
  ctx.fillStyle = "#a57c50"; ctx.beginPath(); ctx.arc(x + 32, y - 30, 9, 0, TAU); ctx.fill();
}

function background() {
  const out = canvas(Math.round(map.WIDTH * SCALE), Math.round(map.HEIGHT * SCALE));
  const ctx = out.getContext("2d");
  ctx.scale(SCALE, SCALE);
  ground(ctx, "#a08a52", { seed: 2, strength: 0.75, fine: 0.35 });
  const dirt = mask(map.DIRT, 14, 60);
  ground(ctx, "#b88f60", { cut: dirt, seed: 9, strength: 0.5, fine: 0.4 });
  ruts(ctx);
  const dirtSet = new Set(map.DIRT.map(String));
  const creekSet = new Set(map.CREEK.map(String));
  const hexAt = (x, y) => { const r = Math.round((y - (map.HEX_HEIGHT / 2)) / map.ROW); return [Math.round((x / map.HEX) - 0.5 - ((r & 1) ? 0.5 : 0)), r]; };
  litter(ctx, (x, y) => { const h = String(hexAt(x, y)); return creekSet.has(h) ? null : dirtSet.has(h); });
  creek(ctx);
  heights(ctx);
  exit(ctx);
  post(ctx);
  map.BUILDINGS.forEach((b, i) => building(ctx, b, 50 + (i * 3)));
  // Evening light: warm from the north-west, a little darker at the edges
  const { WIDTH: w, HEIGHT: h } = map;
  const light = ctx.createLinearGradient(0, 0, w, h);
  light.addColorStop(0, "rgba(255,214,150,.16)"); light.addColorStop(1, "rgba(70,40,60,.16)");
  ctx.fillStyle = light; ctx.fillRect(0, 0, w, h);
  const edge = ctx.createRadialGradient(w / 2, h / 2, h * 0.45, w / 2, h / 2, w * 0.72);
  edge.addColorStop(0, "rgba(30,16,6,0)"); edge.addColorStop(1, "rgba(30,16,6,.42)");
  ctx.fillStyle = edge; ctx.fillRect(0, 0, w, h);
  return out;
}

/* ---------------------------------------------------------------- */
/*  Cover objects and faces                                           */
/* ---------------------------------------------------------------- */

const TILE = 1.6;
function cover(name) {
  const { wide = 1, draw } = COVER_ART[name];
  const w = map.HEX * wide;
  const c = canvas(w * TILE, Math.round(map.HEX_HEIGHT * TILE));
  const ctx = c.getContext("2d");
  ctx.scale(TILE, TILE);
  ctx.translate(w / 2, map.HEX_HEIGHT / 2);
  draw(ctx);
  return c;
}

const webp = (c, q = 0.86) => c.toDataURL("image/webp", q);
let whole = null;

const pictures = {
  "map/ranch": () => webp(whole ??= background(), 0.8),
  "thumb/ranch": () => {
    whole ??= background();
    const c = canvas(640, Math.round(640 * whole.height / whole.width));
    const ctx = c.getContext("2d");
    ctx.imageSmoothingQuality = "high";
    ctx.drawImage(whole, 0, 0, c.width, c.height);
    const k = c.width / map.WIDTH;
    for ( const [col, row, , kind] of map.COVER ) {
      const p = map.centre(col, row);
      const name = map.pictureOf(kind, row);
      if ( COVER_ART[name] && !COVER_ART[name].wide ) ctx.drawImage(cover(name), (p.x - 50) * k, (p.y - 57.7) * k, 100 * k, 115.5 * k);
    }
    return webp(c, 0.82);
  }
};
for ( const [name, { wide }] of Object.entries(COVER_ART) ) {
  if ( !wide ) pictures[`cover/${name}`] = () => webp(cover(name));
  // A wide object is cut into one picture per hex
  else ["left", "middle", "right"].forEach((part, i) => {
    pictures[`cover/${name}-${part}`] = () => {
      const all = cover(name);
      const c = canvas(all.width / wide, all.height);
      c.getContext("2d").drawImage(all, -i * c.width, 0);
      return webp(c);
    };
  });
}
for ( const [name, face] of Object.entries(FACES) ) {
  pictures[`tokens/${name}`] = () => {
    const c = canvas(400, 400);
    drawFace(c.getContext("2d"), face);
    return webp(c, 0.9);
  };
}
globalThis.pictures = pictures;
