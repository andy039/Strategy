// Rendering della mappa del mondo su Canvas 2D.
// Lontano: mappa politica. Vicino: mappa fisica stilizzata e vettoriale (nitida a ogni zoom).
import { ARCS, MAP, MP, MS, PROV_INDEX, SEA_NAME, SEA_RINGS, decode, isSea, kmPerUnit, latY, lonX } from '../core/map';
import { sameSide } from '../core/military';
import { atWar, fortLevel } from '../core/state';
import type { Army, GameState } from '../core/types';
import { visibleNodes } from '../core/vision';
import { fmtMen, totalMen, totalShips } from '../core/util';

const PHYS_LABELS: [string, number, number, number][] = [
  ['Alpi', 9.6, 46.35, 1], ['Appennini', 13.6, 42.2, 0.8], ['Pirenei', 0.6, 42.75, 0.9], ['Atlante', -5.2, 32.4, 1],
  ['Tauro', 33.0, 37.15, 0.9], ['Zagros', 46.8, 33.5, 1], ['Caucaso', 44.0, 42.85, 1], ['Carpazi', 24.8, 47.6, 1],
  ['Balcani', 25.0, 42.75, 0.75], ['Himalaya', 84.0, 28.6, 1.4], ['Hindu Kush', 70.0, 35.6, 1], ['Pamir', 73.0, 38.5, 0.9],
  ['Tian Shan', 80.0, 42.0, 1.1], ['Altopiano del Tibet', 88.0, 33.0, 1.3], ['Altai', 89.0, 49.0, 0.9], ['Urali', 59.0, 58.0, 1],
  ['Deserto del Sahara', 6.0, 23.0, 1.6], ['Deserto arabico', 46.0, 22.0, 1.2], ['Gobi', 105.0, 43.0, 1.2], ['Taklamakan', 83.0, 39.0, 1.1],
  ['Ande', -70.0, -22.0, 1.3], ['Montagne Rocciose', -110.0, 43.0, 1.3], ['Appalachi', -79.0, 38.5, 0.9], ['Amazzonia', -62.0, -4.0, 1.4],
  ['Kalahari', 22.0, -23.0, 1.1], ['Monti Etiopici', 38.5, 10.0, 1], ['Grande Steppa', 62.0, 49.0, 1.3], ['Siberia', 100.0, 62.0, 1.5],
  ['Deccan', 77.0, 18.0, 1], ['Mesopotamia', 43.4, 34.4, 0.9], ['Pianura gangetica', 82.0, 26.0, 0.9], ['Grande Pianura cinese', 116.0, 35.5, 0.9],
  ['Outback', 133.0, -25.0, 1.3], ['Grandi Pianure', -100.0, 42.0, 1.2], ['Congo', 22.0, -1.0, 1.2], ['Scandinavia', 15.0, 64.0, 1],
];
const BENE_COL: Record<string, string> = { grano: '#e3c55a', bestiame: '#b5834f', ferro: '#7c8794', legname: '#3f8f4f', pietra: '#b9b2a6', lusso: '#b04fc2' };

export type MapMode = 'politico' | 'fisico' | 'diplomatico' | 'malcontento' | 'beni' | 'neutro';
interface Badge { id: number; x: number; y: number; w: number; h: number }
interface Feat { bb: number[]; path: Path2D; r?: number }
interface Phys {
  land: Feat[]; lakes: Feat[]; glaciers: Feat[]; deserts: Feat[]; rivers: Feat[];
  lods: { f: number; chunks: { x: number; y: number; w: number; h: number; b: [number, number[][]][]; paths?: Map<number, Path2D> }[] }[];
  peaks: number[][];
}

const W = MAP.width, H = MAP.height;
const TILE = 512, MAX_TILES = 56;
const SEA_COL: Record<number, string> = { [-150]: '#86bcd8', [-1000]: '#649fc8', [-3000]: '#4c86b5' };
const LAND_COL: Record<number, [string, string]> = {
  200: ['#cdd5a0', '#a9b483'], 500: ['#d8cf9c', '#b3a77a'], 1000: ['#ceb48a', '#a68d68'],
  1800: ['#b9987a', '#8f735b'], 2800: ['#a9917f', '#7f6b5d'], 4000: ['#ece9e4', '#b8b2ab'],
};
function biome(g: CanvasRenderingContext2D) {
  const grad = g.createLinearGradient(0, latY(72), 0, latY(-50));
  const stops: [number, string][] = [[72, '#d9ddd6'], [64, '#a7b79a'], [56, '#8fae7b'], [46, '#a3bf7f'], [36, '#c3c88f'], [26, '#d4cf98'], [14, '#a9c07c'], [4, '#6fa266'], [-8, '#78a86a'], [-22, '#b9c084'], [-34, '#a7bd84'], [-50, '#97ad8a']];
  for (const [lat, col] of stops) grad.addColorStop(Math.min(1, Math.max(0, (latY(lat) - latY(72)) / (latY(-50) - latY(72)))), col);
  return grad;
}

export class MapView {
  canvas: HTMLCanvasElement;
  ctx: CanvasRenderingContext2D;
  hit: CanvasRenderingContext2D;
  dpr = 1; w = 0; h = 0;
  cam = { x: 0, y: 0, scale: 0.2 };
  mode: MapMode = 'politico';
  selProv: string | null = null;
  selArmy: number | null = null;
  hoverProv: string | null = null;
  peaceSel: { eligible: Set<string>; selected: Set<string> } | null = null;
  frac = 0; time = 0;
  phys: Phys | null = null;
  private physLoading = false;
  private provPath = new Map<string, Path2D>();
  private seaPath = new Map<string, Path2D>();
  private sig = '';
  private nationLabels: { nome: string; x: number; y: number; size: number; ang: number }[] = [];
  private patterns = new Map<string, CanvasPattern>();
  private fillKeys: string[] = [];
  // tasselli pre-renderizzati della mappa (fisica + politica + confini)
  private tiles = new Map<string, { c: HTMLCanvasElement; ver: string; used: number; x0: number; y0: number; ls: number; size: number }>();
  private pool: HTMLCanvasElement[] = [];
  private ver = '';
  private frameNo = 0;
  private arcBB: number[][] = [];
  private arcPath: Path2D[] = [];
  badges: Badge[] = [];
  battleSpots: { id: number; x: number; y: number }[] = [];
  getState: () => GameState;

  constructor(canvas: HTMLCanvasElement, getState: () => GameState) {
    this.canvas = canvas;
    this.ctx = canvas.getContext('2d')!;
    this.hit = document.createElement('canvas').getContext('2d')!;
    this.getState = getState;
    for (const p of MAP.provinces) this.provPath.set(p.id, arcPath(p.rings));
    MAP.seas.forEach((s, i) => { const pth = new Path2D(); for (const r of SEA_RINGS[i]) ringTo(pth, r, true); this.seaPath.set(s.id, pth); });
    for (let i = 0; i < ARCS.length; i++) {
      const a = ARCS[i];
      let x0 = Infinity, y0 = Infinity, x1 = -Infinity, y1 = -Infinity;
      for (let k = 0; k < a.length; k += 2) { if (a[k] < x0) x0 = a[k]; if (a[k] > x1) x1 = a[k]; if (a[k + 1] < y0) y0 = a[k + 1]; if (a[k + 1] > y1) y1 = a[k + 1]; }
      this.arcBB.push([x0, y0, x1, y1]);
      const pth = new Path2D(); lineTo(pth, a); this.arcPath.push(pth);
    }
    this.resize();
    this.fit();
  }

  private async loadPhys() {
    if (this.phys || this.physLoading) return;
    this.physLoading = true;
    try {
      const r = await fetch(import.meta.env.BASE_URL + 'map/physical.json');
      const j = await r.json();
      const feat = (a: Float32Array, close: boolean, r?: number): Feat => {
        let x0 = Infinity, y0 = Infinity, x1 = -Infinity, y1 = -Infinity;
        for (let k = 0; k < a.length; k += 2) { if (a[k] < x0) x0 = a[k]; if (a[k] > x1) x1 = a[k]; if (a[k + 1] < y0) y0 = a[k + 1]; if (a[k + 1] > y1) y1 = a[k + 1]; }
        const path = new Path2D(); ringTo(path, a, close);
        return { bb: [x0, y0, x1, y1], path, r };
      };
      const layer = (rings: number[][]) => rings.map((r) => feat(decode(r, j.enc.layers), true));
      this.phys = {
        land: layer(j.land), lakes: layer(j.lakes), glaciers: layer(j.glaciers), deserts: layer(j.deserts),
        rivers: j.rivers.map((rv: { r: number; p: number[] }) => feat(decode(rv.p, j.enc.layers), false, rv.r)), lods: j.lods, peaks: j.peaks,
      };
      this.ver = '';
    } catch (e) { console.warn('Mappa fisica non disponibile', e); }
    this.physLoading = false;
  }

  resize() {
    // sui telefoni ad alta densità la risoluzione è limitata: la differenza non si vede, il costo sì
    const small = Math.min(window.innerWidth, window.innerHeight) < 700;
    this.dpr = Math.min(small ? 1.5 : 2, window.devicePixelRatio || 1);
    this.lastSig = '';
    this.w = this.canvas.clientWidth; this.h = this.canvas.clientHeight;
    this.canvas.width = Math.round(this.w * this.dpr); this.canvas.height = Math.round(this.h * this.dpr);
  }
  minScale() { return Math.min(this.w / W, this.h / H) * 0.9; }
  fit() {
    this.cam.scale = Math.max(this.minScale(), Math.max(this.w / W, this.h / H) * 0.9);
    this.centerOn(W * 0.55, H * 0.36);
  }
  centerOn(x: number, y: number, scale?: number) {
    if (scale) this.cam.scale = scale;
    this.cam.x = x - this.w / 2 / this.cam.scale;
    this.cam.y = y - this.h / 2 / this.cam.scale;
    this.clamp();
  }
  clamp() {
    const s = this.cam.scale, vw = this.w / s, vh = this.h / s;
    const mx = Math.max(0, (vw - W) / 2), my = Math.max(0, (vh - H) / 2);
    this.cam.x = Math.min(Math.max(this.cam.x, -mx - vw * 0.1), W - vw + mx + vw * 0.1);
    this.cam.y = Math.min(Math.max(this.cam.y, -my - vh * 0.1), H - vh + my + vh * 0.1);
  }
  zoomAt(sx: number, sy: number, factor: number) {
    const wx = this.cam.x + sx / this.cam.scale, wy = this.cam.y + sy / this.cam.scale;
    this.cam.scale = Math.min(18, Math.max(this.minScale(), this.cam.scale * factor));
    this.cam.x = wx - sx / this.cam.scale; this.cam.y = wy - sy / this.cam.scale;
    this.clamp();
  }
  toWorld(sx: number, sy: number): [number, number] { return [this.cam.x + sx / this.cam.scale, this.cam.y + sy / this.cam.scale]; }
  toScreen(x: number, y: number): [number, number] { return [(x - this.cam.x) * this.cam.scale, (y - this.cam.y) * this.cam.scale]; }

  provincePath(id: string) { return this.provPath.get(id); }
  provinceAt(sx: number, sy: number): string | null {
    const [x, y] = this.toWorld(sx, sy);
    for (const p of MAP.provinces) {
      const b = p.bbox;
      if (x < b[0] || x > b[2] || y < b[1] || y > b[3]) continue;
      if (this.hit.isPointInPath(this.provPath.get(p.id)!, x, y, 'evenodd')) return p.id;
    }
    return null;
  }
  seaAt(sx: number, sy: number): string | null {
    const [x, y] = this.toWorld(sx, sy);
    for (const s of MAP.seas) {
      const b = s.bbox;
      if (x < b[0] || x > b[2] || y < b[1] || y > b[3]) continue;
      if (this.hit.isPointInPath(this.seaPath.get(s.id)!, x, y, 'evenodd')) return s.id;
    }
    return null;
  }
  armyAt(sx: number, sy: number): number | null {
    for (let i = this.badges.length - 1; i >= 0; i--) {
      const b = this.badges[i];
      if (sx >= b.x - 3 && sx <= b.x + b.w + 3 && sy >= b.y - 3 && sy <= b.y + b.h + 3) return b.id;
    }
    return null;
  }
  battleAt(sx: number, sy: number): number | null {
    for (const b of this.battleSpots) if (Math.hypot(sx - b.x, sy - b.y) < 18) return b.id;
    return null;
  }
  // mappa fisica: sempre in modalità "fisico", altrimenti solo a zoom molto ravvicinato
  physicalBlend(sc = this.cam.scale) {
    const [a, b] = this.mode === 'fisico' ? [0.15, 0.4] : [7, 11];
    const t = Math.min(1, Math.max(0, (sc - a) / (b - a)));
    return t * t * (3 - 2 * t);
  }

  // ——— confini ed etichette delle nazioni ———
  private polVer = 0;
  private refreshPolitics(s: GameState) {
    let sig = '';
    for (const p of MAP.provinces) sig += s.province[p.id].owner + ',';
    sig += Object.values(s.nazioni).map((n) => n.nome).join(',');
    if (sig === this.sig) return;
    this.sig = sig;
    this.polVer++;
    this.nationLabels = [];
    const byOwner = new Map<string, string[]>();
    for (const p of Object.values(s.province)) (byOwner.get(p.owner) ?? byOwner.set(p.owner, []).get(p.owner)!).push(p.id);
    for (const [owner, ids] of byOwner) {
      const n = s.nazioni[owner];
      if (!n || n.ribelle || n.libera) continue;
      const set = new Set(ids), seen = new Set<string>();
      let best: string[] = [], bestArea = 0;
      for (const id of ids) {
        if (seen.has(id)) continue;
        const comp: string[] = [], st = [id];
        seen.add(id);
        while (st.length) {
          const c = st.pop()!;
          comp.push(c);
          for (const nb of MAP.adj[c] ?? []) if (set.has(nb.to) && !seen.has(nb.to) && !nb.stretto) { seen.add(nb.to); st.push(nb.to); }
        }
        const area = comp.reduce((t, c) => t + areaU(c), 0);
        if (area > bestArea) { bestArea = area; best = comp; }
      }
      let cx = 0, cy = 0, ws = 0;
      for (const c of best) { const a = areaU(c); cx += MP[c].label[0] * a; cy += MP[c].label[1] * a; ws += a; }
      cx /= ws; cy /= ws;
      let sxx = 0, syy = 0, sxy = 0;
      for (const c of best) { const a = areaU(c), dx = MP[c].label[0] - cx, dy = MP[c].label[1] - cy; sxx += a * dx * dx; syy += a * dy * dy; sxy += a * dx * dy; }
      let ang = best.length < 3 ? 0 : 0.5 * Math.atan2(2 * sxy, sxx - syy);
      ang = Math.max(-0.5, Math.min(0.5, ang));
      let lx = cx, ly = cy;
      if (!best.some((c) => this.hit.isPointInPath(this.provPath.get(c)!, cx, cy, 'evenodd'))) {
        let bd = Infinity;
        for (const c of best) { const d = Math.hypot(MP[c].label[0] - cx, MP[c].label[1] - cy); if (d < bd) { bd = d; lx = MP[c].label[0]; ly = MP[c].label[1]; } }
      }
      const extent = Math.sqrt(Math.max(sxx, syy) / ws);
      this.nationLabels.push({ nome: n.nome, x: lx, y: ly, size: Math.max(Math.sqrt(bestArea) * 0.11, extent * 0.3), ang });
    }
  }

  private fillFor(s: GameState, id: string): string {
    const p = s.province[id];
    const me = s.giocatore;
    if (this.peaceSel?.selected.has(id)) return '#f59e0b';
    if (this.mode === 'neutro') return '#3a4352';
    if (this.mode === 'malcontento') {
      if (s.nazioni[p.owner]?.libera) return '#4b5563';
      const m = p.malcontento / 100;
      return `hsl(${120 - m * 120} 65% ${45 - m * 8}%)`;
    }
    if (this.mode === 'beni') return BENE_COL[p.bene] ?? '#888';
    const o = p.owner, n = s.nazioni[o];
    if (n?.libera) return p.colonia ? (s.nazioni[p.colonia.owner]?.colore ?? '#666') + '/#4b5563' : '#4b5563';
    if (this.mode === 'diplomatico') {
      if (o === me) return '#3b82f6';
      if (n?.ribelle) return '#27272a';
      if (n?.signore === me) return '#7dd3fc';
      if (s.nazioni[me]?.signore === o) return '#a78bfa';
      if (atWar(s, me, o)) return '#ef4444';
      if (sameSide(s, me, o)) return '#22c55e';
      if ((s.nazioni[me]?.tregue[o] ?? 0) > s.giorno) return '#eab308';
      return '#64748b';
    }
    const base = n?.colore ?? '#555';
    if (p.controller !== p.owner) return base + '/' + (s.nazioni[p.controller]?.colore ?? '#222');
    return base;
  }
  private style(g: CanvasRenderingContext2D, k: string, scale: number): string | CanvasPattern {
    if (!k.includes('/')) return k;
    const [a, b] = k.split('/');
    let pat = this.patterns.get(k + '|' + g.canvas.width);
    if (!pat) {
      const c = document.createElement('canvas');
      c.width = c.height = 12;
      const x = c.getContext('2d')!;
      x.fillStyle = a; x.fillRect(0, 0, 12, 12);
      x.strokeStyle = b; x.lineWidth = 4;
      x.beginPath(); x.moveTo(-3, 15); x.lineTo(15, -3); x.moveTo(-3, 3); x.lineTo(3, -3); x.moveTo(9, 15); x.lineTo(15, 9); x.stroke();
      pat = g.createPattern(c, 'repeat')!;
      this.patterns.set(k + '|' + g.canvas.width, pat);
    }
    pat.setTransform(new DOMMatrix().scale(scale));
    return pat;
  }
  // versione della mappa: cambia quando cambiano proprietari, occupazioni, modalità o dati fisici
  private refreshVersion(s: GameState) {
    const keys = MAP.provinces.map((p) => this.fillFor(s, p.id));
    this.fillKeys = keys;
    let h = 0;
    // anche capitali e fortezze (simboli delle città) e le etichette delle nazioni
    let forts = '';
    for (const p of MAP.provinces) { const pr = s.province[p.id]; forts += pr.capitale ? 'c' : fortLevel(s, pr) > 0 ? 'f' : '.'; }
    const str = this.mode + '|' + keys.join(',') + '|' + (this.phys ? 1 : 0) + '|' + forts + '|' + this.polVer;
    for (let i = 0; i < str.length; i++) h = (h * 31 + str.charCodeAt(i)) | 0;
    this.ver = String(h);
  }

  // ——— disegno ———
  prof: Record<string, number> | null = null;
  private lastMark = 0;
  private mark(k: string) {
    if (!this.prof) return;
    const t = performance.now();
    this.prof[k] = (this.prof[k] ?? 0) + t - this.lastMark;
    this.lastMark = t;
  }
  // firma dell'ultimo fotogramma: se nulla è cambiato il disegno viene saltato
  private lastSig = ''; private lastDyn = ''; private pending = true; private animated = false; private idleT = 0;
  fogVer = 0;
  private shownVer = ''; private lastMode = '';
  fog = true; started = false;
  invalidate() { this.lastSig = ''; }
  draw(dt: number) {
    if (this.prof) this.lastMark = performance.now();
    const s = this.getState();
    this.time += dt;
    this.frameNo++;
    const { ctx, dpr } = this;
    const sc = this.cam.scale;
    if (this.frameNo % 20 === 1) this.refreshPolitics(s);
    if (!this.ver || this.frameNo % 12 === 0 || this.mode !== this.lastMode) { this.lastMode = this.mode; this.refreshVersion(s); }
    const sig = [this.cam.x.toFixed(2), this.cam.y.toFixed(2), sc.toFixed(5), this.w, this.h, this.hoverProv, this.selProv, this.selArmy,
      this.peaceSel ? this.peaceSel.selected.size + ':' + this.peaceSel.eligible.size : '', this.ver, this.mode, this.phys ? 1 : 0, this.fogVer].join('|');
    const dyn = s.giorno + '|' + s.armate.length + '|' + s.battaglie.length + '|' + this.frac.toFixed(2);
    this.idleT += dt;
    if (!this.pending && sig === this.lastSig) {
      // solo il tempo che scorre (unità in marcia, battaglie): bastano ~30 fotogrammi al secondo, ~20 per le animazioni
      if (dyn !== this.lastDyn) { if (this.idleT < 0.033) return; }
      else if (!this.animated || this.idleT < 0.05) return;
    }
    this.idleT = 0;
    this.lastSig = sig; this.lastDyn = dyn;
    this.animated = s.battaglie.length > 0;
    const t = this.physicalBlend();
    if (t > 0 || sc > 1.2) this.loadPhys();
    // livello dei tasselli (densità ≥ quella dello schermo)
    const dev = sc * dpr;
    const L = Math.max(-8, Math.min(6, Math.ceil(Math.log2(dev) * 2) / 2));
    const ls = 2 ** L, tw = TILE / ls;
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    ctx.fillStyle = '#142233';
    ctx.fillRect(0, 0, this.w, this.h);
    ctx.setTransform(dev, 0, 0, dev, -this.cam.x * dev, -this.cam.y * dev);
    ctx.imageSmoothingEnabled = true;
    const vx0 = this.cam.x, vy0 = this.cam.y, vx1 = vx0 + this.w / sc, vy1 = vy0 + this.h / sc;
    const tx0 = Math.max(0, Math.floor(vx0 / tw)), tx1 = Math.min(Math.ceil(W / tw) - 1, Math.floor(vx1 / tw));
    const ty0 = Math.max(0, Math.floor(vy0 / tw)), ty1 = Math.min(Math.ceil(H / tw) - 1, Math.floor(vy1 / tw));
    // i tasselli sono legati alla versione della mappa: quella nuova si prepara mentre si continua a mostrare
    // quella vecchia, e si passa alla nuova solo quando è completa (niente mosaico di colori diversi)
    const vis: [number, number][] = [];
    for (let ty = ty0; ty <= ty1; ty++) for (let tx = tx0; tx <= tx1; tx++) vis.push([tx, ty]);
    const K = (v: string, tx: number, ty: number) => `${v}|${L}:${tx}:${ty}`;
    const missing = vis.filter(([tx, ty]) => !this.tiles.has(K(this.ver, tx, ty)));
    const cx = (vx0 + vx1) / 2, cy = (vy0 + vy1) / 2;
    missing.sort((a, b) => Math.hypot((a[0] + 0.5) * tw - cx, (a[1] + 0.5) * tw - cy) - Math.hypot((b[0] + 0.5) * tw - cx, (b[1] + 0.5) * tw - cy));
    const t0 = performance.now();
    let made = 0;
    for (const [tx, ty] of missing) {
      if (made > 0 && performance.now() - t0 > 9) break;
      this.renderTile(s, L, tx, ty);
      made++;
    }
    this.pending = made < missing.length;
    if (!this.pending) this.shownVer = this.ver;
    // versione da mostrare: la nuova se completa, altrimenti quella precedente dove disponibile
    const useOld = this.shownVer !== this.ver;
    for (const [tx, ty] of vis) {
      const tile = (useOld ? this.tiles.get(K(this.shownVer, tx, ty)) : null) ?? this.tiles.get(K(this.ver, tx, ty));
      if (!tile) { this.drawFallback([tx * tw, ty * tw, (tx + 1) * tw, (ty + 1) * tw], dev); continue; }
      tile.used = this.frameNo;
      ctx.drawImage(tile.c, tile.x0, tile.y0, tile.size + 0.75 / dev, tile.size + 0.75 / dev);
    }
    if (this.tiles.size > MAX_TILES) {
      const old = [...this.tiles.entries()].sort((a, b) => a[1].used - b[1].used).slice(0, this.tiles.size - MAX_TILES);
      for (const [k, v] of old) { this.tiles.delete(k); this.pool.push(v.c); }
    }
    this.mark('mappa');
    // evidenziazioni dal vivo
    if (this.peaceSel) {
      ctx.setLineDash([5 / sc, 4 / sc]);
      ctx.strokeStyle = '#fbbf24'; ctx.lineWidth = 2 / sc;
      for (const id of this.peaceSel.eligible) ctx.stroke(this.provPath.get(id)!);
      ctx.setLineDash([]);
    }
    if (this.hoverProv && this.hoverProv !== this.selProv) { ctx.fillStyle = 'rgba(255,255,255,0.12)'; ctx.fill(this.provPath.get(this.hoverProv)!, 'evenodd'); }
    if (this.selProv && this.provPath.has(this.selProv)) {
      const pth = this.provPath.get(this.selProv)!;
      ctx.strokeStyle = '#fff'; ctx.lineWidth = 2.4 / sc; ctx.stroke(pth);
      ctx.fillStyle = 'rgba(255,255,255,0.12)'; ctx.fill(pth, 'evenodd');
    }
    this.drawPaths(s);
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    this.drawLabels(s);
    this.mark('etichette');
    this.drawUnits(s);
    this.mark('unita');
  }

  private drawFallback(r: number[], dev: number) {
    let best: { c: HTMLCanvasElement; ver: string; used: number; x0: number; y0: number; ls: number; size: number }[] = [];
    for (const tl of this.tiles.values()) {
      if (tl.x0 >= r[2] || tl.y0 >= r[3] || tl.x0 + tl.size <= r[0] || tl.y0 + tl.size <= r[1]) continue;
      best.push(tl);
    }
    // solo la versione mostrata (o la nuova), se ci sono; prima i più grossolani, poi i più dettagliati
    const same = best.filter((t) => t.ver === this.shownVer || t.ver === this.ver);
    if (same.length) best = same;
    best = best.sort((a, b) => a.ls - b.ls);
    for (const tl of best) {
      const ix0 = Math.max(r[0], tl.x0), iy0 = Math.max(r[1], tl.y0), ix1 = Math.min(r[2], tl.x0 + tl.size), iy1 = Math.min(r[3], tl.y0 + tl.size);
      if (ix1 <= ix0 || iy1 <= iy0) continue;
      this.ctx.drawImage(tl.c, (ix0 - tl.x0) * tl.ls, (iy0 - tl.y0) * tl.ls, (ix1 - ix0) * tl.ls, (iy1 - iy0) * tl.ls, ix0, iy0, ix1 - ix0 + 0.75 / dev, iy1 - iy0 + 0.75 / dev);
    }
  }

  private renderTile(s: GameState, L: number, tx: number, ty: number) {
    const ls = 2 ** L, size = TILE / ls, x0 = tx * size, y0 = ty * size;
    const bb = [x0, y0, x0 + size, y0 + size];
    const key = `${this.ver}|${L}:${tx}:${ty}`;
    let c = this.tiles.get(key)?.c ?? this.pool.pop();
    if (!c) { c = document.createElement('canvas'); c.width = c.height = TILE; }
    const g = c.getContext('2d')!;
    g.setTransform(1, 0, 0, 1, 0, 0);
    g.clearRect(0, 0, TILE, TILE);
    g.setTransform(ls, 0, 0, ls, -x0 * ls, -y0 * ls);
    const css = ls / this.dpr; // scala equivalente in pixel CSS
    const lw = (px: number) => px / css;
    const t = this.physicalBlend(css);
    const hit = (b: number[]) => !(b[0] > bb[2] || b[1] > bb[3] || b[2] < bb[0] || b[3] < bb[1]);
    g.fillStyle = '#142233';
    g.fillRect(x0, y0, size, size);
    g.lineJoin = 'round'; g.lineCap = 'round';
    const P = this.phys;
    if (P && t > 0) {
      g.globalAlpha = t;
      g.fillStyle = '#a9d3e4'; g.fillRect(x0, y0, size, size);
      const lod = P.lods[css >= 1.4 ? 1 : 0];
      const chunks = lod.chunks.filter((ch) => ch.x < bb[2] && ch.y < bb[3] && ch.x + ch.w > bb[0] && ch.y + ch.h > bb[1]);
      const band = (ch: Phys['lods'][0]['chunks'][0], v: number) => {
        ch.paths ??= new Map();
        let pth = ch.paths.get(v);
        if (!pth) { pth = new Path2D(); for (const [val, rings] of ch.b) if (val === v) for (const r of rings) ringTo(pth, decode(r, 2), true); ch.paths.set(v, pth); }
        return pth;
      };
      for (const v of [-150, -1000, -3000]) { g.fillStyle = SEA_COL[v]; for (const ch of chunks) if (ch.b.some((x) => x[0] === v)) g.fill(band(ch, v), 'evenodd'); }
      g.fillStyle = biome(g);
      for (const f of P.land) if (hit(f.bb)) g.fill(f.path, 'evenodd');
      g.fillStyle = '#e6d3a0';
      for (const f of P.deserts) if (hit(f.bb)) g.fill(f.path, 'evenodd');
      const off = lw(1.1);
      for (const v of [200, 500, 1000, 1800, 2800, 4000]) {
        const [col, shadow] = LAND_COL[v];
        for (const ch of chunks) {
          if (!ch.b.some((x) => x[0] === v)) continue;
          const pth = band(ch, v);
          g.translate(off, off); g.fillStyle = shadow; g.fill(pth, 'evenodd'); g.translate(-off, -off);
          g.fillStyle = col; g.fill(pth, 'evenodd');
        }
      }
      g.fillStyle = '#f4f6f8';
      for (const f of P.glaciers) if (hit(f.bb)) g.fill(f.path, 'evenodd');
      g.fillStyle = '#86bcd8'; g.strokeStyle = 'rgba(60,110,150,0.55)'; g.lineWidth = lw(0.7);
      for (const f of P.lakes) if (hit(f.bb)) { g.fill(f.path, 'evenodd'); g.stroke(f.path); }
      g.strokeStyle = '#5b98c7';
      for (const f of P.rivers) {
        const r = f.r ?? 9;
        if (!hit(f.bb) || (r > 4 && css < 1.8) || (r > 6 && css < 3.5)) continue;
        g.lineWidth = lw((r <= 4 ? 1.9 : r <= 6 ? 1.3 : 0.9) * Math.min(1.8, Math.max(1, css / 3)));
        g.stroke(f.path);
      }
      if (css > 2.6) {
        for (const [px, py, e] of P.peaks) {
          if (px < bb[0] - 10 || px > bb[2] + 10 || py < bb[1] - 10 || py > bb[3] + 10) continue;
          if (e < 2200 && css < 4.5) continue;
          const sz = lw(5 + Math.min(6, (e - 1500) / 600));
          g.beginPath(); g.moveTo(px - sz, py + sz * 0.6); g.lineTo(px, py - sz); g.lineTo(px + sz, py + sz * 0.6); g.closePath();
          g.fillStyle = '#8a6f58'; g.fill();
          g.beginPath(); g.moveTo(px - sz * 0.35, py - sz * 0.3); g.lineTo(px, py - sz); g.lineTo(px + sz * 0.35, py - sz * 0.3); g.closePath();
          g.fillStyle = '#f5f3ef'; g.fill();
        }
      }
      g.globalAlpha = 1;
    }
    if (P && t < 1) {
      g.globalAlpha = 1 - t;
      g.fillStyle = '#3b4250';
      for (const f of P.land) if (hit(f.bb)) g.fill(f.path, 'evenodd');
      g.globalAlpha = 1;
    }
    // aree politiche
    const fillA = 0.88 - 0.68 * t;
    g.globalAlpha = fillA;
    MAP.provinces.forEach((p, i) => {
      if (!hit(p.bbox) && p.bbox[2] - p.bbox[0] < W / 2) return;
      g.fillStyle = this.style(g, this.fillKeys[i] ?? '#555', this.dpr / ls);
      g.fill(this.provPath.get(p.id)!, 'evenodd');
    });
    g.globalAlpha = 1;
    // confini
    const own = this.fillKeys.length ? MAP.provinces.map((p) => s.province[p.id].owner) : [];
    const inner = new Path2D(), nat = new Path2D(), free = new Path2D(), coast = new Path2D();
    for (let i = 0; i < ARCS.length; i++) {
      if (!hit(this.arcBB[i])) continue;
      const [a, b] = MAP.arcPairs[i];
      const pth = this.arcPath[i];
      if (b < 0) coast.addPath(pth);
      else if (this.mode === 'neutro') continue;
      else if (own[a] !== own[b]) nat.addPath(pth);
      else if (s.nazioni[own[a]]?.libera) free.addPath(pth);
      else inner.addPath(pth);
    }
    g.strokeStyle = t > 0.5 ? 'rgba(50,35,25,0.38)' : 'rgba(8,12,20,0.35)';
    g.lineWidth = lw(0.8);
    g.stroke(inner);
    if (css > 1.4) { g.globalAlpha = Math.min(1, (css - 1.4) / 1.5) * 0.6; g.stroke(free); g.globalAlpha = 1; }
    g.strokeStyle = t > 0.5 ? 'rgba(70,20,25,0.8)' : 'rgba(6,8,14,0.9)';
    g.lineWidth = lw(Math.max(1.3, 2.1 * Math.min(1.5, Math.sqrt(css))));
    g.stroke(nat);
    g.strokeStyle = t > 0.5 ? 'rgba(30,60,90,0.7)' : 'rgba(150,180,210,0.35)';
    g.lineWidth = lw(0.9);
    g.stroke(coast);
    this.tileLabels(g, s, bb, x0, y0, ls, css, t);
    this.tiles.set(key, { c, ver: this.ver, used: this.frameNo, x0, y0, ls, size });
  }

  private drawPaths(s: GameState) {
    const ctx = this.ctx, sc = this.cam.scale;
    for (const a of s.armate) {
      if (!a.path.length) continue;
      if (a.owner !== s.giocatore && a.id !== this.selArmy) continue;
      this.animated = true;
      const [x0, y0] = this.armyPos(a);
      ctx.beginPath(); ctx.moveTo(x0, y0);
      for (const n of a.path) { const [x, y] = nodePos(n); ctx.lineTo(x, y); }
      ctx.setLineDash([6 / sc, 5 / sc]);
      ctx.lineDashOffset = -this.time * 12 / sc;
      ctx.strokeStyle = a.id === this.selArmy ? 'rgba(255,255,255,0.95)' : 'rgba(255,255,255,0.55)';
      ctx.lineWidth = (a.id === this.selArmy ? 2.4 : 1.6) / sc;
      ctx.stroke();
      ctx.setLineDash([]);
      const [ex, ey] = nodePos(a.path[a.path.length - 1]);
      ctx.beginPath(); ctx.arc(ex, ey, 4 / sc, 0, Math.PI * 2); ctx.fillStyle = '#fff'; ctx.fill();
    }
  }
  armyPos(a: Army): [number, number] {
    const [x0, y0] = nodePos(a.loc);
    if (!a.path.length || a.edgeDays <= 0) return [x0, y0];
    const [x1, y1] = nodePos(a.path[0]);
    if (Math.abs(x1 - x0) > W / 2) return [x0, y0];
    const f = Math.min(1, (a.progress + (a.battaglia ? 0 : this.frac)) / a.edgeDays);
    return [x0 + (x1 - x0) * f, y0 + (y1 - y0) * f];
  }

  // etichette disegnate dentro i tasselli: il testo si rasterizza una volta sola, non a ogni fotogramma
  private tileLabels(g: CanvasRenderingContext2D, s: GameState, bb: number[], x0: number, y0: number, ls: number, css: number, t: number) {
    const dpr = this.dpr;
    const near = (X: number, Y: number, hw: number, hh: number) => X + hw > bb[0] && X - hw < bb[2] && Y + hh > bb[1] && Y - hh < bb[3];
    const at = (X: number, Y: number, ang = 0) => {
      const c = Math.cos(ang) * dpr, si = Math.sin(ang) * dpr;
      g.setTransform(c, si, -si, c, (X - x0) * ls, (Y - y0) * ls);
    };
    g.textAlign = 'center'; g.textBaseline = 'middle';
    if (this.mode === 'neutro') return;
    // rilievi
    if (t > 0.05) {
      g.fillStyle = `rgba(80,55,35,${0.6 * t})`;
      for (const [nome, lon, lat, k] of PHYS_LABELS) {
        const X = lonX(lon), Y = latY(lat), fs = Math.round(12 + 6 * k);
        if (!near(X, Y, (nome.length * fs * 0.8) / css, fs / css)) continue;
        at(X, Y);
        g.font = `italic 600 ${fs}px Inter, system-ui, sans-serif`;
        spaced(g, nome.toUpperCase(), 0, 0, 3);
      }
    }
    // nazioni
    const nA = Math.max(0, 1 - Math.max(0, css - 1.0) / 0.9);
    if (nA > 0.02) {
      for (const l of this.nationLabels) {
        // come i segnalini delle truppe: da lontano i nomi si rimpiccioliscono
        const size = Math.min(30, l.size * css) * Math.max(0.55, Math.min(1, 0.55 + ((css - 0.15) / 0.85) * 0.45));
        if (size < 8) continue;
        const hw = (l.nome.length * size * 0.8) / css;
        if (!near(l.x, l.y, hw, hw)) continue;
        at(l.x, l.y, l.ang);
        g.font = `700 ${Math.round(size)}px Sora, Inter, system-ui, sans-serif`;
        g.lineWidth = Math.max(2, size / 6);
        g.strokeStyle = `rgba(10,14,22,${0.55 * nA})`;
        g.fillStyle = `rgba(255,255,255,${0.92 * nA})`;
        spaced(g, l.nome.toUpperCase(), 0, 0, size * 0.1, true);
      }
    }
    // province e città
    const pA = Math.min(1, Math.max(0, (css - 1.5) / 0.6));
    if (pA > 0) {
      const cityA = Math.min(1, Math.max(0, (css - 2.8) / 0.8));
      const m = 90 / css;
      for (const p of MAP.provinces) {
        const pr = s.province[p.id];
        if (!near(p.label[0], p.label[1], m, m) && !near(p.city[0], p.city[1], m, m)) continue;
        const sizePx = Math.sqrt(p.area) * 0.05 * css / 4;
        if (sizePx <= 1.2 && css < 3) continue;
        const fs = Math.round(11 + Math.min(3, css / 3));
        g.font = `600 ${fs}px Inter, system-ui, sans-serif`;
        g.lineWidth = 3;
        g.strokeStyle = t > 0.5 ? `rgba(255,250,240,${0.85 * pA})` : `rgba(10,14,22,${0.7 * pA})`;
        g.fillStyle = t > 0.5 ? `rgba(40,30,25,${0.9 * pA})` : `rgba(240,244,250,${0.9 * pA})`;
        const dist = Math.hypot(p.label[0] - p.city[0], p.label[1] - p.city[1]) * css;
        if (dist > 26 || cityA < 0.5 || !pr.citta) { at(p.label[0], p.label[1]); spaced(g, pr.nome, 0, 0, 0.4, true); }
        if (cityA > 0 && pr.citta && !s.nazioni[pr.owner]?.libera) {
          at(p.city[0], p.city[1]);
          const fort = fortLevel(s, pr);
          g.globalAlpha = cityA;
          g.fillStyle = s.nazioni[pr.owner]?.colore ?? '#fff';
          g.strokeStyle = t > 0.5 ? '#2a1f18' : '#0b0f17';
          g.lineWidth = 1.5;
          g.beginPath();
          if (pr.capitale) star(g, 0, 0, 6.5); else if (fort > 0) g.rect(-4, -4, 8, 8); else g.arc(0, 0, 3.6, 0, Math.PI * 2);
          g.fill(); g.stroke();
          g.font = `${pr.capitale ? 700 : 500} ${Math.round(10.5 + Math.min(3, css / 4))}px Inter, system-ui, sans-serif`;
          g.lineWidth = 3;
          g.strokeStyle = t > 0.5 ? 'rgba(255,250,240,0.85)' : 'rgba(10,14,22,0.8)';
          g.fillStyle = t > 0.5 ? '#2a1f18' : '#f1f5f9';
          spaced(g, pr.citta, 0, 13, 0, true);
          g.globalAlpha = 1;
        }
      }
    }
  }
  private drawLabels(s: GameState) {
    const ctx = this.ctx;
    const onScreen = (x: number, y: number, m = 100) => x > -m && y > -m && x < this.w + m && y < this.h + m;
    // assedi
    for (const pr of Object.values(s.province)) {
      if (!pr.assedio) continue;
      const [cx, cy] = this.toScreen(MP[pr.id].city[0], MP[pr.id].city[1]);
      if (!onScreen(cx, cy, 20)) continue;
      ctx.beginPath(); ctx.arc(cx, cy, 9, -Math.PI / 2, -Math.PI / 2 + (Math.PI * 2 * pr.assedio.progresso) / 100);
      ctx.strokeStyle = '#f59e0b'; ctx.lineWidth = 2.5; ctx.stroke();
    }
  }

  private drawUnits(s: GameState) {
    const ctx = this.ctx, sc = this.cam.scale;
    this.badges = []; this.battleSpots = [];
    if (this.mode === 'neutro') return;
    const stack = new Map<string, number>();
    // allontanandosi i segnalini si rimpiccioliscono (fino a poco più di metà)
    const K = Math.max(0.55, Math.min(1, 0.55 + ((sc - 0.15) / 0.85) * 0.45));
    const vis = this.fog && this.started ? visibleNodes(s) : null;
    const me = s.nazioni[s.giocatore];
    const friends = new Set([s.giocatore, ...(me?.alleati ?? []), ...(me?.signore ? [me.signore] : [])]);
    const seen = (a: Army) => !vis || friends.has(a.owner) || s.nazioni[a.owner]?.signore === s.giocatore || vis.has(a.loc) || (!!a.path[0] && a.progress > 0 && vis.has(a.path[0]));
    const sorted = s.armate.filter(seen).sort((a, b) => (a.owner === s.giocatore ? 1 : 0) - (b.owner === s.giocatore ? 1 : 0) || (a.id === this.selArmy ? 1 : 0) - (b.id === this.selArmy ? 1 : 0));
    for (const a of sorted) {
      const mine = a.owner === s.giocatore;
      const men = a.kind === 'mare' ? totalShips(a) : totalMen(a.units);
      if (!mine && a.id !== this.selArmy && ((sc < 0.35 && men < 40000) || (sc < 0.7 && men < 12000))) continue;
      const [wx, wy] = this.armyPos(a);
      let [x, y] = this.toScreen(wx, wy);
      if (x < -60 || y < -40 || x > this.w + 60 || y > this.h + 40) continue;
      const key = Math.round(wx) + ':' + Math.round(wy);
      const k = stack.get(key) ?? 0;
      stack.set(key, k + 1);
      y -= (16 + k * 22) * K;
      const n = s.nazioni[a.owner];
      const txt = a.kind === 'mare' ? `${Math.round(men)}` : fmtMen(men);
      ctx.font = '700 11.5px Inter, system-ui, sans-serif';
      const w = ctx.measureText(txt).width + 28, h = 19;
      const bx = x - w / 2, by = y - h / 2;
      ctx.save();
      if (K < 1) { ctx.translate(x, y); ctx.scale(K, K); ctx.translate(-x, -y); }
      const sel = a.id === this.selArmy;
      // ombra semplice (le ombre sfocate del canvas costano molto sui telefoni)
      roundRect(ctx, bx, by + 2, w, h, 5); ctx.fillStyle = 'rgba(0,0,0,0.35)'; ctx.fill();
      roundRect(ctx, bx, by, w, h, 5); ctx.fillStyle = n?.ribelle ? '#1f1f22' : '#0f172a'; ctx.fill();
      roundRect(ctx, bx, by, 18, h, 5, true); ctx.fillStyle = n?.colore ?? '#888'; ctx.fill();
      ctx.strokeStyle = '#fff'; ctx.lineWidth = 1.6; ctx.lineCap = 'round';
      ctx.beginPath();
      if (a.kind === 'mare') { ctx.moveTo(bx + 4, by + 12); ctx.lineTo(bx + 14, by + 12); ctx.lineTo(bx + 12, by + 15); ctx.lineTo(bx + 6, by + 15); ctx.closePath(); ctx.moveTo(bx + 9, by + 4); ctx.lineTo(bx + 9, by + 12); ctx.moveTo(bx + 9, by + 5); ctx.lineTo(bx + 13, by + 10); ctx.lineTo(bx + 9, by + 10); }
      else { ctx.moveTo(bx + 5, by + 14); ctx.lineTo(bx + 13, by + 5); ctx.moveTo(bx + 13, by + 14); ctx.lineTo(bx + 5, by + 5); ctx.moveTo(bx + 4, by + 11); ctx.lineTo(bx + 7, by + 14); ctx.moveTo(bx + 14, by + 11); ctx.lineTo(bx + 11, by + 14); }
      ctx.stroke();
      if (a.generale?.sovrano) { ctx.fillStyle = '#fbbf24'; ctx.beginPath(); star(ctx, bx + w - 4, by + 1, 4); ctx.fill(); }
      ctx.fillStyle = '#f8fafc'; ctx.textAlign = 'left'; ctx.textBaseline = 'middle';
      ctx.fillText(txt, bx + 23, by + h / 2 + 0.5);
      ctx.fillStyle = 'rgba(255,255,255,0.15)'; ctx.fillRect(bx + 20, by + h - 3, w - 23, 2);
      ctx.fillStyle = a.morale > 0.6 ? '#4ade80' : a.morale > 0.3 ? '#facc15' : '#f87171';
      ctx.fillRect(bx + 20, by + h - 3, (w - 23) * a.morale, 2);
      if (sel || mine) {
        roundRect(ctx, bx - (sel ? 1.5 : 0.5), by - (sel ? 1.5 : 0.5), w + (sel ? 3 : 1), h + (sel ? 3 : 1), 6);
        ctx.strokeStyle = sel ? '#ffffff' : 'rgba(255,255,255,0.55)'; ctx.lineWidth = sel ? 2 : 1; ctx.stroke();
      }
      if (a.ritirata > 0) { ctx.fillStyle = 'rgba(248,113,113,0.9)'; ctx.font = '700 9px Inter'; ctx.fillText('in rotta', bx + w + 3, by + h / 2); }
      ctx.restore();
      this.badges.push({ id: a.id, x: x + (bx - x) * K, y: y + (by - y) * K, w: w * K, h: h * K });
    }
    for (const b of s.battaglie) {
      if (vis && !vis.has(b.loc)) continue;
      const [x, y] = this.toScreen(...nodePos(b.loc));
      const pulse = 1 + 0.15 * Math.sin(this.time * 6);
      ctx.save();
      if (K < 1) { ctx.translate(x, y + 6); ctx.scale(K, K); ctx.translate(-x, -y - 6); }
      ctx.beginPath(); ctx.arc(x, y + 6, 15 * pulse, 0, Math.PI * 2);
      ctx.fillStyle = 'rgba(220,38,38,0.85)'; ctx.fill();
      ctx.strokeStyle = '#fff'; ctx.lineWidth = 2; ctx.stroke();
      ctx.beginPath(); ctx.moveTo(x - 6, y); ctx.lineTo(x + 6, y + 12); ctx.moveTo(x + 6, y); ctx.lineTo(x - 6, y + 12);
      ctx.lineWidth = 2.4; ctx.stroke();
      ctx.restore();
      this.battleSpots.push({ id: b.id, x, y: y + 6 });
    }
  }

  scaleKm() { return kmPerUnit(this.cam.y + this.h / 2 / this.cam.scale) / this.cam.scale; }
}

export function nodePos(id: string): [number, number] {
  if (isSea(id)) return MS[id].label;
  return MP[id]?.city ?? [0, 0];
}
function areaU(id: string) { const b = MP[id].bbox; return Math.min(MP[id].area, (b[2] - b[0]) * (b[3] - b[1]) * 16); }
function inView(b: number[], v: number[]) { return b[2] - b[0] > W / 2 || !(b[0] > v[2] || b[1] > v[3] || b[2] < v[0] || b[3] < v[1]); }
function ringTo(p: Path2D, a: Float32Array, close: boolean) {
  for (let i = 0; i < a.length; i += 2) i ? p.lineTo(a[i], a[i + 1]) : p.moveTo(a[i], a[i + 1]);
  if (close) p.closePath();
}
function lineTo(p: Path2D, a: Float32Array) { ringTo(p, a, false); }
function arcPath(rings: number[][]) {
  const p = new Path2D();
  for (const ring of rings) {
    let first = true;
    for (const ai of ring) {
      const arc = ARCS[ai < 0 ? ~ai : ai];
      const n = arc.length / 2;
      for (let k = 0; k < n; k++) {
        const j = ai < 0 ? n - 1 - k : k;
        if (first) { p.moveTo(arc[j * 2], arc[j * 2 + 1]); first = false; }
        else if (k > 0) p.lineTo(arc[j * 2], arc[j * 2 + 1]);
      }
    }
    p.closePath();
  }
  return p;
}
function roundRect(ctx: CanvasRenderingContext2D, x: number, y: number, w: number, h: number, r: number, leftOnly = false) {
  ctx.beginPath(); ctx.moveTo(x + r, y);
  if (leftOnly) { ctx.lineTo(x + w, y); ctx.lineTo(x + w, y + h); }
  else { ctx.lineTo(x + w - r, y); ctx.quadraticCurveTo(x + w, y, x + w, y + r); ctx.lineTo(x + w, y + h - r); ctx.quadraticCurveTo(x + w, y + h, x + w - r, y + h); }
  ctx.lineTo(x + r, y + h); ctx.quadraticCurveTo(x, y + h, x, y + h - r); ctx.lineTo(x, y + r); ctx.quadraticCurveTo(x, y, x + r, y);
  ctx.closePath();
}
function star(ctx: CanvasRenderingContext2D, x: number, y: number, r: number) {
  for (let i = 0; i < 10; i++) {
    const a = -Math.PI / 2 + (i * Math.PI) / 5, rr = i % 2 ? r * 0.45 : r;
    i ? ctx.lineTo(x + Math.cos(a) * rr, y + Math.sin(a) * rr) : ctx.moveTo(x + Math.cos(a) * rr, y + Math.sin(a) * rr);
  }
  ctx.closePath();
}
function spaced(ctx: CanvasRenderingContext2D, text: string, x: number, y: number, spacing: number, stroke = false) {
  const c = ctx as CanvasRenderingContext2D & { letterSpacing?: string };
  const has = typeof c.letterSpacing === 'string';
  if (has) c.letterSpacing = `${spacing}px`;
  if (stroke) ctx.strokeText(text, x, y);
  ctx.fillText(text, x, y);
  if (has) c.letterSpacing = '0px';
}
export { PROV_INDEX };
