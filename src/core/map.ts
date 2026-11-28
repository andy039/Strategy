// Accesso ai dati geografici generati (poligoni, adiacenze, distanze).
import mapJson from '../data/generated/map.json';
import { PROVINCES, SEAS } from '../data/world264';
import type { Terreno } from './defs';

export interface MapProvince {
  id: string; rings: number[][]; area: number; label: [number, number]; bbox: number[];
  city: [number, number]; elev: number; slope: number; desert: number; high: number; seas: string[];
}
export interface MapSea { id: string; rings: number[][]; area: number; label: [number, number]; bbox: number[] }
export interface MapData {
  width: number; height: number; origin: [number, number]; zoom: number;
  tiles: { x: number; y: number; w: number; h: number; f: string }[];
  provinces: MapProvince[]; seas: MapSea[];
  adj: Record<string, { to: string; fiume?: string; stretto?: boolean }[]>;
  seaAdj: Record<string, string[]>;
  borders: { a: string; b: string; p: number[] }[];
  rivers: { n: string; r: number; p: number[] }[];
}

export const MAP = mapJson as unknown as MapData;
export const MP: Record<string, MapProvince> = Object.fromEntries(MAP.provinces.map((p) => [p.id, p]));
export const MS: Record<string, MapSea> = Object.fromEntries(MAP.seas.map((s) => [s.id, s]));
export const SEA_NAME: Record<string, string> = Object.fromEntries(SEAS.map((s) => [s[0], s[1]]));
export const PROV_SEED = Object.fromEntries(PROVINCES.map((p) => [p[0], p]));
export const isSea = (id: string) => id in MS;

const WORLD = 256 * 2 ** MAP.zoom;
export function latOfY(y: number) {
  const gy = y + MAP.origin[1];
  return (Math.atan(Math.sinh(Math.PI * (1 - (2 * gy) / WORLD))) * 180) / Math.PI;
}
export function kmPerPx(y: number) {
  return (40075.0167 / WORLD) * Math.cos((latOfY(y) * Math.PI) / 180);
}

export function nodePos(id: string): [number, number] {
  const p = MP[id];
  if (p) return p.city;
  const s = MS[id];
  return s ? s.label : [0, 0];
}
export function distanceKm(a: string, b: string) {
  const [x1, y1] = nodePos(a), [x2, y2] = nodePos(b);
  return Math.hypot(x2 - x1, y2 - y1) * kmPerPx((y1 + y2) / 2);
}

export function terrainOf(id: string): Terreno {
  const p = MP[id];
  if (!p) return 'pianura';
  const lat = latOfY(p.city[1]);
  if (p.desert > 0.5) return 'deserto';
  if (p.high > 0.3 || p.elev > 1100 || p.slope > 0.075) return 'montagna';
  if (p.elev > 420 || p.slope > 0.04) return lat > 45.5 && p.elev < 700 ? 'foresta' : 'colline';
  if (lat > 46 || (lat > 44.3 && p.elev > 150)) return 'foresta';
  if (['venetia', 'delta', 'mesene', 'caldea'].includes(id)) return 'palude';
  return 'pianura';
}

// Grafo: vicini terrestri di ogni provincia
export function landNeighbors(id: string) {
  return MAP.adj[id] ?? [];
}
export function coastSeas(id: string) {
  return MP[id]?.seas ?? [];
}
const SEA_COAST: Record<string, string[]> = {};
for (const p of MAP.provinces) for (const s of p.seas) (SEA_COAST[s] ??= []).push(p.id);
export function seaCoasts(seaId: string) {
  return SEA_COAST[seaId] ?? [];
}
export function seaNeighbors(seaId: string) {
  return MAP.seaAdj[seaId] ?? [];
}
export function areNeighbors(a: string, b: string) {
  return landNeighbors(a).some((n) => n.to === b);
}
