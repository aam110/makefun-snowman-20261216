// Snowman on His First Beach Job: The Melting Ice Cream Seller
// One deterministic 1024x1024 PNG, Node stdlib only, own rasterizer + PNG encoder.
import { mkdirSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { deflateSync } from "node:zlib";

const W = 1024;
const H = 1024;
type Col = [number, number, number];
const buf = new Uint8ClampedArray(W * H * 4);

const clamp = (v: number, a: number, b: number): number => (v < a ? a : v > b ? b : v);
const lerp = (a: number, b: number, t: number): number => a + (b - a) * t;
const mix = (c1: Col, c2: Col, t: number): Col => [
  lerp(c1[0], c2[0], t),
  lerp(c1[1], c2[1], t),
  lerp(c1[2], c2[2], t),
];
// deterministic hash noise in [0,1)
const hash = (x: number, y: number, s: number): number => {
  let n = (x * 374761393 + y * 668265263 + s * 1442695040888963407) % 4294967296;
  n = (n ^ (n >> 13)) * 1274126177 % 4294967296;
  return ((n ^ (n >> 16)) >>> 0) / 4294967296;
};
let seed = 987654321;
const rnd = (): number => {
  seed = (seed * 1103515245 + 12345) % 2147483648;
  return seed / 2147483648;
};

function px(x: number, y: number, c: Col, a: number = 1): void {
  if (x < 0 || y < 0 || x >= W || y >= H) return;
  const i = (y * W + x) * 4;
  buf[i] = lerp(buf[i], c[0], a);
  buf[i + 1] = lerp(buf[i + 1], c[1], a);
  buf[i + 2] = lerp(buf[i + 2], c[2], a);
  buf[i + 3] = 255;
}

// Fill a shape defined by inside(x,y); colour may vary per pixel.
function fill(
  x0: number, y0: number, x1: number, y1: number,
  inside: (x: number, y: number) => boolean,
  colour: Col | ((x: number, y: number) => Col),
  alpha: number = 1,
): void {
  const xa = Math.max(0, Math.floor(x0)), xb = Math.min(W - 1, Math.ceil(x1));
  const ya = Math.max(0, Math.floor(y0)), yb = Math.min(H - 1, Math.ceil(y1));
  for (let y = ya; y <= yb; y++) {
    for (let x = xa; x <= xb; x++) {
      if (inside(x + 0.5, y + 0.5)) {
        px(x, y, typeof colour === "function" ? colour(x, y) : colour, alpha);
      }
    }
  }
}

const INK: Col = [38, 52, 84]; // deep navy outline

function ellipse(cx: number, cy: number, rx: number, ry: number,
  colour: Col | ((x: number, y: number) => Col), alpha: number = 1, outline: number = 0): void {
  if (outline > 0) ellipse(cx, cy, rx + outline, ry + outline, INK, 1, 0);
  fill(cx - rx, cy - ry, cx + rx, cy + ry,
    (x, y) => ((x - cx) / rx) ** 2 + ((y - cy) / ry) ** 2 <= 1, colour, alpha);
}
function circle(cx: number, cy: number, r: number,
  colour: Col | ((x: number, y: number) => Col), alpha: number = 1, outline: number = 0): void {
  ellipse(cx, cy, r, r, colour, alpha, outline);
}
// Softly shaded ball: light from upper right (sun side), cool shadow lower left.
function ball(cx: number, cy: number, rx: number, ry: number,
  light: Col, mid: Col, shade: Col, outline: number = 5): void {
  ellipse(cx, cy, rx, ry, (x, y) => {
    const nx = (x - cx) / rx, ny = (y - cy) / ry;
    const t = clamp(0.52 - nx * 0.38 + ny * 0.42, 0, 1); // 0 = lit, 1 = shade
    const c = t < 0.5 ? mix(light, mid, t * 2) : mix(mid, shade, (t - 0.5) * 2);
    const rim = Math.sqrt(nx * nx + ny * ny);
    return rim > 0.93 ? mix(c, shade, 0.45) : c;
  }, 1, outline);
}
function poly(pts: [number, number][], colour: Col | ((x: number, y: number) => Col),
  alpha: number = 1, outline: number = 0): void {
  const xs = pts.map((p) => p[0]), ys = pts.map((p) => p[1]);
  fill(Math.min(...xs), Math.min(...ys), Math.max(...xs), Math.max(...ys), (x, y) => {
    let inside = false;
    for (let i = 0, j = pts.length - 1; i < pts.length; j = i++) {
      const [xi, yi] = pts[i], [xj, yj] = pts[j];
      if ((yi > y) !== (yj > y) && x < ((xj - xi) * (y - yi)) / (yj - yi) + xi) inside = !inside;
    }
    return inside;
  }, colour, alpha);
  if (outline > 0) {
    for (let i = 0; i < pts.length; i++) {
      const a = pts[i], b = pts[(i + 1) % pts.length];
      line(a[0], a[1], b[0], b[1], outline, INK);
    }
  }
}
function line(x1: number, y1: number, x2: number, y2: number, w: number,
  colour: Col, alpha: number = 1): void {
  const r = w / 2, dx = x2 - x1, dy = y2 - y1, len2 = dx * dx + dy * dy || 1;
  fill(Math.min(x1, x2) - r, Math.min(y1, y2) - r, Math.max(x1, x2) + r, Math.max(y1, y2) + r,
    (x, y) => {
      const t = clamp(((x - x1) * dx + (y - y1) * dy) / len2, 0, 1);
      const ex = x1 + dx * t - x, ey = y1 + dy * t - y;
      return ex * ex + ey * ey <= r * r;
    }, colour, alpha);
}
// Tapered stroke along a quadratic bezier.
function stroke(p0: [number, number], p1: [number, number], p2: [number, number],
  w0: number, w1: number, colour: Col, alpha: number = 1): void {
  const steps = 60;
  let prev: [number, number] = p0;
  for (let i = 1; i <= steps; i++) {
    const t = i / steps, u = 1 - t;
    const pt: [number, number] = [
      u * u * p0[0] + 2 * u * t * p1[0] + t * t * p2[0],
      u * u * p0[1] + 2 * u * t * p1[1] + t * t * p2[1],
    ];
    line(prev[0], prev[1], pt[0], pt[1], lerp(w0, w1, t), colour, alpha);
    prev = pt;
  }
}
function arcStroke(cx: number, cy: number, rx: number, ry: number,
  a0: number, a1: number, w: number, colour: Col, alpha: number = 1): void {
  const steps = 70;
  let prev: [number, number] = [cx + rx * Math.cos(a0), cy + ry * Math.sin(a0)];
  for (let i = 1; i <= steps; i++) {
    const a = lerp(a0, a1, i / steps);
    const pt: [number, number] = [cx + rx * Math.cos(a), cy + ry * Math.sin(a)];
    line(prev[0], prev[1], pt[0], pt[1], w, colour, alpha);
    prev = pt;
  }
}
// Teardrop: round bottom, pointed top.
function drop(cx: number, cy: number, r: number, colour: Col, alpha: number = 1, outline: number = 0): void {
  if (outline > 0) drop(cx, cy, r + outline, INK, 1, 0);
  fill(cx - r, cy - r * 2.1, cx + r, cy + r, (x, y) => {
    const dy = y - cy;
    if (dy >= 0) return (x - cx) ** 2 + dy * dy <= r * r;
    const t = -dy / (r * 2.1);
    return Math.abs(x - cx) <= r * (1 - t) * (1 - t * 0.35);
  }, colour, alpha);
}

/* ============================== SKY ============================== */
for (let y = 0; y < 400; y++) {
  const t = y / 400;
  const c = t < 0.6 ? mix([38, 150, 222], [96, 196, 240], t / 0.6)
                    : mix([96, 196, 240], [196, 238, 250], (t - 0.6) / 0.4);
  for (let x = 0; x < W; x++) {
    const warm = clamp((x - 620) / 420, 0, 1) * clamp(1 - y / 380, 0, 1);
    px(x, y, mix(c, [255, 226, 160], warm * 0.35));
  }
}
// sun rays (behind everything top-right)
for (let i = 0; i < 12; i++) {
  const a = (i / 12) * Math.PI * 2 + 0.26;
  const a2 = a + 0.13;
  poly([[905, 108],
    [905 + Math.cos(a) * 330, 108 + Math.sin(a) * 330],
    [905 + Math.cos(a2) * 330, 108 + Math.sin(a2) * 330]], [255, 222, 110], 0.32);
}
circle(905, 108, 86, [255, 196, 64], 0.35);
circle(905, 108, 64, (x, y) => mix([255, 226, 110], [255, 178, 44], clamp((y - 44) / 128, 0, 1)), 1, 5);
circle(882, 84, 20, [255, 246, 196], 0.8);

function cloud(cx: number, cy: number, s: number): void {
  const puffs: [number, number, number][] = [
    [0, 0, 52], [-52, 12, 38], [54, 10, 42], [-24, -20, 40], [28, -24, 44], [86, 22, 28], [-88, 24, 26],
  ];
  for (const [dx, dy, r] of puffs) circle(cx + dx * s, cy + dy * s + 7 * s, r * s, [168, 216, 242]);
  for (const [dx, dy, r] of puffs) {
    circle(cx + dx * s, cy + dy * s, r * s, (x, y) =>
      mix([255, 255, 255], [214, 238, 252], clamp((y - (cy - 40 * s)) / (90 * s), 0, 1)));
  }
}
cloud(150, 96, 1.05);
cloud(430, 62, 0.72);
cloud(668, 150, 0.6);
cloud(60, 232, 0.55);
// birds
for (const [bx, by, s] of [[300, 150, 1], [368, 116, 0.75], [590, 96, 0.85], [120, 300, 0.7]] as [number, number, number][]) {
  arcStroke(bx - 16 * s, by, 17 * s, 11 * s, Math.PI * 1.08, Math.PI * 1.92, 4.5 * s, [30, 70, 110]);
  arcStroke(bx + 16 * s, by, 17 * s, 11 * s, Math.PI * 1.08, Math.PI * 1.92, 4.5 * s, [30, 70, 110]);
}

/* ============================== SEA ============================== */
for (let y = 372; y < 580; y++) {
  const t = (y - 372) / 208;
  const c = mix([16, 138, 196], [64, 206, 214], t);
  for (let x = 0; x < W; x++) {
    const sparkle = hash(x >> 2, y >> 1, 7) > 0.986 ? 0.5 : 0;
    const sunpath = clamp(1 - Math.abs(x - 880) / 260, 0, 1) * 0.28;
    px(x, y, mix(mix(c, [255, 224, 150], sunpath), [255, 255, 255], sparkle));
  }
}
// distant headland + lighthouse silhouette (left horizon)
poly([[0, 374], [0, 330], [70, 312], [150, 330], [205, 356], [230, 374]], [52, 128, 160]);
poly([[96, 318], [108, 318], [105, 282], [99, 282]], [240, 248, 252]);
poly([[97, 300], [107, 300], [106, 290], [98, 290]], [228, 76, 76]);
circle(102, 276, 7, [255, 214, 90], 1, 3);
// sailboat (far right, clear of the cone)
poly([[912, 408], [976, 408], [960, 430], [926, 430]], [146, 84, 52], 1, 4);
line(944, 408, 944, 338, 5, [90, 58, 36]);
poly([[948, 342], [948, 404], [982, 404]], [255, 250, 238], 1, 4);
poly([[940, 350], [940, 404], [912, 404]], [255, 120, 110], 1, 4);
ellipse(944, 436, 46, 6, [255, 255, 255], 0.55);
// wave rows: scalloped foam
for (let row = 0; row < 5; row++) {
  const wy = 396 + row * 40, amp = 7 + row * 2.2;
  for (let x = -20; x < W + 20; x += 64) {
    const off = (row % 2) * 32;
    arcStroke(x + off, wy, 30, amp, Math.PI * 1.05, Math.PI * 1.95, 5,
      [255, 255, 255], 0.35 + row * 0.1);
  }
}
// shoreline foam band
fill(0, 548, W, 596, (x, y) => y > 560 + Math.sin(x / 57) * 9 + Math.sin(x / 23) * 4,
  (x, y) => mix([255, 255, 255], [168, 230, 228], clamp((y - 556) / 40, 0, 1)), 0.95);
for (let i = 0; i < 90; i++) {
  const fx = rnd() * W, fy = 556 + rnd() * 34;
  ellipse(fx, fy, 8 + rnd() * 22, 3 + rnd() * 4, [255, 255, 255], 0.5);
}

/* ============================== SAND ============================== */
for (let y = 580; y < H; y++) {
  const t = (y - 580) / (H - 580);
  const c = mix([250, 220, 158], [244, 192, 112], t);
  for (let x = 0; x < W; x++) {
    const n = hash(x, y, 3);
    const speck = n > 0.965 ? 0.22 : n < 0.03 ? -0.14 : 0;
    px(x, y, mix(c, speck > 0 ? [255, 246, 214] : [198, 146, 82], Math.abs(speck)));
  }
}
// wet sand sheen near water
fill(0, 580, W, 640, (_x, y) => y < 640, [236, 204, 146], 0.45);
// dune mounds + grass tufts at edges
ellipse(60, 640, 150, 42, [248, 214, 146]);
ellipse(980, 628, 140, 38, [248, 214, 146]);
for (const gx of [24, 66, 108, 940, 982]) {
  for (let i = -2; i <= 2; i++) {
    stroke([gx, 622], [gx + i * 9, 588], [gx + i * 17, 566 - Math.abs(i) * 4], 5, 2, [64, 158, 92]);
  }
}
// footprints trail toward the cart
for (let i = 0; i < 7; i++) {
  const fx = 120 + i * 78, fy = 952 - i * 16 + (i % 2) * 22;
  ellipse(fx, fy, 13, 19, [214, 164, 100], 0.75);
  ellipse(fx, fy - 2, 9, 14, [226, 180, 116], 0.8);
}
// shells + starfish scattered
function shell(cx: number, cy: number, s: number, c: Col): void {
  fill(cx - 20 * s, cy - 18 * s, cx + 20 * s, cy + 8 * s, (x, y) =>
    ((x - cx) / (20 * s)) ** 2 + ((y - cy) / (18 * s)) ** 2 <= 1 && y <= cy + 6 * s, c, 1);
  for (let i = -2; i <= 2; i++) line(cx, cy + 6 * s, cx + i * 9 * s, cy - 15 * s, 2.4 * s, mix(c, INK, 0.25), 0.7);
}
shell(168, 902, 1, [255, 183, 197]);
shell(884, 958, 1.2, [255, 214, 165]);
shell(96, 806, 0.8, [199, 181, 255]);
function starfish(cx: number, cy: number, r: number): void {
  const pts: [number, number][] = [];
  for (let i = 0; i < 10; i++) {
    const a = -Math.PI / 2 + (i * Math.PI) / 5, rr = i % 2 === 0 ? r : r * 0.48;
    pts.push([cx + Math.cos(a) * rr, cy + Math.sin(a) * rr]);
  }
  poly(pts, [255, 140, 66], 1, 4);
  circle(cx, cy, r * 0.16, [255, 196, 120]);
  for (let i = 0; i < 5; i++) {
    const a = -Math.PI / 2 + (i * Math.PI * 2) / 5;
    circle(cx + Math.cos(a) * r * 0.55, cy + Math.sin(a) * r * 0.55, 3.4, [255, 210, 150]);
  }
}
starfish(238, 962, 34);
starfish(948, 842, 26);

/* ================== LEFT: UMBRELLA + TOWEL ================== */
ellipse(158, 782, 168, 30, [206, 158, 94], 0.55); // shadow
// towel
poly([[30, 806], [236, 782], [272, 858], [58, 888]], (x, y) =>
  Math.floor((x + y * 0.6) / 38) % 2 === 0 ? [255, 107, 107] : [255, 244, 224], 1, 4);
// umbrella pole (tilted, reaching up into the canopy)
line(178, 792, 120, 468, 9, [120, 84, 52]);
line(178, 792, 120, 468, 4, [168, 122, 78]);
// canopy: striped dome wedges from apex to a scalloped rim
const UX = 118, UY = 512;
for (let i = 0; i < 8; i++) {
  const t0 = i / 8, t1 = (i + 1) / 8;
  const pts: [number, number][] = [[UX, UY - 132]];
  for (let k = 0; k <= 6; k++) {
    const t = lerp(t0, t1, k / 6), a = Math.PI * (1 - t);
    pts.push([UX + Math.cos(a) * 188, UY - Math.sin(a) * 34]);
  }
  poly(pts, i % 2 === 0 ? [255, 92, 92] : [255, 248, 232], 1, 3);
}
for (let i = 0; i <= 8; i++) {
  const a = Math.PI * (1 - i / 8);
  circle(UX + Math.cos(a) * 188, UY - Math.sin(a) * 34, 12,
    i % 2 === 0 ? [255, 248, 232] : [255, 92, 92], 1, 3);
}
line(UX, UY - 132, UX, UY - 164, 7, [120, 84, 52]);
circle(UX, UY - 168, 9, [255, 196, 64], 1, 3);
// beach ball resting on the towel
ball(128, 820, 40, 40, [255, 255, 255], [240, 244, 248], [196, 214, 232], 4);
fill(88, 780, 168, 860, (x, y) => {
  const dx = x - 128, dy = y - 820;
  if (dx * dx + dy * dy > 40 * 40) return false;
  const a = Math.atan2(dy, dx);
  return (a > -0.9 && a < 0.35) || (a > 1.9 && a < 3.1);
}, [255, 92, 92], 0.95);
fill(88, 780, 168, 860, (x, y) => {
  const dx = x - 128, dy = y - 820;
  if (dx * dx + dy * dy > 40 * 40) return false;
  const a = Math.atan2(dy, dx);
  return a > 0.45 && a < 1.8;
}, [42, 172, 220], 0.95);
fill(88, 780, 168, 860, (x, y) => {
  const dx = x - 128, dy = y - 820;
  if (dx * dx + dy * dy > 40 * 40) return false;
  const a = Math.atan2(dy, dx);
  return a > -2.2 && a < -1.0;
}, [255, 196, 64], 0.95);
circle(128, 820, 9, [255, 255, 255], 1, 3);
// bucket + spade
poly([[36, 896], [102, 896], [92, 958], [46, 958]], [42, 172, 220], 1, 4);
ellipse(69, 896, 34, 10, [140, 222, 248], 1, 4);
arcStroke(69, 894, 34, 26, Math.PI, Math.PI * 2, 5, [255, 196, 64]);
line(104, 952, 138, 908, 8, [255, 140, 66]);
poly([[132, 884], [158, 900], [140, 922], [120, 906]], [255, 140, 66], 1, 3);

/* ================== RIGHT: ICE-CREAM CART ================== */
ellipse(852, 922, 178, 30, [206, 158, 94], 0.55); // shadow
// poles + canopy
line(742, 700, 742, 560, 8, [110, 76, 48]);
line(972, 700, 972, 560, 8, [110, 76, 48]);
// canopy: scalloped striped awning
fill(716, 486, 998, 586, (x, y) => {
  const top = 500 + Math.abs(x - 857) * 0.10;
  const scallop = 566 + Math.abs(Math.sin((x - 716) / 282 * Math.PI * 5)) * 16;
  return y >= top && y <= scallop;
}, (x) => Math.floor((x - 716) / 40) % 2 === 0 ? [255, 92, 120] : [255, 248, 240]);
arcStroke(857, 560, 141, 74, Math.PI * 1.02, Math.PI * 1.98, 5, INK);
for (let i = 0; i < 5; i++) {
  const sx = 744 + i * 56.4;
  arcStroke(sx, 566, 28, 16, 0, Math.PI, 4, INK, 0.85);
}
circle(857, 492, 11, [255, 196, 64], 1, 3);
// counter with tubs
poly([[728, 700], [986, 700], [986, 724], [728, 724]], [146, 92, 58], 1, 4);
const tubCols: Col[] = [[255, 150, 190], [150, 230, 190], [255, 244, 200], [150, 110, 80]];
for (let i = 0; i < 4; i++) {
  const tx = 772 + i * 58;
  ellipse(tx, 692, 27, 15, tubCols[i], 1, 4);
  ellipse(tx - 8, 686, 11, 6, mix(tubCols[i], [255, 255, 255], 0.55), 0.9);
  for (let s = 0; s < 6; s++) {
    const sx = tx - 18 + hash(i, s, 11) * 36, sy = 684 + hash(s, i, 12) * 12;
    line(sx, sy, sx + 6, sy + 3, 3, [[255, 80, 120], [60, 190, 240], [255, 196, 64]][s % 3]);
  }
}
// stack of spare cones
for (let i = 0; i < 3; i++) {
  poly([[946 + i * 4, 648 - i * 16], [976 + i * 4, 648 - i * 16], [961 + i * 4, 696 - i * 16]],
    [232, 168, 96], 1, 3);
}
// cart body: pink panels
poly([[736, 724], [978, 724], [966, 878], [748, 878]], (x, y) => {
  const stripe = Math.floor((x - 736) / 34) % 2 === 0;
  const c: Col = stripe ? [255, 150, 178] : [255, 238, 242];
  return mix(c, [214, 110, 140], clamp((y - 724) / 260, 0, 0.45));
}, 1, 5);
poly([[736, 724], [978, 724], [976, 756], [738, 756]], [255, 92, 120], 1, 4);
// round pictogram sign (cone picture, no words)
circle(857, 806, 46, [255, 252, 244], 1, 5);
poly([[838, 806], [876, 806], [857, 848]], [232, 168, 96], 1, 3);
circle(857, 790, 21, [255, 150, 190], 1, 3);
circle(857, 766, 6, [224, 48, 72], 1, 2);
// big wheel + leg + handle
circle(800, 892, 44, [255, 248, 236], 1, 6);
for (let i = 0; i < 6; i++) {
  const a = (i * Math.PI) / 3;
  line(800, 892, 800 + Math.cos(a) * 40, 892 + Math.sin(a) * 40, 5, [146, 92, 58]);
}
circle(800, 892, 11, [255, 92, 120], 1, 3);
line(938, 878, 950, 928, 9, [110, 76, 48]);
line(736, 760, 694, 724, 9, [110, 76, 48]);
circle(690, 720, 9, [146, 92, 58], 1, 3);
// seagull perched on the right end of the canopy
ellipse(936, 478, 34, 21, [255, 255, 255], 1, 4);
poly([[908, 470], [872, 452], [904, 490]], [214, 230, 242], 1, 3); // tail
circle(966, 462, 17, [255, 255, 255], 1, 4);
poly([[980, 460], [1006, 468], [980, 474]], [255, 170, 40], 1, 3);
circle(970, 458, 3.6, INK);
ellipse(934, 480, 22, 12, [196, 220, 238], 1, 3); // wing
line(928, 498, 926, 512, 4, [255, 170, 40]);
line(944, 498, 944, 512, 4, [255, 170, 40]);

/* ================== SNOWMAN ================== */
const SX = 452;
// melt puddle (glossy) + ripples
ellipse(SX - 6, 924, 252, 52, [120, 206, 240], 1, 5);
ellipse(SX - 6, 916, 228, 42, (x, y) => mix([196, 238, 252], [110, 198, 238], clamp((y - 878) / 80, 0, 1)));
ellipse(SX - 120, 906, 66, 13, [255, 255, 255], 0.75);
arcStroke(SX + 96, 928, 58, 15, Math.PI * 0.1, Math.PI * 0.9, 4, [255, 255, 255], 0.8);
arcStroke(SX - 168, 934, 40, 11, Math.PI * 0.1, Math.PI * 0.9, 4, [255, 255, 255], 0.7);
drop(SX - 236, 916, 10, [168, 228, 250], 1, 3);
drop(SX + 226, 908, 8, [168, 228, 250], 1, 3);

// left arm waving (behind body edge) — twig with fingers
stroke([SX - 150, 556], [SX - 252, 470], [SX - 292, 356], 17, 9, [110, 72, 44]);
stroke([SX - 292, 356], [SX - 330, 322], [SX - 344, 282], 8, 4, [110, 72, 44]);
stroke([SX - 292, 356], [SX - 292, 310], [SX - 284, 272], 8, 4, [110, 72, 44]);
stroke([SX - 292, 356], [SX - 254, 326], [SX - 228, 296], 8, 4, [110, 72, 44]);

// base (slumping: wider, flattened) + middle + head
ball(SX, 806, 222, 138, [255, 255, 255], [247, 252, 255], [192, 222, 246], 6);
ball(SX, 584, 176, 158, [255, 255, 255], [248, 252, 255], [196, 226, 248], 6);
// snow sparkles + extra melt streaks on the big base so it is not a blank dome
for (let i = 0; i < 46; i++) {
  const a = rnd() * Math.PI * 2, rr = Math.sqrt(rnd());
  const sx = SX + Math.cos(a) * rr * 196, sy = 806 + Math.sin(a) * rr * 118;
  if (sy < 756) continue;
  circle(sx, sy, 2.6 + rnd() * 2.4, [255, 255, 255], 0.9);
}
for (const [mx, my, len] of [[SX - 168, 796, 74], [SX + 176, 780, 88], [SX + 96, 852, 52]] as [number, number, number][]) {
  stroke([mx, my], [mx - 5, my + len / 2], [mx + 2, my + len], 12, 7, [205, 236, 252], 0.9);
  drop(mx + 2, my + len + 12, 8.5, [205, 236, 252], 0.95, 3);
}
// melt sheen streaks on body
for (const [mx, my, len] of [[SX - 150, 700, 90], [SX + 158, 660, 70], [SX - 96, 836, 60]] as [number, number, number][]) {
  stroke([mx, my], [mx - 6, my + len / 2], [mx + 2, my + len], 13, 7, [196, 232, 250], 0.85);
  drop(mx + 2, my + len + 12, 9, [196, 232, 250], 0.95, 3);
}
// apron (teal, white stripes) over the belly
poly([[SX - 104, 540], [SX + 104, 540], [SX + 138, 748], [SX - 138, 748]],
  (x, y) => {
    const stripe = Math.floor((x - SX + 150) / 30) % 2 === 0;
    const c: Col = stripe ? [24, 168, 178] : [240, 252, 250];
    return mix(c, [16, 116, 128], clamp((y - 540) / 340, 0, 0.4));
  }, 1, 5);
poly([[SX - 104, 540], [SX + 104, 540], [SX + 108, 576], [SX - 108, 576]], [255, 92, 120], 1, 4);
// apron pocket with a spare cone peeking out
poly([[SX + 28, 646], [SX + 104, 646], [SX + 98, 716], [SX + 34, 716]], [18, 140, 152], 1, 4);
poly([[SX + 48, 622], [SX + 88, 622], [SX + 68, 662]], [232, 168, 96], 1, 3);
line(SX + 56, 630, SX + 76, 646, 3.5, [176, 104, 44], 0.8);
line(SX + 80, 630, SX + 62, 648, 3.5, [176, 104, 44], 0.8);
circle(SX + 68, 614, 18, [255, 150, 190], 1, 3);
circle(SX + 62, 608, 5, [255, 214, 230], 0.9);
// neck straps + waist ties
line(SX - 88, 542, SX - 40, 466, 11, [24, 168, 178]);
line(SX + 88, 542, SX + 40, 466, 11, [24, 168, 178]);
poly([[SX - 138, 700], [SX - 196, 676], [SX - 188, 726], [SX - 140, 730]], [255, 92, 120], 1, 4);
poly([[SX + 138, 700], [SX + 192, 672], [SX + 186, 724], [SX + 140, 730]], [255, 92, 120], 1, 4);
// coal buttons above apron
circle(SX, 492, 13, [34, 40, 58], 1, 3);
circle(SX - 4, 488, 4, [255, 255, 255], 0.85);
// bow tie
poly([[SX - 6, 452], [SX - 58, 428], [SX - 58, 476]], [224, 48, 72], 1, 4);
poly([[SX + 6, 452], [SX + 58, 428], [SX + 58, 476]], [224, 48, 72], 1, 4);
circle(SX, 452, 13, [255, 92, 120], 1, 4);

// head
ball(SX, 318, 148, 142, [255, 255, 255], [248, 252, 255], [194, 224, 247], 6);
// melting cap of slush sliding down the head sides
fill(SX - 148, 176, SX + 148, 420, (x, y) => {
  const nx = (x - SX) / 148, ny = (y - 318) / 142;
  if (nx * nx + ny * ny > 1) return false;
  const edge = 252 + Math.sin((x - SX) / 34) * 16 + Math.abs(nx) * 66;
  return y < edge;
}, (x, y) => mix([255, 255, 255], [186, 226, 250], clamp((y - 180) / 190, 0, 1)), 0.96);
for (const [dx, len] of [[-128, 120], [96, 88], [132, 150]] as [number, number][]) {
  const topY = 252 + Math.abs(dx / 148) * 66;
  stroke([SX + dx, topY - 8], [SX + dx + 4, topY + len / 2], [SX + dx, topY + len],
    19, 11, [205, 236, 252], 0.95);
  drop(SX + dx, topY + len + 16, 11, [190, 230, 252], 1, 3);
}

/* ---- face: proud, brave, pretending not to melt ---- */
// raised brows
arcStroke(SX - 56, 292, 34, 20, Math.PI * 1.12, Math.PI * 1.88, 9, [70, 48, 36]);
arcStroke(SX + 58, 288, 34, 20, Math.PI * 1.12, Math.PI * 1.88, 9, [70, 48, 36]);
// big coal eyes with sparkle, glancing toward the cone (right)
for (const ex of [SX - 56, SX + 58]) {
  circle(ex, 322, 21, [30, 36, 54], 1, 3);
  circle(ex + 7, 314, 7, [255, 255, 255]);
  circle(ex - 6, 330, 3.4, [255, 255, 255], 0.9);
}
// rosy cheeks
ellipse(SX - 102, 372, 30, 19, [255, 150, 160], 0.65);
ellipse(SX + 108, 368, 30, 19, [255, 150, 160], 0.65);
// carrot nose pointing proudly right
poly([[SX + 6, 338], [SX + 128, 366], [SX + 2, 374]], (x) =>
  mix([255, 150, 52], [240, 108, 32], clamp((x - SX) / 130, 0, 1)), 1, 4);
line(SX + 34, 348, SX + 40, 366, 5, [206, 84, 26], 0.8);
line(SX + 66, 356, SX + 70, 368, 5, [206, 84, 26], 0.8);
// wide brave grin (open smile + tongue)
fill(SX - 78, 384, SX + 66, 462, (x, y) => {
  const nx = (x - (SX - 6)) / 72, ny = (y - 392) / 62;
  return nx * nx + ny * ny <= 1 && y >= 392 + Math.abs(nx) * 10;
}, [122, 44, 52]);
fill(SX - 78, 384, SX + 66, 462, (x, y) => {
  const nx = (x - (SX - 6)) / 72, ny = (y - 392) / 62;
  const rim = nx * nx + ny * ny;
  return rim <= 1 && rim > 0.82 && y >= 392 + Math.abs(nx) * 10;
}, INK);
ellipse(SX - 6, 438, 34, 15, [255, 120, 140]);
arcStroke(SX - 6, 392, 74, 64, Math.PI * 0.06, Math.PI * 0.94, 7, INK);
// sweat / melt beads flying off (brave effort!)
drop(SX - 168, 268, 12, [168, 228, 250], 1, 3);
drop(SX - 196, 330, 9, [168, 228, 250], 1, 3);
drop(SX + 176, 250, 10, [168, 228, 250], 1, 3);
drop(SX - 150, 196, 8, [168, 228, 250], 1, 3);
drop(SX + 158, 188, 8, [168, 228, 250], 1, 3);

/* ---- vendor cap (red/white, tilted, sliding as he melts) ---- */
fill(SX - 128, 150, SX + 140, 268, (x, y) => {
  const nx = (x - (SX + 4)) / 126, ny = (y - 252) / 104;
  return nx * nx + ny * ny <= 1 && y <= 252 - (x - SX) * 0.10;
}, (x) => Math.floor((x - SX + 140) / 36) % 2 === 0 ? [228, 56, 76] : [255, 248, 240]);
arcStroke(SX + 4, 252, 126, 104, Math.PI * 1.04, Math.PI * 1.96, 6, INK);
ellipse(SX + 22, 252, 138, 24, [228, 56, 76], 1, 5); // brim band
ellipse(SX + 22, 246, 138, 20, [255, 96, 116]);
circle(SX + 4, 150, 15, [255, 196, 64], 1, 4); // cap button
// melt drip escaping under the cap, front-right
stroke([SX + 118, 258], [SX + 130, 300], [SX + 124, 340], 15, 9, [205, 236, 252], 0.95);
drop(SX + 124, 356, 10, [190, 230, 252], 1, 3);

/* ---- right arm holding the cone out proudly ---- */
stroke([SX + 148, 548], [SX + 248, 512], [SX + 302, 448], 17, 10, [110, 72, 44]);
// THE CONE: waffle + three scoops, top scoop is fresh snow-melt
const CX = SX + 312, CY = 430; // cone rim centre
poly([[CX - 52, CY], [CX + 52, CY], [CX, CY + 138]], (x, y) =>
  mix([238, 180, 104], [206, 132, 62], clamp((y - CY) / 150, 0, 1)), 1, 5);
// waffle crosshatch (clipped to cone)
fill(CX - 52, CY, CX + 52, CY + 138, (x, y) => {
  const half = 52 * (1 - (y - CY) / 138);
  if (Math.abs(x - CX) > half) return false;
  return Math.abs(((x + y) % 26 + 26) % 26) < 3.4 || Math.abs(((x - y) % 26 + 26) % 26) < 3.4;
}, [176, 104, 44], 0.75);
ellipse(CX, CY, 54, 15, [246, 196, 122], 1, 4);
// scoops: chocolate, strawberry, then a white snow scoop on top
ball(CX - 6, CY - 34, 56, 48, [196, 128, 88], [158, 96, 60], [110, 62, 38], 5);
ball(CX + 4, CY - 92, 52, 46, [255, 196, 216], [255, 150, 190], [232, 104, 148], 5);
ball(CX - 2, CY - 148, 47, 43, [255, 255, 255], [242, 250, 255], [176, 214, 242], 5);
// drips running down the scoops
for (const [dx, dy, len, c] of [
  [-34, CY - 108, 40, [255, 150, 190]], [30, CY - 116, 52, [255, 150, 190]],
  [-16, CY - 170, 44, [222, 242, 254]], [26, CY - 164, 34, [222, 242, 254]],
] as [number, number, number, Col][]) {
  stroke([CX + dx, dy], [CX + dx + 3, dy + len / 2], [CX + dx, dy + len], 15, 9, c, 0.96);
  drop(CX + dx, dy + len + 12, 8.5, c, 1, 3);
}
// sprinkles on strawberry scoop
const sprinkleCols: Col[] = [[255, 80, 120], [60, 190, 240], [255, 196, 64], [90, 220, 140], [255, 255, 255]];
for (let i = 0; i < 26; i++) {
  const a = rnd() * Math.PI * 2, rr = Math.sqrt(rnd()) * 38;
  const sx = CX + 4 + Math.cos(a) * rr, sy = CY - 92 + Math.sin(a) * rr * 0.82;
  const d = rnd() * Math.PI;
  line(sx, sy, sx + Math.cos(d) * 11, sy + Math.sin(d) * 11, 4.4, sprinkleCols[i % 5]);
}
// twig fingers gripping the cone
stroke([SX + 302, 448], [CX - 30, CY + 52], [CX - 14, CY + 86], 9, 5, [110, 72, 44]);
stroke([SX + 302, 448], [CX + 6, CY + 66], [CX + 22, CY + 92], 9, 5, [110, 72, 44]);
stroke([SX + 302, 448], [CX + 38, CY + 40], [CX + 46, CY + 66], 9, 5, [110, 72, 44]);

/* ---- THE JOKE: melt drops falling from his chin onto the cone ---- */
// a bold chain of melt drops arcing from his chin to the snow scoop:
// he is literally becoming his own product
stroke([SX + 96, 446], [CX - 90, 330], [CX - 4, CY - 196], 13, 8, [150, 214, 248], 0.55);
drop(SX + 118, 420, 15, [168, 226, 252], 1, 3.5);
drop(CX - 104, 362, 13, [168, 226, 252], 1, 3.5);
drop(CX - 66, 306, 14, [168, 226, 252], 1, 3.5);
drop(CX - 30, 258, 13, [168, 226, 252], 1, 3.5);
drop(CX - 8, CY - 218, 14, [168, 226, 252], 1, 3.5);
for (const [dx, dy] of [[SX + 118, 420], [CX - 66, 306], [CX - 8, CY - 218]] as [number, number][]) {
  circle(dx - 4, dy + 3, 4, [255, 255, 255], 0.95);
}
// splash crown where the drip lands on the snow scoop
for (let i = -2; i <= 2; i++) {
  const sx = CX - 2 + i * 15;
  stroke([sx, CY - 186], [sx + i * 7, CY - 208], [sx + i * 12, CY - 224 + Math.abs(i) * 7],
    7, 3.5, [222, 242, 254]);
}
ellipse(CX - 2, CY - 184, 26, 8, [255, 255, 255], 0.9);

/* ================== CRAB CUSTOMER (front left) ================== */
const KX = 356, KY = 946;
ellipse(KX, KY + 34, 74, 15, [206, 158, 94], 0.5);
for (const s of [-1, 1]) {
  for (let i = 0; i < 3; i++) {
    stroke([KX + s * 40, KY + 16], [KX + s * (66 + i * 8), KY + 30], [KX + s * (82 + i * 10), KY + 46],
      8, 4, [214, 74, 52]);
  }
}
ball(KX, KY, 56, 40, [255, 140, 104], [240, 96, 68], [196, 62, 44], 5);
// claws: left waving, right holding a tiny cone
circle(KX - 72, KY - 34, 24, [240, 96, 68], 1, 5);
poly([[KX - 88, KY - 52], [KX - 58, KY - 44], [KX - 84, KY - 30]], [255, 214, 190]);
circle(KX + 74, KY - 26, 22, [240, 96, 68], 1, 5);
poly([[KX + 62, KY - 58], [KX + 92, KY - 58], [KX + 77, KY - 20]], [232, 168, 96], 1, 3);
circle(KX + 77, KY - 66, 17, [255, 255, 255], 1, 3);
// eye stalks + happy face
line(KX - 20, KY - 34, KX - 24, KY - 62, 7, [214, 74, 52]);
line(KX + 20, KY - 34, KX + 24, KY - 62, 7, [214, 74, 52]);
circle(KX - 24, KY - 68, 12, [255, 255, 255], 1, 3);
circle(KX + 24, KY - 68, 12, [255, 255, 255], 1, 3);
circle(KX - 22, KY - 70, 5.5, INK);
circle(KX + 26, KY - 70, 5.5, INK);
arcStroke(KX, KY - 6, 20, 14, Math.PI * 0.15, Math.PI * 0.85, 5, [140, 40, 32]);
ellipse(KX - 36, KY + 6, 11, 7, [255, 170, 150], 0.8);
ellipse(KX + 36, KY + 6, 11, 7, [255, 170, 150], 0.8);

/* ================== FINISH: sparkle + warm vignette ================== */
for (const [sx, sy, s] of [[210, 210, 1], [640, 250, 0.8], [120, 430, 0.7], [700, 120, 0.9]] as [number, number, number][]) {
  poly([[sx, sy - 18 * s], [sx + 5 * s, sy - 5 * s], [sx + 18 * s, sy], [sx + 5 * s, sy + 5 * s],
    [sx, sy + 18 * s], [sx - 5 * s, sy + 5 * s], [sx - 18 * s, sy], [sx - 5 * s, sy - 5 * s]],
    [255, 255, 255], 0.85);
}
for (let y = 0; y < H; y++) {
  for (let x = 0; x < W; x++) {
    const dx = (x - 512) / 720, dy = (y - 512) / 720;
    const v = clamp((dx * dx + dy * dy - 0.62) * 0.34, 0, 0.16);
    if (v > 0) px(x, y, [70, 40, 60], v);
  }
}

/* ================== PNG ENCODER ================== */
const crcTable = new Int32Array(256);
for (let n = 0; n < 256; n++) {
  let c = n;
  for (let k = 0; k < 8; k++) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1;
  crcTable[n] = c;
}
function crc32(data: Uint8Array): number {
  let c = 0xffffffff;
  for (let i = 0; i < data.length; i++) c = crcTable[(c ^ data[i]) & 0xff] ^ (c >>> 8);
  return (c ^ 0xffffffff) >>> 0;
}
function chunk(type: string, data: Uint8Array): Buffer {
  const out = Buffer.alloc(12 + data.length);
  out.writeUInt32BE(data.length, 0);
  out.write(type, 4, "ascii");
  out.set(data, 8);
  out.writeUInt32BE(crc32(out.subarray(4, 8 + data.length)), 8 + data.length);
  return out;
}
// adaptive per-row filters (Sub / Up / Paeth, min sum of |signed bytes|)
const raw = Buffer.alloc(H * (1 + W * 4));
for (let y = 0; y < H; y++) {
  const rowOff = y * (1 + W * 4);
  let bestFilter = 0, bestScore = Infinity;
  const candidates: Buffer[] = [];
  for (let f = 0; f < 3; f++) {
    const cand = Buffer.alloc(W * 4);
    let score = 0;
    for (let i = 0; i < W * 4; i++) {
      const cur = buf[y * W * 4 + i];
      const left = i >= 4 ? buf[y * W * 4 + i - 4] : 0;
      const up = y > 0 ? buf[(y - 1) * W * 4 + i] : 0;
      const upLeft = y > 0 && i >= 4 ? buf[(y - 1) * W * 4 + i - 4] : 0;
      let pred = 0;
      if (f === 0) pred = left;
      else if (f === 1) pred = up;
      else {
        const p = left + up - upLeft;
        const pa = Math.abs(p - left), pb = Math.abs(p - up), pc = Math.abs(p - upLeft);
        pred = pa <= pb && pa <= pc ? left : pb <= pc ? up : upLeft;
      }
      const v = (cur - pred) & 0xff;
      cand[i] = v;
      score += v < 128 ? v : 256 - v;
    }
    candidates.push(cand);
    if (score < bestScore) { bestScore = score; bestFilter = f; }
  }
  raw[rowOff] = [1, 2, 4][bestFilter];
  candidates[bestFilter].copy(raw, rowOff + 1);
}
const ihdr = Buffer.alloc(13);
ihdr.writeUInt32BE(W, 0);
ihdr.writeUInt32BE(H, 4);
ihdr[8] = 8; // bit depth
ihdr[9] = 6; // RGBA
const png = Buffer.concat([
  Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]),
  chunk("IHDR", ihdr),
  chunk("IDAT", deflateSync(raw, { level: 9 })),
  chunk("IEND", new Uint8Array(0)),
]);
const outDir = process.env.MAKEFUN_OUTPUT_DIR ?? "/output";
mkdirSync(outDir, { recursive: true });
writeFileSync(join(outDir, "entry.png"), png);
