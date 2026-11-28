// Somma di tutti i modificatori di una nazione: tecnologie, governo, leggi, consiglio, sovrano.
import { addMods, BASE_TACTICS, councilMods, GOVERNI, LEGGI, TECH, type Mods } from './content';
import type { Tattica, UnitType } from './defs';
import type { Nation } from './types';

const cache = new WeakMap<Nation, { key: string; mods: Mods; epoch: number }>();
// i modificatori si ricalcolano al massimo una volta per "epoca" (un giorno di gioco o un'azione del giocatore)
let epoch = 0;
export function bumpMods() { epoch++; }

function keyOf(n: Nation) {
  const c = Object.entries(n.consiglio ?? {}).map(([k, p]) => `${k}:${p ? p.nome + p.amm + p.dip + p.mil : '-'}`).join(',');
  return `${n.tech.length}|${n.tech[n.tech.length - 1] ?? ''}|${n.governo}|${JSON.stringify(n.leggi ?? {})}|${c}|${n.sovrano.nome}|${n.sovrano.tratti.join(',')}`;
}

export function nmods(n: Nation): Mods {
  const c = cache.get(n);
  if (c && c.epoch === epoch) return c.mods;
  const key = keyOf(n);
  if (c && c.key === key) { c.epoch = epoch; return c.mods; }
  const m: Mods = {};
  for (const t of n.tech) if (TECH[t]) addMods(m, TECH[t].eff);
  addMods(m, GOVERNI[n.governo]?.mods ?? {});
  for (const [cat, opt] of Object.entries(n.leggi ?? {})) addMods(m, LEGGI[cat]?.opzioni[opt]?.mods ?? {});
  for (const [ruolo, p] of Object.entries(n.consiglio ?? {})) {
    if (!p) continue;
    const stat = ruolo === 'maresciallo' ? p.mil : ruolo === 'sacerdote' ? p.dip : p.amm;
    addMods(m, councilMods(ruolo, stat));
  }
  const tr = n.sovrano.tratti;
  if (tr.includes('saggio')) addMods(m, { stabilita: 5 });
  if (tr.includes('mercante')) addMods(m, { tasse: 0.1 });
  if (tr.includes('erudito')) addMods(m, { sapere: 0.15 });
  if (tr.includes('ambizioso')) addMods(m, { stabilita: -2, prestigio: 5 });
  if (tr.includes('debole')) addMods(m, { stabilita: -8 });
  if (tr.includes('pio')) addMods(m, { malcontento: -5 });
  if (tr.includes('crudele')) addMods(m, { malcontento: -5, diplomazia: -10 });
  addMods(m, { tasse: 0.03 * n.sovrano.amm });
  cache.set(n, { key, mods: m, epoch });
  return m;
}
export const mv = (n: Nation | undefined, k: Exclude<keyof Mods, 'urto' | 'difesa' | 'tiro'>) => (n ? (nmods(n)[k] as number | undefined) ?? 0 : 0);
export const mu = (n: Nation | undefined, k: 'urto' | 'difesa' | 'tiro', t: UnitType) => (n ? nmods(n)[k]?.[t] ?? 0 : 0);

export function unlockedTactics(n: Nation | undefined): Tattica[] {
  const out = new Set<Tattica>(BASE_TACTICS);
  if (n) for (const t of n.tech) for (const x of TECH[t]?.sblocca?.tattiche ?? []) out.add(x);
  return [...out];
}
export function hasUnlock(n: Nation, kind: 'edifici' | 'unita' | 'governi' | 'navi', id: string) {
  return n.tech.some((t) => (TECH[t]?.sblocca?.[kind] as string[] | undefined)?.includes(id));
}
