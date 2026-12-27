/** Cover objects seen from above. Each draws around the centre of its hex, 100 by 115 units. */
const TAU = Math.PI * 2;

export function random(seed) {
  let a = (seed * 2654435761) >>> 0;
  return () => {
    a = (a + 0x6D2B79F5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

/** Lighter (0…1) or darker (−1…0) version of a #rrggbb colour. */
export function shade(color, k) {
  const n = parseInt(color.slice(1), 16);
  const part = v => Math.round(k < 0 ? v * (1 + k) : v + ((255 - v) * k));
  return `rgb(${part(n >> 16)},${part((n >> 8) & 255)},${part(n & 255)})`;
}

/** Grey value noise as a small canvas, to be stretched over a surface. */
export function noise(w, h, cell, seed) {
  const next = random(seed);
  const c = Object.assign(document.createElement("canvas"), { width: w, height: h });
  const g = c.getContext("2d");
  let size = cell * 8;
  for ( let octave = 0; octave < 4 && size >= 1; octave++, size /= 2 ) {
    const cols = Math.ceil(w / size) + 1;
    const rows = Math.ceil(h / size) + 1;
    const small = Object.assign(document.createElement("canvas"), { width: cols, height: rows });
    const sg = small.getContext("2d");
    const data = sg.createImageData(cols, rows);
    for ( let i = 0; i < data.data.length; i += 4 ) { data.data[i] = data.data[i + 1] = data.data[i + 2] = next() * 255; data.data[i + 3] = 255; }
    sg.putImageData(data, 0, 0);
    g.globalAlpha = octave ? 0.45 : 1;
    g.imageSmoothingQuality = "high";
    g.drawImage(small, 0, 0, cols * size, rows * size);
  }
  return c;
}

/** Draw with a soft shadow to the south-east. */
function solid(g, draw, { blur = 10, dx = 6, dy = 8 } = {}) {
  g.save();
  Object.assign(g, { shadowColor: "rgba(28,16,6,.6)", shadowBlur: blur, shadowOffsetX: dx, shadowOffsetY: dy });
  draw();
  g.restore();
}
const disc = (g, x, y, rx, ry = rx, a = 0) => { g.beginPath(); g.ellipse(x, y, rx, ry, a, 0, TAU); };

function blob(g, x, y, r, seed, rough = 0.2, n = 9) {
  const next = random(seed);
  const p = Array.from({ length: n }, (_, i) => { const a = (i / n) * TAU; const d = r * (1 - rough + (next() * rough * 2)); return [x + (Math.cos(a) * d), y + (Math.sin(a) * d)]; });
  g.beginPath();
  p.forEach((q, i) => { const e = p[(i + 1) % n]; const m = [(q[0] + e[0]) / 2, (q[1] + e[1]) / 2]; i ? g.quadraticCurveTo(...q, ...m) : g.moveTo(...m); });
  g.quadraticCurveTo(...p[0], (p[0][0] + p[1][0]) / 2, (p[0][1] + p[1][1]) / 2);
  g.closePath();
}

function stone(g, x, y, r, seed, color = "#8c8177") {
  solid(g, () => { g.fillStyle = shade(color, -0.25); blob(g, x, y, r, seed); g.fill(); });
  g.fillStyle = color; blob(g, x - (r * 0.08), y - (r * 0.1), r * 0.86, seed); g.fill();
  g.fillStyle = shade(color, 0.22); blob(g, x - (r * 0.2), y - (r * 0.24), r * 0.5, seed + 1, 0.3); g.fill();
  g.strokeStyle = "rgba(40,30,24,.4)"; g.lineWidth = 2;
  g.beginPath(); g.moveTo(x + (r * 0.1), y - (r * 0.5)); g.lineTo(x + (r * 0.3), y); g.lineTo(x + (r * 0.1), y + (r * 0.5)); g.stroke();
}

function crate(g, x, y, s, a, color = "#a4743f") {
  g.save(); g.translate(x, y); g.rotate(a);
  solid(g, () => { g.fillStyle = color; g.fillRect(-s, -s, s * 2, s * 2); });
  g.strokeStyle = "rgba(50,26,8,.45)"; g.lineWidth = 2;
  for ( let d = -s + (s / 2); d < s; d += s / 2 ) { g.beginPath(); g.moveTo(-s, d); g.lineTo(s, d); g.stroke(); }
  g.strokeStyle = shade(color, -0.35); g.lineWidth = s * 0.24; g.strokeRect(-s * 0.88, -s * 0.88, s * 1.76, s * 1.76);
  g.beginPath(); g.moveTo(-s * 0.76, -s * 0.76); g.lineTo(s * 0.76, s * 0.76); g.stroke();
  g.restore();
}

function barrel(g, x, y, r) {
  solid(g, () => { g.fillStyle = "#7a4f2a"; disc(g, x, y, r); g.fill(); });
  g.lineWidth = 4; g.strokeStyle = "#3c3a3a"; disc(g, x, y, r - 2); g.stroke();
  g.save(); disc(g, x, y, r - 5); g.clip();
  g.fillStyle = "#9b6a3b"; g.fillRect(x - r, y - r, r * 2, r * 2);
  g.strokeStyle = "rgba(48,24,8,.5)"; g.lineWidth = 2;
  for ( let d = -r; d < r; d += r / 2.6 ) { g.beginPath(); g.moveTo(x + d, y - r); g.lineTo(x + d, y + r); g.stroke(); }
  g.restore();
}

function rail(g, x0, y0, x1, y1) {
  g.lineCap = "butt";
  solid(g, () => { g.strokeStyle = "#7f5c39"; g.lineWidth = 9; g.beginPath(); g.moveTo(x0, y0); g.lineTo(x1, y1); g.stroke(); }, { blur: 6, dx: 4, dy: 8 });
  g.strokeStyle = "#a47c50"; g.lineWidth = 4; g.beginPath(); g.moveTo(x0 - 1, y0 - 1); g.lineTo(x1 - 1, y1 - 1); g.stroke();
}
function pole(g, x, y, r = 9) {
  solid(g, () => { g.fillStyle = "#5e4127"; disc(g, x, y, r); g.fill(); }, { blur: 6, dx: 4, dy: 8 });
  g.fillStyle = "#b08a5c"; disc(g, x - 1, y - 1, r * 0.6); g.fill();
}

function leaves(g, r, seed, dark, light, n = 26) {
  const next = random(seed);
  solid(g, () => { g.fillStyle = dark; blob(g, 0, 0, r, seed, 0.16, 12); g.fill(); }, { blur: 14, dx: 8, dy: 12 });
  for ( let i = 0; i < n; i++ ) {
    const a = next() * TAU;
    const d = Math.sqrt(next()) * r * 0.78;
    g.fillStyle = next() < 0.5 ? light : shade(light, -0.18);
    g.globalAlpha = 0.75;
    blob(g, (Math.cos(a) * d) - (r * 0.06), (Math.sin(a) * d) - (r * 0.08), r * (0.16 + (next() * 0.14)), seed + i + 2, 0.3, 7); g.fill();
  }
  g.globalAlpha = 1;
}

function trough(g, dx) {
  g.save(); g.translate(dx, 0);
  solid(g, () => { g.fillStyle = "#6e4c2c"; g.fillRect(-22, -42, 44, 84); });
  g.fillStyle = "#4c787c"; g.fillRect(-14, -35, 28, 70);
  g.fillStyle = "rgba(222,240,238,.35)"; g.fillRect(-10, -30, 6, 40);
  g.strokeStyle = "#8f683f"; g.lineWidth = 4; g.strokeRect(-20, -40, 40, 80);
  g.restore();
}

export const COVER_ART = {
  crate: { draw: g => { crate(g, -13, -9, 29, 0.08); crate(g, 24, 22, 20, -0.3, "#b1814a"); } },
  barrel: { draw: g => { barrel(g, -16, -13, 26); barrel(g, 21, 9, 25); barrel(g, -14, 31, 21); } },
  hay: { draw: g => {
    const next = random(4);
    solid(g, () => { g.fillStyle = "#c39a42"; g.beginPath(); g.roundRect(-44, -31, 88, 62, 9); g.fill(); });
    for ( let i = 0; i < 190; i++ ) {
      g.strokeStyle = next() < 0.5 ? "rgba(244,214,124,.7)" : "rgba(128,92,26,.45)"; g.lineWidth = 2;
      const x = -40 + (next() * 80), y = -27 + (next() * 54), a = (next() - 0.5) * 0.9;
      g.beginPath(); g.moveTo(x, y); g.lineTo(Math.min(43, x + (Math.cos(a) * 15)), y + (Math.sin(a) * 15)); g.stroke();
    }
    g.strokeStyle = "#7d5a24"; g.lineWidth = 3.5;
    for ( const x of [-19, 19] ) { g.beginPath(); g.moveTo(x, -31); g.lineTo(x, 31); g.stroke(); }
  } },
  firewood: { draw: g => {
    const next = random(6);
    solid(g, () => { g.fillStyle = "#5e4027"; g.fillRect(-46, -30, 92, 60); });
    for ( let y = -22; y <= 24; y += 15 ) for ( let x = -39; x <= 40; x += 15.6 ) {
      g.fillStyle = "#6d4a2c"; disc(g, x, y, 8); g.fill();
      g.fillStyle = next() < 0.5 ? "#c99c63" : "#b78850"; disc(g, x, y, 6); g.fill();
      g.strokeStyle = "rgba(90,54,22,.5)"; g.lineWidth = 1.2; disc(g, x, y, 3); g.stroke();
    }
  } },
  sacks: { draw: g => [[-24, 10, 0.2], [22, 14, -0.25], [-2, -14, 0.05]].forEach(([x, y, a], i) => {
    solid(g, () => { g.fillStyle = "#a88f64"; disc(g, x, y, 28, 18, a); g.fill(); });
    g.fillStyle = "#c8b084"; disc(g, x - 3, y - 4, 20, 11, a); g.fill();
    g.strokeStyle = "rgba(84,62,32,.6)"; g.lineWidth = 2; g.beginPath(); g.moveTo(x - 14, y + 6); g.lineTo(x + 13, y + 3 + i); g.stroke();
  }) },
  well: { draw: g => {
    solid(g, () => { g.fillStyle = "#6f665e"; disc(g, 0, 4, 46); g.fill(); }, { blur: 16, dx: 10, dy: 14 });
    for ( let i = 0; i < 14; i++ ) { const a = (i / 14) * TAU; g.fillStyle = i % 2 ? "#978c81" : "#857a70"; blob(g, Math.cos(a) * 37, 4 + (Math.sin(a) * 37), 10.5, i + 3, 0.12, 7); g.fill(); }
    g.fillStyle = "#1d2c2e"; disc(g, 0, 4, 27); g.fill();
    g.fillStyle = "rgba(120,170,176,.35)"; disc(g, -7, -3, 12, 8, 0.4); g.fill();
    solid(g, () => { g.fillStyle = "#6a472a"; g.fillRect(-50, -2, 100, 13); });
    g.fillStyle = "#8d6440"; g.fillRect(-50, -2, 100, 5);
    g.strokeStyle = "#d1b98c"; g.lineWidth = 4; for ( let x = -8; x <= 8; x += 5 ) { g.beginPath(); g.moveTo(x, -3); g.lineTo(x + 2, 12); g.stroke(); }
  } },
  fence: { draw: g => { rail(g, -50, -7, 50, -7); rail(g, -50, 7, 50, 7); pole(g, 0, 0, 10); } },
  "fence-side-odd": { draw: g => { rail(g, -32, -44, -32, 44); rail(g, -18, -44, -18, 44); pole(g, -25, 0, 10); } },
  "fence-side-even": { draw: g => { rail(g, 18, -44, 18, 44); rail(g, 32, -44, 32, 44); pole(g, 25, 0, 10); } },
  "trough-odd": { draw: g => trough(g, -25) },
  "trough-even": { draw: g => trough(g, 25) },
  tree: { draw: g => { leaves(g, 48, 12, "#3e4a22", "#6d7a36", 34); g.fillStyle = "#4b331f"; disc(g, 2, 3, 7); g.fill(); } },
  rock: { draw: g => { stone(g, 20, 20, 29, 5); stone(g, -8, -6, 42, 2); } },
  boulder: { draw: g => { stone(g, 0, 0, 33, 9, "#94877a"); stone(g, 29, 25, 13, 4, "#a09488"); } },
  bush: { draw: g => { leaves(g, 32, 21, "#5c6230", "#8f9148", 20); } },
  cactus: { draw: g => [[-10, -8, 24, 17, 0.5], [18, 4, 21, 14, -0.5], [-6, 24, 19, 13, 0.1], [12, -24, 14, 10, -0.9]].forEach(([x, y, rx, ry, a]) => {
    solid(g, () => { g.fillStyle = "#4c6b3a"; disc(g, x, y, rx, ry, a); g.fill(); });
    g.fillStyle = "#6f9152"; disc(g, x - 2, y - 2, rx * 0.72, ry * 0.68, a); g.fill();
    g.fillStyle = "#e6e2b8"; for ( const k of [-0.5, 0, 0.5] ) { disc(g, x + (Math.cos(a) * rx * k), y + (Math.sin(a) * rx * k), 1.8); g.fill(); }
  }) },
  log: { draw: g => {
    g.save(); g.rotate(-0.12);
    solid(g, () => { g.fillStyle = "#684a2e"; g.beginPath(); g.roundRect(-48, -17, 96, 34, 15); g.fill(); });
    g.fillStyle = "#87623e"; g.beginPath(); g.roundRect(-45, -14, 84, 15, 8); g.fill();
    g.strokeStyle = "rgba(44,26,10,.5)"; g.lineWidth = 2; for ( const y of [-6, 3, 9] ) { g.beginPath(); g.moveTo(-40, y); g.lineTo(28, y + 2); g.stroke(); }
    g.fillStyle = "#c59a64"; disc(g, 40, 0, 8, 15); g.fill();
    g.strokeStyle = "#8a6236"; disc(g, 40, 0, 4, 8); g.stroke();
    g.restore();
  } },
  wagon: { wide: 3, draw: g => {
    for ( const x of [-92, 78] ) for ( const y of [-38, 38] ) { solid(g, () => { g.fillStyle = "#3d2a1a"; g.fillRect(x - 27, y - 6, 54, 12); }); }
    solid(g, () => { g.fillStyle = "#4e3521"; g.fillRect(118, -4, 30, 8); });
    solid(g, () => { g.fillStyle = "#87592f"; g.fillRect(-138, -31, 258, 62); }, { blur: 14, dx: 8, dy: 12 });
    g.strokeStyle = "rgba(44,22,6,.55)"; g.lineWidth = 2; for ( let y = -19; y < 31; y += 12.5 ) { g.beginPath(); g.moveTo(-138, y); g.lineTo(120, y); g.stroke(); }
    g.strokeStyle = "#5c3a1d"; g.lineWidth = 7; g.strokeRect(-135, -28, 252, 56);
    for ( const x of [-50, 34] ) { g.beginPath(); g.moveTo(x, -28); g.lineTo(x, 28); g.stroke(); }
    crate(g, -92, 0, 17, 0.1, "#b1814a"); barrel(g, -8, 2, 18);
    solid(g, () => { g.fillStyle = "#b39c70"; disc(g, 76, -3, 23, 15, 0.3); g.fill(); });
  } }
};
