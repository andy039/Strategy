import './style.css';
import { tick } from './core/sim';
import { applySeaNames } from './core/map';
import { createState } from './core/state';
import type { GameState } from './core/types';
import { MapView } from './render/mapview';
import { App, type Game } from './ui/app';
import { Menu } from './ui/menu';
import { exec } from './core/commands';
import { Net } from './net/net';

const SAVE_KEY = 'ecumene-salvataggio-v2';
// giorni simulati al secondo per ciascuna velocità
const DPS = [0, 2, 6, 15];

let scenario = 'punica';
const game: Game = {
  state: createState('roma'),
  speed: 0,
  started: false,
  start(nid: string) {
    this.state = createState(nid, undefined, scenario);
    this.started = true;
    this.speed = 0;
    menu.close();
    view.mode = 'politico'; view.started = true;
    view.invalidate();
    app.afterStart();
  },
  save() {
    if (this.net) return; // la partita online vive sul server e sui dispositivi dei giocatori
    try { localStorage.setItem(SAVE_KEY, JSON.stringify(this.state)); } catch { /* memoria non disponibile */ }
  },
  load() {
    try {
      const raw = localStorage.getItem(SAVE_KEY);
      if (!raw) return false;
      this.state = JSON.parse(raw) as GameState;
      applySeaNames(this.state.nomiMari);
      this.started = true;
      this.speed = 0;
      return true;
    } catch { return false; }
  },
  hasSave() {
    try { return !!localStorage.getItem(SAVE_KEY); } catch { return false; }
  },
  setSpeed(n: number) {
    if (net) { net.setSpeed(n); return; }
    this.speed = n;
    app.renderTop();
  },
};

const canvas = document.getElementById('map') as HTMLCanvasElement;
const view = new MapView(canvas, () => game.state);
const app = new App(game, view);
const menu = new Menu(document.getElementById('ui')!, view, () => game.state, () => game.hasSave(), (nid) => game.start(nid), () => { if (game.load()) { menu.close(); view.mode = 'politico'; view.started = true; app.afterStart(); } },
  (id) => { scenario = id; game.state = createState('nessuno', undefined, id); view.invalidate(); });
menu.showMain();

// ——— partita online ———
let net: Net | null = null, lastTickT = 0, lastHashDay = -1, previewScen = '';
// impronta dello stato per controllare che tutti i dispositivi abbiano lo stesso mondo
function stateHash(s: GameState) {
  let h = s.giorno | 0;
  const mix = (v: number) => { h = (Math.imul(h, 31) + (v | 0)) | 0; };
  for (const n of Object.values(s.nazioni)) { mix(Math.round(n.oro)); mix(n.tech.length); mix(Math.round(n.stabilita)); }
  for (const p of Object.values(s.province)) { mix(p.owner.length * 7 + p.owner.charCodeAt(0)); mix(Math.round(p.pop)); }
  for (const a of s.armate) { mix(a.id); mix(a.loc.charCodeAt(0) + a.loc.length); mix(Math.round(Object.values(a.units).reduce((t, x) => t + (x ?? 0), 0))); }
  return String(h);
}
function previewFor(id: string) {
  if (previewScen === id) return;
  previewScen = id;
  game.state = createState('nessuno', 1, id);
  view.invalidate();
}
menu.onOnline = async (o) => {
  net?.close();
  const n = new Net(o.server, o.name, {
    room: (x) => { if (!game.started) { previewFor(x.scenario); menu.showRoom(x); } else app.renderTop(); },
    start: (x, seed, scen) => {
      const mine = x.myNation;
      game.state = createState(mine ?? 'nessuno', seed, scen);
      game.state.umani = x.players.filter((p) => p.nation).map((p) => p.nation!);
      game.net = { send: (c, ok) => x.send(c, ok), chat: (t) => x.chat(t), get code() { return x.code; }, get players() { return x.players; } };
      game.started = true; game.speed = x.speed;
      menu.lobby = null; menu.close();
      view.mode = 'politico'; view.started = true; view.invalidate();
      app.afterStart();
    },
    speed: (v) => { game.speed = v; lastTickT = performance.now(); app.renderTop(); },
    chat: (from, text) => app.chatMsg(from, text),
    error: (msg) => app.flash(msg, false),
    closed: () => { if (game.started) app.flash('Connessione al server persa: la partita è in pausa.', false); },
    needState: (forId) => n.sendState(forId, JSON.stringify(game.state)),
    state: (seq, data) => {
      // copia completa dall'host: si riparte da lì
      const st = JSON.parse(data) as GameState;
      st.giocatore = n.myNation ?? st.giocatore;
      game.state = st;
      applySeaNames(st.nomiMari);
      n.lastN = seq; n.queue = n.queue.filter((m) => m.n > seq); n.waitingState = false;
      view.invalidate(); app.refresh();
    },
  });
  try { await n.connect(o.room ? { room: o.room } : { create: o.create }); } catch (e) { return (e as Error).message; }
  net = n;
  return null;
};
menu.onLeave = () => { net?.close(); net = null; game.net = null; menu.close(); menu.showMain(); };
// esegue i giorni e i comandi arrivati dal server, nello stesso ordine per tutti
function runNet(now: number) {
  if (!net || !game.started || net.waitingState) return;
  let ticks = 0, cmds = 0;
  while (net.queue.length && ticks < 30) {
    const m = net.queue.shift()!;
    if (m.n <= net.lastN) continue;
    net.lastN = m.n;
    if (m.t === 'tick') {
      tick(game.state); ticks++; lastTickT = now;
      if (game.state.giorno % 30 === 0 && game.state.giorno !== lastHashDay) { lastHashDay = game.state.giorno; net.hash(game.state.giorno, stateHash(game.state)); }
    } else {
      const r = exec(game.state, m.from, m.c);
      cmds++;
      if (m.pid === net.you) { const ok = net.pending.get(m.id); net.pending.delete(m.id); app.report(r, ok); }
    }
  }
  if (cmds) app.refresh();
}
// accesso per il debug dalla console del browser
(window as unknown as Record<string, unknown>).ecumene = { game, app, view, get menu() { return menu; } };

// ——— ciclo principale ———
let acc = 0, last = performance.now(), uiT = 0, lastYear = 0;
function frame(now: number) {
  const dt = Math.min(0.1, (now - last) / 1000);
  last = now;
  if (net) runNet(now);
  else if (game.started && game.speed > 0 && !app.modalEl) {
    acc += dt * DPS[game.speed];
    let n = 0;
    while (acc >= 1 && n < 8) {
      tick(game.state);
      acc -= 1; n++;
      if (game.speed === 0) break;
    }
    if (acc > 2) acc = 0;
    const y = Math.floor(game.state.giorno / 360);
    if (y !== lastYear) { lastYear = y; game.save(); }
  }
  if (!game.started && !menu.selecting) { view.cam.x += dt * 8 / view.cam.scale; if (view.cam.x > 6500) view.cam.x = 1500; }
  // in pausa le truppe restano esattamente dove sono (la frazione di giorno non si azzera)
  view.frac = net ? (game.speed > 0 ? Math.min(0.999, ((now - lastTickT) / 1000) * DPS[game.speed]) : view.frac) : Math.min(acc, 0.999);
  view.draw(dt);
  uiT += dt;
  if (uiT > 0.2) { uiT = 0; app.update(); }
  requestAnimationFrame(frame);
}
requestAnimationFrame(frame);

window.addEventListener('resize', () => { view.resize(); view.clamp(); });
// salvataggio automatico quando l'app va in secondo piano (telefono)
document.addEventListener('visibilitychange', () => { if (document.hidden && game.started) game.save(); });
// ogni interazione con l'interfaccia può cambiare ciò che è disegnato (ordini, reclutamenti, pannelli)
for (const ev of ['pointerup', 'keydown', 'change']) document.addEventListener(ev, () => view.invalidate(), true);
document.fonts?.ready.then(() => view.invalidate());

// ——— input: mouse, tocco, rotella ———
const pointers = new Map<number, { x: number; y: number }>();
let drag: { x: number; y: number; cx: number; cy: number; moved: boolean; button: number } | null = null;
let pinch: { d: number; scale: number } | null = null;

canvas.addEventListener('pointerdown', (e) => {
  canvas.setPointerCapture(e.pointerId);
  pointers.set(e.pointerId, { x: e.clientX, y: e.clientY });
  if (pointers.size === 2) {
    const [a, b] = [...pointers.values()];
    pinch = { d: Math.hypot(a.x - b.x, a.y - b.y), scale: view.cam.scale };
    drag = null;
    return;
  }
  drag = { x: e.clientX, y: e.clientY, cx: view.cam.x, cy: view.cam.y, moved: false, button: e.button };
});
canvas.addEventListener('pointermove', (e) => {
  if (pointers.has(e.pointerId)) pointers.set(e.pointerId, { x: e.clientX, y: e.clientY });
  if (pinch && pointers.size === 2) {
    const [a, b] = [...pointers.values()];
    const d = Math.hypot(a.x - b.x, a.y - b.y);
    const mx = (a.x + b.x) / 2, my = (a.y + b.y) / 2;
    view.zoomAt(mx, my, (pinch.scale * (d / pinch.d)) / view.cam.scale);
    return;
  }
  if (drag) {
    const dx = e.clientX - drag.x, dy = e.clientY - drag.y;
    if (Math.abs(dx) + Math.abs(dy) > 5) drag.moved = true;
    if (drag.moved && drag.button === 0) {
      view.cam.x = drag.cx - dx / view.cam.scale;
      view.cam.y = drag.cy - dy / view.cam.scale;
      view.clamp();
    }
    return;
  }
  if (e.pointerType === 'mouse') {
    const p = view.provinceAt(e.clientX, e.clientY);
    view.hoverProv = p;
    app.showTip(e.clientX, e.clientY, p ?? view.seaAt(e.clientX, e.clientY));
  }
});
const endPointer = (e: PointerEvent) => {
  pointers.delete(e.pointerId);
  if (pinch) { if (pointers.size < 2) pinch = null; drag = null; return; }
  if (!drag) return;
  const d = drag;
  drag = null;
  if (d.moved) return;
  handleClick(e.clientX, e.clientY, d.button === 2);
};
canvas.addEventListener('pointerup', endPointer);
canvas.addEventListener('pointercancel', (e) => { pointers.delete(e.pointerId); drag = null; pinch = null; });
canvas.addEventListener('pointerleave', () => { view.hoverProv = null; app.showTip(0, 0, null); });
canvas.addEventListener('contextmenu', (e) => e.preventDefault());
canvas.addEventListener('wheel', (e) => {
  e.preventDefault();
  const f = Math.exp(-e.deltaY * (e.deltaMode === 1 ? 0.05 : 0.0016));
  view.zoomAt(e.clientX, e.clientY, f);
}, { passive: false });

function handleClick(x: number, y: number, right: boolean) {
  const s = game.state;
  if (app.layersOpen) { app.layersOpen = false; app.renderTop(); }
  if (!game.started) {
    if (menu.selecting) menu.pick(view.provinceAt(x, y));
    return;
  }
  const node = view.provinceAt(x, y) ?? view.seaAt(x, y);
  // ordine di movimento
  if (app.targeting !== null) {
    app.orderTo(app.targeting, node);
    app.setTargeting(null);
    return;
  }
  if (!right && app.peaceSelecting() && node && app.togglePeaceProvince(node)) return;
  if (!right && app.panel?.k === 'diplo' && !app.peaceSelecting() && node && s.province[node] && app.diploPick(s.province[node].owner)) return;
  if (right) {
    const sel = s.armate.find((a) => a.id === view.selArmy);
    if (sel && sel.owner === s.giocatore) app.orderTo(sel.id, node);
    return;
  }
  const bat = view.battleAt(x, y);
  if (bat !== null) { app.open({ k: 'battle', id: bat }); return; }
  const army = view.armyAt(x, y);
  if (army !== null) { app.open({ k: 'army', id: army }); return; }
  if (node && s.province[node]) app.open({ k: 'prov', id: node });
  else if (node) app.open({ k: 'sea', id: node });
  else app.closePanel();
}

window.addEventListener('keydown', (e) => {
  if ((e.target as HTMLElement).tagName === 'INPUT' || (e.target as HTMLElement).tagName === 'SELECT') return;
  if (!game.started) return;
  if (e.code === 'Space') { e.preventDefault(); game.setSpeed(game.speed === 0 ? 1 : 0); }
  else if (/^Digit[1-3]$/.test(e.code)) game.setSpeed(Number(e.code.slice(5)));
  else if (e.code === 'Escape') { if (app.targeting !== null) app.setTargeting(null); else if (document.querySelector('.tree')) app.closeTree(); else app.closePanel(); }
  else if (e.key === '+' || e.key === '=') view.zoomAt(view.w / 2, view.h / 2, 1.25);
  else if (e.key === '-') view.zoomAt(view.w / 2, view.h / 2, 0.8);
  else if (['KeyW', 'KeyA', 'KeyS', 'KeyD', 'ArrowUp', 'ArrowDown', 'ArrowLeft', 'ArrowRight'].includes(e.code)) {
    const step = 120 / view.cam.scale;
    if (e.code === 'KeyW' || e.code === 'ArrowUp') view.cam.y -= step;
    if (e.code === 'KeyS' || e.code === 'ArrowDown') view.cam.y += step;
    if (e.code === 'KeyA' || e.code === 'ArrowLeft') view.cam.x -= step;
    if (e.code === 'KeyD' || e.code === 'ArrowRight') view.cam.x += step;
    view.clamp();
  }
});
