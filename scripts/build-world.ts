// Pipeline della mappa del mondo (proiezione di Miller).
// Province: regioni amministrative reali (Natural Earth admin-1) raggruppate attorno alle città storiche,
// suddivise con Voronoi quando una regione contiene più città. Topologia condivisa (TopoJSON) per confini esatti.
// Mappa fisica: fasce di altitudine e profondità vettoriali (curve di livello), a tasselli e con due livelli di dettaglio.
// Uso: node --max-old-space-size=8000 scripts/build-world.ts
import { createCanvas, loadImage } from '@napi-rs/canvas';
import { contours } from 'd3-contour';
import { Delaunay } from 'd3-delaunay';
import { execFile } from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';
import { promisify } from 'node:util';
import polygonClipping from 'polygon-clipping';
import { mergeArcs, neighbors } from 'topojson-client';
import { topology } from 'topojson-server';
import { presimplify, simplify } from 'topojson-simplify';
import { PROVINCES, RADIUS_OVERRIDE, SEAS } from '../src/data/world264.ts';
import { WORLD_SEAS, WORLD_SEEDS } from '../src/data/world_extra.ts';

const run = promisify(execFile);
const ROOT = path.resolve(import.meta.dirname, '..');
const CACHE = path.join(ROOT, 'scripts/.cache');
const OUT_JSON = path.join(ROOT, 'src/data/generated/world.json');
const OUT_PHYS = path.join(ROOT, 'public/map/physical.json');
const T0 = performance.now();
const say = (m: string) => console.log(`[${((performance.now() - T0) / 1000).toFixed(0)}s] ${m}`);

// ——— Proiezione di Miller ———
export const W = 8192;
const LATN = 78, LATS = -57;
const R = W / (2 * Math.PI);
const millerY = (lat: number) => 1.25 * Math.log(Math.tan(Math.PI / 4 + 0.4 * (lat * Math.PI) / 180));
const YN = millerY(LATN);
const px = (lon: number) => ((lon + 180) / 360) * W;
const py = (lat: number) => (YN - millerY(Math.max(LATS - 2, Math.min(LATN + 2, lat)))) * R;
const H = Math.ceil(py(LATS));
const latOf = (y: number) => ((Math.atan(Math.exp((YN - y / R) / 1.25)) - Math.PI / 4) / 0.4) * 180 / Math.PI;
const lonOf = (x: number) => (x / W) * 360 - 180;
const proj = ([lon, lat]: number[]) => [px(lon), py(lat)];
console.log(`Mondo ${W}x${H}`);

const hav = (lon1: number, lat1: number, lon2: number, lat2: number) => {
  const r = Math.PI / 180, dLat = (lat2 - lat1) * r, dLon = (lon2 - lon1) * r;
  const a = Math.sin(dLat / 2) ** 2 + Math.cos(lat1 * r) * Math.cos(lat2 * r) * Math.sin(dLon / 2) ** 2;
  return 2 * 6371 * Math.asin(Math.sqrt(a));
};

async function download(url: string, file: string) {
  if (fs.existsSync(file) && fs.statSync(file).size > 0) return;
  fs.mkdirSync(path.dirname(file), { recursive: true });
  for (let i = 0; i < 4; i++) {
    try { await run('curl', ['-sSfL', '--retry', '3', '-o', file, url]); return; } catch (e) { if (i === 3) throw e; await new Promise((r) => setTimeout(r, 1000 * 2 ** i)); }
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

type Ring = number[][];
type Poly = Ring[];
type MPoly = Poly[];
const polysOf = (g: any): MPoly => (!g ? [] : g.type === 'Polygon' ? [g.coordinates] : g.type === 'MultiPolygon' ? g.coordinates : []);
const CLIP: MPoly = [[[[-180, LATS], [180, LATS], [180, LATN], [-180, LATN], [-180, LATS]]]];
function clipLat(mp: MPoly): MPoly {
  let lo = Infinity, hi = -Infinity;
  for (const p of mp) for (const [, la] of p[0]) { lo = Math.min(lo, la); hi = Math.max(hi, la); }
  if (hi < LATS || lo > LATN) return [];
  if (lo >= LATS && hi <= LATN) return mp;
  try {
    const r = polygonClipping.intersection(mp as any, CLIP as any) as MPoly;
    // scarta i pezzi degeneri appoggiati al bordo nord (artefatti del taglio)
    return r.filter((pg) => pg[0].filter(([, la]) => Math.abs(la - LATN) < 1e-6).length < pg[0].length * 0.3);
  } catch { return []; }
}
const projMP = (mp: MPoly): MPoly => mp.map((p) => p.map((r) => r.map(proj)));

function dp(pts: number[][], eps: number): number[][] {
  if (pts.length < 3) return pts;
  const keep = new Uint8Array(pts.length);
  keep[0] = keep[pts.length - 1] = 1;
  const stack: [number, number][] = [[0, pts.length - 1]];
  while (stack.length) {
    const [a, b] = stack.pop()!;
    let md = 0, mi = -1;
    const [ax, ay] = pts[a], [bx, by] = pts[b];
    const dx = bx - ax, dy = by - ay, L = Math.hypot(dx, dy);
    for (let i = a + 1; i < b; i++) {
      const d = L ? Math.abs((pts[i][0] - ax) * dy - (pts[i][1] - ay) * dx) / L : Math.hypot(pts[i][0] - ax, pts[i][1] - ay);
      if (d > md) { md = d; mi = i; }
    }
    if (md > eps) { keep[mi] = 1; stack.push([a, mi], [mi, b]); }
  }
  return pts.filter((_, i) => keep[i]);
}
function dpClosed(r: Ring, eps: number): Ring {
  let far = 0, fd = -1;
  for (let i = 1; i < r.length; i++) { const d = (r[i][0] - r[0][0]) ** 2 + (r[i][1] - r[0][1]) ** 2; if (d > fd) { fd = d; far = i; } }
  if (far === 0) return r;
  return [...dp(r.slice(0, far + 1), eps), ...dp([...r.slice(far), r[0]], eps).slice(1, -1)];
}
function chaikinClosed(r: Ring): Ring {
  const o: Ring = [];
  for (let i = 0; i < r.length; i++) { const a = r[i], b = r[(i + 1) % r.length]; o.push([a[0] * 0.75 + b[0] * 0.25, a[1] * 0.75 + b[1] * 0.25], [a[0] * 0.25 + b[0] * 0.75, a[1] * 0.25 + b[1] * 0.75]); }
  return o;
}
const ringArea = (r: Ring) => { let s = 0; for (let i = 0; i < r.length; i++) { const a = r[i], b = r[(i + 1) % r.length]; s += a[0] * b[1] - b[0] * a[1]; } return s / 2; };
const flat = (r: Ring, k = 10) => r.flatMap(([x, y]) => [Math.round(x * k) / k, Math.round(y * k) / k]);
// codifica compatta: interi (×k) con differenze successive
const enc = (r: number[], k: number) => { const o: number[] = []; let px0 = 0, py0 = 0; for (let i = 0; i < r.length; i += 2) { const x = Math.round(r[i] * k), y = Math.round(r[i + 1] * k); o.push(x - px0, y - py0); px0 = x; py0 = y; } return o; };
function pip(x: number, y: number, mp: MPoly) {
  let inside = false;
  for (const p of mp) for (const r of p) {
    for (let i = 0, j = r.length - 1; i < r.length; j = i++) {
      const [xi, yi] = r[i], [xj, yj] = r[j];
      if ((yi > y) !== (yj > y) && x < ((xj - xi) * (y - yi)) / (yj - yi) + xi) inside = !inside;
    }
  }
  return inside;
}
function bboxOf(mp: MPoly) {
  let a = Infinity, b = Infinity, c = -Infinity, d = -Infinity;
  for (const p of mp) for (const [x, y] of p[0]) { a = Math.min(a, x); b = Math.min(b, y); c = Math.max(c, x); d = Math.max(d, y); }
  return [a, b, c, d];
}

// ——— Semi (città storiche) ———
interface Seed { id: string; nome: string; citta: string; lon: number; lat: number; owner: string; cultura: string; pop: number; r: number; x: number; y: number }
const seeds: Seed[] = [
  ...PROVINCES.map((p) => ({ id: p[0], nome: p[1], citta: p[2], lon: p[3], lat: p[4], owner: p[5], cultura: p[6], pop: p[7], r: (RADIUS_OVERRIDE[p[0]] ?? 140) * 2, x: 0, y: 0 })),
  ...WORLD_SEEDS.map((p) => ({ id: p[0], nome: p[1], citta: p[2], lon: p[3], lat: p[4], owner: p[5], cultura: p[6], pop: p[7], r: p[8] ?? 280, x: 0, y: 0 })),
];
for (const s of seeds) { s.x = px(s.lon); s.y = py(s.lat); }

// ——— Cultura e densità per le terre senza Stato ———
function regionCulture(lon: number, lat: number): string {
  if (lon < -30) {
    if (lat > 55) return 'artica';
    if (lat < 13 && lon > -85) return lat < -20 && lon < -60 ? 'andina' : 'amazzonica';
    if (lat < 25 && lon > -110) return 'mesoamericana';
    return 'amerindiana';
  }
  if (lon > 110 && lat < -10) return 'aborigena';
  if (lon > 95 && lat < 8) return 'austronesiana';
  if (lon > 160 || lon < -150) return 'austronesiana';
  if (lat > 62 && lon > 40) return 'artica';
  if (lat > 50 && lon > 60) return 'siberiana';
  if (lat > 55 && lon > 20) return 'finnica';
  if (lat > 50 && lon < 25) return 'germanica';
  if (lat < 12 && lon > 34 && lon < 52 && lat > -5) return 'etiope';
  if (lat < 15 && lon < 52 && lon > -20) return 'bantu';
  if (lat < 32 && lat > 15 && lon > -18 && lon < 34) return 'libica';
  if (lat < 32 && lon > 34 && lon < 60) return 'araba';
  if (lon > 68 && lon < 92 && lat < 30) return 'indiana';
  if (lon > 98 && lat < 42 && lat > 20) return 'cinese';
  if (lon > 125 && lat > 30) return 'giapponese';
  if (lat > 35 && lon > 50) return 'nomade';
  return 'celtica';
}
function density(lon: number, lat: number): number {
  if (lon > -12 && lon < 50 && lat > 28 && lat < 48) return 18;
  if (lon > 66 && lon < 92 && lat > 8 && lat < 32) return 22;
  if (lon > 100 && lon < 122 && lat > 22 && lat < 41) return 20;
  if (lon > -10 && lon < 40 && lat >= 48 && lat < 60) return 4;
  if (lon > 120 && lon < 142 && lat > 30 && lat < 45) return 4;
  if (lon > -105 && lon < -85 && lat > 12 && lat < 22) return 8;
  if (lon > -82 && lon < -65 && lat > -20 && lat < -5) return 5;
  if (lat > 58 || lat < -40) return 0.05;
  if (lon > 112 && lat < -10) return 0.15;
  if (lat < 15 && lat > -35 && lon > -20 && lon < 52) return 1.5;
  if (lon < -30) return 0.4;
  return 1;
}

// ——— Elevazione (Terrarium z5) proiettata in Miller ———
async function loadElevation() {
  const Z = 5, N = 256 * 2 ** Z;
  const mercY = (lat: number) => { const s = Math.sin((lat * Math.PI) / 180); return (0.5 - Math.log((1 + s) / (1 - s)) / (4 * Math.PI)) * N; };
  const ty0 = Math.floor(mercY(LATN + 1) / 256), ty1 = Math.floor(mercY(LATS - 1) / 256);
  const tiles: [number, number][] = [];
  for (let ty = ty0; ty <= ty1; ty++) for (let tx = 0; tx < 2 ** Z; tx++) tiles.push([tx, ty]);
  say(`Elevazione: ${tiles.length} tasselli`);
  await pool(tiles, 16, async ([tx, ty]) => download(`https://s3.amazonaws.com/elevation-tiles-prod/terrarium/${Z}/${tx}/${ty}.png`, path.join(CACHE, `t${Z}`, `${tx}_${ty}.png`)));
  const rows = (ty1 - ty0 + 1) * 256;
  const merc = new Float32Array(N * rows);
  const c = createCanvas(256, 256), ctx = c.getContext('2d');
  for (const [tx, ty] of tiles) {
    const img = await loadImage(fs.readFileSync(path.join(CACHE, `t${Z}`, `${tx}_${ty}.png`)));
    ctx.clearRect(0, 0, 256, 256); ctx.drawImage(img, 0, 0);
    const d = ctx.getImageData(0, 0, 256, 256).data;
    for (let y = 0; y < 256; y++) for (let x = 0; x < 256; x++) {
      const o = (y * 256 + x) * 4;
      merc[((ty - ty0) * 256 + y) * N + tx * 256 + x] = d[o] * 256 + d[o + 1] + d[o + 2] / 256 - 32768;
    }
  }
  const elev = new Float32Array(W * H);
  for (let y = 0; y < H; y++) {
    const my = mercY(latOf(y + 0.5)) - ty0 * 256 - 0.5;
    const iy = Math.max(0, Math.min(rows - 2, Math.floor(my))), fy = Math.min(1, Math.max(0, my - iy));
    for (let x = 0; x < W; x++) {
      const a = merc[iy * N + x], b = merc[(iy + 1) * N + x];
      elev[y * W + x] = a * (1 - fy) + b * fy;
    }
  }
  return elev;
}

// ——— Mucchio binario ———
class Heap {
  k = new Float64Array(1 << 16); v = new Int32Array(1 << 16); n = 0;
  push(key: number, val: number) {
    if (this.n >= this.k.length) { const k = new Float64Array(this.k.length * 2); k.set(this.k); this.k = k; const v = new Int32Array(this.v.length * 2); v.set(this.v); this.v = v; }
    let i = this.n++;
    while (i > 0) { const p = (i - 1) >> 1; if (this.k[p] <= key) break; this.k[i] = this.k[p]; this.v[i] = this.v[p]; i = p; }
    this.k[i] = key; this.v[i] = val;
  }
  pop() {
    const top = this.v[0]; const key = this.k[--this.n], val = this.v[this.n];
    let i = 0;
    for (;;) { let c = 2 * i + 1; if (c >= this.n) break; if (c + 1 < this.n && this.k[c + 1] < this.k[c]) c++; if (this.k[c] >= key) break; this.k[i] = this.k[c]; this.v[i] = this.v[c]; i = c; }
    this.k[i] = key; this.v[i] = val; return top;
  }
}

async function main() {
  // ——— 1. Regioni amministrative ———
  const adm = await geo('ne_10m_admin_1_states_provinces');
  interface Unit { i: number; name: string; region: string; adm0: string; area: number; lon: number; lat: number; mp: MPoly; bb: number[] }
  const units: Unit[] = [];
  for (const f of adm.features) {
    const p = f.properties;
    if (p.adm0_a3 === 'ATA') continue;
    const mp = clipLat(polysOf(f.geometry));
    if (!mp.length) continue;
    const pm = projMP(mp);
    let area = 0;
    for (const pg of mp) pg.forEach((r, k) => { let lat = 0; for (const c of r) lat += c[1]; lat /= r.length; area += (k ? -1 : 1) * Math.abs(ringArea(r)) * 111.32 * 111.32 * Math.cos((lat * Math.PI) / 180); });
    units.push({ i: units.length, name: p.name_it || p.name || p.name_en || '—', region: p.region || '', adm0: p.adm0_a3, area: Math.max(1, Math.round(area)), lon: p.longitude, lat: p.latitude, mp: pm, bb: bboxOf(pm) });
  }
  say(`${units.length} regioni amministrative`);

  // ——— 2. Semi dentro le regioni ———
  const inUnit = new Map<number, Seed[]>();
  const seedUnit = new Map<string, number>();
  for (const s of seeds) {
    let u = units.find((u) => s.x >= u.bb[0] && s.x <= u.bb[2] && s.y >= u.bb[1] && s.y <= u.bb[3] && pip(s.x, s.y, u.mp));
    if (!u) {
      let bd = Infinity;
      for (const c of units) {
        if (s.x < c.bb[0] - 30 || s.x > c.bb[2] + 30 || s.y < c.bb[1] - 30 || s.y > c.bb[3] + 30) continue;
        for (const pg of c.mp) for (const [x, y] of pg[0]) { const d = (x - s.x) ** 2 + (y - s.y) ** 2; if (d < bd) { bd = d; u = c; } }
      }
      if (!u || bd > 30 * 30) { console.warn('Seme senza terra:', s.id); continue; }
    }
    (inUnit.get(u.i) ?? inUnit.set(u.i, []).get(u.i)!).push(s);
    seedUnit.set(s.id, u.i);
  }

  // ——— 3. Pezzi: regioni intere o suddivise ———
  interface Piece { mp: MPoly; unit: Unit; group: string; area: number }
  const pieces: Piece[] = [];
  const W2 = 4096;
  for (const u of units) {
    const ss = inUnit.get(u.i) ?? [];
    if (ss.length >= 2) {
      const pts = ss.map((s) => [s.x, s.y] as [number, number]);
      // punti identici: sposta leggermente
      pts.forEach((p, i) => { for (let j = 0; j < i; j++) if (Math.hypot(p[0] - pts[j][0], p[1] - pts[j][1]) < 0.01) p[0] += 0.05 * (i + 1); });
      const vor = Delaunay.from(pts).voronoi([u.bb[0] - 5, u.bb[1] - 5, u.bb[2] + 5, u.bb[3] + 5]);
      ss.forEach((s, k) => {
        const cell = vor.cellPolygon(k);
        if (!cell) return;
        let inter: MPoly = [];
        try { inter = polygonClipping.intersection(u.mp as any, [[cell]] as any) as MPoly; } catch { inter = []; }
        if (inter.length) pieces.push({ mp: inter, unit: u, group: s.id, area: (u.area * Math.abs(inter.reduce((t, p) => t + ringArea(p[0]), 0))) / Math.max(1e-9, Math.abs(u.mp.reduce((t, p) => t + ringArea(p[0]), 0))) });
      });
    } else if (ss.length === 1) pieces.push({ mp: u.mp, unit: u, group: ss[0].id, area: u.area });
    else {
      // seme più vicino entro il suo raggio
      let best: Seed | null = null, bd = Infinity;
      for (const s of seeds) {
        const d = hav(u.lon, u.lat, s.lon, s.lat);
        if (d < s.r && d < bd) { bd = d; best = s; }
      }
      pieces.push({ mp: u.mp, unit: u, group: best ? best.id : `free:${u.i}`, area: u.area });
    }
  }
  say(`${pieces.length} pezzi`);

  // ——— 4. Topologia ———
  const fc = { type: 'FeatureCollection', features: pieces.map((p, i) => ({ type: 'Feature', id: i, properties: { i }, geometry: { type: 'MultiPolygon', coordinates: p.mp } })) };
  let topo: any = topology({ p: fc as any });
  say(`Topologia: ${topo.arcs.length} archi`);
  const geoms = topo.objects.p.geometries;
  const nb = neighbors(geoms);

  // gruppi delle terre libere: unione per area
  const groupOf = pieces.map((p) => p.group);
  const target = (lon: number, lat: number) => {
    if ((lon > -12 && lon < 60 && lat > 25 && lat < 60) || (lon > 66 && lon < 125 && lat > 8 && lat < 42) || (lon > 125 && lon < 145 && lat > 30 && lat < 45) || (lon > -105 && lon < -85 && lat > 12 && lat < 22)) return 40000;
    if (lat > 58 || lat < -40 || (lon > -15 && lon < 35 && lat > 15 && lat < 30) || (lon > 113 && lon < 154 && lat < -18) || (lon > -75 && lon < -50 && lat > -12 && lat < 5) || (lon < -95 && lat > 52) || (lon > 85 && lon < 120 && lat > 40 && lat < 50)) return 450000;
    return 140000;
  };
  {
    const parent = pieces.map((_, i) => i);
    const find = (i: number): number => (parent[i] === i ? i : (parent[i] = find(parent[i])));
    const area = pieces.map((p) => p.area);
    const order = pieces.map((_, i) => i).filter((i) => groupOf[i].startsWith('free:')).sort((a, b) => area[a] - area[b]);
    for (const i of order) {
      const r = find(i);
      const u = pieces[i].unit;
      if (area[r] >= target(u.lon, u.lat)) continue;
      // vicini liberi: preferisci stesso paese, poi stessa regione, area minore
      const cands = new Map<number, number>();
      for (const j of nb[i]) {
        if (!groupOf[j].startsWith('free:')) continue;
        const rj = find(j);
        if (rj === r) continue;
        const pj = pieces[j].unit;
        let score = area[rj];
        if (pj.adm0 !== u.adm0) score += 1e7;
        else if (pj.region && pj.region === u.region) score -= 1e5;
        cands.set(rj, Math.min(cands.get(rj) ?? Infinity, score));
      }
      let best = -1, bs = Infinity;
      for (const [rj, sc] of cands) if (sc < bs) { bs = sc; best = rj; }
      if (best < 0 || (bs >= 1e7 && area[r] > target(u.lon, u.lat) / 4)) continue;
      parent[best] = r; area[r] += area[best];
    }
    for (let i = 0; i < pieces.length; i++) if (groupOf[i].startsWith('free:')) groupOf[i] = `free:${find(i)}`;
  }

  // isole minuscole isolate e senza città: escluse dal gioco (restano disegnate come terra)
  const gArea = new Map<string, number>(), gMembers = new Map<string, number[]>();
  groupOf.forEach((g, i) => { gArea.set(g, (gArea.get(g) ?? 0) + pieces[i].area); (gMembers.get(g) ?? gMembers.set(g, []).get(g)!).push(i); });
  const keepGroup = (g: string) => !g.startsWith('free:') || (gArea.get(g) ?? 0) >= 900;
  const groups = [...gMembers.keys()].filter(keepGroup);
  const gIndex = new Map(groups.map((g, i) => [g, i]));
  say(`${groups.length} province (${groups.filter((g) => !g.startsWith('free:')).length} con città storiche)`);

  // ——— 5. Semplificazione e archi ———
  topo = presimplify(topo);
  topo = simplify(topo, 0.2);
  const groupArcs: number[][][][] = groups.map((g) => (mergeArcs(topo, gMembers.get(g)!.map((i) => geoms[i])) as any).arcs);
  const arcUse = new Map<number, number[]>();
  groupArcs.forEach((mp, gi) => { for (const poly of mp) for (const ring of poly) for (const a of ring) { const k = a < 0 ? ~a : a; (arcUse.get(k) ?? arcUse.set(k, []).get(k)!).push(gi); } });
  const usedArcs = [...arcUse.keys()].sort((a, b) => a - b);
  const remap = new Map(usedArcs.map((a, i) => [a, i]));
  const arcsOut = usedArcs.map((a) => flat(topo.arcs[a]));
  const arcPairs = usedArcs.map((a) => { const u = [...new Set(arcUse.get(a))]; return [u[0], u[1] ?? -1]; });
  const ringsOut = groupArcs.map((mp) => mp.flatMap((poly) => poly.map((ring) => ring.map((a) => (a < 0 ? ~remap.get(~a)! : remap.get(a)!)))));
  const nPts = arcsOut.reduce((t, a) => t + a.length / 2, 0);
  say(`Archi usati ${arcsOut.length}, punti ${nPts}`);
  const ringCoords = (gi: number) => ringsOut[gi].map((ring) => {
    const pts: number[][] = [];
    for (const a of ring) {
      const arc = arcsOut[a < 0 ? ~a : a];
      const seq: number[][] = [];
      for (let i = 0; i < arc.length; i += 2) seq.push([arc[i], arc[i + 1]]);
      if (a < 0) seq.reverse();
      pts.push(...(pts.length ? seq.slice(1) : seq));
    }
    return pts;
  });

  // ——— 6. Raster delle province ———
  const canvas = createCanvas(W, H), ctx = canvas.getContext('2d');
  ctx.fillStyle = '#000'; ctx.fillRect(0, 0, W, H);
  groups.forEach((_, gi) => {
    const v = gi + 1;
    const vv = v * 7 + 1000; ctx.fillStyle = `rgb(${(vv >> 16) & 255},${(vv >> 8) & 255},${vv & 255})`;
    ctx.beginPath();
    for (const r of ringCoords(gi)) { r.forEach(([x, y], i) => (i ? ctx.lineTo(x, y) : ctx.moveTo(x, y))); ctx.closePath(); }
    ctx.fill('evenodd');
  });
  const lab = new Int32Array(W * H).fill(-1);
  {
    const d = ctx.getImageData(0, 0, W, H).data;
    const n = groups.length;
    const val = (i: number) => (d[i * 4] << 16) | (d[i * 4 + 1] << 8) | d[i * 4 + 2];
    for (let y = 1; y < H - 1; y++) for (let x = 1; x < W - 1; x++) {
      const i = y * W + x, v = val(i);
      if (v < 1000 || (v - 1000) % 7 !== 0 || (v - 1000) / 7 > n) continue;
      // i pixel di bordo sfumati non coincidono con i vicini: si accettano solo pixel coerenti
      let same = 0;
      if (val(i - 1) === v) same++; if (val(i + 1) === v) same++; if (val(i - W) === v) same++; if (val(i + W) === v) same++;
      if (same >= 3) lab[i] = (v - 1000) / 7 - 1;
    }
  }
  say('Raster province pronto');

  // ——— 7. Terra, laghi, mari (mezza risoluzione) ———
  const land = await geo('ne_10m_land'), islands = await geo('ne_10m_minor_islands'), lakes = await geo('ne_10m_lakes');
  const H2 = Math.ceil(H / 2);
  const c2 = createCanvas(W2, H2), x2 = c2.getContext('2d');
  const fillGeo = (cx: any, feats: any[], s: number, filter: (p: any) => boolean = () => true) => {
    cx.beginPath();
    for (const f of feats) { if (!filter(f.properties)) continue; for (const pg of clipLat(polysOf(f.geometry))) for (const r of pg) { r.forEach(([lo, la]: number[], i: number) => { const x = px(lo) * s, y = py(la) * s; i ? cx.lineTo(x, y) : cx.moveTo(x, y); }); cx.closePath(); } }
    cx.fill('evenodd');
  };
  x2.fillStyle = '#000'; x2.fillRect(0, 0, W2, H2);
  x2.fillStyle = '#fff'; fillGeo(x2, land.features, 0.5); fillGeo(x2, islands.features, 0.5);
  x2.fillStyle = '#000'; fillGeo(x2, lakes.features, 0.5);
  const water2 = new Uint8Array(W2 * H2);
  { const d = x2.getImageData(0, 0, W2, H2).data; for (let i = 0; i < W2 * H2; i++) water2[i] = d[i * 4] < 128 ? 1 : 0; }
  const allSeas = [...SEAS, ...WORLD_SEAS];
  const slab = new Int16Array(W2 * H2).fill(-1);
  {
    const dist = new Float64Array(W2 * H2).fill(Infinity), heap = new Heap();
    allSeas.forEach((s, k) => {
      let i0 = Math.round(py(s[3]) / 2) * W2 + Math.round(px(s[2]) / 2);
      if (!water2[i0]) {
        const x0 = i0 % W2, y0 = (i0 / W2) | 0; let found = -1;
        for (let r = 1; r < 40 && found < 0; r++) for (let dy = -r; dy <= r && found < 0; dy++) for (let dx = -r; dx <= r; dx++) {
          const x = (x0 + dx + W2) % W2, y = y0 + dy; if (y < 0 || y >= H2) continue; if (water2[y * W2 + x]) { found = y * W2 + x; break; }
        }
        if (found < 0) { console.warn('Mare senza acqua:', s[0]); return; }
        i0 = found;
      }
      dist[i0] = 0; slab[i0] = k; heap.push(0, i0);
    });
    const NB8 = [[1, 0, 1], [-1, 0, 1], [0, 1, 1], [0, -1, 1], [1, 1, 1.414], [1, -1, 1.414], [-1, 1, 1.414], [-1, -1, 1.414]];
    while (heap.n) {
      const d = heap.k[0]; const i = heap.pop(); if (d > dist[i]) continue;
      const x = i % W2, y = (i / W2) | 0;
      for (const [dx, dy, m] of NB8) {
        const xx = (x + dx + W2) % W2, yy = y + dy; if (yy < 0 || yy >= H2) continue;
        const j = yy * W2 + xx; if (!water2[j]) continue;
        const nd = d + m; if (nd >= dist[j]) continue;
        dist[j] = nd; slab[j] = slab[i]; heap.push(nd, j);
      }
    }
  }
  say('Mari generati');
  const seasOut = allSeas.map((s, k) => {
    let bb = [Infinity, Infinity, -Infinity, -Infinity], cnt = 0, sx = 0, sy = 0;
    for (let i = 0; i < W2 * H2; i++) if (slab[i] === k) { const x = i % W2, y = (i / W2) | 0; bb = [Math.min(bb[0], x), Math.min(bb[1], y), Math.max(bb[2], x), Math.max(bb[3], y)]; cnt++; sx += x; sy += y; }
    if (!cnt) return { id: s[0], nome: s[1], rings: [], label: [px(s[2]), py(s[3])], bbox: [0, 0, 0, 0], lon: s[2], lat: s[3] };
    const ox = bb[0] - 1, oy = bb[1] - 1, cw = bb[2] - bb[0] + 3, ch = bb[3] - bb[1] + 3;
    const vals = new Float64Array(cw * ch);
    for (let y = 0; y < ch; y++) for (let x = 0; x < cw; x++) { const gx = x + ox, gy = y + oy; if (gx >= 0 && gy >= 0 && gx < W2 && gy < H2 && slab[gy * W2 + gx] === k) vals[y * cw + x] = 1; }
    const mp = contours().size([cw, ch]).thresholds([0.5])(vals as any)[0].coordinates as number[][][][];
    const rings: number[][] = [];
    for (const pg of mp) for (const r of pg) { if (Math.abs(ringArea(r)) < 4) continue; rings.push(flat(dpClosed(r.slice(0, -1), 0.6).map(([x, y]) => [(x + ox) * 2, (y + oy) * 2]), 1)); }
    return { id: s[0], nome: s[1], rings, label: [px(s[2]), py(s[3])], bbox: [bb[0] * 2, bb[1] * 2, (bb[2] + 1) * 2, (bb[3] + 1) * 2], lon: s[2], lat: s[3] };
  });

  // ——— 8. Adiacenze ———
  const adj: Record<string, { to: string; fiume?: string; stretto?: boolean }[]> = {};
  const gid = (gi: number) => (groups[gi].startsWith('free:') ? `p${gi}` : groups[gi]);
  groups.forEach((_, gi) => (adj[gid(gi)] = []));
  const pairSet = new Set<string>();
  arcPairs.forEach(([a, b]) => { if (b >= 0 && a !== b) pairSet.add(a < b ? `${a},${b}` : `${b},${a}`); });
  // stretti: province separate da poca acqua (≤ 4 px ≈ 15-20 km)
  const straits = new Set<string>();
  {
    const sl = new Int32Array(W * H).fill(-1), sd = new Uint8Array(W * H);
    let q: number[] = [];
    for (let i = 0; i < W * H; i++) {
      if (lab[i] < 0) continue;
      const x = i % W, y = (i / W) | 0;
      for (const [dx, dy] of [[1, 0], [-1, 0], [0, 1], [0, -1]]) {
        const xx = (x + dx + W) % W, yy = y + dy; if (yy < 0 || yy >= H) continue;
        const j = yy * W + xx;
        if (lab[j] >= 0 || !water2[(yy >> 1) * W2 + (xx >> 1)]) continue;
        if (sl[j] < 0) { sl[j] = lab[i]; sd[j] = 1; q.push(j); }
        else if (sl[j] !== lab[i]) straits.add([sl[j], lab[i]].sort((a, b) => a - b).join(','));
      }
    }
    for (let step = 1; step < 4 && q.length; step++) {
      const nq: number[] = [];
      for (const i of q) {
        const x = i % W, y = (i / W) | 0;
        for (const [dx, dy] of [[1, 0], [-1, 0], [0, 1], [0, -1]]) {
          const xx = (x + dx + W) % W, yy = y + dy; if (yy < 0 || yy >= H) continue;
          const j = yy * W + xx; if (lab[j] >= 0) continue;
          if (sl[j] < 0) { sl[j] = sl[i]; nq.push(j); } else if (sl[j] !== sl[i]) straits.add([sl[j], sl[i]].sort((a, b) => a - b).join(','));
        }
      }
      q = nq;
    }
  }
  // province ↔ mari
  const coast: Map<number, Set<number>> = new Map();
  const seaPairs = new Map<string, number>();
  for (let y = 0; y < H; y++) for (let x = 0; x < W; x++) {
    const i = y * W + x, g = lab[i];
    if (g < 0) continue;
    for (const [dx, dy] of [[2, 0], [-2, 0], [0, 2], [0, -2], [3, 0], [-3, 0], [0, 3], [0, -3]]) {
      const xx = (x + dx + W) % W, yy = y + dy; if (yy < 0 || yy >= H) continue;
      const s = slab[(yy >> 1) * W2 + (xx >> 1)];
      if (s >= 0) (coast.get(g) ?? coast.set(g, new Set()).get(g)!).add(s);
    }
  }
  for (let y = 0; y < H2; y++) for (let x = 0; x < W2; x++) {
    const a = slab[y * W2 + x]; if (a < 0) continue;
    for (const j of [y * W2 + ((x + 1) % W2), y + 1 < H2 ? (y + 1) * W2 + x : -1]) {
      if (j < 0) continue; const b = slab[j];
      if (b >= 0 && b !== a) { const k = a < b ? `${a},${b}` : `${b},${a}`; seaPairs.set(k, (seaPairs.get(k) ?? 0) + 1); }
    }
  }
  const seaAdj: Record<string, string[]> = Object.fromEntries(allSeas.map((s) => [s[0], [] as string[]]));
  for (const [k, n] of seaPairs) { if (n < 3) continue; const [a, b] = k.split(',').map(Number); seaAdj[allSeas[a][0]].push(allSeas[b][0]); seaAdj[allSeas[b][0]].push(allSeas[a][0]); }

  // fiumi
  const rivGeo = await geo('ne_10m_rivers_lake_centerlines');
  const rivers: { n: string; r: number; p: number[] }[] = [];
  for (const f of rivGeo.features) {
    const p = f.properties; if (p.scalerank > 8) continue;
    const lines = f.geometry?.type === 'LineString' ? [f.geometry.coordinates] : f.geometry?.type === 'MultiLineString' ? f.geometry.coordinates : [];
    for (const line of lines) {
      const pts = (line as number[][]).filter(([, la]) => la > LATS && la < LATN).map(proj);
      if (pts.length < 2) continue;
      rivers.push({ n: p.name || '', r: p.scalerank, p: flat(dp(pts, 0.3)) });
    }
  }
  const big = rivers.filter((r) => r.r <= 6).map((r) => ({ ...r, bb: [Math.min(...r.p.filter((_, i) => i % 2 === 0)), Math.min(...r.p.filter((_, i) => i % 2 === 1)), Math.max(...r.p.filter((_, i) => i % 2 === 0)), Math.max(...r.p.filter((_, i) => i % 2 === 1))] }));
  const segI = (a: number[], b: number[], c: number[], d: number[]) => {
    const d1 = (b[0] - a[0]) * (c[1] - a[1]) - (b[1] - a[1]) * (c[0] - a[0]), d2 = (b[0] - a[0]) * (d[1] - a[1]) - (b[1] - a[1]) * (d[0] - a[0]);
    const d3 = (d[0] - c[0]) * (a[1] - c[1]) - (d[1] - c[1]) * (a[0] - c[0]), d4 = (d[0] - c[0]) * (b[1] - c[1]) - (d[1] - c[1]) * (b[0] - c[0]);
    return d1 * d2 < 0 && d3 * d4 < 0;
  };

  // ——— 9. Statistiche, nomi, città ———
  const elev = await loadElevation();
  say('Elevazione proiettata');
  const desertC = createCanvas(W2, H2), dx2 = desertC.getContext('2d');
  const regions = await geo('ne_10m_geography_regions_polys');
  dx2.fillStyle = '#000'; dx2.fillRect(0, 0, W2, H2); dx2.fillStyle = '#fff';
  fillGeo(dx2, regions.features, 0.5, (p) => (p.FEATURECLA || p.featurecla) === 'Desert');
  const desert2 = new Uint8Array(W2 * H2);
  { const d = dx2.getImageData(0, 0, W2, H2).data; for (let i = 0; i < W2 * H2; i++) desert2[i] = d[i * 4] > 127 ? 1 : 0; }
  const NG = groups.length;
  const st = Array.from({ length: NG }, () => ({ n: 0, e: 0, s: 0, d: 0, hi: 0, bb: [Infinity, Infinity, -Infinity, -Infinity] }));
  for (let y = 1; y < H - 1; y++) {
    const mpp = (40075016 / W) * Math.cos((latOf(y) * Math.PI) / 180);
    for (let x = 1; x < W - 1; x++) {
      const i = y * W + x, g = lab[i]; if (g < 0) continue;
      const o = st[g], e = Math.max(0, elev[i]);
      o.n++; o.e += e; o.s += Math.hypot(elev[i + 1] - elev[i - 1], elev[i + W] - elev[i - W]) / (2 * mpp); o.d += desert2[(y >> 1) * W2 + (x >> 1)]; if (e > 1500) o.hi++;
      const b = o.bb; if (x < b[0]) b[0] = x; if (y < b[1]) b[1] = y; if (x > b[2]) b[2] = x; if (y > b[3]) b[3] = y;
    }
  }
  // polo di inaccessibilità per ogni provincia
  const poles: number[][] = st.map((o, g) => {
    const b = o.bb; if (!isFinite(b[0])) return [0, 0];
    const ox = b[0] - 1, oy = b[1] - 1, cw = b[2] - b[0] + 3, ch = b[3] - b[1] + 3;
    const dist = new Float32Array(cw * ch);
    for (let y = 0; y < ch; y++) for (let x = 0; x < cw; x++) { const gx = x + ox, gy = y + oy; dist[y * cw + x] = gx >= 0 && gy >= 0 && gx < W && gy < H && lab[gy * W + gx] === g ? 1e9 : 0; }
    for (let y = 1; y < ch; y++) for (let x = 1; x < cw - 1; x++) { const i = y * cw + x; if (dist[i]) dist[i] = Math.min(dist[i], dist[i - 1] + 1, dist[i - cw] + 1, dist[i - cw - 1] + 1.414, dist[i - cw + 1] + 1.414); }
    let best = 0, bi = 0;
    for (let y = ch - 2; y >= 0; y--) for (let x = cw - 2; x >= 1; x--) { const i = y * cw + x; if (!dist[i]) continue; dist[i] = Math.min(dist[i], dist[i + 1] + 1, dist[i + cw] + 1, dist[i + cw + 1] + 1.414, dist[i + cw - 1] + 1.414); if (dist[i] > best) { best = dist[i]; bi = i; } }
    return [(bi % cw) + ox + 0.5, ((bi / cw) | 0) + oy + 0.5];
  });
  const seedById = new Map(seeds.map((s) => [s.id, s]));
  const usedNames = new Map<string, number>();
  const provinces = groups.map((g, gi) => {
    const o = st[gi], n = Math.max(1, o.n);
    const members = gMembers.get(g)!.map((i) => pieces[i]);
    const area = Math.round(members.reduce((t, p) => t + p.area, 0));
    const s = seedById.get(g);
    const [lx, ly] = poles[gi];
    const lon = lonOf(lx), lat = latOf(ly);
    let nome: string, citta: string, owner = 'nessuno', cultura: string, pop: number, cx: number, cy: number;
    if (s) { nome = s.nome; citta = s.citta; owner = s.owner; cultura = s.cultura; pop = s.pop; cx = s.x; cy = s.y; }
    else {
      const largest = members.sort((a, b) => b.area - a.area)[0].unit;
      const regs = new Set(members.map((m) => m.unit.region));
      nome = members.length > 2 && regs.size === 1 && largest.region ? largest.region : largest.name;
      citta = '';
      // cultura: seme vicino entro 700 km, altrimenti regionale
      let bd = Infinity, near: Seed | null = null;
      for (const z of seeds) { const d = hav(lon, lat, z.lon, z.lat); if (d < bd) { bd = d; near = z; } }
      cultura = near && bd < 700 ? near.cultura : regionCulture(lon, lat);
      const terr = o.d / n > 0.5 ? 0.15 : o.hi / n > 0.3 ? 0.4 : 1;
      pop = Math.max(3, Math.round((area * density(lon, lat) * terr) / 1000));
      cx = lx; cy = ly;
    }
    const k = (usedNames.get(nome) ?? 0) + 1; usedNames.set(nome, k);
    if (k > 1) nome = `${nome} ${['', '', 'II', 'III', 'IV', 'V', 'VI', 'VII', 'VIII'][k] ?? k}`;
    return {
      id: gid(gi), nome, citta, owner, cultura, pop, area,
      lon: Math.round(lon * 100) / 100, lat: Math.round(lat * 100) / 100,
      clon: s ? s.lon : Math.round(lon * 100) / 100, clat: s ? s.lat : Math.round(lat * 100) / 100,
      rings: ringsOut[gi], label: [Math.round(lx * 10) / 10, Math.round(ly * 10) / 10], city: [Math.round(cx * 10) / 10, Math.round(cy * 10) / 10],
      bbox: isFinite(o.bb[0]) ? [o.bb[0] - 1, o.bb[1] - 1, o.bb[2] + 2, o.bb[3] + 2] : bboxOf(ringCoords(gi).map((r) => [r])),
      elev: Math.round(o.e / n), slope: Math.round((o.s / n) * 1000) / 1000, desert: Math.round((o.d / n) * 100) / 100, high: Math.round((o.hi / n) * 100) / 100,
      seas: [...(coast.get(gi) ?? [])].map((k) => allSeas[k][0]),
    };
  });
  // province senza pixel (molto piccole): bbox dai poligoni
  for (const p of provinces) if (!p.rings.length) console.warn('Provincia senza anelli', p.id);
  for (const k of pairSet) {
    const [a, b] = k.split(',').map(Number);
    const A = provinces[a], B = provinces[b];
    let fiume = '';
    for (const r of big) {
      const minx = Math.min(A.city[0], B.city[0]), maxx = Math.max(A.city[0], B.city[0]), miny = Math.min(A.city[1], B.city[1]), maxy = Math.max(A.city[1], B.city[1]);
      if (r.bb[0] > maxx || r.bb[2] < minx || r.bb[1] > maxy || r.bb[3] < miny) continue;
      for (let i = 0; i + 3 < r.p.length; i += 2) if (segI(A.city, B.city, [r.p[i], r.p[i + 1]], [r.p[i + 2], r.p[i + 3]])) { fiume = r.n || 'fiume'; break; }
      if (fiume) break;
    }
    adj[A.id].push({ to: B.id, ...(fiume ? { fiume } : {}) });
    adj[B.id].push({ to: A.id, ...(fiume ? { fiume } : {}) });
  }
  for (const k of straits) {
    if (pairSet.has(k)) continue;
    const [a, b] = k.split(',').map(Number);
    adj[provinces[a].id].push({ to: provinces[b].id, stretto: true });
    adj[provinces[b].id].push({ to: provinces[a].id, stretto: true });
  }
  // province isolate senza costa: collegale alla più vicina
  for (const p of provinces) {
    if (adj[p.id].length || p.seas.length) continue;
    const near = provinces.filter((q) => q.id !== p.id).sort((a, b) => hav(p.lon, p.lat, a.lon, a.lat) - hav(p.lon, p.lat, b.lon, b.lat))[0];
    adj[p.id].push({ to: near.id }); adj[near.id].push({ to: p.id });
  }

  const out = {
    width: W, height: H, proj: { latN: LATN, latS: LATS },
    provinces, arcs: arcsOut.map((a) => enc(a, 10)), arcPairs, seas: seasOut.map((x) => ({ ...x, rings: x.rings.map((r) => enc(r, 1)) })), adj, seaAdj, enc: { arcs: 10, seas: 1 },
  };
  fs.mkdirSync(path.dirname(OUT_JSON), { recursive: true });
  fs.writeFileSync(OUT_JSON, JSON.stringify(out));
  say(`world.json ${(fs.statSync(OUT_JSON).size / 1e6).toFixed(2)} MB, ${provinces.length} province`);

  // ——— 9b. Immagine satellitare realistica (per le schede dei paesi) ———
  {
    const RS = 8192 / W; // stessa risoluzione della griglia
    const lc = createCanvas(W, H), lx = lc.getContext('2d');
    lx.fillStyle = '#000'; lx.fillRect(0, 0, W, H);
    lx.fillStyle = '#fff'; fillGeo(lx, land.features, 1); fillGeo(lx, islands.features, 1);
    lx.fillStyle = '#000'; fillGeo(lx, lakes.features, 1);
    const ld = lx.getImageData(0, 0, W, H).data;
    const gc = createCanvas(W, H), gx = gc.getContext('2d');
    gx.fillStyle = '#000'; gx.fillRect(0, 0, W, H); gx.fillStyle = '#fff';
    fillGeo(gx, (await geo('ne_10m_glaciated_areas')).features, 1);
    const gd = gx.getImageData(0, 0, W, H).data;
    // aridità: maschera dei deserti molto sfumata (a un quarto di risoluzione) + fascia subtropicale
    const W4 = W2 >> 1, H4 = H2 >> 1;
    let arid = new Float32Array(W4 * H4);
    for (let y = 0; y < H4; y++) for (let x = 0; x < W4; x++) arid[y * W4 + x] = desert2[(y * 2) * W2 + x * 2];
    for (let k = 0; k < 3; k++) {
      const o = new Float32Array(W4 * H4), o2 = new Float32Array(W4 * H4), R = 9;
      for (let y = 0; y < H4; y++) { let sum = 0; for (let x = -R; x < W4 + R; x++) { if (x + R < W4) sum += arid[y * W4 + Math.min(W4 - 1, x + R)]; if (x - R - 1 >= 0) sum -= arid[y * W4 + x - R - 1]; if (x >= 0 && x < W4) o[y * W4 + x] = sum / (2 * R + 1); } }
      for (let x = 0; x < W4; x++) { let sum = 0; for (let y = -R; y < H4 + R; y++) { if (y + R < H4) sum += o[Math.min(H4 - 1, y + R) * W4 + x]; if (y - R - 1 >= 0) sum -= o[(y - R - 1) * W4 + x]; if (y >= 0 && y < H4) o2[y * W4 + x] = sum / (2 * R + 1); } }
      arid = o2;
    }
    const aridAt = (x: number, y: number) => {
      const fx = x / 4, fy = y / 4, ix = Math.min(W4 - 2, Math.floor(fx)), iy = Math.min(H4 - 2, Math.floor(fy)), tx = fx - ix, ty = fy - iy;
      return (arid[iy * W4 + ix] * (1 - tx) + arid[iy * W4 + ix + 1] * tx) * (1 - ty) + (arid[(iy + 1) * W4 + ix] * (1 - tx) + arid[(iy + 1) * W4 + ix + 1] * tx) * ty;
    };
    const VEG: [number, [number, number, number]][] = [[0, [36, 78, 38]], [10, [52, 90, 44]], [18, [98, 110, 60]], [30, [112, 116, 70]], [40, [78, 102, 56]], [50, [62, 92, 50]], [58, [44, 70, 46]], [65, [92, 98, 76]], [72, [140, 138, 120]]];
    const vegAt = (alat: number): [number, number, number] => {
      for (let k = 1; k < VEG.length; k++) if (alat <= VEG[k][0]) { const [a0, c0] = VEG[k - 1], [a1, c1] = VEG[k]; const t = (alat - a0) / (a1 - a0); return [c0[0] + (c1[0] - c0[0]) * t, c0[1] + (c1[1] - c0[1]) * t, c0[2] + (c1[2] - c0[2]) * t]; }
      return VEG[VEG.length - 1][1];
    };
    type C3 = [number, number, number];
    const mix = (a: C3, b: C3, t: number): C3 => [a[0] + (b[0] - a[0]) * t, a[1] + (b[1] - a[1]) * t, a[2] + (b[2] - a[2]) * t];
    const img = new Uint8ClampedArray(W * H * 4);
    const az = (315 * Math.PI) / 180, alt = (40 * Math.PI) / 180;
    const Lx = Math.sin(az) * Math.cos(alt), Ly = -Math.cos(az) * Math.cos(alt), Lz = Math.sin(alt);
    for (let y = 0; y < H; y++) {
      const lat = latOf(y), alat = Math.abs(lat);
      const mpp = (40075016 / W) * Math.cos((lat * Math.PI) / 180);
      // vegetazione per fascia climatica
      const veg: C3 = vegAt(alat);
      for (let x = 0; x < W; x++) {
        const i = y * W + x, o = i * 4;
        const e = elev[i];
        const ex = elev[y * W + Math.min(W - 1, x + 1)] - elev[y * W + Math.max(0, x - 1)];
        const ey = elev[Math.min(H - 1, y + 1) * W + x] - elev[Math.max(0, y - 1) * W + x];
        const isLand = ld[o] > 127;
        const zf = isLand ? 5 : 1.2;
        const nx = (-ex * zf) / (2 * mpp), ny = (-ey * zf) / (2 * mpp);
        const shade = (nx * Lx + ny * Ly + Lz) / Math.hypot(nx, ny, 1);
        const sf = Math.max(0.35, 1 + 1.25 * (shade - Lz));
        let c: C3;
        if (isLand) {
          const h = Math.max(0, e);
          const a = Math.min(1, aridAt(x, y) * 1.6);
          c = mix(veg, h > 1500 ? [168, 140, 104] : [206, 176, 128], a);
          c = mix(c, [124, 108, 92], Math.min(1, Math.max(0, (h - 1200) / 1800)));
          const snowLine = 5200 - alat * 55;
          if (h > snowLine || gd[o] > 127) c = mix(c, [240, 242, 245], gd[o] > 127 ? 0.92 : Math.min(1, (h - snowLine) / 500));
          c = [c[0] * sf, c[1] * sf, c[2] * sf];
        } else {
          const depth = Math.max(0, -e);
          c = depth < 60 ? mix([64, 140, 160], [32, 94, 132], depth / 60) : depth < 1500 ? mix([32, 94, 132], [16, 52, 90], (depth - 60) / 1440) : mix([16, 52, 90], [10, 32, 64], Math.min(1, (depth - 1500) / 3000));
          const s2 = 1 + 0.4 * (shade - Lz);
          c = [c[0] * s2, c[1] * s2, c[2] * s2];
        }
        img[o] = c[0]; img[o + 1] = c[1]; img[o + 2] = c[2]; img[o + 3] = 255;
      }
    }
    const rc = createCanvas(W, H), rx = rc.getContext('2d');
    const rid = rx.createImageData(W, H); rid.data.set(img); rx.putImageData(rid, 0, 0);
    fs.writeFileSync(path.join(ROOT, 'public/map/satellite.jpg'), await rc.encode('jpeg', 72));
    say(`satellite.jpg ${(fs.statSync(path.join(ROOT, 'public/map/satellite.jpg')).size / 1e6).toFixed(2)} MB`);
    void RS;
  }

  // ——— 10. Mappa fisica stilizzata ———
  const LAND_T = [200, 500, 1000, 1800, 2800, 4000];
  const SEA_T = [150, 1000, 3000];
  const phys: any = { lods: [], peaks: [] };
  const lodSpec = [{ f: 4, chunk: 2048, eps: 0.8, min: 8 }, { f: 1, chunk: 512, eps: 0.4, min: 5 }];
  for (const L of lodSpec) {
    const gw = Math.ceil(W / L.f), gh = Math.ceil(H / L.f);
    const grid = L.f === 1 ? elev : (() => {
      const g = new Float32Array(gw * gh);
      for (let y = 0; y < gh; y++) for (let x = 0; x < gw; x++) {
        let s = 0, c = 0;
        for (let dy = 0; dy < L.f; dy++) for (let dx = 0; dx < L.f; dx++) { const yy = y * L.f + dy, xx = x * L.f + dx; if (yy < H && xx < W) { s += elev[yy * W + xx]; c++; } }
        g[y * gw + x] = s / c;
      }
      return g;
    })();
    const cs = L.chunk / L.f;
    const chunks: any[] = [];
    for (let cy = 0; cy < gh; cy += cs) for (let cx = 0; cx < gw; cx += cs) {
      const w = Math.min(cs, gw - cx) + 2, h = Math.min(cs, gh - cy) + 2;
      const vals = new Float64Array(w * h), neg = new Float64Array(w * h);
      for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) {
        const gx = Math.min(gw - 1, Math.max(0, cx + x - 1)), gy = Math.min(gh - 1, Math.max(0, cy + y - 1));
        const v = grid[gy * gw + gx]; vals[y * w + x] = v; neg[y * w + x] = -v;
      }
      const bands: any[] = [];
      const add = (vv: Float64Array, ts: number[], sign: number) => {
        for (const c of contours().size([w, h]).thresholds(ts)(vv as any)) {
          const rings: number[][] = [];
          for (const pg of c.coordinates as number[][][][]) for (const r of pg) {
            if (Math.abs(ringArea(r)) < L.min) continue;
            const rr = dpClosed(chaikinClosed(chaikinClosed(r.slice(0, -1))), L.eps).map(([x, y]) => [(cx + x - 1) * L.f, (cy + y - 1) * L.f]);
            if (rr.length >= 3) rings.push(enc(flat(rr, 2), 2));
          }
          if (rings.length) bands.push([sign * c.value, rings]);
        }
      };
      add(neg, SEA_T, -1);
      add(vals, LAND_T, 1);
      if (bands.length) chunks.push({ x: cx * L.f, y: cy * L.f, w: (w - 2) * L.f, h: (h - 2) * L.f, b: bands });
    }
    phys.lods.push({ f: L.f, chunks });
    say(`Fisico LOD ${L.f}: ${chunks.length} tasselli`);
  }
  // cime: massimi locali sopra i 1500 m
  {
    const rad = 7, taken = new Uint8Array(W * H);
    const cand: number[] = [];
    for (let y = rad; y < H - rad; y += 2) for (let x = rad; x < W - rad; x += 2) if (elev[y * W + x] > 1500) cand.push(y * W + x);
    cand.sort((a, b) => elev[b] - elev[a]);
    for (const i of cand) {
      if (taken[i]) continue;
      const x = i % W, y = (i / W) | 0;
      phys.peaks.push([x, y, Math.round(elev[i])]);
      for (let dy = -rad; dy <= rad; dy++) for (let dx = -rad; dx <= rad; dx++) { const j = (y + dy) * W + x + dx; if (j >= 0 && j < W * H) taken[j] = 1; }
    }
  }
  const layer = (feats: any[], eps: number, minA: number, filter: (p: any) => boolean = () => true) => {
    const out: number[][] = [];
    for (const f of feats) { if (!filter(f.properties)) continue; for (const pg of clipLat(polysOf(f.geometry))) for (const r of pg) { const pr = r.map(proj); if (Math.abs(ringArea(pr)) < minA) continue; const s = dpClosed(pr.slice(0, -1), eps); if (s.length >= 3) out.push(enc(flat(s), 10)); } }
    return out;
  };
  phys.land = layer([...land.features, ...islands.features], 0.2, 0.08);
  phys.lakes = layer(lakes.features, 0.15, 0.3, (p) => (p.scalerank ?? 0) <= 6);
  phys.glaciers = layer((await geo('ne_10m_glaciated_areas')).features, 0.3, 1);
  phys.deserts = layer(regions.features, 0.6, 4, (p) => (p.FEATURECLA || p.featurecla) === 'Desert');
  phys.rivers = rivers.map((r) => ({ ...r, p: enc(r.p, 10) }));
  phys.enc = { bands: 2, layers: 10 };
  fs.writeFileSync(OUT_PHYS, JSON.stringify(phys));
  say(`physical.json ${(fs.statSync(OUT_PHYS).size / 1e6).toFixed(2)} MB, cime ${phys.peaks.length}`);

  // anteprima di controllo
  const prev = createCanvas(W / 4, H / 4), pc = prev.getContext('2d');
  pc.fillStyle = '#123'; pc.fillRect(0, 0, W / 4, H / 4); pc.scale(0.25, 0.25);
  provinces.forEach((p, gi) => {
    pc.fillStyle = p.owner === 'nessuno' ? '#555' : `hsl(${(gi * 137.5) % 360} 55% 55%)`;
    pc.beginPath(); for (const r of ringCoords(gi)) { r.forEach(([x, y], i) => (i ? pc.lineTo(x, y) : pc.moveTo(x, y))); pc.closePath(); } pc.fill('evenodd');
  });
  pc.strokeStyle = 'rgba(0,0,0,.6)'; pc.lineWidth = 2;
  arcsOut.forEach((a, i) => { if (arcPairs[i][1] < 0) return; pc.beginPath(); for (let k = 0; k < a.length; k += 2) k ? pc.lineTo(a[k], a[k + 1]) : pc.moveTo(a[k], a[k + 1]); pc.stroke(); });
  fs.writeFileSync(path.join(CACHE, 'world_preview.png'), await prev.encode('png'));
  say('Fatto');
}
main().catch((e) => { console.error(e); process.exit(1); });
