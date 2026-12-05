// "Almost Got It!" — a puppy drawn entirely with code.
// One frozen moment: a tiny cream puppy, head tilted, tongue out,
// stretching one paw up to touch a soap bubble that is about to pop.
// No image assets, no network: every pixel is computed here from
// shapes, gradients and seeded fur strokes, then written as a PNG.
import { writeFileSync, mkdirSync } from "node:fs";
import { join } from "node:path";
import { deflateSync } from "node:zlib";

const W = 1024, H = 1024, SS = 2; // supersample 2x for soft edges
const BW = W * SS, BH = H * SS;
const buf = new Float32Array(BW * BH * 3);

type RGB = [number, number, number];
const hex = (s: string): RGB => [
  parseInt(s.slice(1, 3), 16), parseInt(s.slice(3, 5), 16), parseInt(s.slice(5, 7), 16),
];
const mix = (a: RGB, b: RGB, t: number): RGB => [
  a[0] + (b[0] - a[0]) * t, a[1] + (b[1] - a[1]) * t, a[2] + (b[2] - a[2]) * t,
];

// deterministic RNG so every run draws the identical picture
let seed = 20261206;
const rand = () => { seed = (seed * 1103515245 + 12345) & 0x7fffffff; return seed / 0x7fffffff; };

function blend(x: number, y: number, c: RGB, alpha: number) {
  if (x < 0 || y < 0 || x >= BW || y >= BH || alpha <= 0) return;
  const i = (y * BW + x) * 3, a = Math.min(1, alpha);
  buf[i] = buf[i] * (1 - a) + c[0] * a;
  buf[i + 1] = buf[i + 1] * (1 - a) + c[1] * a;
  buf[i + 2] = buf[i + 2] * (1 - a) + c[2] * a;
}

// Fill a polygon (points in 1024-space). colour may vary with y (0..1 of bbox).
function poly(pts: [number, number][], colour: RGB | ((t: number, x: number, y: number) => RGB), alpha = 1) {
  const P = pts.map(([x, y]) => [x * SS, y * SS] as [number, number]);
  let minX = 1e9, maxX = -1e9, minY = 1e9, maxY = -1e9;
  for (const [x, y] of P) { minX = Math.min(minX, x); maxX = Math.max(maxX, x); minY = Math.min(minY, y); maxY = Math.max(maxY, y); }
  const x0 = Math.max(0, Math.floor(minX)), x1 = Math.min(BW - 1, Math.ceil(maxX));
  const y0 = Math.max(0, Math.floor(minY)), y1 = Math.min(BH - 1, Math.ceil(maxY));
  for (let y = y0; y <= y1; y++) {
    // scanline intersections
    const xs: number[] = [];
    for (let i = 0, j = P.length - 1; i < P.length; j = i++) {
      const [xi, yi] = P[i], [xj, yj] = P[j];
      if ((yi > y) !== (yj > y)) xs.push(xi + ((y - yi) / (yj - yi)) * (xj - xi));
    }
    xs.sort((a, b) => a - b);
    const t = (y - minY) / Math.max(1, maxY - minY);
    for (let k = 0; k + 1 < xs.length; k += 2) {
      const xa = Math.max(x0, Math.ceil(xs[k])), xb = Math.min(x1, Math.floor(xs[k + 1]));
      for (let x = xa; x <= xb; x++) {
        const c = typeof colour === "function" ? colour(t, x / SS, y / SS) : colour;
        blend(x, y, c, alpha);
      }
    }
  }
}

function ellipse(cx: number, cy: number, rx: number, ry: number, rot = 0, n = 72): [number, number][] {
  const pts: [number, number][] = [], cr = Math.cos(rot), sr = Math.sin(rot);
  for (let i = 0; i < n; i++) {
    const a = (i / n) * Math.PI * 2, ex = Math.cos(a) * rx, ey = Math.sin(a) * ry;
    pts.push([cx + ex * cr - ey * sr, cy + ex * sr + ey * cr]);
  }
  return pts;
}

// cubic bezier blob from control points (closed, smooth through anchors)
function blob(anchors: [number, number][], bulge = 0.22): [number, number][] {
  const pts: [number, number][] = [], n = anchors.length;
  for (let i = 0; i < n; i++) {
    const p0 = anchors[(i - 1 + n) % n], p1 = anchors[i], p2 = anchors[(i + 1) % n], p3 = anchors[(i + 2) % n];
    const c1: [number, number] = [p1[0] + (p2[0] - p0[0]) * bulge, p1[1] + (p2[1] - p0[1]) * bulge];
    const c2: [number, number] = [p2[0] - (p3[0] - p1[0]) * bulge, p2[1] - (p3[1] - p1[1]) * bulge];
    for (let s = 0; s < 16; s++) {
      const t = s / 16, u = 1 - t;
      pts.push([
        u * u * u * p1[0] + 3 * u * u * t * c1[0] + 3 * u * t * t * c2[0] + t * t * t * p2[0],
        u * u * u * p1[1] + 3 * u * u * t * c1[1] + 3 * u * t * t * c2[1] + t * t * t * p2[1],
      ]);
    }
  }
  return pts;
}

// thick stroked path (round caps/joins via stamped discs)
function stroke(path: [number, number][], width: number, colour: RGB, alpha = 1) {
  const r = (width / 2) * SS;
  for (let i = 0; i + 1 < path.length; i++) {
    const [ax, ay] = path[i], [bx, by] = path[i + 1];
    const steps = Math.max(2, Math.ceil(Math.hypot(bx - ax, by - ay) * SS / 2));
    for (let s = 0; s <= steps; s++) {
      const cx = (ax + (bx - ax) * (s / steps)) * SS, cy = (ay + (by - ay) * (s / steps)) * SS;
      for (let y = Math.floor(cy - r); y <= cy + r; y++)
        for (let x = Math.floor(cx - r); x <= cx + r; x++)
          if ((x - cx) ** 2 + (y - cy) ** 2 <= r * r) blend(x, y, colour, alpha);
    }
  }
}
const arc = (cx: number, cy: number, rx: number, ry: number, a0: number, a1: number, n = 40): [number, number][] => {
  const p: [number, number][] = [];
  for (let i = 0; i <= n; i++) { const a = a0 + (a1 - a0) * (i / n); p.push([cx + Math.cos(a) * rx, cy + Math.sin(a) * ry]); }
  return p;
};
const grad = (top: string, bottom: string) => (t: number) => mix(hex(top), hex(bottom), t);

// ---------- background: warm morning, bokeh, meadow ----------
for (let y = 0; y < BH; y++) for (let x = 0; x < BW; x++) {
  const dx = x / SS - 760, dy = y / SS - 150;
  const glow = Math.max(0, 1 - Math.hypot(dx, dy) / 780);
  const base = mix(hex("#f7dfba"), hex("#f3b98a"), y / BH);
  const c = mix(base, hex("#fff3d6"), glow * glow * 0.85);
  const i = (y * BW + x) * 3; buf[i] = c[0]; buf[i + 1] = c[1]; buf[i + 2] = c[2];
}
for (let i = 0; i < 46; i++) { // bokeh
  const cx = rand() * 1024, cy = rand() * 640, r = 14 + rand() * 54;
  poly(ellipse(cx, cy, r, r), hex(i % 3 ? "#ffe9c4" : "#ffc9a3"), 0.10 + rand() * 0.14);
}
poly(ellipse(512, 1010, 760, 210), grad("#b7d68a", "#7fb069")); // meadow
poly(ellipse(512, 930, 330, 52), hex("#6d9c57"), 0.35); // ground shadow

// ---------- tail (wagging, behind body) ----------
stroke(arc(742, 800, 150, 120, -0.4, 1.5), 74, hex("#e8a860"));
stroke(arc(742, 800, 150, 120, -0.4, 0.7), 74, hex("#f6c98a"));
poly(ellipse(878, 742, 42, 56, 0.55), hex("#fff1dc")); // tail tip, on the arc's end
stroke(arc(790, 690, 120, 96, -1.15, -0.35), 7, hex("#c97e3f"), 0.55); // wag motion arcs
stroke(arc(812, 672, 150, 120, -1.1, -0.45), 7, hex("#c97e3f"), 0.35);

// ---------- body ----------
poly(blob([[512, 560], [668, 620], [706, 800], [640, 920], [512, 946], [384, 920], [318, 800], [356, 620]]),
  grad("#f9cf92", "#eda95e"));
poly(ellipse(512, 806, 138, 128), grad("#fff3df", "#ffe3ba")); // belly
// hind paws with toe beans
for (const sx of [-1, 1]) {
  poly(ellipse(512 + sx * 196, 918, 96, 52, sx * -0.18), grad("#f9cf92", "#eda95e"));
  poly(ellipse(512 + sx * 208, 928, 52, 30, sx * -0.18), hex("#fff1dc"));
  for (let tIdx = -1; tIdx <= 1; tIdx++)
    poly(ellipse(512 + sx * 208 + tIdx * 34, 906, 13, 17), hex("#e88ca0"), 0.9);
  poly(ellipse(512 + sx * 208, 936, 24, 16), hex("#e88ca0"), 0.9);
}
// resting front leg (viewer left)
poly(blob([[408, 700], [452, 700], [456, 862], [430, 908], [392, 908], [384, 840]]), grad("#f6c98a", "#e8a860"));
poly(ellipse(420, 902, 46, 30), hex("#fff1dc"));
for (let tIdx = -1; tIdx <= 1; tIdx++) stroke([[420 + tIdx * 26, 884], [420 + tIdx * 26, 902]], 5, hex("#c97e3f"), 0.6);

// (the raised paw is drawn after the head, so it reaches in front of the ear)

// ---------- ears (floppy, behind head) ----------
for (const sx of [-1, 1]) {
  poly(blob([
    [512 + sx * 196, 196], [512 + sx * 330, 250], [512 + sx * 352, 452],
    [512 + sx * 300, 596], [512 + sx * 208, 560], [512 + sx * 186, 380],
  ]), grad("#c97e3f", "#a8642c"));
  poly(blob([
    [512 + sx * 238, 300], [512 + sx * 308, 348], [512 + sx * 312, 486],
    [512 + sx * 268, 540], [512 + sx * 226, 470],
  ]), hex("#e8a0a8"), 0.55); // inner ear
}

// ---------- head (tilted charm: features lean a touch) ----------
poly(blob([[512, 128], [700, 176], [772, 348], [720, 540], [512, 624], [304, 540], [252, 348], [324, 176]]),
  grad("#fbd9a0", "#f2b96e"));
// caramel forehead patch over viewer-right eye
poly(blob([[560, 140], [700, 190], [748, 320], [668, 392], [566, 340], [540, 226]]), hex("#e8a860"), 0.85);
// top tuft: three soft scoops of fur, not sticks
for (const [dx, lean] of [[-52, -0.55], [0, -0.1], [54, 0.45]] as [number, number][])
  poly(ellipse(512 + dx + lean * 26, 122, 30, 52, lean), grad("#fbd9a0", "#f2b96e"));

// muzzle
poly(ellipse(512, 492, 168, 112), grad("#fff6e6", "#ffe9c9"));
// blush
for (const sx of [-1, 1]) poly(ellipse(512 + sx * 212, 472, 52, 30, sx * 0.2), hex("#f4a6a0"), 0.55);

// eyes: huge, glossy, looking up at the bubble
for (const sx of [-1, 1]) {
  const ex = 512 + sx * 128, ey = 366;
  poly(ellipse(ex, ey, 62, 74), hex("#3a2417"));
  poly(ellipse(ex, ey + 16, 50, 56), hex("#5a3822"), 0.85);
  poly(ellipse(ex, ey + 30, 34, 36), hex("#2a180e"));
  poly(ellipse(ex + 20, ey - 30, 20, 24), hex("#ffffff")); // key highlight
  poly(ellipse(ex - 22, ey + 26, 11, 13), hex("#ffe9c4"), 0.95);
  poly(ellipse(ex + 30, ey + 34, 6, 7), hex("#ffffff"), 0.9);
  stroke(arc(ex, ey - 6, 66, 78, Math.PI * 1.08, Math.PI * 1.92), 13, hex("#8a5a30")); // upper lid line
  for (let l = 0; l < 3; l++) { // lashes
    const a = Math.PI * (1.18 + l * 0.2) + (sx > 0 ? 0.35 : -0.05);
    stroke([[ex + Math.cos(a) * 64, ey - 6 + Math.sin(a) * 76],
            [ex + Math.cos(a) * 86, ey - 6 + Math.sin(a) * 98]], 8, hex("#3a2417"));
  }
  // worried-cute brow dot
  poly(ellipse(ex - sx * 6, ey - 108, 30, 13, sx * -0.35), hex("#c97e3f"), 0.8);
}

// nose + mouth + tongue
poly(blob([[462, 446], [562, 446], [548, 500], [512, 518], [476, 500]]), grad("#6b4232", "#472a1e"));
poly(ellipse(490, 462, 22, 11, -0.4), hex("#ffffff"), 0.75);
stroke([[512, 514], [512, 540]], 8, hex("#8a5a30"));
stroke(arc(472, 528, 42, 34, 0.15, Math.PI * 0.85), 9, hex("#8a5a30")); // smile left
stroke(arc(552, 528, 42, 34, Math.PI * 0.15, Math.PI * 0.85), 9, hex("#8a5a30")); // smile right
poly(blob([[478, 552], [546, 552], [540, 636], [512, 656], [484, 636]]), grad("#f7a8b8", "#ee7f96")); // tongue
stroke([[512, 566], [512, 630]], 6, hex("#d95f7c"), 0.7);
poly(ellipse(496, 586, 12, 26, 0.2), hex("#ffffff"), 0.35);

// collar + bell
poly(blob([[392, 596], [512, 648], [632, 596], [640, 640], [512, 700], [384, 640]]), grad("#3fa7a0", "#2b7f7a"));
poly(ellipse(512, 688, 34, 34), grad("#ffd97a", "#e8a83e"));
stroke(arc(512, 688, 34, 34, 0.25, Math.PI - 0.25), 6, hex("#b97e22"));
poly(ellipse(512, 706, 8, 8), hex("#8a5a10"));
poly(ellipse(498, 672, 10, 8, -0.5), hex("#ffffff"), 0.8);

// ---------- raised paw reaching for the bubble (in front of the ear) ----------
stroke([[628, 696], [724, 570], [788, 446]], 94, hex("#eda95e"));
stroke([[628, 696], [724, 570], [788, 446]], 78, hex("#f9cf92"));
poly(ellipse(800, 420, 64, 72, 0.35), grad("#ffe9c9", "#f6c98a")); // paw, pad side to viewer
poly(ellipse(806, 436, 31, 37, 0.35), hex("#e88ca0")); // main pad
for (const [dx, dy] of [[-40, -36], [-9, -52], [25, -44], [48, -16]] as [number, number][])
  poly(ellipse(800 + dx, 420 + dy, 16, 20, 0.3), hex("#e88ca0"), 0.95); // toe beans

// ---------- fur strokes (seeded, clipped loosely to head/body) ----------
const inEllipse = (x: number, y: number, cx: number, cy: number, rx: number, ry: number) =>
  ((x - cx) / rx) ** 2 + ((y - cy) / ry) ** 2 < 0.92;
for (let i = 0; i < 460; i++) {
  const onHead = rand() < 0.62;
  const cx = onHead ? 512 : 512, cy = onHead ? 376 : 770;
  const rx = onHead ? 252 : 188, ry = onHead ? 238 : 182;
  const x = cx + (rand() * 2 - 1) * rx, y = cy + (rand() * 2 - 1) * ry;
  if (!inEllipse(x, y, cx, cy, rx, ry)) continue;
  if (onHead && inEllipse(x, y, 512, 492, 176, 118)) continue; // keep muzzle clean
  if (onHead && (inEllipse(x, y, 384, 366, 78, 90) || inEllipse(x, y, 640, 366, 78, 90))) continue; // eyes
  const len = 8 + rand() * 11, ang = Math.PI / 2 + (rand() - 0.5) * 1.1;
  stroke([[x, y], [x + Math.cos(ang) * len, y + Math.sin(ang) * len]], 2.6,
    hex(rand() < 0.5 ? "#e8a860" : "#fff1dc"), 0.08 + rand() * 0.09);
}

// ---------- soap bubbles (the moment: almost got it) ----------
function bubble(cx: number, cy: number, r: number) {
  poly(ellipse(cx, cy, r, r), hex("#dff4ff"), 0.20);
  stroke(arc(cx, cy, r, r, 0, Math.PI * 2, 72), 5, hex("#ffffff"), 0.75);
  stroke(arc(cx, cy, r - 7, r - 7, Math.PI * 0.9, Math.PI * 1.55, 40), 7, hex("#ffb7d5"), 0.65);
  stroke(arc(cx, cy, r - 7, r - 7, Math.PI * 1.7, Math.PI * 2.25, 40), 7, hex("#a8e6ff"), 0.65);
  poly(ellipse(cx - r * 0.38, cy - r * 0.42, r * 0.20, r * 0.12, -0.6), hex("#ffffff"), 0.9);
  poly(ellipse(cx + r * 0.42, cy + r * 0.48, r * 0.09, r * 0.06, -0.6), hex("#ffffff"), 0.7);
}
bubble(856, 282, 82);   // the one the paw is reaching for
bubble(922, 452, 40);
bubble(150, 250, 52);
bubble(96, 420, 30);
bubble(700, 150, 34);

// sparkles + meadow flowers
function sparkle(cx: number, cy: number, r: number, colour: string) {
  poly([[cx, cy - r], [cx + r * 0.22, cy - r * 0.22], [cx + r, cy], [cx + r * 0.22, cy + r * 0.22],
        [cx, cy + r], [cx - r * 0.22, cy + r * 0.22], [cx - r, cy], [cx - r * 0.22, cy - r * 0.22]],
    hex(colour), 0.9);
}
sparkle(238, 150, 26, "#fff3d6"); sparkle(884, 150, 20, "#ffffff");
sparkle(120, 590, 18, "#ffe9c4"); sparkle(930, 620, 22, "#fff3d6");
for (let i = 0; i < 90; i++) { // grass blades
  const x = rand() * 1024, y = 884 + rand() * 128;
  if (Math.abs(x - 512) < 300 && y < 946) continue;
  stroke([[x, y], [x + (rand() - 0.5) * 22, y - 26 - rand() * 30]], 5, hex(rand() < 0.5 ? "#6d9c57" : "#8fbf6f"), 0.8);
}
for (let i = 0; i < 26; i++) { // little flowers
  const x = 40 + rand() * 944, y = 900 + rand() * 104;
  if (Math.abs(x - 512) < 280 && y < 950) continue;
  const petal = ["#ffffff", "#ffb7d5", "#ffd97a"][i % 3];
  for (let p = 0; p < 5; p++) {
    const a = (p / 5) * Math.PI * 2;
    poly(ellipse(x + Math.cos(a) * 10, y + Math.sin(a) * 10, 9, 9), hex(petal), 0.95);
  }
  poly(ellipse(x, y, 6, 6), hex("#e8a83e"));
}

// ---------- downsample + PNG encode ----------
const raw = Buffer.alloc(H * (1 + W * 3));
for (let y = 0; y < H; y++) {
  raw[y * (1 + W * 3)] = 0; // filter: none
  for (let x = 0; x < W; x++) {
    for (let ch = 0; ch < 3; ch++) {
      let sum = 0;
      for (let dy = 0; dy < SS; dy++) for (let dx = 0; dx < SS; dx++)
        sum += buf[((y * SS + dy) * BW + x * SS + dx) * 3 + ch];
      raw[y * (1 + W * 3) + 1 + x * 3 + ch] = Math.round(sum / (SS * SS));
    }
  }
}
const crcTable = new Int32Array(256);
for (let n = 0; n < 256; n++) { let c = n; for (let k = 0; k < 8; k++) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1; crcTable[n] = c; }
const crc32 = (b: Buffer) => {
  let c = 0xffffffff;
  for (const byte of b) c = crcTable[(c ^ byte) & 0xff] ^ (c >>> 8);
  return (c ^ 0xffffffff) >>> 0;
};
function chunk(type: string, data: Buffer): Buffer {
  const len = Buffer.alloc(4); len.writeUInt32BE(data.length);
  const body = Buffer.concat([Buffer.from(type, "ascii"), data]);
  const crc = Buffer.alloc(4); crc.writeUInt32BE(crc32(body));
  return Buffer.concat([len, body, crc]);
}
const ihdr = Buffer.alloc(13);
ihdr.writeUInt32BE(W, 0); ihdr.writeUInt32BE(H, 4);
ihdr[8] = 8; ihdr[9] = 2; // 8-bit truecolour
const png = Buffer.concat([
  Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]),
  chunk("IHDR", ihdr),
  chunk("IDAT", deflateSync(raw, { level: 9 })),
  chunk("IEND", Buffer.alloc(0)),
]);

const outDir = process.env.MAKEFUN_OUTPUT_DIR || process.env.OUTPUT_DIR || "/output";
mkdirSync(outDir, { recursive: true });
writeFileSync(join(outDir, "entry.png"), png);
console.log(`wrote ${join(outDir, "entry.png")} (${W}x${H}, ${png.length} bytes)`);
