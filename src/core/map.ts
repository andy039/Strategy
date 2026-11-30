// Accesso ai dati geografici generati (proiezione di Miller): province, archi condivisi, mari, adiacenze.
import worldJson from '../data/generated/world.json';
import type { Terreno } from './defs';

export interface MapProvince {
  id: string; nome: string; citta: string; owner: string; cultura: string; pop: number; area: number;
  lon: number; lat: number; clon: number; clat: number;
  rings: number[][]; label: [number, number]; city: [number, number]; bbox: number[];
  elev: number; slope: number; desert: number; high: number; seas: string[];
}
export interface MapSea { id: string; nome: string; rings: number[][]; label: [number, number]; bbox: number[]; lon: number; lat: number }
export interface MapData {
  width: number; height: number; proj: { latN: number; latS: number };
  provinces: MapProvince[]; arcs: number[][]; arcPairs: number[][]; seas: MapSea[];
  adj: Record<string, { to: string; fiume?: string; stretto?: boolean }[]>;
  seaAdj: Record<string, string[]>;
  enc: { arcs: number; seas: number };
}

export const MAP = worldJson as unknown as MapData;

// decodifica delle coordinate (interi con differenze successive)
function decode(a: number[], k: number) {
  const o = new Float32Array(a.length);
  let x = 0, y = 0;
  for (let i = 0; i < a.length; i += 2) { x += a[i]; y += a[i + 1]; o[i] = x / k; o[i + 1] = y / k; }
  return o;
}
export const ARCS: Float32Array[] = MAP.arcs.map((a) => decode(a, MAP.enc.arcs));
export const SEA_RINGS: Float32Array[][] = MAP.seas.map((s) => s.rings.map((r) => decode(r, MAP.enc.seas)));
export { decode };

export const MP: Record<string, MapProvince> = Object.fromEntries(MAP.provinces.map((p) => [p.id, p]));
export const MS: Record<string, MapSea> = Object.fromEntries(MAP.seas.map((s) => [s.id, s]));
export const PROV_INDEX: Record<string, number> = Object.fromEntries(MAP.provinces.map((p, i) => [p.id, i]));
export const SEA_NAME: Record<string, string> = Object.fromEntries(MAP.seas.map((s) => [s.id, s.nome]));
const SEA_NAME0 = { ...SEA_NAME };
// nomi dei mari secondo lo scenario
export function applySeaNames(over?: Record<string, string>) { Object.assign(SEA_NAME, SEA_NAME0, over ?? {}); }
// le Americhe (e l'oceano occidentale): sconosciute al Vecchio Mondo fino alla scoperta
const AMERICA = new Set([...MAP.provinces.filter((p) => p.clon < -28).map((p) => p.id), ...MAP.seas.filter((x) => x.lon < -28).map((x) => x.id)]);
export function inAmerica(id: string) { return AMERICA.has(id); }
const SEA_SET = new Set(MAP.seas.map((s) => s.id));
export const isSea = (id: string) => SEA_SET.has(id);

export function nodeLonLat(id: string): [number, number] {
  const p = MP[id];
  if (p) return [p.clon, p.clat];
  const s = MS[id];
  return s ? [s.lon, s.lat] : [0, 0];
}
export function haversine(lon1: number, lat1: number, lon2: number, lat2: number) {
  const r = Math.PI / 180, dLat = (lat2 - lat1) * r, dLon = (lon2 - lon1) * r;
  const a = Math.sin(dLat / 2) ** 2 + Math.cos(lat1 * r) * Math.cos(lat2 * r) * Math.sin(dLon / 2) ** 2;
  return 2 * 6371 * Math.asin(Math.sqrt(a));
}
const DIST = new Map<string, number>();
export function distanceKm(a: string, b: string) {
  const k = a < b ? a + '|' + b : b + '|' + a;
  let d = DIST.get(k);
  if (d === undefined) {
    const [x1, y1] = nodeLonLat(a), [x2, y2] = nodeLonLat(b);
    d = haversine(x1, y1, x2, y2);
    if (DIST.size < 200000) DIST.set(k, d);
  }
  return d;
}

// proiezione di Miller (uguale alla pipeline)
const R = MAP.width / (2 * Math.PI);
const millerY = (lat: number) => 1.25 * Math.log(Math.tan(Math.PI / 4 + 0.4 * (lat * Math.PI) / 180));
const YN = millerY(MAP.proj.latN);
export const lonX = (lon: number) => ((lon + 180) / 360) * MAP.width;
export const latY = (lat: number) => (YN - millerY(lat)) * R;
export const latOfY = (y: number) => ((Math.atan(Math.exp((YN - y / R) / 1.25)) - Math.PI / 4) / 0.4) * 180 / Math.PI;
export function kmPerUnit(y: number) {
  return (40075.0167 / MAP.width) * Math.cos((latOfY(y) * Math.PI) / 180);
}

export function terrainOf(id: string): Terreno {
  const p = MP[id];
  if (!p) return 'pianura';
  const lat = Math.abs(p.lat);
  if (p.desert > 0.45) return 'deserto';
  if (p.high > 0.3 || p.elev > 1300 || p.slope > 0.06) return 'montagna';
  if (lat < 12 && p.elev < 900 && !(p.lon > 30 && p.lon < 52)) return 'giungla';
  if (p.lat > 60 || p.lat < -50) return 'tundra';
  if (p.elev > 450 || p.slope > 0.03) return p.lat > 45.5 && p.elev < 800 ? 'foresta' : 'colline';
  if (p.lat > 47 || (p.lat > 44.3 && p.elev > 150)) return 'foresta';
  if (['venetia', 'delta', 'mesene', 'caldea', 'vanga'].includes(id)) return 'palude';
  return 'pianura';
}

export function landNeighbors(id: string) { return MAP.adj[id] ?? []; }
export function coastSeas(id: string) { return MP[id]?.seas ?? []; }
const SEA_COAST: Record<string, string[]> = {};
for (const p of MAP.provinces) for (const s of p.seas) (SEA_COAST[s] ??= []).push(p.id);
export function seaCoasts(seaId: string) { return SEA_COAST[seaId] ?? []; }
export function seaNeighbors(seaId: string) { return MAP.seaAdj[seaId] ?? []; }
export function areNeighbors(a: string, b: string) { return landNeighbors(a).some((n) => n.to === b); }
