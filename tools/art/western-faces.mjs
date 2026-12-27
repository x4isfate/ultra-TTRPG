/** Round tokens of the fighters: flat portraits, blue ring for the heroes, red for the gang, gold for the hostage. */
import { shade } from "/tools/art/western-cover.mjs";

const TAU = Math.PI * 2;
const HERO = { ring: "#3f7fb0", back: "#8fb4c9" };
const GANG = { ring: "#a8322c", back: "#cf9a74" };

export const FACES = {
  coul:   { ...HERO, skin: "#d9a57c", hair: "#8d8880", hat: "#5b4330", band: "#c9a24b", coat: "#4a4038", shirt: "#d8cdb8", moustache: "#a19c94", star: true, brow: true },
  may:    { ...HERO, skin: "#e2b088", hair: "#7c3f22", hat: "#8a6842", band: "#3e2a1a", coat: "#7b4a33", shirt: "#c7d2c8", scarf: "#3f7fb0", long: true, star: true },
  burk:   { ...HERO, skin: "#a9714a", hair: "#2b201a", hat: "#6c5c3c", band: "#39301f", coat: "#59613b", shirt: "#8d7a55", beard: "#2b201a" },
  ann:    { ring: "#c69a34", back: "#e2cf9c", skin: "#eec19c", hair: "#c58b3d", coat: "#8d5873", shirt: "#f0e4d2", long: true, bun: true },
  reeves: { ...GANG, skin: "#cf9668", hair: "#1f1a18", hat: "#26211f", band: "#a8322c", coat: "#2c2726", shirt: "#8b2f2a", moustache: "#1f1a18", scar: true, brow: true },
  duke:   { ...GANG, skin: "#dcb08c", hair: "#3b2a1c", hat: "#4a3a4e", band: "#d3c08a", coat: "#5a4660", shirt: "#efe6d2", bowler: true, thin: "#3b2a1c", tie: "#a8322c" },
  hank:   { ...GANG, skin: "#c08a60", hair: "#5a3a22", hat: "#7a5a3a", band: "#3a2818", coat: "#6b4b2c", shirt: "#9c8a6a", beard: "#6b4426", big: true },
  sam:    { ...GANG, skin: "#d8a27a", hair: "#94612f", hat: "#a98a5c", band: "#5a3a22", coat: "#6d6a4c", shirt: "#b9aa86", mask: "#a8322c" }
};

export function drawFace(g, f) {
  const at = (x, y, rx, ry = rx, a = 0) => { g.beginPath(); g.ellipse(x, y, rx, ry, a, 0, TAU); };
  const fill = c => { g.fillStyle = c; g.fill(); };
  const poly = (...p) => { g.beginPath(); p.forEach((q, i) => (i ? g.lineTo(...q) : g.moveTo(...q))); g.closePath(); };
  const k = f.big ? 1.1 : 1;

  g.save();
  at(200, 200, 186); g.clip();
  const sky = g.createLinearGradient(0, 0, 0, 400);
  sky.addColorStop(0, shade(f.back, 0.28)); sky.addColorStop(1, shade(f.back, -0.22));
  g.fillStyle = sky; g.fillRect(0, 0, 400, 400);
  at(286, 120, 58); g.globalAlpha = 0.35; fill("#fff3d2"); g.globalAlpha = 1;

  // Hair behind
  if ( f.long ) { g.beginPath(); g.moveTo(126, 170); g.quadraticCurveTo(112, 300, 140, 326); g.lineTo(262, 326); g.quadraticCurveTo(288, 300, 274, 170); g.closePath(); fill(shade(f.hair, -0.18)); }
  // Shoulders
  g.beginPath(); g.moveTo(200 - (138 * k), 400); g.quadraticCurveTo(200 - (130 * k), 304, 160, 288); g.lineTo(240, 288); g.quadraticCurveTo(200 + (130 * k), 304, 200 + (138 * k), 400); g.closePath(); fill(f.coat);
  poly([164, 288], [236, 288], [216, 400], [184, 400]); fill(f.shirt);
  poly([160, 286], [184, 400], [140, 400], [134, 306]); fill(shade(f.coat, -0.22));
  poly([240, 286], [216, 400], [260, 400], [266, 306]); fill(shade(f.coat, -0.22));
  // Neck
  g.beginPath(); g.roundRect(172, 238, 56, 66, 20); fill(shade(f.skin, -0.2));
  if ( f.scarf ) { poly([146, 284], [254, 284], [226, 324], [200, 350], [174, 324]); fill(f.scarf); poly([146, 284], [254, 284], [236, 300], [164, 300]); fill(shade(f.scarf, -0.25)); }
  if ( f.tie ) { poly([176, 296], [200, 308], [176, 322]); fill(f.tie); poly([224, 296], [200, 308], [224, 322]); fill(f.tie); at(200, 309, 7); fill(shade(f.tie, -0.3)); }
  if ( f.star ) {
    g.beginPath();
    for ( let i = 0; i < 10; i++ ) { const a = (i / 10 * TAU) - (Math.PI / 2); const r = i % 2 ? 10 : 24; g.lineTo(276 + (Math.cos(a) * r), 350 + (Math.sin(a) * r)); }
    g.closePath(); fill("#e2c15c"); g.lineWidth = 3; g.strokeStyle = "#8a6a1e"; g.stroke();
  }

  // Head
  at(200 - (66 * k), 206, 12, 18); fill(shade(f.skin, -0.12));
  at(200 + (66 * k), 206, 12, 18); fill(shade(f.skin, -0.12));
  g.beginPath(); g.moveTo(200 - (66 * k), 164); g.quadraticCurveTo(200 - (68 * k), 262, 200, 278 + (f.big ? 6 : 0)); g.quadraticCurveTo(200 + (68 * k), 262, 200 + (66 * k), 164); g.closePath(); fill(f.skin);
  g.save(); g.clip(); g.fillStyle = "rgba(60,24,8,.16)"; g.fillRect(200, 120, 90, 180); g.restore();
  if ( f.beard ) {
    g.beginPath(); g.moveTo(200 - (67 * k), 204); g.quadraticCurveTo(200 - (74 * k), 296, 200, 304); g.quadraticCurveTo(200 + (74 * k), 296, 200 + (67 * k), 204);
    g.quadraticCurveTo(236, 232, 200, 230); g.quadraticCurveTo(164, 232, 200 - (67 * k), 204); g.closePath(); fill(f.beard);
  }
  // Eyes, brows, nose, mouth
  for ( const s of [-1, 1] ) {
    at(200 + (s * 27), 196, 9, 6.5); fill("#fbf4e6");
    at(200 + (s * 26), 197, 5); fill("#2a1c14");
    g.lineCap = "round"; g.lineWidth = f.brow ? 9 : 6; g.strokeStyle = shade(f.hair, -0.1);
    g.beginPath(); g.moveTo(200 + (s * 14), f.brow ? 186 : 182); g.lineTo(200 + (s * 42), 180); g.stroke();
  }
  poly([200, 200], [210, 226], [193, 226]); fill(shade(f.skin, -0.2));
  g.lineWidth = 5; g.strokeStyle = f.beard ? "#e2a58a" : "#8a4632"; g.beginPath(); g.moveTo(182, 249); g.quadraticCurveTo(200, f.long ? 257 : 250, 218, 249); g.stroke();
  if ( f.moustache ) { g.beginPath(); g.moveTo(200, 230); g.quadraticCurveTo(168, 228, 154, 262); g.quadraticCurveTo(178, 250, 200, 246); g.quadraticCurveTo(222, 250, 246, 262); g.quadraticCurveTo(232, 228, 200, 230); fill(f.moustache); }
  if ( f.thin ) { g.lineWidth = 6; g.strokeStyle = f.thin; g.beginPath(); g.moveTo(172, 238); g.quadraticCurveTo(200, 230, 228, 238); g.stroke(); }
  if ( f.scar ) { g.lineWidth = 5; g.strokeStyle = "#8f4a3a"; g.beginPath(); g.moveTo(240, 176); g.lineTo(230, 226); g.stroke(); }
  if ( f.mask ) { g.beginPath(); g.moveTo(134, 214); g.quadraticCurveTo(200, 236, 266, 214); g.lineTo(256, 268); g.lineTo(200, 318); g.lineTo(144, 268); g.closePath(); fill(f.mask); g.fillStyle = "rgba(255,230,210,.55)"; for ( const [x, y] of [[164, 246], [190, 258], [216, 246], [240, 250], [178, 280], [204, 288], [226, 274]] ) { at(x, y, 4); g.fill(); } }

  // Hair in front, hat
  if ( !f.hat || f.long ) {
    g.beginPath(); g.moveTo(130, 212); g.quadraticCurveTo(120, 108, 200, 104); g.quadraticCurveTo(280, 108, 270, 212); g.quadraticCurveTo(264, 160, 232, 150); g.quadraticCurveTo(180, 168, 146, 166); g.quadraticCurveTo(134, 180, 130, 212); fill(f.hair);
  }
  else { for ( const s of [-1, 1] ) { at(200 + (s * 64 * k), 178, 9, 24); fill(f.hair); } }
  if ( f.bun ) { at(200, 94, 34, 28); fill(shade(f.hair, -0.1)); }
  if ( f.hat ) {
    g.save(); g.shadowColor = "rgba(20,8,0,.5)"; g.shadowBlur = 14; g.shadowOffsetY = 9;
    const wide = f.bowler ? 92 : 146;
    g.beginPath(); g.moveTo(200 - wide, f.bowler ? 150 : 134); g.quadraticCurveTo(200, f.bowler ? 176 : 192, 200 + wide, f.bowler ? 150 : 134); g.quadraticCurveTo(200, 122, 200 - wide, f.bowler ? 150 : 134); fill(shade(f.hat, -0.2)); g.restore();
    g.beginPath();
    if ( f.bowler ) { g.moveTo(134, 152); g.quadraticCurveTo(130, 62, 200, 60); g.quadraticCurveTo(270, 62, 266, 152); }
    else { g.moveTo(126, 150); g.quadraticCurveTo(132, 62, 166, 54); g.quadraticCurveTo(200, 78, 234, 54); g.quadraticCurveTo(268, 62, 274, 150); }
    g.quadraticCurveTo(200, 172, f.bowler ? 134 : 126, f.bowler ? 152 : 150); fill(f.hat);
    g.beginPath(); g.moveTo(128, 134); g.quadraticCurveTo(200, 158, 272, 134); g.lineTo(273, 150); g.quadraticCurveTo(200, 174, 127, 150); g.closePath(); fill(f.band);
  }
  g.restore();

  at(200, 200, 188); g.lineWidth = 20; g.strokeStyle = f.ring; g.stroke();
  at(200, 200, 177); g.lineWidth = 4; g.strokeStyle = shade(f.ring, -0.45); g.stroke();
  at(200, 200, 197); g.lineWidth = 3; g.strokeStyle = shade(f.ring, -0.5); g.stroke();
}
