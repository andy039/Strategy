// Indice giornaliero di province ed eserciti per nazione (evita di scorrere tutto il mondo per ogni nazione).
import type { Army, GameState, Province } from './types';

let IDX: { s: GameState; day: number; owner: Map<string, Province[]>; ctrl: Map<string, Province[]>; army: Map<string, Army[]>; nArm: number } | null = null;

export function index(s: GameState) {
  if (IDX && IDX.s === s && IDX.day === s.giorno && IDX.nArm === s.armate.length) return IDX;
  const owner = new Map<string, Province[]>(), ctrl = new Map<string, Province[]>(), army = new Map<string, Army[]>();
  for (const p of Object.values(s.province)) {
    (owner.get(p.owner) ?? owner.set(p.owner, []).get(p.owner)!).push(p);
    if (p.controller !== p.owner) (ctrl.get(p.controller) ?? ctrl.set(p.controller, []).get(p.controller)!).push(p);
  }
  for (const a of s.armate) (army.get(a.owner) ?? army.set(a.owner, []).get(a.owner)!).push(a);
  IDX = { s, day: s.giorno, owner, ctrl, army, nArm: s.armate.length };
  return IDX;
}
export function invalidateIndex() { IDX = null; }
