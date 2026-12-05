// One Egg, One Legendary Breakfast — make.fun entry.
// Draws, entirely in code, a plated breakfast made from a single egg:
// TELUR DADAR GULUNG — a golden rolled omelette, sliced into pinwheels and
// stacked on a rustic ceramic plate with toast triangles, tomato wedges,
// chives and chilli flakes. One egg, stretched by plain kitchen ingredients
// into a generous, memorable plate. Writes /output/entry.png (1024x1024).
// Node 22, stdlib only: a tiny software rasteriser (2x supersampling) plus
// a hand-written PNG encoder (raw RGBA scanlines + zlib deflate + CRC32).
// Deterministic: every run writes byte-identical output.
import { createHash } from "node:crypto";
import { mkdirSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { deflateSync } from "node:zlib";
import { join } from "node:path";

// ---------------------------------------------------------------- canvas
const W = 1024;
const H = 1024;
const SS = 2; // supersampling factor
const PW = W * SS;
const PH = H * SS;
const buf = new Uint8ClampedArray(PW * PH * 4);

type RGBA = [number, number, number, number];
const rgb = (r: number, g: number, b: number, a = 255): RGBA => [r, g, b, a];
const clamp01 = (v: number): number => (v < 0 ? 0 : v > 1 ? 1 : v);
const lerp = (a: number, b: number, t: number): number => a + (b - a) * t;
const mix3 = (c1: RGBA, c2: RGBA, t: number): RGBA => [
  lerp(c1[0], c2[0], t),
  lerp(c1[1], c2[1], t),
  lerp(c1[2], c2[2], t),
  lerp(c1[3], c2[3], t),
];

// Source-over blend of one supersampled pixel (display coords scaled by SS).
function px(sx: number, sy: number, c: RGBA): void {
  if (sx < 0 || sy < 0 || sx >= PW || sy >= PH) return;
  const a = clamp01(c[3] / 255);
  if (a <= 0) return;
  const i = (sy * PW + sx) * 4;
  const da = 1 - a;
  buf[i] = c[0] * a + buf[i] * da;
  buf[i + 1] = c[1] * a + buf[i + 1] * da;
  buf[i + 2] = c[2] * a + buf[i + 2] * da;
  buf[i + 3] = 255;
}

// Fill a rectangle in display coords (x0,y0,x1,y1) with a colour function.
function fillRect(
  x0: number,
  y0: number,
  x1: number,
  y1: number,
  col: (x: number, y: number) => RGBA,
): void {
  const sx0 = Math.max(0, Math.floor(x0 * SS));
  const sy0 = Math.max(0, Math.floor(y0 * SS));
  const sx1 = Math.min(PW, Math.ceil(x1 * SS));
  const sy1 = Math.min(PH, Math.ceil(y1 * SS));
  for (let sy = sy0; sy < sy1; sy++) {
    for (let sx = sx0; sx < sx1; sx++) {
      px(sx, sy, col(sx / SS, sy / SS));
    }
  }
}

function fillCircle(
  cx: number,
  cy: number,
  r: number,
  col: (x: number, y: number, d: number) => RGBA,
): void {
  const sx0 = Math.max(0, Math.floor((cx - r - 1) * SS));
  const sy0 = Math.max(0, Math.floor((cy - r - 1) * SS));
  const sx1 = Math.min(PW, Math.ceil((cx + r + 1) * SS));
  const sy1 = Math.min(PH, Math.ceil((cy + r + 1) * SS));
  for (let sy = sy0; sy < sy1; sy++) {
    for (let sx = sx0; sx < sx1; sx++) {
      const x = sx / SS;
      const y = sy / SS;
      const d = Math.hypot(x - cx, y - cy);
      const cov = clamp01((r + 0.5 - d) / 1);
      if (cov <= 0) continue;
      const c = col(x, y, d);
      px(sx, sy, [c[0], c[1], c[2], c[3] * cov]);
    }
  }
}

function fillEllipse(
  cx: number,
  cy: number,
  rx: number,
  ry: number,
  col: (x: number, y: number, d: number) => RGBA,
): void {
  const sx0 = Math.max(0, Math.floor((cx - rx - 1) * SS));
  const sy0 = Math.max(0, Math.floor((cy - ry - 1) * SS));
  const sx1 = Math.min(PW, Math.ceil((cx + rx + 1) * SS));
  const sy1 = Math.min(PH, Math.ceil((cy + ry + 1) * SS));
  for (let sy = sy0; sy < sy1; sy++) {
    for (let sx = sx0; sx < sx1; sx++) {
      const x = sx / SS;
      const y = sy / SS;
      const d = Math.hypot((x - cx) / rx, (y - cy) / ry);
      const cov = clamp01((1.005 - d) / 0.01);
      if (cov <= 0) continue;
      const c = col(x, y, d);
      px(sx, sy, [c[0], c[1], c[2], c[3] * cov]);
    }
  }
}

// Ring (annulus) between rInner and rOuter.
function ring(
  cx: number,
  cy: number,
  rInner: number,
  rOuter: number,
  col: RGBA,
): void {
  fillCircle(cx, cy, rOuter, (x, y, d) => {
    const cov = clamp01((d - rInner + 0.5) / 1);
    return [col[0], col[1], col[2], col[3] * cov];
  });
}

// Thick arc stroke from angle a0 to a1 (radians).
function arcStroke(
  cx: number,
  cy: number,
  r: number,
  a0: number,
  a1: number,
  width: number,
  col: RGBA,
): void {
  const half = width / 2 + 1;
  const sx0 = Math.max(0, Math.floor((cx - r - half) * SS));
  const sy0 = Math.max(0, Math.floor((cy - r - half) * SS));
  const sx1 = Math.min(PW, Math.ceil((cx + r + half) * SS));
  const sy1 = Math.min(PH, Math.ceil((cy + r + half) * SS));
  for (let sy = sy0; sy < sy1; sy++) {
    for (let sx = sx0; sx < sx1; sx++) {
      const x = sx / SS;
      const y = sy / SS;
      const d = Math.hypot(x - cx, y - cy);
      let a = Math.atan2(y - cy, x - cx);
      if (a < a0) a += Math.PI * 2;
      if (a < a0 || a > a1) continue;
      const cov = clamp01((half - Math.abs(d - r)) / 1);
      if (cov <= 0) continue;
      px(sx, sy, [col[0], col[1], col[2], col[3] * cov]);
    }
  }
}

// Filled polygon (even-odd scanline, supersampling gives the AA).
function fillPoly(points: Array<[number, number]>, col: RGBA): void {
  let minX = Infinity;
  let minY = Infinity;
  let maxX = -Infinity;
  let maxY = -Infinity;
  for (const [x, y] of points) {
    minX = Math.min(minX, x);
    minY = Math.min(minY, y);
    maxX = Math.max(maxX, x);
    maxY = Math.max(maxY, y);
  }
  const sx0 = Math.max(0, Math.floor(minX * SS));
  const sy0 = Math.max(0, Math.floor(minY * SS));
  const sx1 = Math.min(PW, Math.ceil(maxX * SS));
  const sy1 = Math.min(PH, Math.ceil(maxY * SS));
  for (let sy = sy0; sy < sy1; sy++) {
    const y = (sy + 0.5) / SS;
    for (let sx = sx0; sx < sx1; sx++) {
      const x = (sx + 0.5) / SS;
      let inside = false;
      for (let i = 0, j = points.length - 1; i < points.length; j = i++) {
        const [xi, yi] = points[i];
        const [xj, yj] = points[j];
        if (yi > y !== yj > y && x < ((xj - xi) * (y - yi)) / (yj - yi) + xi) {
          inside = !inside;
        }
      }
      if (inside) px(sx, sy, col);
    }
  }
}

// Rotated rounded rectangle, filled with a colour function of (u, v)
// where u runs along the length (-w/2..w/2) and v across (-h/2..h/2).
function rotRoundRect(
  cx: number,
  cy: number,
  w: number,
  h: number,
  angle: number,
  r: number,
  col: (u: number, v: number) => RGBA,
): void {
  const cos = Math.cos(angle);
  const sin = Math.sin(angle);
  const ext = Math.hypot(w, h) / 2 + 2;
  const sx0 = Math.max(0, Math.floor((cx - ext) * SS));
  const sy0 = Math.max(0, Math.floor((cy - ext) * SS));
  const sx1 = Math.min(PW, Math.ceil((cx + ext) * SS));
  const sy1 = Math.min(PH, Math.ceil((cy + ext) * SS));
  const hw = w / 2;
  const hh = h / 2;
  for (let sy = sy0; sy < sy1; sy++) {
    for (let sx = sx0; sx < sx1; sx++) {
      const dx = sx / SS - cx;
      const dy = sy / SS - cy;
      const u = dx * cos + dy * sin;
      const v = -dx * sin + dy * cos;
      if (Math.abs(u) > hw || Math.abs(v) > hh) continue;
      // Signed distance to the rounded-rect edge for AA.
      const qx = Math.abs(u) - (hw - r);
      const qy = Math.abs(v) - (hh - r);
      const ax = Math.max(qx, 0);
      const ay = Math.max(qy, 0);
      const d = Math.hypot(ax, ay) + Math.min(Math.max(qx, qy), 0) - r;
      const cov = clamp01((0.5 - d) / 1);
      if (cov <= 0) continue;
      const c = col(u, v);
      px(sx, sy, [c[0], c[1], c[2], c[3] * cov]);
    }
  }
}

// Capsule (thick line) between two points.
function capsule(
  x1: number,
  y1: number,
  x2: number,
  y2: number,
  width: number,
  col: RGBA,
): void {
  const half = width / 2 + 1;
  const sx0 = Math.max(0, Math.floor((Math.min(x1, x2) - half) * SS));
  const sy0 = Math.max(0, Math.floor((Math.min(y1, y2) - half) * SS));
  const sx1 = Math.min(PW, Math.ceil((Math.max(x1, x2) + half) * SS));
  const sy1 = Math.min(PH, Math.ceil((Math.max(y1, y2) + half) * SS));
  const dx = x2 - x1;
  const dy = y2 - y1;
  const len2 = dx * dx + dy * dy;
  for (let sy = sy0; sy < sy1; sy++) {
    for (let sx = sx0; sx < sx1; sx++) {
      const x = sx / SS;
      const y = sy / SS;
      let t = len2 === 0 ? 0 : ((x - x1) * dx + (y - y1) * dy) / len2;
      t = clamp01(t);
      const d = Math.hypot(x - (x1 + t * dx), y - (y1 + t * dy));
      const cov = clamp01((half - d) / 1);
      if (cov <= 0) continue;
      px(sx, sy, [col[0], col[1], col[2], col[3] * cov]);
    }
  }
}

// ---------------------------------------------------------------- colours
const CREAM_TOP = rgb(247, 233, 205);
const CREAM_BOT = rgb(238, 216, 172);
const WOOD_TOP = rgb(178, 128, 80);
const WOOD_BOT = rgb(122, 84, 48);
const WOOD_GRAIN = rgb(96, 62, 30, 34);
const PLATE_RIM = rgb(251, 246, 234);
const PLATE_WELL = rgb(243, 234, 214);
const PLATE_RING = rgb(216, 199, 163);
const GOLD_LIGHT = rgb(247, 201, 72);
const GOLD_MID = rgb(237, 169, 44);
const GOLD_DEEP = rgb(207, 127, 22);
const GOLD_BROWN = rgb(168, 95, 14);
const CREAM_SWIRL = rgb(251, 238, 203);
const CHIVE = rgb(63, 125, 44);
const CHIVE_LIGHT = rgb(93, 163, 63);
const CHILLI = rgb(192, 57, 43);
const TOMATO = rgb(217, 79, 61);
const TOMATO_LIGHT = rgb(242, 160, 142);
const TOAST = rgb(232, 185, 106);
const TOAST_CRUST = rgb(156, 107, 47);
const SAUCE = rgb(217, 95, 43);
const NAPKIN = rgb(139, 154, 122);
const CAPTION = rgb(90, 58, 30, 225);

// ---------------------------------------------------------------- scene
// Background: warm cream wall above, wooden table below.
fillRect(0, 0, W, 340, (x, y) => mix3(CREAM_TOP, CREAM_BOT, y / 340));
fillRect(0, 340, W, H, (x, y) => mix3(WOOD_TOP, WOOD_BOT, (y - 340) / (H - 340)));
// Wood grain: soft wavy horizontal lines on the table.
for (let g = 0; g < 9; g++) {
  const gy = 380 + g * 68;
  const amp = 6 + (g % 3) * 4;
  let prevX = 0;
  let prevY = gy + Math.sin(0) * amp;
  for (let x = 24; x <= W; x += 24) {
    const y = gy + Math.sin((x / W) * Math.PI * 2 * (1 + (g % 2)) + g) * amp;
    capsule(prevX, prevY, x, y, 3, WOOD_GRAIN);
    prevX = x;
    prevY = y;
  }
}

// Linen napkin peeking from under the plate, top-left.
fillPoly(
  [
    [104, 296],
    [436, 262],
    [492, 556],
    [176, 636],
  ],
  rgb(139, 154, 122, 255),
);
fillPoly(
  [
    [128, 322],
    [414, 292],
    [462, 540],
    [196, 610],
  ],
  rgb(158, 172, 140, 255),
);

// Plate drop shadow.
fillEllipse(528, 886, 362, 52, () => rgb(40, 20, 8, 46));
// Plate: rim, ring, well — radial shading, lighter toward the top-left.
fillCircle(512, 560, 332, (x, y) => {
  const t = clamp01((Math.hypot(x - 420, y - 460) / 470));
  return mix3(rgb(255, 252, 244), rgb(238, 228, 204), t);
});
ring(512, 560, 296, 332, PLATE_RING);
fillCircle(512, 560, 296, (x, y) => {
  const t = clamp01(Math.hypot(x - 430, y - 470) / 430);
  return mix3(rgb(250, 244, 228), rgb(233, 220, 192), t);
});

// ---- The omelette roll: one long golden cylinder, laid diagonally.
const ROLL_CX = 512;
const ROLL_CY = 512;
const ROLL_ANG = -0.21; // radians
rotRoundRect(ROLL_CX, ROLL_CY, 560, 168, ROLL_ANG, 80, (u, v) => {
  // Golden gradient across the roll's width: bright on top, deep and
  // browned along the bottom edge, like a cylinder catching warm light.
  const t = clamp01((v + 84) / 168);
  let c = mix3(GOLD_LIGHT, GOLD_DEEP, t * 0.85);
  if (v > 55) c = mix3(c, GOLD_BROWN, clamp01((v - 55) / 29) * 0.45);
  if (v < -55) c = mix3(c, rgb(255, 226, 140), clamp01((-v - 55) / 29) * 0.5);
  // Toasted stripes along the roll.
  const stripe = Math.sin((u + 280) * 0.055);
  if (stripe > 0.86) c = mix3(c, GOLD_BROWN, 0.55);
  return [c[0], c[1], c[2], 255];
});
// Browned seam line along the roll.
{
  const cos = Math.cos(ROLL_ANG);
  const sin = Math.sin(ROLL_ANG);
  const dx = Math.cos(ROLL_ANG + Math.PI / 2);
  const dy = Math.sin(ROLL_ANG + Math.PI / 2);
  const off = 52;
  capsule(
    ROLL_CX - cos * 250 + dx * off,
    ROLL_CY - sin * 250 + dy * off,
    ROLL_CX + cos * 250 + dx * off,
    ROLL_CY + sin * 250 + dy * off,
    5,
    rgb(168, 95, 14, 110),
  );
}
// Spiral ends of the roll: concentric rings showing the rolled layers.
function rollEnd(cx: number, cy: number): void {
  // Cut face of the roll: the spiral of rolled egg, flush with the roll
  // body (no heavy outer ring, so it reads as one cylinder, not a coin).
  fillCircle(cx, cy, 82, (x, y, d) => {
    const t = clamp01(d / 82);
    return mix3(GOLD_LIGHT, GOLD_DEEP, t);
  });
  ring(cx, cy, 76, 82, rgb(207, 127, 22, 140));
  fillCircle(cx, cy, 62, (x, y, d) => mix3(CREAM_SWIRL, GOLD_MID, clamp01(d / 62)));
  ring(cx, cy, 40, 62, GOLD_DEEP);
  fillCircle(cx, cy, 40, (x, y, d) => mix3(GOLD_LIGHT, GOLD_MID, clamp01(d / 40)));
  arcStroke(cx, cy, 24, 0.4, 4.6, 9, CREAM_SWIRL);
  fillCircle(cx, cy, 12, () => GOLD_DEEP);
}
{
  const cos = Math.cos(ROLL_ANG);
  const sin = Math.sin(ROLL_ANG);
  rollEnd(ROLL_CX - cos * 280, ROLL_CY - sin * 280);
  rollEnd(ROLL_CX + cos * 280, ROLL_CY + sin * 280);
}

// ---- Pinwheel slices in front: three rounds cut from the roll, spiral up.
function pinwheel(cx: number, cy: number, r: number): void {
  // Soft contact shadow.
  fillEllipse(cx + 4, cy + r * 0.82, r * 0.95, r * 0.24, () => rgb(90, 50, 10, 60));
  fillCircle(cx, cy, r, (x, y, d) => mix3(GOLD_LIGHT, GOLD_DEEP, clamp01(d / r)));
  ring(cx, cy, r * 0.78, r, GOLD_BROWN);
  fillCircle(cx, cy, r * 0.78, (x, y, d) =>
    mix3(CREAM_SWIRL, GOLD_MID, clamp01(d / (r * 0.78))),
  );
  ring(cx, cy, r * 0.5, r * 0.78, GOLD_DEEP);
  fillCircle(cx, cy, r * 0.5, (x, y, d) => mix3(GOLD_LIGHT, GOLD_MID, clamp01(d / (r * 0.5))));
  arcStroke(cx, cy, r * 0.3, 0.6, 4.9, r * 0.16, CREAM_SWIRL);
  fillCircle(cx, cy, r * 0.14, () => GOLD_DEEP);
  // Gloss highlight: a soft light spot, upper left.
  fillEllipse(cx - r * 0.34, cy - r * 0.4, r * 0.3, r * 0.18, () =>
    rgb(255, 246, 214, 110),
  );
}
pinwheel(398, 668, 80);
pinwheel(516, 692, 86);
pinwheel(634, 666, 78);

// ---- Gloss highlight along the top of the roll.
{
  const cos = Math.cos(ROLL_ANG);
  const sin = Math.sin(ROLL_ANG);
  const dx = Math.cos(ROLL_ANG + Math.PI / 2);
  const dy = Math.sin(ROLL_ANG + Math.PI / 2);
  capsule(
    ROLL_CX - cos * 230 + dx * -38,
    ROLL_CY - sin * 230 + dy * -38,
    ROLL_CX + cos * 230 + dx * -38,
    ROLL_CY + sin * 230 + dy * -38,
    16,
    rgb(255, 240, 190, 70),
  );
}

// ---- Sauce drizzle: a glossy wavy line across the roll.
{
  const cos = Math.cos(ROLL_ANG);
  const sin = Math.sin(ROLL_ANG);
  let px0 = ROLL_CX - cos * 240;
  let py0 = ROLL_CY - sin * 240 - 10;
  for (let s = 1; s <= 20; s++) {
    const t = s / 20;
    const bx = ROLL_CX - cos * 240 + cos * 480 * t;
    const by = ROLL_CY - sin * 240 + sin * 480 * t - 10 + Math.sin(t * Math.PI * 5) * 16;
    capsule(px0, py0, bx, by, 7, rgb(217, 95, 43, 215));
    px0 = bx;
    py0 = by;
  }
}

// ---- Chives: small green batons scattered over the dish.
const chives: Array<[number, number, number, number]> = [
  [430, 470, 26, 0.5], [560, 452, 24, -0.4], [640, 520, 26, 1.1],
  [470, 560, 22, 0.9], [380, 620, 24, -0.8], [520, 640, 26, 0.3],
  [610, 700, 22, -1.2], [450, 700, 24, 0.7], [300, 540, 22, 1.4],
  [700, 560, 24, -0.6], [540, 560, 22, 1.9], [660, 640, 24, 0.2],
  [400, 740, 22, -0.5], [580, 740, 24, 1.0],
];
for (let ci = 0; ci < chives.length; ci++) {
  const [x, y, len, ang] = chives[ci];
  const dx = Math.cos(ang) * len / 2;
  const dy = Math.sin(ang) * len / 2;
  // Deterministic alternation (never Math.random: output must be byte-identical).
  capsule(x - dx, y - dy, x + dx, y + dy, 6, ci % 2 === 0 ? CHIVE : CHIVE_LIGHT);
}

// ---- Chilli flakes: tiny red shards.
const flakes: Array<[number, number, number]> = [
  [470, 500, 0.4], [600, 470, 1.2], [520, 520, 2.1], [380, 560, 0.9],
  [660, 600, 1.7], [440, 660, 0.2], [580, 680, 2.6], [700, 640, 1.0],
  [500, 740, 1.5], [340, 640, 2.9],
];
for (const [x, y, a] of flakes) {
  const s = 7;
  fillPoly(
    [
      [x + Math.cos(a) * s, y + Math.sin(a) * s],
      [x + Math.cos(a + 2.1) * s * 0.7, y + Math.sin(a + 2.1) * s * 0.7],
      [x + Math.cos(a + 4.2) * s * 0.7, y + Math.sin(a + 4.2) * s * 0.7],
    ],
    CHILLI,
  );
}

// ---- Tomato wedges at the plate's right edge: pie-slice wedges with a
// curved outer edge, red flesh and a paler juicy centre.
function tomatoWedge(cx: number, cy: number, a0: number, a1: number, s: number): void {
  const pts: Array<[number, number]> = [[cx, cy]];
  const steps = 12;
  for (let i = 0; i <= steps; i++) {
    const a = a0 + ((a1 - a0) * i) / steps;
    pts.push([cx + Math.cos(a) * s, cy + Math.sin(a) * s]);
  }
  fillPoly(pts, TOMATO);
  const inner: Array<[number, number]> = [[cx, cy]];
  for (let i = 0; i <= steps; i++) {
    const a = a0 + ((a1 - a0) * i) / steps;
    inner.push([cx + Math.cos(a) * s * 0.62, cy + Math.sin(a) * s * 0.62]);
  }
  fillPoly(inner, TOMATO_LIGHT);
  fillCircle(cx + Math.cos((a0 + a1) / 2) * s * 0.3, cy + Math.sin((a0 + a1) / 2) * s * 0.3, 4, () =>
    rgb(250, 220, 200, 255),
  );
}
tomatoWedge(748, 700, -1.9, -0.5, 58);
tomatoWedge(792, 648, -1.2, 0.2, 50);

// ---- Toast triangles at the plate's left edge.
function toastTri(cx: number, cy: number, ang: number, s: number): void {
  const c = Math.cos(ang);
  const sn = Math.sin(ang);
  const rot = (x: number, y: number): [number, number] => [
    cx + x * c - y * sn,
    cy + x * sn + y * c,
  ];
  fillPoly([rot(-s, s * 0.7), rot(s, s * 0.7), rot(0, -s)], TOAST_CRUST);
  fillPoly(
    [rot(-s * 0.82, s * 0.55), rot(s * 0.82, s * 0.55), rot(0, -s * 0.8)],
    TOAST,
  );
  // Toasted spots.
  fillCircle(cx - s * 0.3, cy + s * 0.2, 6, () => rgb(190, 130, 50, 160));
  fillCircle(cx + s * 0.25, cy - s * 0.1, 5, () => rgb(190, 130, 50, 160));
}
toastTri(272, 796, 0.4, 58);
toastTri(352, 828, -0.3, 50);

// ---- Steam: soft wavy columns rising off the hot dish.
function steam(cx: number, y0: number, len: number, phase: number): void {
  const steps = 26;
  for (let s = 0; s <= steps; s++) {
    const t = s / steps;
    const x = cx + Math.sin(t * Math.PI * 2.1 + phase) * 16 * (1 - t * 0.3);
    const y = y0 - t * len;
    const r = 11 * (1 - t * 0.45);
    const a = Math.round(34 * (1 - t * 0.55));
    fillCircle(x, y, r, () => rgb(255, 250, 240, a));
  }
}
steam(430, 430, 150, 0);
steam(540, 415, 170, 1.7);
steam(650, 435, 140, 3.4);

// ---------------------------------------------------------------- downsample
const out = new Uint8ClampedArray(W * H * 4);
for (let y = 0; y < H; y++) {
  for (let x = 0; x < W; x++) {
    let r = 0;
    let g = 0;
    let b = 0;
    for (let dy = 0; dy < SS; dy++) {
      for (let dx = 0; dx < SS; dx++) {
        const i = ((y * SS + dy) * PW + (x * SS + dx)) * 4;
        r += buf[i];
        g += buf[i + 1];
        b += buf[i + 2];
      }
    }
    const o = (y * W + x) * 4;
    out[o] = r / (SS * SS);
    out[o + 1] = g / (SS * SS);
    out[o + 2] = b / (SS * SS);
    out[o + 3] = 255;
  }
}

// Vignette: gentle darkening toward the corners.
for (let y = 0; y < H; y++) {
  for (let x = 0; x < W; x++) {
    const d = Math.hypot((x - W / 2) / (W / 2), (y - H / 2) / (H / 2));
    const v = clamp01((d - 0.72) / 0.55);
    if (v <= 0) continue;
    const a = v * 0.16;
    const o = (y * W + x) * 4;
    out[o] *= 1 - a;
    out[o + 1] *= 1 - a;
    out[o + 2] *= 1 - a;
  }
}

// ---------------------------------------------------------------- caption
// Tiny 5x7 bitmap font (rows as 5-bit numbers) for the caption line.
const FONT: Record<string, number[]> = {
  A: [0x0e, 0x11, 0x11, 0x1f, 0x11, 0x11, 0x11],
  B: [0x1e, 0x11, 0x11, 0x1e, 0x11, 0x11, 0x1e],
  D: [0x1e, 0x11, 0x11, 0x11, 0x11, 0x11, 0x1e],
  E: [0x1f, 0x10, 0x10, 0x1e, 0x10, 0x10, 0x1f],
  F: [0x1f, 0x10, 0x10, 0x1e, 0x10, 0x10, 0x10],
  G: [0x0e, 0x11, 0x10, 0x17, 0x11, 0x11, 0x0f],
  K: [0x11, 0x12, 0x14, 0x18, 0x14, 0x12, 0x11],
  L: [0x10, 0x10, 0x10, 0x10, 0x10, 0x10, 0x1f],
  N: [0x11, 0x19, 0x15, 0x13, 0x11, 0x11, 0x11],
  O: [0x0e, 0x11, 0x11, 0x11, 0x11, 0x11, 0x0e],
  R: [0x1e, 0x11, 0x11, 0x1e, 0x14, 0x12, 0x11],
  S: [0x0f, 0x10, 0x10, 0x0e, 0x01, 0x01, 0x1e],
  T: [0x1f, 0x04, 0x04, 0x04, 0x04, 0x04, 0x04],
  Y: [0x11, 0x11, 0x11, 0x0e, 0x04, 0x04, 0x04],
  "·": [0, 0, 0, 0, 0x0c, 0x0c, 0],
  " ": [0, 0, 0, 0, 0, 0, 0],
};
function drawText(text: string, cx: number, y: number, scale: number, col: RGBA): void {
  const adv = 6 * scale;
  const total = text.length * adv - scale;
  let x = Math.round(cx - total / 2);
  for (const ch of text) {
    const glyph = FONT[ch] ?? FONT[" "];
    for (let row = 0; row < 7; row++) {
      for (let bit = 0; bit < 5; bit++) {
        if ((glyph[row] >> (4 - bit)) & 1) {
          for (let dy = 0; dy < scale; dy++) {
            for (let dx = 0; dx < scale; dx++) {
              const ox = x + bit * scale + dx;
              const oy = y + row * scale + dy;
              if (ox < 0 || oy < 0 || ox >= W || oy >= H) continue;
              const o = (oy * W + ox) * 4;
              const a = col[3] / 255;
              out[o] = col[0] * a + out[o] * (1 - a);
              out[o + 1] = col[1] * a + out[o + 1] * (1 - a);
              out[o + 2] = col[2] * a + out[o + 2] * (1 - a);
            }
          }
        }
      }
    }
    x += adv;
  }
}
drawText("ONE EGG · ONE LEGENDARY BREAKFAST", W / 2, 946, 4, rgb(70, 45, 22, 235));

// ---------------------------------------------------------------- PNG encode
const CRC_TABLE: Uint32Array = (() => {
  const table = new Uint32Array(256);
  for (let n = 0; n < 256; n++) {
    let c = n;
    for (let k = 0; k < 8; k++) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1;
    table[n] = c >>> 0;
  }
  return table;
})();
function crc32(data: Buffer): number {
  let c = 0xffffffff;
  for (let i = 0; i < data.length; i++) {
    c = CRC_TABLE[(c ^ data[i]) & 0xff] ^ (c >>> 8);
  }
  return (c ^ 0xffffffff) >>> 0;
}
function chunk(type: string, data: Buffer): Buffer {
  const outBuf = Buffer.alloc(12 + data.length);
  outBuf.writeUInt32BE(data.length, 0);
  outBuf.write(type, 4, "ascii");
  data.copy(outBuf, 8);
  const crc = crc32(Buffer.concat([Buffer.from(type, "ascii"), data]));
  outBuf.writeUInt32BE(crc, 8 + data.length);
  return outBuf;
}
function encodePNG(w: number, h: number, rgba: Uint8ClampedArray): Buffer {
  const raw = Buffer.alloc((w * 4 + 1) * h);
  for (let y = 0; y < h; y++) {
    raw[y * (w * 4 + 1)] = 0; // filter: none
    Buffer.from(rgba.buffer, y * w * 4, w * 4).copy(raw, y * (w * 4 + 1) + 1);
  }
  const compressed = deflateSync(raw, { level: 9 });
  const ihdr = Buffer.alloc(13);
  ihdr.writeUInt32BE(w, 0);
  ihdr.writeUInt32BE(h, 4);
  ihdr[8] = 8; // bit depth
  ihdr[9] = 6; // colour type RGBA
  ihdr[10] = 0;
  ihdr[11] = 0;
  ihdr[12] = 0;
  return Buffer.concat([
    Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]),
    chunk("IHDR", ihdr),
    chunk("IDAT", compressed),
    chunk("IEND", Buffer.alloc(0)),
  ]);
}

// ---------------------------------------------------------------- write out
const outDir: string = process.env.OUTPUT_DIR ?? "/output";
mkdirSync(outDir, { recursive: true });
const outPath: string = join(outDir, "entry.png");
rmSync(outPath, { force: true }); // only the known file, never the dir
const png: Buffer = encodePNG(W, H, out);
writeFileSync(outPath, png);

// Re-read and verify the gate before exiting.
const back: Buffer = readFileSync(outPath);
if (!back.equals(png)) throw new Error("entry.png differs after re-read");
if (back.length > 1048576) {
  throw new Error(`entry.png is ${back.length} bytes, over the 1 MiB gate`);
}
const sig = Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]);
if (!back.subarray(0, 8).equals(sig)) throw new Error("entry.png is not a PNG");
if (back.readUInt32BE(16) !== W || back.readUInt32BE(20) !== H) {
  throw new Error("entry.png dimensions are not 1024x1024");
}
console.log(
  `wrote ${outPath}: ${back.length} bytes, 1024x1024, sha256 ${createHash("sha256").update(back).digest("hex")}`,
);
