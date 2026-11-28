// Rendering della mappa su Canvas 2D: base politica, rilievo fisico in dissolvenza, confini, etichette, eserciti.
import { MAP, MP, MS, SEA_NAME, isSea, kmPerPx } from '../core/map';
import { sameSide } from '../core/military';
import { atWar, fortLevel } from '../core/state';
import type { Army, GameState } from '../core/types';
import { fmtMen, totalMen, totalShips } from '../core/util';

const WORLD = 256 * 2 ** MAP.zoom;
const lonX = (lon: number) => ((lon + 180) / 360) * WORLD - MAP.origin[0];
const latY = (lat: number) => {
  const s = Math.sin((lat * Math.PI) / 180);
  return (0.5 - Math.log((1 + s) / (1 - s)) / (4 * Math.PI)) * WORLD - MAP.origin[1];
};
const PHYS: [string, number, number, number][] = [
  ['Alpi', 9.6, 46.35, 1], ['Appennini', 13.6, 42.2, 0.8], ['Pirenei', 0.6, 42.75, 0.9], ['Monti dell’Atlante', -5.2, 32.4, 1],
  ['Tauro', 33.0, 37.15, 0.9], ['Antitauro', 36.8, 38.5, 0.7], ['Monti Zagros', 46.8, 33.5, 1], ['Caucaso', 44.0, 42.85, 1],
  ['Carpazi', 24.8, 47.6, 1], ['Monti Emo', 25.0, 42.75, 0.75], ['Rodope', 24.4, 41.55, 0.7], ['Pindo', 21.25, 39.75, 0.7],
  ['Alpi Dinariche', 17.6, 43.9, 0.8], ['Massiccio Centrale', 3.0, 45.1, 0.75], ['Meseta', -3.9, 40.6, 0.8], ['Monte Libano', 35.95, 33.95, 0.6],
  ['Deserto del Sahara', 6.0, 27.6, 1.4], ['Deserto libico', 25.0, 26.8, 1.2], ['Deserto siriaco', 39.6, 32.4, 1.1], ['Nafud', 41.6, 28.3, 0.9],
  ['Altopiano anatolico', 33.0, 38.9, 0.9], ['Altopiano armeno', 42.3, 39.2, 0.8], ['Pianura pannonica', 19.5, 46.8, 0.9],
  ['Steppa pontica', 37.5, 48.3, 1.1], ['Mesopotamia', 43.4, 34.4, 0.9], ['Delta del Nilo', 31.0, 30.9, 0.6], ['Sierra Morena', -5.3, 38.25, 0.6],
];

export type MapMode = 'politico' | 'diplomatico' | 'malcontento' | 'fisico';

interface Badge { id: number; x: number; y: number; w: number; h: number }

export class MapView {
  canvas: HTMLCanvasElement;
  ctx: CanvasRenderingContext2D;
  hit: CanvasRenderingContext2D;
  dpr = 1;
  w = 0; h = 0;
  cam = { x: 0, y: 0, scale: 0.3 };
  mode: MapMode = 'politico';
  selProv: string | null = null;
  selArmy: number | null = null;
  hoverProv: string | null = null;
  frac = 0;
  time = 0;
  private flat = new Image();
  private reliefLo = new Image();
  private tiles = new Map<string, HTMLImageElement>();
  private provPath = new Map<string, Path2D>();
  private seaPath = new Map<string, Path2D>();
  private innerBorders = new Path2D();
  private nationBorders = new Path2D();
  private sig = '';
  private nationLabels: { nome: string; x: number; y: number; size: number; ang: number }[] = [];
  private patterns = new Map<string, CanvasPattern>();
  private fillCanvas = document.createElement('canvas');
  private fillSig = '';
  private fillCheck = 0;
  private riverPaths: { r: number; path: Path2D }[] = [];
  badges: Badge[] = [];
  battleSpots: { id: number; x: number; y: number }[] = [];
  getState: () => GameState;

  constructor(canvas: HTMLCanvasElement, getState: () => GameState) {
    this.canvas = canvas;
    this.ctx = canvas.getContext('2d')!;
    this.hit = document.createElement('canvas').getContext('2d')!;
    this.getState = getState;
    const base = import.meta.env.BASE_URL;
    this.flat.src = base + 'map/flat.jpg';
    this.reliefLo.src = base + 'map/relief_lo.jpg';
    for (const p of MAP.provinces) this.provPath.set(p.id, ringsPath(p.rings));
    for (const s of MAP.seas) this.seaPath.set(s.id, ringsPath(s.rings));
    this.fillCanvas.width = Math.ceil(MAP.width / 2); this.fillCanvas.height = Math.ceil(MAP.height / 2);
    const groups = new Map<number, Path2D>();
    for (const r of MAP.rivers) {
      const k = r.r <= 3 ? 3 : r.r <= 5 ? 5 : r.r <= 7 ? 7 : 9;
      const pth = groups.get(k) ?? groups.set(k, new Path2D()).get(k)!;
      for (let i = 0; i < r.p.length; i += 2) i ? pth.lineTo(r.p[i], r.p[i + 1]) : pth.moveTo(r.p[i], r.p[i + 1]);
    }
    this.riverPaths = [...groups].map(([r, path]) => ({ r, path }));
    this.resize();
    this.fit();
  }

  resize() {
    this.dpr = Math.min(2, window.devicePixelRatio || 1);
    this.w = this.canvas.clientWidth; this.h = this.canvas.clientHeight;
    this.canvas.width = Math.round(this.w * this.dpr); this.canvas.height = Math.round(this.h * this.dpr);
  }
  minScale() { return Math.min(this.w / MAP.width, this.h / MAP.height) * 0.95; }
  fit() {
    this.cam.scale = Math.max(this.minScale(), Math.min(this.w / MAP.width, this.h / MAP.height) * 1.05);
    this.cam.x = MAP.width / 2 - this.w / 2 / this.cam.scale;
    this.cam.y = MAP.height / 2 - this.h / 2 / this.cam.scale;
    this.clamp();
  }
  centerOn(x: number, y: number, scale?: number) {
    if (scale) this.cam.scale = scale;
    this.cam.x = x - this.w / 2 / this.cam.scale;
    this.cam.y = y - this.h / 2 / this.cam.scale;
    this.clamp();
  }
  clamp() {
    const s = this.cam.scale;
    const vw = this.w / s, vh = this.h / s;
    const mx = Math.max(0, (vw - MAP.width) / 2), my = Math.max(0, (vh - MAP.height) / 2);
    this.cam.x = Math.min(Math.max(this.cam.x, -mx - vw * 0.15), MAP.width - vw + mx + vw * 0.15);
    this.cam.y = Math.min(Math.max(this.cam.y, -my - vh * 0.15), MAP.height - vh + my + vh * 0.15);
  }
  zoomAt(sx: number, sy: number, factor: number) {
    const wx = this.cam.x + sx / this.cam.scale, wy = this.cam.y + sy / this.cam.scale;
    this.cam.scale = Math.min(4.5, Math.max(this.minScale(), this.cam.scale * factor));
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
      if (sx >= b.x && sx <= b.x + b.w && sy >= b.y && sy <= b.y + b.h) return b.id;
    }
    return null;
  }
  battleAt(sx: number, sy: number): number | null {
    for (const b of this.battleSpots) if (Math.hypot(sx - b.x, sy - b.y) < 18) return b.id;
    return null;
  }

  physicalBlend() {
    if (this.mode === 'fisico') return 1;
    const s = this.cam.scale;
    const t = Math.min(1, Math.max(0, (s - 1.25) / (2.6 - 1.25)));
    return t * t * (3 - 2 * t);
  }

  private refreshPolitics(s: GameState) {
    let sig = '';
    for (const p of MAP.provinces) sig += s.province[p.id].owner + ',';
    sig += Object.values(s.nazioni).map((n) => n.nome).join(',');
    if (sig === this.sig) return;
    this.sig = sig;
    this.innerBorders = new Path2D();
    this.nationBorders = new Path2D();
    for (const b of MAP.borders) {
      const path = s.province[b.a].owner !== s.province[b.b].owner ? this.nationBorders : this.innerBorders;
      for (let i = 0; i < b.p.length; i += 2) i ? path.lineTo(b.p[i], b.p[i + 1]) : path.moveTo(b.p[i], b.p[i + 1]);
    }
    // etichette delle nazioni: gruppo di province contiguo più esteso
    this.nationLabels = [];
    const byOwner = new Map<string, string[]>();
    for (const p of Object.values(s.province)) (byOwner.get(p.owner) ?? byOwner.set(p.owner, []).get(p.owner)!).push(p.id);
    for (const [owner, ids] of byOwner) {
      const n = s.nazioni[owner];
      if (!n || n.ribelle) continue;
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
        const area = comp.reduce((t, c) => t + MP[c].area, 0);
        if (area > bestArea) { bestArea = area; best = comp; }
      }
      let cx = 0, cy = 0, wsum = 0;
      for (const c of best) { const a = MP[c].area; cx += MP[c].label[0] * a; cy += MP[c].label[1] * a; wsum += a; }
      cx /= wsum; cy /= wsum;
      let sxx = 0, syy = 0, sxy = 0;
      for (const c of best) { const a = MP[c].area, dx = MP[c].label[0] - cx, dy = MP[c].label[1] - cy; sxx += a * dx * dx; syy += a * dy * dy; sxy += a * dx * dy; }
      let ang = 0.5 * Math.atan2(2 * sxy, sxx - syy);
      if (best.length < 3) ang = 0;
      ang = Math.max(-0.55, Math.min(0.55, ang));
      // il punto più vicino al baricentro che stia dentro il gruppo
      let lx = cx, ly = cy;
      if (!best.some((c) => this.hit.isPointInPath(this.provPath.get(c)!, cx, cy, 'evenodd'))) {
        let bd = Infinity;
        for (const c of best) { const d = Math.hypot(MP[c].label[0] - cx, MP[c].label[1] - cy); if (d < bd) { bd = d; lx = MP[c].label[0]; ly = MP[c].label[1]; } }
      }
      const extent = Math.sqrt(Math.max(sxx, syy) / wsum);
      this.nationLabels.push({ nome: n.nome, x: lx, y: ly, size: Math.max(Math.sqrt(bestArea) * 0.11, extent * 0.32), ang });
    }
  }

  private refreshFills(s: GameState) {
    const keys = MAP.provinces.map((p) => this.fillKey(s, p.id));
    const sig = this.mode + '|' + keys.join(',');
    if (sig === this.fillSig) return;
    this.fillSig = sig;
    const g = this.fillCanvas.getContext('2d')!;
    g.setTransform(1, 0, 0, 1, 0, 0);
    g.clearRect(0, 0, this.fillCanvas.width, this.fillCanvas.height);
    g.setTransform(0.5, 0, 0, 0.5, 0, 0);
    MAP.provinces.forEach((p, i) => {
      const k = keys[i];
      if (k.includes('/')) { const [a, b] = k.split('/'); g.fillStyle = this.stripes(g, a, b); }
      else g.fillStyle = k;
      g.fill(this.provPath.get(p.id)!, 'evenodd');
    });
  }
  private fillKey(s: GameState, id: string): string {
    const f = this.fillFor(s, id);
    return f;
  }
  private fillFor(s: GameState, id: string): string {
    const p = s.province[id];
    const me = s.giocatore;
    if (this.mode === 'malcontento') {
      const m = p.malcontento / 100;
      return `hsl(${120 - m * 120} 65% ${45 - m * 8}%)`;
    }
    if (this.mode === 'diplomatico') {
      const o = p.owner;
      if (o === me) return '#3b82f6';
      if (s.nazioni[o]?.ribelle) return '#27272a';
      if (s.nazioni[o]?.signore === me) return '#7dd3fc';
      if (s.nazioni[me]?.signore === o) return '#a78bfa';
      if (atWar(s, me, o)) return '#ef4444';
      if (sameSide(s, me, o)) return '#22c55e';
      if ((s.nazioni[me]?.tregue[o] ?? 0) > s.giorno) return '#eab308';
      return '#64748b';
    }
    const base = s.nazioni[p.owner]?.colore ?? '#555';
    if (p.controller !== p.owner) return base + '/' + (s.nazioni[p.controller]?.colore ?? '#222');
    return base;
  }
  private stripes(g: CanvasRenderingContext2D, a: string, b: string) {
    const k = a + b;
    let pat = this.patterns.get(k);
    if (!pat) {
      const c = document.createElement('canvas');
      c.width = c.height = 12;
      const g = c.getContext('2d')!;
      g.fillStyle = a; g.fillRect(0, 0, 12, 12);
      g.strokeStyle = b; g.lineWidth = 4;
      g.beginPath(); g.moveTo(-3, 15); g.lineTo(15, -3); g.moveTo(-3, 3); g.lineTo(3, -3); g.moveTo(9, 15); g.lineTo(15, 9); g.stroke();
      pat = g.createPattern(c, 'repeat')!;
      pat.setTransform(new DOMMatrix().scale(2.2));
      this.patterns.set(k, pat);
    }
    return pat;
  }

  private tile(f: string) {
    let im = this.tiles.get(f);
    if (!im) { im = new Image(); im.src = import.meta.env.BASE_URL + 'map/' + f; this.tiles.set(f, im); }
    return im;
  }

  draw(dt: number) {
    const s = this.getState();
    this.time += dt;
    const { ctx, dpr } = this;
    const sc = this.cam.scale;
    this.refreshPolitics(s);
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    ctx.fillStyle = '#0d1824';
    ctx.fillRect(0, 0, this.w, this.h);
    ctx.setTransform(dpr * sc, 0, 0, dpr * sc, -this.cam.x * sc * dpr, -this.cam.y * sc * dpr);
    const t = this.physicalBlend();
    const vx0 = this.cam.x, vy0 = this.cam.y, vx1 = vx0 + this.w / sc, vy1 = vy0 + this.h / sc;

    // base
    if (t < 1 && this.flat.complete) { ctx.globalAlpha = 1; ctx.drawImage(this.flat, 0, 0, MAP.width, MAP.height); }
    if (t > 0) {
      ctx.globalAlpha = t;
      if (sc < 0.9 && this.reliefLo.complete) ctx.drawImage(this.reliefLo, 0, 0, MAP.width, MAP.height);
      else {
        if (this.reliefLo.complete) ctx.drawImage(this.reliefLo, 0, 0, MAP.width, MAP.height);
        for (const tl of MAP.tiles) {
          if (tl.x > vx1 || tl.y > vy1 || tl.x + tl.w < vx0 || tl.y + tl.h < vy0) continue;
          const im = this.tile(tl.f);
          if (im.complete && im.naturalWidth) ctx.drawImage(im, tl.x, tl.y, tl.w, tl.h);
        }
      }
      ctx.globalAlpha = 1;
    }

    // riempimenti (livello pre-renderizzato, aggiornato solo quando cambia)
    const fillA = this.mode === 'fisico' ? 0 : 0.86 - 0.66 * t;
    if (fillA > 0.01) {
      if (this.fillCheck-- <= 0) { this.fillCheck = 6; this.refreshFills(s); }
      ctx.globalAlpha = fillA;
      ctx.drawImage(this.fillCanvas, 0, 0, MAP.width, MAP.height);
      ctx.globalAlpha = 1;
    }

    // fiumi
    const rv = Math.min(1, Math.max(0, (sc - 0.55) / 0.8));
    if (rv > 0) {
      ctx.lineCap = 'round'; ctx.lineJoin = 'round';
      for (const { r, path } of this.riverPaths) {
        const wpx = r <= 3 ? 2.2 : r <= 5 ? 1.6 : r <= 7 ? 1.1 : 0.8;
        const vis = r <= 5 ? rv : Math.min(1, Math.max(0, (sc - 1.2) / 0.8));
        if (vis <= 0) continue;
        ctx.strokeStyle = t > 0.5 ? `rgba(70,130,190,${0.9 * vis})` : `rgba(120,175,225,${0.55 * vis})`;
        ctx.lineWidth = wpx / sc * Math.min(1.8, Math.max(1, sc / 1.5));
        ctx.stroke(path);
      }
    }

    // confini
    if (this.mode !== 'fisico' || t > 0) {
      ctx.lineJoin = 'round'; ctx.lineCap = 'round';
      ctx.strokeStyle = t > 0.5 ? 'rgba(40,30,20,0.35)' : 'rgba(10,15,25,0.28)';
      ctx.lineWidth = 0.8 / sc;
      ctx.stroke(this.innerBorders);
      ctx.strokeStyle = t > 0.5 ? 'rgba(60,20,20,0.75)' : 'rgba(8,10,18,0.85)';
      ctx.lineWidth = Math.max(1.6, 2.2 * Math.min(1.4, sc)) / sc;
      ctx.stroke(this.nationBorders);
    }

    // evidenziazioni
    if (this.hoverProv && this.hoverProv !== this.selProv) {
      ctx.fillStyle = 'rgba(255,255,255,0.10)';
      ctx.fill(this.provPath.get(this.hoverProv)!, 'evenodd');
    }
    if (this.selProv) {
      const pth = this.provPath.get(this.selProv)!;
      ctx.strokeStyle = 'rgba(255,255,255,0.95)';
      ctx.lineWidth = 2.4 / sc;
      ctx.stroke(pth);
      ctx.fillStyle = 'rgba(255,255,255,0.12)';
      ctx.fill(pth, 'evenodd');
    }

    // percorsi degli eserciti selezionati / del giocatore
    this.drawPaths(s);

    // testo in coordinate schermo
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    this.drawLabels(s, t);
    this.drawUnits(s);
  }

  private drawPaths(s: GameState) {
    const ctx = this.ctx, sc = this.cam.scale;
    for (const a of s.armate) {
      if (!a.path.length) continue;
      const mine = a.owner === s.giocatore;
      if (!mine && a.id !== this.selArmy) continue;
      const [x0, y0] = this.armyPos(a);
      ctx.beginPath();
      ctx.moveTo(x0, y0);
      for (const n of a.path) { const [x, y] = nodePos(n); ctx.lineTo(x, y); }
      ctx.setLineDash([6 / sc, 5 / sc]);
      ctx.lineDashOffset = -this.time * 12 / sc;
      ctx.strokeStyle = a.id === this.selArmy ? 'rgba(255,255,255,0.95)' : 'rgba(255,255,255,0.5)';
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
    const f = Math.min(1, (a.progress + this.frac) / a.edgeDays);
    return [x0 + (x1 - x0) * f, y0 + (y1 - y0) * f];
  }

  private drawLabels(s: GameState, t: number) {
    const ctx = this.ctx, sc = this.cam.scale;
    ctx.textAlign = 'center'; ctx.textBaseline = 'middle';
    // mari
    const seaA = Math.min(1, Math.max(0, (sc - 0.3) / 0.3)) * (sc > 3.5 ? Math.max(0, 1 - (sc - 3.5)) : 1);
    if (seaA > 0) {
      ctx.font = `italic 500 ${Math.round(11 + Math.min(3, sc * 2))}px Inter, system-ui, sans-serif`;
      ctx.fillStyle = t > 0.5 ? `rgba(30,70,110,${0.75 * seaA})` : `rgba(140,180,215,${0.65 * seaA})`;
      for (const se of MAP.seas) {
        if (se.area < 4000 && sc < 1) continue;
        const [x, y] = this.toScreen(se.label[0], se.label[1]);
        if (x < -100 || y < -20 || x > this.w + 100 || y > this.h + 20) continue;
        spaced(ctx, SEA_NAME[se.id].toUpperCase(), x, y, 1.5);
      }
    }
    // rilievi
    if (t > 0.05) {
      ctx.fillStyle = `rgba(70,45,25,${0.65 * t})`;
      for (const [nome, lon, lat, k] of PHYS) {
        const [x, y] = this.toScreen(lonX(lon), latY(lat));
        if (x < -150 || y < -20 || x > this.w + 150 || y > this.h + 20) continue;
        ctx.font = `italic 600 ${Math.round(12 + 6 * k)}px Inter, system-ui, sans-serif`;
        spaced(ctx, nome.toUpperCase(), x, y, 3);
      }
    }
    // nazioni
    const nA = this.mode === 'fisico' ? 0 : Math.max(0, 1 - Math.max(0, sc - 0.75) / 0.5);
    if (nA > 0.02) {
      for (const l of this.nationLabels) {
        const [x, y] = this.toScreen(l.x, l.y);
        const size = Math.min(34, l.size * sc);
        if (size < 8.5) continue;
        if (x < -300 || y < -50 || x > this.w + 300 || y > this.h + 50) continue;
        ctx.save();
        ctx.translate(x, y); ctx.rotate(l.ang);
        ctx.font = `700 ${Math.round(size)}px Sora, Inter, system-ui, sans-serif`;
        ctx.lineWidth = Math.max(2, size / 6);
        ctx.strokeStyle = `rgba(10,14,22,${0.55 * nA})`;
        ctx.fillStyle = `rgba(255,255,255,${0.92 * nA})`;
        spaced(ctx, l.nome.toUpperCase(), 0, 0, size * 0.12, true);
        ctx.restore();
      }
    }
    // province e città
    const pA = Math.min(1, Math.max(0, (sc - 0.95) / 0.4));
    if (pA > 0) {
      for (const p of MAP.provinces) {
        const pr = s.province[p.id];
        const [cx, cy] = this.toScreen(p.city[0], p.city[1]);
        if (cx < -80 || cy < -30 || cx > this.w + 80 || cy > this.h + 30) continue;
        const [lx, ly] = this.toScreen(p.label[0], p.label[1]);
        const cityA = Math.min(1, Math.max(0, (sc - 1.5) / 0.4));
        ctx.font = `600 ${Math.round(11 + Math.min(4, sc))}px Inter, system-ui, sans-serif`;
        ctx.lineWidth = 3;
        ctx.strokeStyle = t > 0.5 ? `rgba(255,250,240,${0.8 * pA})` : `rgba(10,14,22,${0.7 * pA})`;
        ctx.fillStyle = t > 0.5 ? `rgba(40,30,25,${0.9 * pA})` : `rgba(240,244,250,${0.9 * pA})`;
        if (Math.hypot(lx - cx, ly - cy) > 26 || cityA < 0.5) spaced(ctx, pr.nome, lx, ly, 0.5, true);
        if (cityA > 0) {
          const fort = fortLevel(s, pr);
          ctx.globalAlpha = cityA;
          ctx.fillStyle = s.nazioni[pr.owner]?.colore ?? '#fff';
          ctx.strokeStyle = t > 0.5 ? '#2a1f18' : '#0b0f17';
          ctx.lineWidth = 1.5;
          ctx.beginPath();
          if (pr.capitale) star(ctx, cx, cy, 6.5);
          else if (fort > 0) ctx.rect(cx - 4, cy - 4, 8, 8);
          else ctx.arc(cx, cy, 3.6, 0, Math.PI * 2);
          ctx.fill(); ctx.stroke();
          ctx.font = `${pr.capitale ? 700 : 500} ${Math.round(10.5 + Math.min(3, sc / 2))}px Inter, system-ui, sans-serif`;
          ctx.lineWidth = 3;
          ctx.strokeStyle = t > 0.5 ? 'rgba(255,250,240,0.85)' : 'rgba(10,14,22,0.8)';
          ctx.fillStyle = t > 0.5 ? '#2a1f18' : '#f1f5f9';
          spaced(ctx, pr.citta, cx, cy + 13, 0, true);
          // assedio
          if (pr.assedio) {
            ctx.beginPath(); ctx.arc(cx, cy, 11, -Math.PI / 2, -Math.PI / 2 + (Math.PI * 2 * pr.assedio.progresso) / 100);
            ctx.strokeStyle = '#f59e0b'; ctx.lineWidth = 3; ctx.stroke();
          }
          ctx.globalAlpha = 1;
        }
      }
    }
    // assedi anche a zoom ridotto (piccolo indicatore)
    if (pA < 1) {
      for (const pr of Object.values(s.province)) {
        if (!pr.assedio) continue;
        const [cx, cy] = this.toScreen(MP[pr.id].city[0], MP[pr.id].city[1]);
        ctx.beginPath(); ctx.arc(cx, cy, 6, -Math.PI / 2, -Math.PI / 2 + (Math.PI * 2 * pr.assedio.progresso) / 100);
        ctx.strokeStyle = '#f59e0b'; ctx.lineWidth = 2.5; ctx.stroke();
      }
    }
  }

  private drawUnits(s: GameState) {
    const ctx = this.ctx;
    this.badges = [];
    this.battleSpots = [];
    const stack = new Map<string, number>();
    const sorted = [...s.armate].sort((a, b) => (a.owner === s.giocatore ? 1 : 0) - (b.owner === s.giocatore ? 1 : 0) || (a.id === this.selArmy ? 1 : 0) - (b.id === this.selArmy ? 1 : 0));
    const sc = this.cam.scale;
    for (const a of sorted) {
      const mine = a.owner === s.giocatore;
      const men = a.kind === 'mare' ? totalShips(a) : totalMen(a.units);
      if (!mine && sc < 0.45 && men < 8000 && a.kind === 'terra') continue;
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
      const tw = ctx.measureText(txt).width;
      const w = tw + 28, h = 19;
      const bx = x - w / 2, by = y - h / 2;
      const sel = a.id === this.selArmy;
      ctx.save();
      ctx.shadowColor = 'rgba(0,0,0,0.45)'; ctx.shadowBlur = 6; ctx.shadowOffsetY = 2;
      roundRect(ctx, bx, by, w, h, 5);
      ctx.fillStyle = n?.ribelle ? '#1f1f22' : '#0f172a';
      ctx.fill();
      ctx.restore();
      roundRect(ctx, bx, by, 18, h, 5, true);
      ctx.fillStyle = n?.colore ?? '#888';
      ctx.fill();
      // icona
      ctx.strokeStyle = '#fff'; ctx.lineWidth = 1.6; ctx.lineCap = 'round';
      ctx.beginPath();
      if (a.kind === 'mare') { ctx.moveTo(bx + 4, by + 12); ctx.lineTo(bx + 14, by + 12); ctx.lineTo(bx + 12, by + 15); ctx.lineTo(bx + 6, by + 15); ctx.closePath(); ctx.moveTo(bx + 9, by + 4); ctx.lineTo(bx + 9, by + 12); ctx.moveTo(bx + 9, by + 5); ctx.lineTo(bx + 13, by + 10); ctx.lineTo(bx + 9, by + 10); }
      else { ctx.moveTo(bx + 5, by + 14); ctx.lineTo(bx + 13, by + 5); ctx.moveTo(bx + 13, by + 14); ctx.lineTo(bx + 5, by + 5); ctx.moveTo(bx + 4, by + 11); ctx.lineTo(bx + 7, by + 14); ctx.moveTo(bx + 14, by + 11); ctx.lineTo(bx + 11, by + 14); }
      ctx.stroke();
      ctx.fillStyle = '#f8fafc';
      ctx.textAlign = 'left'; ctx.textBaseline = 'middle';
      ctx.fillText(txt, bx + 23, by + h / 2 + 0.5);
      // morale
      ctx.fillStyle = 'rgba(255,255,255,0.15)';
      ctx.fillRect(bx + 20, by + h - 3, w - 23, 2);
      ctx.fillStyle = a.morale > 0.6 ? '#4ade80' : a.morale > 0.3 ? '#facc15' : '#f87171';
      ctx.fillRect(bx + 20, by + h - 3, (w - 23) * a.morale, 2);
      if (sel || mine) {
        roundRect(ctx, bx - (sel ? 1.5 : 0.5), by - (sel ? 1.5 : 0.5), w + (sel ? 3 : 1), h + (sel ? 3 : 1), 6);
        ctx.strokeStyle = sel ? '#ffffff' : 'rgba(255,255,255,0.55)';
        ctx.lineWidth = sel ? 2 : 1;
        ctx.stroke();
      }
      if (a.ritirata > 0) { ctx.fillStyle = 'rgba(248,113,113,0.9)'; ctx.font = '700 9px Inter'; ctx.fillText('in rotta', bx + w + 3, by + h / 2); }
      this.badges.push({ id: a.id, x: bx, y: by, w, h });
    }
    // battaglie
    for (const b of s.battaglie) {
      const [wx, wy] = nodePos(b.loc);
      const [x, y] = this.toScreen(wx, wy);
      const pulse = 1 + 0.15 * Math.sin(this.time * 6);
      ctx.beginPath(); ctx.arc(x, y + 6, 15 * pulse, 0, Math.PI * 2);
      ctx.fillStyle = 'rgba(220,38,38,0.85)'; ctx.fill();
      ctx.strokeStyle = '#fff'; ctx.lineWidth = 2; ctx.stroke();
      ctx.beginPath();
      ctx.moveTo(x - 6, y); ctx.lineTo(x + 6, y + 12); ctx.moveTo(x + 6, y); ctx.lineTo(x - 6, y + 12);
      ctx.lineWidth = 2.4; ctx.stroke();
      this.battleSpots.push({ id: b.id, x, y: y + 6 });
    }
  }

  scaleKm() { return kmPerPx(this.cam.y + this.h / 2 / this.cam.scale) / this.cam.scale; }
}

export function nodePos(id: string): [number, number] {
  if (isSea(id)) return MS[id].label;
  return MP[id]?.city ?? [0, 0];
}
function ringsPath(rings: number[][]) {
  const p = new Path2D();
  for (const r of rings) {
    for (let i = 0; i < r.length; i += 2) i ? p.lineTo(r[i], r[i + 1]) : p.moveTo(r[i], r[i + 1]);
    p.closePath();
  }
  return p;
}
function roundRect(ctx: CanvasRenderingContext2D, x: number, y: number, w: number, h: number, r: number, leftOnly = false) {
  ctx.beginPath();
  ctx.moveTo(x + r, y);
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
