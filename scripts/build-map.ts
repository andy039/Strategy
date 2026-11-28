// Pipeline di generazione della mappa.
// Scarica dati reali (elevazione Terrarium/AWS, Natural Earth) e produce:
//  - public/map/relief/*.jpg   rilievo fisico ad alta risoluzione (a tasselli)
//  - public/map/relief_lo.jpg  rilievo a bassa risoluzione
//  - public/map/flat.jpg       base "politica" scura
//  - src/data/generated/map.json  poligoni di province e mari, adiacenze, fiumi
// Uso: node scripts/build-map.ts
import { createCanvas, loadImage } from '@napi-rs/canvas';
import { contours } from 'd3-contour';
import { execFile } from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';
import { promisify } from 'node:util';
import { PROVINCES, RADIUS_OVERRIDE, SEAS } from '../src/data/world264.ts';

const run = promisify(execFile);
const ROOT = path.resolve(import.meta.dirname, '..');
const CACHE = path.join(ROOT, 'scripts/.cache');
const OUT_MAP = path.join(ROOT, 'public/map');
const OUT_JSON = path.join(ROOT, 'src/data/generated/map.json');

// ——— Proiezione Web Mercator al livello di zoom 7 ———
const Z = 7;
const WORLD = 256 * 2 ** Z;
const LON0 = -10, LON1 = 50, LAT0 = 24.5, LAT1 = 50.6;
const lonX = (lon: number) => ((lon + 180) / 360) * WORLD;
const latY = (lat: number) => {
  const l = Math.max(-85, Math.min(85, lat));
  const s = Math.sin((l * Math.PI) / 180);
  return (0.5 - Math.log((1 + s) / (1 - s)) / (4 * Math.PI)) * WORLD;
};
const yLat = (y: number) => (Math.atan(Math.sinh(Math.PI * (1 - (2 * y) / WORLD))) * 180) / Math.PI;

const X0 = Math.floor(lonX(LON0));
const Y0 = Math.floor(latY(LAT1));
let W = Math.ceil(lonX(LON1)) - X0;
let H = Math.ceil(latY(LAT0)) - Y0;
W += (4 - (W % 4)) % 4;
H += (4 - (H % 4)) % 4;
const W2 = W / 2, H2 = H / 2;
console.log(`Mappa ${W}x${H} (mezza ris. ${W2}x${H2})`);

// ——— Download con cache ———
async function download(url: string, file: string) {
  if (fs.existsSync(file) && fs.statSync(file).size > 0) return;
  fs.mkdirSync(path.dirname(file), { recursive: true });
  for (let i = 0; i < 4; i++) {
    try { await run('curl', ['-sSfL', '--retry', '3', '-o', file, url]); return; } catch (e) {
      if (i === 3) throw e;
      await new Promise((r) => setTimeout(r, 1000 * 2 ** i));
    }
  }
}
async function pool<T>(items: T[], n: number, fn: (t: T) => Promise<void>) {
  let k = 0;
  await Promise.all(Array.from({ length: n }, async () => { while (k < items.length) await fn(items[k++]); }));
}
const NE = 'https://raw.githubusercontent.com/nvkelso/natural-earth-vector/master/geojson';
async function geo(name: string) {
  const f = path.join(CACHE, name + '.geojson');
  await download(`${NE}/${name}.geojson`, f);
  return JSON.parse(fs.readFileSync(f, 'utf8'));
}

// ——— 1. Elevazione ———
async function loadElevation(): Promise<Float32Array> {
  const elev = new Float32Array(W * H);
  const tx0 = Math.floor(X0 / 256), tx1 = Math.floor((X0 + W - 1) / 256);
  const ty0 = Math.floor(Y0 / 256), ty1 = Math.floor((Y0 + H - 1) / 256);
  const tiles: [number, number][] = [];
  for (let ty = ty0; ty <= ty1; ty++) for (let tx = tx0; tx <= tx1; tx++) tiles.push([tx, ty]);
  console.log(`Scarico ${tiles.length} tasselli di elevazione…`);
  await pool(tiles, 16, async ([tx, ty]) => {
    await download(`https://s3.amazonaws.com/elevation-tiles-prod/terrarium/${Z}/${tx}/${ty}.png`, path.join(CACHE, `t${Z}`, `${tx}_${ty}.png`));
  });
  const c = createCanvas(256, 256);
  const ctx = c.getContext('2d');
  for (const [tx, ty] of tiles) {
    const img = await loadImage(fs.readFileSync(path.join(CACHE, `t${Z}`, `${tx}_${ty}.png`)));
    ctx.clearRect(0, 0, 256, 256);
    ctx.drawImage(img, 0, 0);
    const d = ctx.getImageData(0, 0, 256, 256).data;
    for (let py = 0; py < 256; py++) {
      const y = ty * 256 + py - Y0;
      if (y < 0 || y >= H) continue;
      for (let px = 0; px < 256; px++) {
        const x = tx * 256 + px - X0;
        if (x < 0 || x >= W) continue;
        const o = (py * 256 + px) * 4;
        elev[y * W + x] = d[o] * 256 + d[o + 1] + d[o + 2] / 256 - 32768;
      }
    }
  }
  return elev;
}

// ——— Rasterizzazione di poligoni GeoJSON ———
type Ring = number[][];
function polysOf(geom: any): Ring[][] {
  if (!geom) return [];
  if (geom.type === 'Polygon') return [geom.coordinates];
  if (geom.type === 'MultiPolygon') return geom.coordinates;
  return [];
}
function ringInBox(r: Ring, pad = 2) {
  let a = Infinity, b = -Infinity, c = Infinity, d = -Infinity;
  for (const [x, y] of r) { a = Math.min(a, x); b = Math.max(b, x); c = Math.min(c, y); d = Math.max(d, y); }
  return b >= LON0 - pad && a <= LON1 + pad && d >= LAT0 - pad && c <= LAT1 + pad;
}
function fillGeo(ctx: any, features: any[], scale: number, filter: (p: any) => boolean = () => true) {
  ctx.beginPath();
  for (const f of features) {
    if (!filter(f.properties)) continue;
    for (const poly of polysOf(f.geometry)) {
      if (!ringInBox(poly[0])) continue;
      for (const ring of poly) {
        ring.forEach(([lon, lat], i) => {
          const x = (lonX(lon) - X0) * scale, y = (latY(lat) - Y0) * scale;
          i ? ctx.lineTo(x, y) : ctx.moveTo(x, y);
        });
        ctx.closePath();
      }
    }
  }
  ctx.fill('evenodd');
}

async function landMask() {
  const land = await geo('ne_10m_land');
  const islands = await geo('ne_10m_minor_islands');
  const lakes = await geo('ne_10m_lakes');
  const c = createCanvas(W, H);
  const ctx = c.getContext('2d');
  ctx.fillStyle = '#000'; ctx.fillRect(0, 0, W, H);
  ctx.fillStyle = '#fff';
  fillGeo(ctx, land.features, 1);
  fillGeo(ctx, islands.features, 1);
  ctx.fillStyle = '#000';
  fillGeo(ctx, lakes.features, 1);
  const d = ctx.getImageData(0, 0, W, H).data;
  const m = new Uint8Array(W * H);
  for (let i = 0; i < W * H; i++) m[i] = d[i * 4] > 127 ? 1 : 0;
  // laghi separati (per colorarli diversamente)
  const c2 = createCanvas(W, H);
  const ctx2 = c2.getContext('2d');
  ctx2.fillStyle = '#000'; ctx2.fillRect(0, 0, W, H);
  ctx2.fillStyle = '#fff';
  fillGeo(ctx2, lakes.features, 1);
  const d2 = ctx2.getImageData(0, 0, W, H).data;
  const lake = new Uint8Array(W * H);
  for (let i = 0; i < W * H; i++) lake[i] = d2[i * 4] > 127 ? 1 : 0;
  return { land: m, lake };
}

async function desertMask() {
  const g = await geo('ne_10m_geography_regions_polys');
  const s = 8, w = Math.ceil(W / s), h = Math.ceil(H / s);
  const c = createCanvas(w, h);
  const ctx = c.getContext('2d');
  ctx.fillStyle = '#000'; ctx.fillRect(0, 0, w, h);
  ctx.fillStyle = '#fff';
  fillGeo(ctx, g.features, 1 / s, (p) => (p.FEATURECLA || p.featurecla) === 'Desert');
  const d = ctx.getImageData(0, 0, w, h).data;
  let m = new Float32Array(w * h);
  for (let i = 0; i < w * h; i++) m[i] = d[i * 4] / 255;
  // aridità climatica: sud del 30° parallelo in Africa e Arabia
  for (let y = 0; y < h; y++) {
    const lat = yLat(y * s + Y0);
    for (let x = 0; x < w; x++) {
      const lon = ((x * s + X0) / WORLD) * 360 - 180;
      let a = 0;
      if (lat < 30.5 && lon > -9 && lon < 32) a = Math.min(1, (30.5 - lat) / 2.5);
      if (lat < 32.2 && ((lon > 11.5 && lon < 19.8) || (lon > 23.5 && lon < 29))) a = Math.max(a, Math.min(0.9, (32.2 - lat) / 1.2));
      if (lat < 31.5 && lon > 34.5) a = Math.max(a, Math.min(1, (31.5 - lat) / 2));
      if (lat < 35.5 && lon > 36.8 && lon < 43 && lat > 31) a = Math.max(a, 0.55);
      m[y * w + x] = Math.max(m[y * w + x], a);
    }
  }
  for (let k = 0; k < 4; k++) m = boxBlur(m, w, h, 3);
  return (x: number, y: number) => {
    const fx = x / s, fy = y / s;
    const ix = Math.min(w - 2, Math.max(0, Math.floor(fx))), iy = Math.min(h - 2, Math.max(0, Math.floor(fy)));
    const tx = fx - ix, ty = fy - iy;
    const a = m[iy * w + ix], b = m[iy * w + ix + 1], c2 = m[(iy + 1) * w + ix], d2 = m[(iy + 1) * w + ix + 1];
    return (a * (1 - tx) + b * tx) * (1 - ty) + (c2 * (1 - tx) + d2 * tx) * ty;
  };
}
function boxBlur(src: Float32Array, w: number, h: number, r: number) {
  const tmp = new Float32Array(w * h), out = new Float32Array(w * h);
  for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) {
    let s = 0, n = 0;
    for (let k = -r; k <= r; k++) { const xx = x + k; if (xx >= 0 && xx < w) { s += src[y * w + xx]; n++; } }
    tmp[y * w + x] = s / n;
  }
  for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) {
    let s = 0, n = 0;
    for (let k = -r; k <= r; k++) { const yy = y + k; if (yy >= 0 && yy < h) { s += tmp[yy * w + x]; n++; } }
    out[y * w + x] = s / n;
  }
  return out;
}

// ——— 2. Colori del rilievo ———
type RGB = [number, number, number];
const ramp = (stops: [number, RGB][], v: number): RGB => {
  if (v <= stops[0][0]) return stops[0][1];
  for (let i = 1; i < stops.length; i++) {
    if (v <= stops[i][0]) {
      const [a, ca] = stops[i - 1], [b, cb] = stops[i];
      const t = (v - a) / (b - a);
      return [ca[0] + (cb[0] - ca[0]) * t, ca[1] + (cb[1] - ca[1]) * t, ca[2] + (cb[2] - ca[2]) * t];
    }
  }
  return stops[stops.length - 1][1];
};
const LAND_S: [number, RGB][] = [[0, [150, 172, 112]], [200, [176, 186, 128]], [500, [200, 193, 145]], [1000, [196, 168, 122]], [1800, [168, 138, 106]], [2800, [146, 128, 114]], [3600, [236, 234, 230]]];
const LAND_N: [number, RGB][] = [[0, [122, 160, 96]], [200, [140, 168, 104]], [500, [170, 180, 124]], [1000, [184, 166, 120]], [1800, [160, 136, 106]], [2600, [146, 130, 118]], [3200, [238, 238, 236]]];
const DESERT: [number, RGB][] = [[0, [232, 214, 168]], [400, [224, 198, 148]], [1200, [204, 168, 120]], [2200, [170, 134, 104]]];
const SEA: [number, RGB][] = [[0, [178, 216, 230]], [60, [150, 200, 224]], [250, [112, 172, 212]], [1000, [80, 140, 192]], [2500, [60, 112, 168]], [4500, [44, 88, 140]]];
const lerp3 = (a: RGB, b: RGB, t: number): RGB => [a[0] + (b[0] - a[0]) * t, a[1] + (b[1] - a[1]) * t, a[2] + (b[2] - a[2]) * t];

function renderRelief(elev: Float32Array, land: Uint8Array, lake: Uint8Array, desert: (x: number, y: number) => number) {
  const relief = new Uint8ClampedArray(W * H * 4);
  const flat = new Uint8ClampedArray(W2 * H2 * 4);
  const az = (315 * Math.PI) / 180, alt = (42 * Math.PI) / 180;
  const lx = Math.sin(az) * Math.cos(alt), ly = -Math.cos(az) * Math.cos(alt), lz = Math.sin(alt);
  const shadeArr = new Float32Array(W * H);
  for (let y = 0; y < H; y++) {
    const lat = yLat(y + Y0);
    const mpp = (40075016.7 / WORLD) * Math.cos((lat * Math.PI) / 180);
    const north = Math.max(0, Math.min(1, (lat - 40) / 7));
    for (let x = 0; x < W; x++) {
      const i = y * W + x;
      const e = elev[i];
      const ex = elev[y * W + Math.min(W - 1, x + 1)] - elev[y * W + Math.max(0, x - 1)];
      const ey = elev[Math.min(H - 1, y + 1) * W + x] - elev[Math.max(0, y - 1) * W + x];
      const isLand = land[i] === 1;
      const zf = isLand ? 2.6 : 0.6;
      const nx = (-ex * zf) / (2 * mpp), ny = (-ey * zf) / (2 * mpp);
      const len = Math.hypot(nx, ny, 1);
      const shade = (nx * lx + ny * ly + lz) / len;
      const sf = 1 + 1.15 * (shade - lz);
      shadeArr[i] = sf;
      let col: RGB;
      if (lake[i]) col = [134, 186, 214];
      else if (isLand) {
        const h = Math.max(0, e);
        const base = lerp3(ramp(LAND_S, h), ramp(LAND_N, h), north);
        const d = desert(x, y) * Math.max(0, 1 - h / 2500);
        col = lerp3(base, ramp(DESERT, h), Math.min(1, d * 1.1));
        col = [col[0] * sf, col[1] * sf, col[2] * sf];
      } else {
        const depth = Math.max(0, -e);
        col = ramp(SEA, depth);
        const s2 = 1 + 0.35 * (shade - lz);
        col = [col[0] * s2, col[1] * s2, col[2] * s2];
      }
      const o = i * 4;
      relief[o] = col[0]; relief[o + 1] = col[1]; relief[o + 2] = col[2]; relief[o + 3] = 255;
    }
  }
  // costa: leggera linea scura sul mare adiacente alla terra
  for (let y = 1; y < H - 1; y++) for (let x = 1; x < W - 1; x++) {
    const i = y * W + x;
    if (land[i]) continue;
    if (land[i - 1] || land[i + 1] || land[i - W] || land[i + W]) {
      const o = i * 4;
      relief[o] *= 0.82; relief[o + 1] *= 0.86; relief[o + 2] *= 0.9;
    }
  }
  // base piatta (mezza risoluzione)
  for (let y = 0; y < H2; y++) for (let x = 0; x < W2; x++) {
    const i = 2 * y * W + 2 * x;
    const o = (y * W2 + x) * 4;
    let col: RGB;
    if (lake[i]) col = [38, 64, 88];
    else if (land[i]) {
      const s = 1 + 0.35 * (shadeArr[i] - 1);
      col = [68 * s, 72 * s, 78 * s];
    } else {
      const depth = Math.max(0, -elev[i]);
      col = lerp3([34, 62, 88], [18, 36, 56], Math.min(1, depth / 2500));
    }
    flat[o] = col[0]; flat[o + 1] = col[1]; flat[o + 2] = col[2]; flat[o + 3] = 255;
  }
  return { relief, flat };
}

async function writeImages(relief: Uint8ClampedArray, flat: Uint8ClampedArray) {
  fs.rmSync(path.join(OUT_MAP, 'relief'), { recursive: true, force: true });
  fs.mkdirSync(path.join(OUT_MAP, 'relief'), { recursive: true });
  const full = createCanvas(W, H);
  const fctx = full.getContext('2d');
  const id = fctx.createImageData(W, H);
  id.data.set(relief);
  fctx.putImageData(id, 0, 0);
  const T = 1024;
  const tiles: { x: number; y: number; w: number; h: number; f: string }[] = [];
  for (let ty = 0; ty * T < H; ty++) for (let tx = 0; tx * T < W; tx++) {
    const w = Math.min(T, W - tx * T), h = Math.min(T, H - ty * T);
    const c = createCanvas(w, h);
    c.getContext('2d').drawImage(full, tx * T, ty * T, w, h, 0, 0, w, h);
    const f = `relief/r_${tx}_${ty}.jpg`;
    fs.writeFileSync(path.join(OUT_MAP, f), await c.encode('jpeg', 84));
    tiles.push({ x: tx * T, y: ty * T, w, h, f });
  }
  const lo = createCanvas(W / 4, H / 4);
  lo.getContext('2d').drawImage(full, 0, 0, W, H, 0, 0, W / 4, H / 4);
  fs.writeFileSync(path.join(OUT_MAP, 'relief_lo.jpg'), await lo.encode('jpeg', 86));
  const fc = createCanvas(W2, H2);
  const fx = fc.getContext('2d');
  const fid = fx.createImageData(W2, H2);
  fid.data.set(flat);
  fx.putImageData(fid, 0, 0);
  fs.writeFileSync(path.join(OUT_MAP, 'flat.jpg'), await fc.encode('jpeg', 90));
  return tiles;
}

// ——— 3. Province tramite crescita su costo del terreno ———
class Heap {
  k = new Float64Array(1 << 16); v = new Int32Array(1 << 16); n = 0;
  push(key: number, val: number) {
    if (this.n >= this.k.length) {
      const k = new Float64Array(this.k.length * 2); k.set(this.k); this.k = k;
      const v = new Int32Array(this.v.length * 2); v.set(this.v); this.v = v;
    }
    let i = this.n++;
    while (i > 0) {
      const p = (i - 1) >> 1;
      if (this.k[p] <= key) break;
      this.k[i] = this.k[p]; this.v[i] = this.v[p]; i = p;
    }
    this.k[i] = key; this.v[i] = val;
  }
  pop(): number {
    const top = this.v[0];
    const key = this.k[--this.n], val = this.v[this.n];
    let i = 0;
    for (;;) {
      let c = 2 * i + 1;
      if (c >= this.n) break;
      if (c + 1 < this.n && this.k[c + 1] < this.k[c]) c++;
      if (this.k[c] >= key) break;
      this.k[i] = this.k[c]; this.v[i] = this.v[c]; i = c;
    }
    this.k[i] = key; this.v[i] = val;
    return top;
  }
  topKey() { return this.k[0]; }
}
const NB = [[1, 0, 1], [-1, 0, 1], [0, 1, 1], [0, -1, 1], [1, 1, Math.SQRT2], [1, -1, Math.SQRT2], [-1, 1, Math.SQRT2], [-1, -1, Math.SQRT2]];

function grow(
  passable: (i: number) => boolean, cost: (i: number) => number, seeds: { i: number; r: number }[], label: Int16Array,
  canLabel: (i: number) => boolean = () => true, initDist?: Float64Array,
) {
  const dist = initDist ?? new Float64Array(W2 * H2).fill(Infinity);
  const heap = new Heap();
  seeds.forEach((s, k) => { if (s.i >= 0) { dist[s.i] = 0; label[s.i] = k; heap.push(0, s.i); } });
  const lim = seeds.map((s) => s.r);
  let pops = 0;
  while (heap.n) {
    const d = heap.topKey();
    const i = heap.pop();
    if (++pops % 5000000 === 0) console.log('  pop', pops, heap.n, d);
    if (d > dist[i]) continue;
    const L = label[i];
    const x = i % W2, y = (i / W2) | 0;
    for (const [dx, dy, m] of NB) {
      const xx = x + dx, yy = y + dy;
      if (xx < 0 || yy < 0 || xx >= W2 || yy >= H2) continue;
      const j = yy * W2 + xx;
      if (!passable(j)) continue;
      const nd = d + m * (cost(i) + cost(j)) * 0.5;
      if (nd > lim[L] || nd >= dist[j]) continue;
      if (!canLabel(j)) continue;
      dist[j] = nd; label[j] = L; heap.push(nd, j);
    }
  }
  return dist;
}

function snap(i0: number, ok: (i: number) => boolean) {
  if (ok(i0)) return i0;
  const x0 = i0 % W2, y0 = (i0 / W2) | 0;
  for (let r = 1; r < 30; r++) {
    let best = -1, bd = Infinity;
    for (let dy = -r; dy <= r; dy++) for (let dx = -r; dx <= r; dx++) {
      if (Math.max(Math.abs(dx), Math.abs(dy)) !== r) continue;
      const x = x0 + dx, y = y0 + dy;
      if (x < 0 || y < 0 || x >= W2 || y >= H2) continue;
      const j = y * W2 + x;
      if (ok(j) && dx * dx + dy * dy < bd) { bd = dx * dx + dy * dy; best = j; }
    }
    if (best >= 0) return best;
  }
  return -1;
}

// ——— Vettorializzazione ———
function chaikin(r: number[][]) {
  const out: number[][] = [];
  for (let i = 0; i < r.length; i++) {
    const a = r[i], b = r[(i + 1) % r.length];
    out.push([a[0] * 0.75 + b[0] * 0.25, a[1] * 0.75 + b[1] * 0.25], [a[0] * 0.25 + b[0] * 0.75, a[1] * 0.25 + b[1] * 0.75]);
  }
  return out;
}
function dp(pts: number[][], eps: number): number[][] {
  if (pts.length < 3) return pts;
  const keep = new Uint8Array(pts.length);
  keep[0] = keep[pts.length - 1] = 1;
  const stack: [number, number][] = [[0, pts.length - 1]];
  while (stack.length) {
    const [a, b] = stack.pop()!;
    let md = 0, mi = -1;
    const [ax, ay] = pts[a], [bx, by] = pts[b];
    const dx = bx - ax, dy = by - ay, L = Math.hypot(dx, dy) || 1;
    for (let i = a + 1; i < b; i++) {
      const d = Math.abs((pts[i][0] - ax) * dy - (pts[i][1] - ay) * dx) / L;
      if (d > md) { md = d; mi = i; }
    }
    if (md > eps) { keep[mi] = 1; stack.push([a, mi], [mi, b]); }
  }
  return pts.filter((_, i) => keep[i]);
}
// DP su un anello chiuso: divide l'anello nel punto più lontano dal primo
function dpClosed(r: number[][], eps: number): number[][] {
  let far = 0, fd = -1;
  for (let i = 1; i < r.length; i++) { const d = (r[i][0] - r[0][0]) ** 2 + (r[i][1] - r[0][1]) ** 2; if (d > fd) { fd = d; far = i; } }
  if (far === 0) return r;
  const a = dp(r.slice(0, far + 1), eps), b = dp([...r.slice(far), r[0]], eps);
  return [...a, ...b.slice(1, -1)];
}
const ringArea = (r: number[][]) => {
  let s = 0;
  for (let i = 0; i < r.length; i++) { const a = r[i], b = r[(i + 1) % r.length]; s += a[0] * b[1] - b[0] * a[1]; }
  return Math.abs(s / 2);
};

function vectorize(label: Int16Array, n: number) {
  const bb = Array.from({ length: n }, () => [Infinity, Infinity, -Infinity, -Infinity]);
  for (let i = 0; i < W2 * H2; i++) {
    const L = label[i];
    if (L < 0) continue;
    const x = i % W2, y = (i / W2) | 0, b = bb[L];
    if (x < b[0]) b[0] = x; if (y < b[1]) b[1] = y; if (x > b[2]) b[2] = x; if (y > b[3]) b[3] = y;
  }
  const res: { rings: number[][]; area: number; pole: [number, number]; bbox: number[] }[] = [];
  for (let L = 0; L < n; L++) {
    const b = bb[L];
    if (!isFinite(b[0])) { res.push({ rings: [], area: 0, pole: [0, 0], bbox: [0, 0, 0, 0] }); continue; }
    const pad = 1, ox = b[0] - pad, oy = b[1] - pad, cw = b[2] - b[0] + 1 + 2 * pad, ch = b[3] - b[1] + 1 + 2 * pad;
    const vals = new Float64Array(cw * ch);
    for (let y = 0; y < ch; y++) for (let x = 0; x < cw; x++) {
      const gx = x + ox, gy = y + oy;
      if (gx >= 0 && gy >= 0 && gx < W2 && gy < H2 && label[gy * W2 + gx] === L) vals[y * cw + x] = 1;
    }
    const mp = contours().size([cw, ch]).thresholds([0.5])(vals as any)[0].coordinates as number[][][][];
    const rings: number[][] = [];
    let area = 0;
    for (const poly of mp) for (const ring of poly) {
      const a = ringArea(ring);
      if (a < 2.5) continue;
      let r = ring.slice(0, -1);
      r = chaikin(r);
      r = dpClosed(r, 0.32);
      if (r.length < 3) continue;
      rings.push(r.flatMap(([x, y]) => [Math.round((x + ox) * 20) / 10, Math.round((y + oy) * 20) / 10]));
      area += a * 4;
    }
    // polo di inaccessibilità approssimato (distanza chamfer dal bordo)
    const dist = new Float32Array(cw * ch);
    for (let i = 0; i < cw * ch; i++) dist[i] = vals[i] ? 1e9 : 0;
    for (let y = 1; y < ch; y++) for (let x = 1; x < cw - 1; x++) {
      const i = y * cw + x;
      if (!dist[i]) continue;
      dist[i] = Math.min(dist[i], dist[i - 1] + 1, dist[i - cw] + 1, dist[i - cw - 1] + 1.414, dist[i - cw + 1] + 1.414);
    }
    let best = 0, bi = 0;
    for (let y = ch - 2; y >= 0; y--) for (let x = cw - 2; x >= 1; x--) {
      const i = y * cw + x;
      if (!dist[i]) continue;
      dist[i] = Math.min(dist[i], dist[i + 1] + 1, dist[i + cw] + 1, dist[i + cw + 1] + 1.414, dist[i + cw - 1] + 1.414);
      if (dist[i] > best) { best = dist[i]; bi = i; }
    }
    const pole: [number, number] = [((bi % cw) + ox + 0.5) * 2, (((bi / cw) | 0) + oy + 0.5) * 2];
    res.push({ rings, area: Math.round(area), pole, bbox: [b[0] * 2, b[1] * 2, (b[2] + 1) * 2, (b[3] + 1) * 2] });
  }
  return res;
}

// ——— Confini condivisi tra province (polilinee topologicamente coerenti) ———
function borders(label: Int16Array) {
  const CW = W2 + 1;
  const keys: number[] = [], c1: number[] = [], c2: number[] = [];
  for (let y = 0; y < H2; y++) for (let x = 0; x < W2; x++) {
    const a = label[y * W2 + x];
    if (x + 1 < W2) {
      const b = label[y * W2 + x + 1];
      if (a !== b && a >= 0 && b >= 0) { keys.push(Math.min(a, b) * 4096 + Math.max(a, b)); c1.push(y * CW + x + 1); c2.push((y + 1) * CW + x + 1); }
    }
    if (y + 1 < H2) {
      const b = label[(y + 1) * W2 + x];
      if (a !== b && a >= 0 && b >= 0) { keys.push(Math.min(a, b) * 4096 + Math.max(a, b)); c1.push((y + 1) * CW + x); c2.push((y + 1) * CW + x + 1); }
    }
  }
  const order = keys.map((_, i) => i).sort((i, j) => keys[i] - keys[j]);
  const out: { a: number; b: number; p: number[] }[] = [];
  for (let s = 0; s < order.length;) {
    let e = s;
    while (e < order.length && keys[order[e]] === keys[order[s]]) e++;
    const key = keys[order[s]];
    const nb = new Map<number, number[]>();
    for (let k = s; k < e; k++) {
      const i = order[k];
      (nb.get(c1[i]) ?? nb.set(c1[i], []).get(c1[i])!).push(c2[i]);
      (nb.get(c2[i]) ?? nb.set(c2[i], []).get(c2[i])!).push(c1[i]);
    }
    const used = new Set<string>();
    const ek = (u: number, v: number) => (u < v ? u + ':' + v : v + ':' + u);
    const walk = (start: number) => {
      const pts = [start];
      let cur = start;
      for (;;) {
        const nx = (nb.get(cur) ?? []).find((v) => !used.has(ek(cur, v)));
        if (nx === undefined) break;
        used.add(ek(cur, nx));
        pts.push(nx);
        cur = nx;
        if ((nb.get(cur)?.length ?? 0) !== 2) break;
      }
      return pts;
    };
    const chains: number[][] = [];
    for (const [c, l] of nb) if (l.length !== 2) for (let r = 0; r < l.length; r++) { const ch = walk(c); if (ch.length > 1) chains.push(ch); }
    for (const [c] of nb) { const ch = walk(c); if (ch.length > 1) chains.push(ch); }
    for (const ch of chains) {
      let pts = ch.map((c) => [c % CW, Math.floor(c / CW)]);
      const closed = ch[0] === ch[ch.length - 1];
      for (let it = 0; it < 2; it++) {
        const o: number[][] = closed ? [] : [pts[0]];
        for (let i = 0; i + 1 < pts.length; i++) {
          const a = pts[i], b = pts[i + 1];
          o.push([a[0] * 0.75 + b[0] * 0.25, a[1] * 0.75 + b[1] * 0.25], [a[0] * 0.25 + b[0] * 0.75, a[1] * 0.25 + b[1] * 0.75]);
        }
        if (closed) o.push(o[0]); else o.push(pts[pts.length - 1]);
        pts = o;
      }
      pts = closed ? [...dpClosed(pts.slice(0, -1), 0.28), pts[0]] : dp(pts, 0.28);
      out.push({ a: Math.floor(key / 4096), b: key % 4096, p: pts.flatMap(([x, y]) => [Math.round(x * 20) / 10, Math.round(y * 20) / 10]) });
    }
    s = e;
  }
  return out;
}

// ——— Fiumi ———
const RIVER_IT: Record<string, string> = {
  Danube: 'Danubio', Donau: 'Danubio', Nile: 'Nilo', Po: 'Po', Tevere: 'Tevere', 'Rhône': 'Rodano', Rhine: 'Reno',
  Ebro: 'Ebro', Tagus: 'Tago', Tajo: 'Tago', Tejo: 'Tago', Euphrates: 'Eufrate', Tigris: 'Tigri', Loire: 'Liger', Seine: 'Sequana',
  Garonne: 'Garunna', Dnipro: 'Boristene', Don: 'Tanai', Dniester: 'Tiras', 'Kızılırmak': 'Halys', Orontes: 'Oronte', 'Asi': 'Oronte',
  Jordan: 'Giordano', Guadalquivir: 'Betis', Douro: 'Durius', Duero: 'Durius', Guadiana: 'Anas', Volga: 'Rha', Sava: 'Savus',
  Drava: 'Dravus', Tisza: 'Tibisco', Kura: 'Ciro', Aras: 'Arasse', Sakarya: 'Sangario', Maritsa: 'Ebro tracio', Vardar: 'Assio',
  Struma: 'Strimone', Prut: 'Pyretus', Siret: 'Ararus', Olt: 'Aluta', 'Mureș': 'Marisus', Karun: 'Pasitigri', Arno: 'Arno',
  Moselle: 'Mosella', Main: 'Moenus', Elbe: 'Albis', Morava: 'Margus', Inn: 'Aenus', Adige: 'Athesis', Rhone: 'Rodano',
  Saône: 'Arar', 'Büyük Menderes': 'Meandro', Gediz: 'Ermo', Ceyhan: 'Piramo', Seyhan: 'Saros', 'Yeşilırmak': 'Iris',
  'Little Zab': 'Piccolo Zab', 'Great Zab': 'Grande Zab', Khabur: 'Chabora', Dnieper: 'Boristene', Ialomița: 'Naparis',
};
async function rivers() {
  const g = await geo('ne_10m_rivers_lake_centerlines');
  const out: { n: string; r: number; p: number[] }[] = [];
  for (const f of g.features) {
    const p = f.properties;
    if (p.scalerank > 9) continue;
    const lines = f.geometry?.type === 'LineString' ? [f.geometry.coordinates] : f.geometry?.type === 'MultiLineString' ? f.geometry.coordinates : [];
    for (const line of lines) {
      const pts = (line as number[][]).filter(([lon, lat]) => lon > LON0 - 1 && lon < LON1 + 1 && lat > LAT0 - 1 && lat < LAT1 + 1)
        .map(([lon, lat]) => [lonX(lon) - X0, latY(lat) - Y0]);
      if (pts.length < 2) continue;
      const s = dp(pts, 0.6);
      const nm = p.name ? (RIVER_IT[p.name] ?? '') : '';
      out.push({ n: nm, r: p.scalerank, p: s.flatMap(([x, y]) => [Math.round(x * 10) / 10, Math.round(y * 10) / 10]) });
    }
  }
  return out;
}
function segInter(a: number[], b: number[], c: number[], d: number[]) {
  const d1 = (b[0] - a[0]) * (c[1] - a[1]) - (b[1] - a[1]) * (c[0] - a[0]);
  const d2 = (b[0] - a[0]) * (d[1] - a[1]) - (b[1] - a[1]) * (d[0] - a[0]);
  const d3 = (d[0] - c[0]) * (a[1] - c[1]) - (d[1] - c[1]) * (a[0] - c[0]);
  const d4 = (d[0] - c[0]) * (b[1] - c[1]) - (d[1] - c[1]) * (b[0] - c[0]);
  return d1 * d2 < 0 && d3 * d4 < 0;
}

// ——— Main ———
async function main() {
  fs.mkdirSync(OUT_MAP, { recursive: true });
  const elev = await loadElevation();
  const { land, lake } = await landMask();
  const desert = await desertMask();
  let tiles: any[];
  const tilesFile = path.join(CACHE, 'tiles.json');
  if (process.env.SKIP_IMAGES && fs.existsSync(tilesFile)) tiles = JSON.parse(fs.readFileSync(tilesFile, 'utf8'));
  else {
    console.log('Coloro il rilievo…');
    const { relief, flat } = renderRelief(elev, land, lake, desert);
    tiles = await writeImages(relief, flat);
    fs.writeFileSync(tilesFile, JSON.stringify(tiles));
  }

  // griglie a mezza risoluzione
  const land2 = new Uint8Array(W2 * H2), lake2 = new Uint8Array(W2 * H2), elev2 = new Float32Array(W2 * H2), des2 = new Float32Array(W2 * H2);
  for (let y = 0; y < H2; y++) for (let x = 0; x < W2; x++) {
    const i = 2 * y * W + 2 * x;
    const s = land[i] + land[i + 1] + land[i + W] + land[i + W + 1];
    land2[y * W2 + x] = s >= 2 ? 1 : 0;
    lake2[y * W2 + x] = lake[i] | lake[i + 1] | lake[i + W] | lake[i + W + 1];
    elev2[y * W2 + x] = (elev[i] + elev[i + 1] + elev[i + W] + elev[i + W + 1]) / 4;
    des2[y * W2 + x] = desert(2 * x, 2 * y);
  }
  const slope2 = new Float32Array(W2 * H2);
  for (let y = 1; y < H2 - 1; y++) {
    const mpp = (2 * 40075016.7 / WORLD) * Math.cos((yLat(2 * y + Y0) * Math.PI) / 180);
    for (let x = 1; x < W2 - 1; x++) {
      const i = y * W2 + x;
      slope2[i] = Math.hypot(elev2[i + 1] - elev2[i - 1], elev2[i + W2] - elev2[i - W2]) / (2 * mpp);
    }
  }
  const noise = valueNoise(W2, H2);
  const landCost = (i: number) => noise[i] * landCost0(i);
  const landCost0 = (i: number) => { const c = 1 + 7 * Math.min(0.5, slope2[i] || 0) + Math.max(0, elev2[i] || 0) / 2200 + (des2[i] || 0) * 0.7; return c > 0 && c < 50 ? c : 1; };

  const toIdx = (lon: number, lat: number) => {
    const x = Math.round((lonX(lon) - X0) / 2), y = Math.round((latY(lat) - Y0) / 2);
    return Math.max(0, Math.min(H2 - 1, y)) * W2 + Math.max(0, Math.min(W2 - 1, x));
  };
  const isLand = (i: number) => land2[i] === 1;
  const isSea = (i: number) => land2[i] === 0 && !lake2[i];

  const T0 = performance.now();
  console.log('Genero le province…');
  const plabel = new Int16Array(W2 * H2).fill(-1);
  const pseeds = PROVINCES.map((p) => {
    const i = snap(toIdx(p[3], p[4]), isLand);
    if (i < 0) throw new Error('Seme fuori terra: ' + p[0]);
    return { i, r: RADIUS_OVERRIDE[p[0]] ?? 150 };
  });
  grow(isLand, landCost, pseeds, plabel);
  console.log('Crescita fatta', ((performance.now() - T0) / 1000).toFixed(1));
  // isole senza semi: assegnale alla provincia più vicina attraverso il mare
  const comp = new Int32Array(W2 * H2).fill(-1);
  const compHas: boolean[] = [];
  {
    let c = 0;
    const st: number[] = [];
    for (let i = 0; i < W2 * H2; i++) {
      if (!land2[i] || comp[i] >= 0) continue;
      let has = false;
      comp[i] = c; st.push(i);
      while (st.length) {
        const j = st.pop()!;
        if (plabel[j] >= 0) has = true;
        const x = j % W2, y = (j / W2) | 0;
        for (const [dx, dy] of NB) {
          const xx = x + dx, yy = y + dy;
          if (xx < 0 || yy < 0 || xx >= W2 || yy >= H2) continue;
          const k = yy * W2 + xx;
          if (land2[k] && comp[k] < 0) { comp[k] = c; st.push(k); }
        }
      }
      compHas.push(has); c++;
    }
  }
  {
    const dist = new Float64Array(W2 * H2).fill(Infinity);
    const heap = new Heap();
    for (let i = 0; i < W2 * H2; i++) if (plabel[i] >= 0) {
      // solo i pixel costieri fanno da sorgente
      dist[i] = 0; heap.push(0, i);
    }
    const lab2 = new Int16Array(plabel);
    while (heap.n) {
      const d = heap.topKey(); const i = heap.pop();
      if (d > dist[i]) continue;
      const x = i % W2, y = (i / W2) | 0;
      for (const [dx, dy, m] of NB) {
        const xx = x + dx, yy = y + dy;
        if (xx < 0 || yy < 0 || xx >= W2 || yy >= H2) continue;
        const j = yy * W2 + xx;
        const jl = land2[j] === 1;
        if (jl && compHas[comp[j]]) continue;
        const nd = d + m * (jl ? 1 : 2.5);
        if (nd > 70 || nd >= dist[j]) continue;
        dist[j] = nd; lab2[j] = lab2[i]; heap.push(nd, j);
      }
    }
    for (let i = 0; i < W2 * H2; i++) if (land2[i] && plabel[i] < 0 && !compHas[comp[i]] && lab2[i] >= 0) plabel[i] = lab2[i];
  }

  console.log('Isole fatte', ((performance.now() - T0) / 1000).toFixed(1));
  console.log('Genero i mari…');
  const slabel = new Int16Array(W2 * H2).fill(-1);
  const sseeds = SEAS.map((s) => {
    const i = snap(toIdx(s[2], s[3]), isSea);
    if (i < 0) throw new Error('Seme fuori mare: ' + s[0]);
    return { i, r: 1e9 };
  });
  grow(isSea, (i) => 0.6 + 0.8 * (noise[i] - 0.7) / 0.6, sseeds, slabel);

  console.log('Vettorializzo…');
  console.log('Mari fatti', ((performance.now() - T0) / 1000).toFixed(1));
  const pvec = vectorize(plabel, PROVINCES.length);
  const pborders = borders(plabel);
  const svec = vectorize(slabel, SEAS.length);

  // statistiche province
  const NP = PROVINCES.length;
  const st = Array.from({ length: NP }, () => ({ n: 0, e: 0, s: 0, d: 0, hi: 0 }));
  for (let i = 0; i < W2 * H2; i++) {
    const L = plabel[i];
    if (L < 0) continue;
    const o = st[L];
    o.n++; o.e += Math.max(0, elev2[i]); o.s += slope2[i]; o.d += des2[i];
    if (elev2[i] > 1200) o.hi++;
  }

  // adiacenze
  const pp = new Map<string, number>(), ps = new Map<string, number>(), ss = new Map<string, number>();
  const inc = (m: Map<string, number>, a: number, b: number) => {
    const k = a < b ? `${a},${b}` : `${b},${a}`;
    m.set(k, (m.get(k) ?? 0) + 1);
  };
  for (let y = 0; y < H2; y++) for (let x = 0; x < W2; x++) {
    const i = y * W2 + x;
    for (const j of [x + 1 < W2 ? i + 1 : -1, y + 1 < H2 ? i + W2 : -1]) {
      if (j < 0) continue;
      const a = plabel[i], b = plabel[j], c = slabel[i], d = slabel[j];
      if (a >= 0 && b >= 0 && a !== b) inc(pp, a, b);
      if (a >= 0 && d >= 0) ps.set(`${a},${d}`, (ps.get(`${a},${d}`) ?? 0) + 1);
      if (b >= 0 && c >= 0) ps.set(`${b},${c}`, (ps.get(`${b},${c}`) ?? 0) + 1);
      if (c >= 0 && d >= 0 && c !== d) inc(ss, c, d);
    }
  }
  // stretti: province separate da meno di ~10 km di mare
  const straits = new Set<string>();
  {
    const sd = new Int16Array(W2 * H2).fill(-1), sl = new Int16Array(W2 * H2).fill(-1);
    let q: number[] = [];
    for (let i = 0; i < W2 * H2; i++) if (plabel[i] >= 0) {
      const x = i % W2, y = (i / W2) | 0;
      for (const [dx, dy] of NB) {
        const xx = x + dx, yy = y + dy;
        if (xx < 0 || yy < 0 || xx >= W2 || yy >= H2) continue;
        const j = yy * W2 + xx;
        if (!land2[j] && sl[j] < 0) { sl[j] = plabel[i]; sd[j] = 1; q.push(j); }
        else if (!land2[j] && sl[j] !== plabel[i] && sd[j] === 1) straits.add([sl[j], plabel[i]].sort((a, b) => a - b).join(','));
      }
    }
    for (let step = 1; step < 4 && q.length; step++) {
      const nq: number[] = [];
      for (const i of q) {
        const x = i % W2, y = (i / W2) | 0;
        for (const [dx, dy] of NB) {
          const xx = x + dx, yy = y + dy;
          if (xx < 0 || yy < 0 || xx >= W2 || yy >= H2) continue;
          const j = yy * W2 + xx;
          if (land2[j]) continue;
          if (sl[j] < 0) { sl[j] = sl[i]; sd[j] = step + 1; nq.push(j); }
          else if (sl[j] !== sl[i]) straits.add([sl[j], sl[i]].sort((a, b) => a - b).join(','));
        }
      }
      q = nq;
    }
  }

  const riv = await rivers();
  const bigRivers = riv.filter((r) => r.r <= 7);
  const seedPx = (k: number) => [lonX(PROVINCES[k][3]) - X0, latY(PROVINCES[k][4]) - Y0];
  const crossesRiver = (a: number, b: number) => {
    const A = seedPx(a), B = seedPx(b);
    for (const r of bigRivers) for (let i = 0; i + 3 < r.p.length; i += 2) {
      if (segInter(A, B, [r.p[i], r.p[i + 1]], [r.p[i + 2], r.p[i + 3]])) return r.n || 'fiume';
    }
    return '';
  };

  const adj: Record<string, { to: string; fiume?: string; stretto?: boolean }[]> = {};
  const sadj: Record<string, string[]> = {};
  const coastOf: Record<string, string[]> = {};
  for (const p of PROVINCES) adj[p[0]] = [];
  for (const s of SEAS) sadj[s[0]] = [];
  for (const [k, n] of pp) {
    if (n < 3) continue;
    const [a, b] = k.split(',').map(Number);
    const f = crossesRiver(a, b);
    adj[PROVINCES[a][0]].push({ to: PROVINCES[b][0], ...(f ? { fiume: f } : {}) });
    adj[PROVINCES[b][0]].push({ to: PROVINCES[a][0], ...(f ? { fiume: f } : {}) });
  }
  for (const k of straits) {
    const [a, b] = k.split(',').map(Number);
    if (a === b || pp.has(k) && pp.get(k)! >= 3) continue;
    adj[PROVINCES[a][0]].push({ to: PROVINCES[b][0], stretto: true });
    adj[PROVINCES[b][0]].push({ to: PROVINCES[a][0], stretto: true });
  }
  // piste carovaniere per le province senza vicini terrestri né coste
  for (let a = 0; a < PROVINCES.length; a++) {
    const id = PROVINCES[a][0];
    if (adj[id].length) continue;
    const A = seedPx(a);
    const near = PROVINCES.map((_, b) => b).filter((b) => b !== a)
      .sort((x, y) => Math.hypot(seedPx(x)[0] - A[0], seedPx(x)[1] - A[1]) - Math.hypot(seedPx(y)[0] - A[0], seedPx(y)[1] - A[1]));
    let k = 0;
    for (const b of near) {
      if (k >= 2) break;
      if ([...ps.keys()].some((key) => key.startsWith(a + ',')) && k >= 0) { /* costiera: un solo collegamento */ }
      adj[id].push({ to: PROVINCES[b][0] });
      adj[PROVINCES[b][0]].push({ to: id });
      k++;
    }
  }
  for (const [k, n] of ps) {
    if (n < 2) continue;
    const [a, b] = k.split(',').map(Number);
    (coastOf[PROVINCES[a][0]] ??= []).push(SEAS[b][0]);
  }
  for (const [k, n] of ss) {
    if (n < 3) continue;
    const [a, b] = k.split(',').map(Number);
    sadj[SEAS[a][0]].push(SEAS[b][0]);
    sadj[SEAS[b][0]].push(SEAS[a][0]);
  }

  const provinces = PROVINCES.map((p, k) => {
    const s = st[k];
    const n = Math.max(1, s.n);
    return {
      id: p[0], rings: pvec[k].rings, area: pvec[k].area, label: pvec[k].pole, bbox: pvec[k].bbox,
      city: [Math.round((lonX(p[3]) - X0) * 10) / 10, Math.round((latY(p[4]) - Y0) * 10) / 10],
      elev: Math.round(s.e / n), slope: Math.round((s.s / n) * 1000) / 1000, desert: Math.round((s.d / n) * 100) / 100,
      high: Math.round((s.hi / n) * 100) / 100, seas: coastOf[p[0]] ?? [],
    };
  });
  for (const p of provinces) if (!p.rings.length) console.warn('Provincia vuota:', p.id);
  const seas = SEAS.map((s, k) => ({ id: s[0], rings: svec[k].rings, area: svec[k].area, label: svec[k].pole, bbox: svec[k].bbox }));
  for (const s of seas) if (!s.rings.length) console.warn('Mare vuoto:', s.id);

  const out = {
    width: W, height: H, origin: [X0, Y0], zoom: Z, tiles,
    provinces, seas, adj, seaAdj: sadj,
    borders: pborders.map((b) => ({ a: PROVINCES[b.a][0], b: PROVINCES[b.b][0], p: b.p })),
    rivers: riv.filter((r) => r.r <= 9),
  };
  fs.mkdirSync(path.dirname(OUT_JSON), { recursive: true });
  fs.writeFileSync(OUT_JSON, JSON.stringify(out));
  console.log(`Fatto. map.json ${(fs.statSync(OUT_JSON).size / 1e6).toFixed(2)} MB`);

  // immagine di controllo
  const dbg = createCanvas(W2, H2);
  const dctx = dbg.getContext('2d');
  const did = dctx.createImageData(W2, H2);
  for (let i = 0; i < W2 * H2; i++) {
    const L = plabel[i], S = slabel[i];
    const h = L >= 0 ? (L * 137.5) % 360 : 0;
    const [r, g, b] = L >= 0 ? hsl(h, 0.55, 0.55) : S >= 0 ? hsl((S * 97) % 360, 0.3, 0.25) : land2[i] ? [90, 90, 90] : [20, 20, 30];
    did.data.set([r, g, b, 255], i * 4);
  }
  dctx.putImageData(did, 0, 0);
  fs.writeFileSync(path.join(CACHE, 'debug.png'), await dbg.encode('png'));
}
function valueNoise(w: number, h: number) {
  const out = new Float32Array(w * h);
  const hash = (x: number, y: number, o: number) => {
    let n = (x * 374761393 + y * 668265263 + o * 1442695041) | 0;
    n = Math.imul(n ^ (n >>> 13), 1274126177);
    return ((n ^ (n >>> 16)) >>> 0) / 4294967296;
  };
  const octs: [number, number][] = [[48, 0.6], [17, 0.3], [7, 0.1]];
  for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) {
    let v = 0;
    octs.forEach(([s, a], o) => {
      const fx = x / s, fy = y / s, ix = Math.floor(fx), iy = Math.floor(fy);
      const tx = fx - ix, ty = fy - iy;
      const sx = tx * tx * (3 - 2 * tx), sy = ty * ty * (3 - 2 * ty);
      const n00 = hash(ix, iy, o), n10 = hash(ix + 1, iy, o), n01 = hash(ix, iy + 1, o), n11 = hash(ix + 1, iy + 1, o);
      v += a * ((n00 * (1 - sx) + n10 * sx) * (1 - sy) + (n01 * (1 - sx) + n11 * sx) * sy);
    });
    out[y * w + x] = 0.7 + 0.6 * v;
  }
  return out;
}
function hsl(h: number, s: number, l: number): RGB {
  const a = s * Math.min(l, 1 - l);
  const f = (n: number) => { const k = (n + h / 30) % 12; return 255 * (l - a * Math.max(-1, Math.min(k - 3, 9 - k, 1))); };
  return [f(0), f(8), f(4)];
}

main().catch((e) => { console.error(e); process.exit(1); });
