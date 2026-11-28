// Rendering della mappa del mondo su Canvas 2D.
// Lontano: mappa politica. Vicino: mappa fisica stilizzata e vettoriale (nitida a ogni zoom).
import { ARCS, MAP, MP, MS, PROV_INDEX, SEA_NAME, SEA_RINGS, decode, isSea, kmPerUnit, latY, lonX } from '../core/map';
import { sameSide } from '../core/military';
import { atWar, fortLevel } from '../core/state';
import type { Army, GameState } from '../core/types';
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

export type MapMode = 'politico' | 'diplomatico' | 'malcontento' | 'beni';
interface Badge { id: number; x: number; y: number; w: number; h: number }
interface Phys {
  land: Path2D; lakes: Path2D; glaciers: Path2D; deserts: Path2D;
  rivers: { r: number; path: Path2D }[];
  lods: { f: number; chunks: { x: number; y: number; w: number; h: number; b: [number, number[][]][]; paths?: Map<number, Path2D> }[] }[];
  peaks: number[][];
}

const W = MAP.width, H = MAP.height;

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
  private innerBorders = new Path2D();
  private freeBorders = new Path2D();
  private nationBorders = new Path2D();
  private coast = new Path2D();
  private sig = '';
  private nationLabels: { nome: string; x: number; y: number; size: number; ang: number }[] = [];
  private patterns = new Map<string, CanvasPattern>();
  private fillCanvas = document.createElement('canvas');
  private fillSig = '';
  private fillCheck = 0;
  private fillKeys: string[] = [];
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
    for (let i = 0; i < ARCS.length; i++) if (MAP.arcPairs[i][1] < 0) lineTo(this.coast, ARCS[i]);
    this.fillCanvas.width = W / 2; this.fillCanvas.height = Math.ceil(H / 2);
    this.resize();
    this.fit();
  }

  private async loadPhys() {
    if (this.phys || this.physLoading) return;
    this.physLoading = true;
    try {
      const r = await fetch(import.meta.env.BASE_URL + 'map/physical.json');
      const j = await r.json();
      const layer = (rings: number[][]) => { const p = new Path2D(); for (const ring of rings) ringTo(p, decode(ring, j.enc.layers), true); return p; };
      const rivers = new Map<number, Path2D>();
      for (const rv of j.rivers) {
        const k = rv.r <= 4 ? 4 : rv.r <= 6 ? 6 : 8;
        lineTo(rivers.get(k) ?? rivers.set(k, new Path2D()).get(k)!, decode(rv.p, j.enc.layers));
      }
      this.phys = {
        land: layer(j.land), lakes: layer(j.lakes), glaciers: layer(j.glaciers), deserts: layer(j.deserts),
        rivers: [...rivers].map(([r, path]) => ({ r, path })), lods: j.lods, peaks: j.peaks,
      };
    } catch (e) { console.warn('Mappa fisica non disponibile', e); }
    this.physLoading = false;
  }

  resize() {
    this.dpr = Math.min(2, window.devicePixelRatio || 1);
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
  physicalBlend() {
    const t = Math.min(1, Math.max(0, (this.cam.scale - 1.5) / (3.2 - 1.5)));
    return t * t * (3 - 2 * t);
  }

  // ——— confini ed etichette delle nazioni ———
  private refreshPolitics(s: GameState) {
    let sig = '';
    for (const p of MAP.provinces) sig += s.province[p.id].owner + ',';
    sig += Object.values(s.nazioni).map((n) => n.nome).join(',');
    if (sig === this.sig) return;
    this.sig = sig;
    this.innerBorders = new Path2D();
    this.nationBorders = new Path2D();
    this.freeBorders = new Path2D();
    const own = MAP.provinces.map((p) => s.province[p.id].owner);
    for (let i = 0; i < ARCS.length; i++) {
      const [a, b] = MAP.arcPairs[i];
      if (b < 0) continue;
      const free = s.nazioni[own[a]]?.libera;
      lineTo(own[a] !== own[b] ? this.nationBorders : free ? this.freeBorders : this.innerBorders, ARCS[i]);
    }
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
  private refreshFills(s: GameState) {
    const keys = MAP.provinces.map((p) => this.fillFor(s, p.id));
    const sig = this.mode + '|' + keys.join(',');
    this.fillKeys = keys;
    if (sig === this.fillSig) return;
    this.fillSig = sig;
    const g = this.fillCanvas.getContext('2d')!;
    g.setTransform(1, 0, 0, 1, 0, 0);
    g.clearRect(0, 0, this.fillCanvas.width, this.fillCanvas.height);
    g.setTransform(0.5, 0, 0, 0.5, 0, 0);
    MAP.provinces.forEach((p, i) => { g.fillStyle = this.style(g, keys[i], 2); g.fill(this.provPath.get(p.id)!, 'evenodd'); });
  }

  // ——— disegno ———
  draw(dt: number) {
    const s = this.getState();
    this.time += dt;
    const { ctx, dpr } = this;
    const sc = this.cam.scale;
    this.refreshPolitics(s);
    const t = this.physicalBlend();
    if (t > 0 || sc > 1.2) this.loadPhys();
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    ctx.fillStyle = '#142233';
    ctx.fillRect(0, 0, this.w, this.h);
    ctx.setTransform(dpr * sc, 0, 0, dpr * sc, -this.cam.x * sc * dpr, -this.cam.y * sc * dpr);
    const view = [this.cam.x, this.cam.y, this.cam.x + this.w / sc, this.cam.y + this.h / sc];

    // mappa fisica stilizzata
    if (t > 0 && this.phys) {
      ctx.globalAlpha = t;
      this.drawPhysical(view, sc);
      ctx.globalAlpha = 1;
    }
    if (t < 1) {
      // base politica: terre emerse neutre
      ctx.globalAlpha = 1 - t;
      if (this.phys) { ctx.fillStyle = '#3b4250'; ctx.fill(this.phys.land, 'evenodd'); }
      ctx.globalAlpha = 1;
    }
    // aree politiche
    if (this.fillCheck-- <= 0) { this.fillCheck = 8; this.refreshFills(s); }
    const fillA = 0.88 - 0.68 * t;
    if (fillA > 0.01) {
      ctx.globalAlpha = fillA;
      if (sc < 1.1) ctx.drawImage(this.fillCanvas, 0, 0, W, H);
      else {
        MAP.provinces.forEach((p, i) => {
          if (!inView(p.bbox, view)) return;
          ctx.fillStyle = this.style(ctx, this.fillKeys[i] ?? '#555', 1 / sc);
          ctx.fill(this.provPath.get(p.id)!, 'evenodd');
        });
      }
      ctx.globalAlpha = 1;
    }
    // confini
    ctx.lineJoin = 'round'; ctx.lineCap = 'round';
    ctx.strokeStyle = t > 0.5 ? 'rgba(50,35,25,0.38)' : 'rgba(8,12,20,0.35)';
    ctx.lineWidth = 0.8 / sc;
    ctx.stroke(this.innerBorders);
    if (sc > 1.4) { ctx.globalAlpha = Math.min(1, (sc - 1.4) / 1.5) * 0.6; ctx.stroke(this.freeBorders); ctx.globalAlpha = 1; }
    ctx.strokeStyle = t > 0.5 ? 'rgba(70,20,25,0.8)' : 'rgba(6,8,14,0.9)';
    ctx.lineWidth = Math.max(1.3, 2.1 * Math.min(1.5, Math.sqrt(sc))) / sc;
    ctx.stroke(this.nationBorders);
    ctx.strokeStyle = t > 0.5 ? 'rgba(30,60,90,0.7)' : 'rgba(150,180,210,0.35)';
    ctx.lineWidth = 0.9 / sc;
    ctx.stroke(this.coast);

    // pace: province selezionabili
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
    this.drawLabels(s, t);
    this.drawUnits(s);
  }

  private drawPhysical(view: number[], sc: number) {
    const ctx = this.ctx, P = this.phys!;
    // oceano a fasce di profondità
    ctx.fillStyle = '#a9d3e4';
    ctx.fillRect(view[0], view[1], view[2] - view[0], view[3] - view[1]);
    const lod = P.lods[sc >= 1.4 ? 1 : 0];
    const SEA: Record<number, string> = { [-150]: '#86bcd8', [-1000]: '#649fc8', [-3000]: '#4c86b5' };
    const LAND: Record<number, [string, string]> = {
      200: ['#cdd5a0', '#a9b483'], 500: ['#d8cf9c', '#b3a77a'], 1000: ['#ceb48a', '#a68d68'],
      1800: ['#b9987a', '#8f735b'], 2800: ['#a9917f', '#7f6b5d'], 4000: ['#ece9e4', '#b8b2ab'],
    };
    const visible = lod.chunks.filter((c) => c.x < view[2] && c.y < view[3] && c.x + c.w > view[0] && c.y + c.h > view[1]);
    const bandPath = (c: Phys['lods'][0]['chunks'][0], v: number) => {
      c.paths ??= new Map();
      let p = c.paths.get(v);
      if (!p) { p = new Path2D(); for (const [val, rings] of c.b) if (val === v) for (const r of rings) ringTo(p, decode(r, 2), true); c.paths.set(v, p); }
      return p;
    };
    for (const v of [-150, -1000, -3000]) { ctx.fillStyle = SEA[v]; for (const c of visible) if (c.b.some((b) => b[0] === v)) ctx.fill(bandPath(c, v), 'evenodd'); }
    // terra: biomi per latitudine
    const grad = ctx.createLinearGradient(0, latY(72), 0, latY(-50));
    const stops: [number, string][] = [[72, '#d9ddd6'], [64, '#a7b79a'], [56, '#8fae7b'], [46, '#a3bf7f'], [36, '#c3c88f'], [26, '#d4cf98'], [14, '#a9c07c'], [4, '#6fa266'], [-8, '#78a86a'], [-22, '#b9c084'], [-34, '#a7bd84'], [-50, '#97ad8a']];
    for (const [lat, col] of stops) grad.addColorStop(Math.min(1, Math.max(0, (latY(lat) - latY(72)) / (latY(-50) - latY(72)))), col);
    ctx.fillStyle = grad;
    ctx.fill(P.land, 'evenodd');
    ctx.save();
    ctx.clip(P.land, 'evenodd');
    ctx.fillStyle = '#e6d3a0'; ctx.fill(P.deserts, 'evenodd');
    // rilievo a gradoni con ombra
    const off = 1.1 / sc;
    for (const v of [200, 500, 1000, 1800, 2800, 4000]) {
      const [col, shadow] = LAND[v];
      for (const c of visible) {
        if (!c.b.some((b) => b[0] === v)) continue;
        const pth = bandPath(c, v);
        ctx.translate(off, off); ctx.fillStyle = shadow; ctx.fill(pth, 'evenodd'); ctx.translate(-off, -off);
        ctx.fillStyle = col; ctx.fill(pth, 'evenodd');
      }
    }
    ctx.fillStyle = '#f4f6f8'; ctx.fill(P.glaciers, 'evenodd');
    ctx.restore();
    ctx.fillStyle = '#86bcd8'; ctx.fill(P.lakes, 'evenodd');
    ctx.strokeStyle = 'rgba(60,110,150,0.55)'; ctx.lineWidth = 0.7 / sc; ctx.stroke(P.lakes);
    // fiumi
    ctx.lineCap = 'round'; ctx.lineJoin = 'round';
    for (const { r, path } of P.rivers) {
      if ((r === 6 && sc < 1.8) || (r === 8 && sc < 3.5)) continue;
      ctx.strokeStyle = '#5b98c7';
      ctx.lineWidth = (r === 4 ? 1.9 : r === 6 ? 1.3 : 0.9) / sc * Math.min(1.8, Math.max(1, sc / 3));
      ctx.stroke(path);
    }
    // cime
    if (sc > 2.6) {
      const k = Math.min(1, (sc - 2.6) / 1.2);
      ctx.globalAlpha *= k;
      for (const [x, y, e] of P.peaks) {
        if (x < view[0] || x > view[2] || y < view[1] || y > view[3]) continue;
        if (e < 2200 && sc < 4.5) continue;
        const sz = (5 + Math.min(6, (e - 1500) / 600)) / sc;
        ctx.beginPath(); ctx.moveTo(x - sz, y + sz * 0.6); ctx.lineTo(x, y - sz); ctx.lineTo(x + sz, y + sz * 0.6); ctx.closePath();
        ctx.fillStyle = '#8a6f58'; ctx.fill();
        ctx.beginPath(); ctx.moveTo(x - sz * 0.35, y - sz * 0.3); ctx.lineTo(x, y - sz); ctx.lineTo(x + sz * 0.35, y - sz * 0.3); ctx.closePath();
        ctx.fillStyle = '#f5f3ef'; ctx.fill();
      }
      ctx.globalAlpha /= k;
    }
  }

  private drawPaths(s: GameState) {
    const ctx = this.ctx, sc = this.cam.scale;
    for (const a of s.armate) {
      if (!a.path.length) continue;
      if (a.owner !== s.giocatore && a.id !== this.selArmy) continue;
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
    const f = Math.min(1, (a.progress + this.frac) / a.edgeDays);
    return [x0 + (x1 - x0) * f, y0 + (y1 - y0) * f];
  }

  private drawLabels(s: GameState, t: number) {
    const ctx = this.ctx, sc = this.cam.scale;
    ctx.textAlign = 'center'; ctx.textBaseline = 'middle';
    const onScreen = (x: number, y: number, m = 100) => x > -m && y > -m && x < this.w + m && y < this.h + m;
    // mari
    const seaA = Math.min(1, Math.max(0, (sc - 0.25) / 0.3)) * (sc > 6 ? Math.max(0, 1 - (sc - 6) / 2) : 1);
    if (seaA > 0) {
      ctx.font = `italic 500 ${Math.round(11 + Math.min(3, sc))}px Inter, system-ui, sans-serif`;
      ctx.fillStyle = t > 0.5 ? `rgba(30,70,110,${0.75 * seaA})` : `rgba(140,180,215,${0.6 * seaA})`;
      for (const se of MAP.seas) {
        const big = se.bbox[2] - se.bbox[0] > 300;
        if (!big && sc < 0.6) continue;
        const [x, y] = this.toScreen(se.label[0], se.label[1]);
        if (!onScreen(x, y)) continue;
        spaced(ctx, SEA_NAME[se.id].toUpperCase(), x, y, 1.5);
      }
    }
    // rilievi
    if (t > 0.05) {
      ctx.fillStyle = `rgba(80,55,35,${0.6 * t})`;
      for (const [nome, lon, lat, k] of PHYS_LABELS) {
        const [x, y] = this.toScreen(lonX(lon), latY(lat));
        if (!onScreen(x, y, 200)) continue;
        ctx.font = `italic 600 ${Math.round(12 + 6 * k)}px Inter, system-ui, sans-serif`;
        spaced(ctx, nome.toUpperCase(), x, y, 3);
      }
    }
    // nazioni
    const nA = Math.max(0, 1 - Math.max(0, sc - 1.0) / 0.9);
    if (nA > 0.02) {
      for (const l of this.nationLabels) {
        const [x, y] = this.toScreen(l.x, l.y);
        const size = Math.min(30, l.size * sc);
        if (size < 8 || !onScreen(x, y, 300)) continue;
        ctx.save();
        ctx.translate(x, y); ctx.rotate(l.ang);
        ctx.font = `700 ${Math.round(size)}px Sora, Inter, system-ui, sans-serif`;
        ctx.lineWidth = Math.max(2, size / 6);
        ctx.strokeStyle = `rgba(10,14,22,${0.55 * nA})`;
        ctx.fillStyle = `rgba(255,255,255,${0.92 * nA})`;
        spaced(ctx, l.nome.toUpperCase(), 0, 0, size * 0.1, true);
        ctx.restore();
      }
    }
    // province e città
    const pA = Math.min(1, Math.max(0, (sc - 1.5) / 0.6));
    if (pA > 0) {
      for (const p of MAP.provinces) {
        const pr = s.province[p.id];
        const [lx, ly] = this.toScreen(p.label[0], p.label[1]);
        if (!onScreen(lx, ly, 80)) continue;
        const sizePx = Math.sqrt(p.area) * 0.05 * sc / 4;
        const big = sizePx > 1.2;
        if (!big && sc < 3) continue;
        const [cx, cy] = this.toScreen(p.city[0], p.city[1]);
        const cityA = Math.min(1, Math.max(0, (sc - 2.8) / 0.8));
        ctx.font = `600 ${Math.round(11 + Math.min(3, sc / 3))}px Inter, system-ui, sans-serif`;
        ctx.lineWidth = 3;
        ctx.strokeStyle = t > 0.5 ? `rgba(255,250,240,${0.85 * pA})` : `rgba(10,14,22,${0.7 * pA})`;
        ctx.fillStyle = t > 0.5 ? `rgba(40,30,25,${0.9 * pA})` : `rgba(240,244,250,${0.9 * pA})`;
        if (Math.hypot(lx - cx, ly - cy) > 26 || cityA < 0.5 || !pr.citta) spaced(ctx, pr.nome, lx, ly, 0.4, true);
        if (cityA > 0 && pr.citta && !s.nazioni[pr.owner]?.libera) {
          const fort = fortLevel(s, pr);
          ctx.globalAlpha = cityA;
          ctx.fillStyle = s.nazioni[pr.owner]?.colore ?? '#fff';
          ctx.strokeStyle = t > 0.5 ? '#2a1f18' : '#0b0f17';
          ctx.lineWidth = 1.5;
          ctx.beginPath();
          if (pr.capitale) star(ctx, cx, cy, 6.5); else if (fort > 0) ctx.rect(cx - 4, cy - 4, 8, 8); else ctx.arc(cx, cy, 3.6, 0, Math.PI * 2);
          ctx.fill(); ctx.stroke();
          ctx.font = `${pr.capitale ? 700 : 500} ${Math.round(10.5 + Math.min(3, sc / 4))}px Inter, system-ui, sans-serif`;
          ctx.lineWidth = 3;
          ctx.strokeStyle = t > 0.5 ? 'rgba(255,250,240,0.85)' : 'rgba(10,14,22,0.8)';
          ctx.fillStyle = t > 0.5 ? '#2a1f18' : '#f1f5f9';
          spaced(ctx, pr.citta, cx, cy + 13, 0, true);
          ctx.globalAlpha = 1;
        }
      }
    }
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
    const stack = new Map<string, number>();
    const sorted = [...s.armate].sort((a, b) => (a.owner === s.giocatore ? 1 : 0) - (b.owner === s.giocatore ? 1 : 0) || (a.id === this.selArmy ? 1 : 0) - (b.id === this.selArmy ? 1 : 0));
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
      y -= 16 + k * 22;
      const n = s.nazioni[a.owner];
      const txt = a.kind === 'mare' ? `${Math.round(men)}` : fmtMen(men);
      ctx.font = '700 11.5px Inter, system-ui, sans-serif';
      const w = ctx.measureText(txt).width + 28, h = 19;
      const bx = x - w / 2, by = y - h / 2;
      const sel = a.id === this.selArmy;
      ctx.save();
      ctx.shadowColor = 'rgba(0,0,0,0.45)'; ctx.shadowBlur = 6; ctx.shadowOffsetY = 2;
      roundRect(ctx, bx, by, w, h, 5); ctx.fillStyle = n?.ribelle ? '#1f1f22' : '#0f172a'; ctx.fill();
      ctx.restore();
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
      this.badges.push({ id: a.id, x: bx, y: by, w, h });
    }
    for (const b of s.battaglie) {
      const [x, y] = this.toScreen(...nodePos(b.loc));
      const pulse = 1 + 0.15 * Math.sin(this.time * 6);
      ctx.beginPath(); ctx.arc(x, y + 6, 15 * pulse, 0, Math.PI * 2);
      ctx.fillStyle = 'rgba(220,38,38,0.85)'; ctx.fill();
      ctx.strokeStyle = '#fff'; ctx.lineWidth = 2; ctx.stroke();
      ctx.beginPath(); ctx.moveTo(x - 6, y); ctx.lineTo(x + 6, y + 12); ctx.moveTo(x + 6, y); ctx.lineTo(x - 6, y + 12);
      ctx.lineWidth = 2.4; ctx.stroke();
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
