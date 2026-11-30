import { MESI } from './defs';
import type { Army, GameState, Units } from './types';
import { UNITS, type UnitType } from './defs';

// Generatore pseudo-casuale deterministico (mulberry32) memorizzato nello stato.
export function rand(s: GameState): number {
  s.seed = (s.seed + 0x6d2b79f5) | 0;
  let t = s.seed;
  t = Math.imul(t ^ (t >>> 15), t | 1);
  t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
  return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
}
export const pick = <T>(s: GameState, arr: T[]): T => arr[Math.floor(rand(s) * arr.length)];
export const clamp = (v: number, a: number, b: number) => Math.max(a, Math.min(b, v));

export function dateParts(giorno: number, startYear: number) {
  const anno0 = startYear + Math.floor(giorno / 360);
  const anno = startYear < 0 && anno0 >= 0 ? anno0 + 1 : anno0; // nessun anno zero
  const mese = Math.floor((giorno % 360) / 30);
  const g = (giorno % 30) + 1;
  return { anno, mese, g };
}
export function formatDate(giorno: number, startYear: number) {
  const { anno, mese, g } = dateParts(giorno, startYear);
  return `${g} ${MESI[mese]} ${Math.abs(anno)} ${anno < 0 ? 'a.C.' : 'd.C.'}`;
}
export function formatYear(giorno: number, startYear: number) {
  const { anno } = dateParts(giorno, startYear);
  return `${Math.abs(anno)} ${anno < 0 ? 'a.C.' : 'd.C.'}`;
}

export const totalMen = (u: Units) => Object.values(u).reduce((a, b) => a + (b ?? 0), 0);
export const totalShips = (a: Army) => Object.values(a.ships).reduce((x, y) => x + (y ?? 0), 0);

export function fmtMen(n: number) {
  if (n >= 100000) return Math.round(n / 1000) + 'k';
  if (n >= 1000) return (n / 1000).toFixed(1).replace('.0', '') + 'k';
  return String(Math.round(n));
}
export function fmtNum(n: number, dec = 0) {
  return n.toLocaleString('it-IT', { maximumFractionDigits: dec, minimumFractionDigits: dec });
}

export function armySpeed(a: Army): number {
  let v = Infinity;
  for (const [t, n] of Object.entries(a.units)) if ((n ?? 0) > 0) v = Math.min(v, UNITS[t as UnitType].velocita);
  return isFinite(v) ? v : 20;
}

export function addUnits(a: Units, b: Units, k = 1) {
  for (const [t, n] of Object.entries(b)) a[t as UnitType] = Math.max(0, (a[t as UnitType] ?? 0) + (n ?? 0) * k);
}

export function romanNumeral(n: number) {
  const r: [number, string][] = [[10, 'X'], [9, 'IX'], [5, 'V'], [4, 'IV'], [1, 'I']];
  let s = '';
  for (const [v, c] of r) while (n >= v) { s += c; n -= v; }
  return s;
}
