// Nebbia di guerra: il giocatore vede il proprio territorio (e quello dei vassalli) e, fuori dai confini,
// solo ciò che rientra nel raggio di vista delle proprie truppe. In futuro altri "sensori" (torri, spie, radar)
// potranno aggiungersi come nuove sorgenti con il loro raggio.
import { coastSeas, landNeighbors, MAP, nodeLonLat, haversine, seaCoasts, seaNeighbors, isSea } from './map';
import type { Army, GameState } from './types';

// raggio di vista in km per tipo di sorgente
export const VISTA = { esercito: 260, flotta: 320, provincia: 0 };

interface Node { id: string; lon: number; lat: number }
const NODES: Node[] = [...MAP.provinces.map((p) => p.id), ...MAP.seas.map((s) => s.id)].map((id) => { const [lon, lat] = nodeLonLat(id); return { id, lon, lat }; });

let CACHE: { s: GameState; key: string; set: Set<string> } | null = null;

function friendly(s: GameState, me: string, owner: string) {
  if (owner === me) return true;
  const A = s.nazioni[me], B = s.nazioni[owner];
  if (!A || !B) return false;
  return B.signore === me || A.signore === owner || A.alleati.includes(owner);
}

// nodi (province e mari) visibili dal giocatore
export function visibleNodes(s: GameState, me = s.giocatore): Set<string> {
  const mine = s.armate.filter((a) => friendly(s, me, a.owner));
  const key = s.giorno + '|' + me + '|' + mine.map((a) => a.id + ':' + a.loc + ':' + (a.path[0] ?? '')).join(',');
  if (CACHE && CACHE.s === s && CACHE.key === key) return CACHE.set;
  const set = new Set<string>();
  const add = (id: string) => set.add(id);
  // territorio proprio e dei vassalli: sempre visibile, con i mari costieri
  for (const p of Object.values(s.province)) {
    const o = s.nazioni[p.owner];
    if (p.owner === me || o?.signore === me || p.controller === me) { add(p.id); for (const c of coastSeas(p.id)) add(c); }
  }
  // truppe: raggio di vista attorno alla posizione (e al prossimo passo della marcia)
  for (const a of mine) {
    const r = a.kind === 'mare' ? VISTA.flotta : VISTA.esercito;
    for (const at of [a.loc, a.path[0]]) {
      if (!at) continue;
      add(at);
      if (isSea(at)) { for (const n of seaNeighbors(at)) add(n); for (const c of seaCoasts(at)) add(c); }
      else { for (const n of landNeighbors(at)) add(n.to); }
      const [lon, lat] = nodeLonLat(at);
      for (const n of NODES) if (!set.has(n.id) && Math.abs(n.lat - lat) < r / 100 && haversine(lon, lat, n.lon, n.lat) <= r) add(n.id);
    }
  }
  CACHE = { s, key, set };
  return set;
}

export function armyVisible(s: GameState, a: Army, me = s.giocatore) {
  if (friendly(s, me, a.owner)) return true;
  const v = visibleNodes(s, me);
  return v.has(a.loc) || (!!a.path[0] && a.progress > 0 && v.has(a.path[0]));
}
export function nodeVisible(s: GameState, id: string, me = s.giocatore) {
  return visibleNodes(s, me).has(id);
}
