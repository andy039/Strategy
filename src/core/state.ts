import { NATIONS, PROVINCES, START_ALLIANCES, START_VASSALS, START_WARS } from '../data/world264';
import { cultureOf, ELEPHANT_NATIONS, type ShipType, type UnitType } from './defs';
import { MP, terrainOf } from './map';
import type { Army, GameState, Generale, Nation, Persona, Province, Ships, Units } from './types';
import { clamp, pick, rand } from './util';

export function makePersona(s: GameState, cultura: string, eta: number, tratti: string[] = [], nome?: string): Persona {
  const r = () => Math.floor(rand(s) * 4) + 1;
  const p: Persona = { nome: nome ?? pick(s, cultureOf(cultura).nomiPersona), eta, tratti: [...tratti], amm: r(), dip: r(), mil: r() };
  if (tratti.includes('stratega')) p.mil = Math.min(6, p.mil + 2);
  if (tratti.includes('saggio')) p.amm = Math.min(6, p.amm + 1);
  if (tratti.includes('mercante')) p.amm = Math.min(6, p.amm + 1);
  if (tratti.includes('erudito')) p.dip = Math.min(6, p.dip + 1);
  if (!tratti.length && rand(s) < 0.5) {
    p.tratti.push(pick(s, ['saggio', 'prudente', 'stratega', 'audace', 'mercante', 'erudito', 'ambizioso', 'crudele', 'debole', 'pio']));
  }
  return p;
}

export function makeGenerale(s: GameState, cultura: string, abilita?: number): Generale {
  const tratti = ['aggiratore', 'assediatore', 'veloce', 'carismatico', 'cauto'] as const;
  return {
    id: s.nextId++,
    nome: pick(s, cultureOf(cultura).nomiPersona),
    abilita: abilita ?? clamp(Math.round(1 + rand(s) * 3.5), 1, 6),
    tratto: rand(s) < 0.6 ? pick(s, [...tratti]) : undefined,
    eta: 28 + Math.floor(rand(s) * 25),
  };
}

export function composeArmy(cultura: string, men: number, elefanti = false, extra: Partial<Record<UnitType, number>> = {}): Units {
  const c = cultureOf(cultura);
  const mod = { ...c.modello, ...extra };
  if (!elefanti) delete mod.elefanti;
  const tot = Object.values(mod).reduce((a, b) => a + (b ?? 0), 0);
  const u: Units = {};
  for (const [t, f] of Object.entries(mod)) {
    const n = Math.round(((men * (f ?? 0)) / tot) / 500) * 500;
    if (n > 0) u[t as UnitType] = n;
  }
  return u;
}

export function newArmy(s: GameState, owner: string, loc: string, units: Units, nome?: string): Army {
  const count = s.armate.filter((a) => a.owner === owner && a.kind === 'terra').length + 1;
  return {
    id: s.nextId++, owner, nome: nome ?? `${ordinal(count)} esercito`, kind: 'terra', loc, units, organico: { ...units }, ships: {},
    morale: 1, generale: null, path: [], progress: 0, edgeDays: 0, tattica: 'auto', ritirata: 0,
  };
}
export function newFleet(s: GameState, owner: string, loc: string, ships: Ships, nome?: string): Army {
  const count = s.armate.filter((a) => a.owner === owner && a.kind === 'mare').length + 1;
  return {
    id: s.nextId++, owner, nome: nome ?? `${ordinal(count, true)} flotta`, kind: 'mare', loc, units: {}, organico: {}, ships,
    morale: 1, generale: null, path: [], progress: 0, edgeDays: 0, tattica: 'auto', ritirata: 0,
  };
}
export function ordinal(n: number, fem = false) {
  const o = ['Primo', 'Secondo', 'Terzo', 'Quarto', 'Quinto', 'Sesto', 'Settimo', 'Ottavo', 'Nono', 'Decimo'];
  const w = o[n - 1];
  return w ? (fem ? w.slice(0, -1) + 'a' : w) : `${n}${fem ? 'ª' : '°'}`;
}

const START_TECH: Record<string, string[]> = {
  roma: ['manipolo'], cartagine: ['quinquereme', 'monetazione'], siracusa: ['assedio', 'quinquereme', 'monetazione'],
  macedonia: ['monetazione', 'cavalleria_pesante', 'assedio'], egitto: ['filosofia', 'monetazione', 'irrigazione', 'quinquereme'],
  seleucidi: ['monetazione', 'cavalleria_pesante', 'assedio'], rodi: ['quinquereme', 'monetazione'], atene: ['filosofia', 'monetazione'],
  epiro: ['cavalleria_pesante', 'assedio'], pergamo: ['monetazione', 'filosofia'], massalia: ['monetazione'], bisanzio: ['monetazione'],
  bosforo: ['monetazione'], sparta: ['fortificazioni'], cirene: ['monetazione'], lega_achea: ['monetazione'], etolia: [],
};

export function createState(giocatore: string, seed = Date.now() % 2147483647): GameState {
  const s: GameState = {
    giorno: 0, seed, giocatore, province: {}, nazioni: {}, armate: [], battaglie: [], guerre: [], eventi: [], log: [], nextId: 1,
  };
  const capitals = new Set(NATIONS.map((n) => n.capitale));
  for (const [id, nome, citta, , , owner, cultura, pop] of PROVINCES) {
    const m = MP[id];
    const costiera = (m?.seas.length ?? 0) > 0;
    const capitale = capitals.has(id) && NATIONS.find((n) => n.capitale === id)?.id === owner;
    const edifici: Province['edifici'] = {};
    if (capitale) { edifici.mura = 2; edifici.mercato = 1; edifici.tempio = 1; }
    else if (pop >= 200) { edifici.mura = 1; edifici.mercato = 1; }
    else if (pop >= 120 && rand(s) < 0.5) edifici.mura = 1;
    if (costiera && ['greca', 'punica', 'fenicia'].includes(cultura) && pop >= 50) edifici.porto = 1;
    if (pop >= 150) edifici.fattorie = 1;
    const p: Province = {
      id, nome, citta, owner, controller: owner, cultura, pop, popMax: Math.round(pop * 1.7), malcontento: 5,
      edifici, terreno: terrainOf(id), costiera, capitale, guarnigione: 0, rivendicazioni: [owner],
    };
    s.province[id] = p;
  }
  const special: Record<string, Partial<Province['edifici']>> = {
    alessandria: { biblioteca: 2, porto: 2, mura: 2, mercato: 2 }, cartagine: { porto: 2, mura: 3, mercato: 2 },
    rodi: { porto: 2, mura: 2 }, siracusa: { mura: 3, porto: 2 }, attica: { biblioteca: 1, porto: 2, mura: 2 },
    corinto: { mura: 3 }, lazio: { mura: 2 }, siria: { mura: 2, mercato: 2 }, babilonia: { mercato: 2, fattorie: 2 },
    pergamo: { biblioteca: 1, mura: 2 }, bisanzio: { mura: 2, porto: 2 }, lilibeo: { mura: 3, porto: 1 }, massalia: { porto: 2, mura: 2 },
    tiro: {}, fenicia: { porto: 2, mura: 2 }, giudea: { tempio: 2, mura: 1 }, menfi: { tempio: 2 },
  };
  for (const [id, e] of Object.entries(special)) if (s.province[id]) Object.assign(s.province[id].edifici, e);
  for (const p of Object.values(s.province)) p.guarnigione = fortLevel(s, p) * 1500;

  for (const d of NATIONS) {
    const n: Nation = {
      id: d.id, nome: d.nome, colore: d.colore, governo: d.governo, cultura: d.cultura, capitale: d.capitale, dinastia: d.dinastia,
      sovrano: makePersona(s, d.cultura, d.sovrano.eta, d.sovrano.tratti ?? [], d.sovrano.nome),
      erede: d.erede ? makePersona(s, d.cultura, d.erede.eta, [], d.erede.nome) : null,
      regnanti: {}, oro: 0, sapere: 0, stabilita: 60, manodopera: 0, stanchezza: 0, tasse: 1,
      tech: [...(START_TECH[d.id] ?? [])], ricerca: null, opinione: {}, alleati: [], signore: null, tregue: {}, generali: [],
      prestigio: 0, viva: true, elefanti: ELEPHANT_NATIONS.includes(d.id),
    };
    if (d.governo === 'monarchia') {
      const base = d.sovrano.nome.replace(/ [IVX]+( .*)?$/, '');
      n.regnanti[base] = romanToInt(d.sovrano.nome.match(/ ([IVX]+)(?: |$)/)?.[1] ?? 'I');
    } else n.elezione = 300 + Math.floor(rand(s) * 360);
    s.nazioni[d.id] = n;
  }
  // risorse iniziali
  for (const n of Object.values(s.nazioni)) {
    const provs = Object.values(s.province).filter((p) => p.owner === n.id);
    const pop = provs.reduce((a, p) => a + p.pop, 0);
    const mpMax = manpowerMax(s, n.id);
    n.oro = Math.round(40 + pop * 0.06);
    n.manodopera = Math.round(mpMax * 0.5);
    n.sapere = 0;
    const gens = clamp(Math.round(pop / 600), 1, 4);
    for (let i = 0; i < gens; i++) n.generali.push(makeGenerale(s, n.cultura));
    // eserciti iniziali
    const men = Math.max(3000, Math.round((mpMax * 0.45) / 1000) * 1000);
    const a = newArmy(s, n.id, n.capitale, composeArmy(n.cultura, men, n.elefanti));
    a.generale = n.generali[0];
    s.armate.push(a);
    if (pop > 800) {
      const b = newArmy(s, n.id, provs.sort((x, y) => y.pop - x.pop)[1]?.id ?? n.capitale, composeArmy(n.cultura, Math.round(men * 0.6 / 1000) * 1000, n.elefanti));
      b.generale = n.generali[1] ?? null;
      s.armate.push(b);
    }
  }
  // posizioni storiche
  const place = (owner: string, idx: number, loc: string) => {
    const arr = s.armate.filter((a) => a.owner === owner && a.kind === 'terra');
    if (arr[idx]) arr[idx].loc = loc;
  };
  place('roma', 1, 'messana'); place('cartagine', 1, 'akragas'); place('macedonia', 1, 'corinto'); place('seleucidi', 1, 'cilicia');
  place('siracusa', 0, 'catana');
  // flotte
  const fleets: [string, string, ShipType, number][] = [
    ['cartagine', 'canale_sicilia', 'quinqueremi', 90], ['cartagine', 'mar_sardo', 'triremi', 40], ['roma', 'tirreno', 'triremi', 20],
    ['siracusa', 'ionio', 'quinqueremi', 25], ['egitto', 'egeo_s', 'quinqueremi', 80], ['egitto', 'mare_egizio', 'triremi', 60],
    ['macedonia', 'egeo_n', 'quinqueremi', 50], ['rodi', 'egeo_s', 'quinqueremi', 40], ['seleucidi', 'mare_siriaco', 'triremi', 40],
    ['massalia', 'golfo_leone', 'triremi', 25], ['bisanzio', 'propontide', 'triremi', 20], ['bosforo', 'ponto_n', 'triremi', 15],
    ['atene', 'egeo_c', 'triremi', 20], ['illiri', 'adriatico_s', 'triremi', 30], ['creta', 'egeo_s', 'triremi', 15],
  ];
  for (const [o, loc, t, n] of fleets) s.armate.push(newFleet(s, o, loc, { [t]: n }));

  // diplomazia
  for (const [a, b] of START_ALLIANCES) addAlliance(s, a, b);
  for (const [v, o] of START_VASSALS) { if (s.nazioni[v] && s.nazioni[o]) s.nazioni[v].signore = o; }
  for (const w of START_WARS) {
    s.guerre.push({ id: s.nextId++, nome: w.nome, att: [...w.att], dif: [...w.dif], inizio: 0, punteggioBattaglie: 0 });
  }
  for (const n of Object.values(s.nazioni)) for (const m of Object.values(s.nazioni)) {
    if (n.id === m.id) continue;
    let o = 0;
    if (n.cultura === m.cultura) o += 10;
    if (n.alleati.includes(m.id)) o += 50;
    if (n.signore === m.id || m.signore === n.id) o += 30;
    if (atWar(s, n.id, m.id)) o -= 60;
    n.opinione[m.id] = o;
  }
  // stato iniziale di guerra: stabilità leggermente più bassa
  for (const w of s.guerre) for (const id of [...w.att, ...w.dif]) s.nazioni[id].stabilita = 55;
  // Roma ha già occupato Messana: Cartagine la rivendica
  s.province.messana.rivendicazioni.push('cartagine');
  return s;
}

function romanToInt(r: string) {
  const m: Record<string, number> = { I: 1, V: 5, X: 10 };
  let t = 0;
  for (let i = 0; i < r.length; i++) {
    const v = m[r[i]], n = m[r[i + 1]] ?? 0;
    t += v < n ? -v : v;
  }
  return t || 1;
}

export function addAlliance(s: GameState, a: string, b: string) {
  const A = s.nazioni[a], B = s.nazioni[b];
  if (!A || !B) return;
  if (!A.alleati.includes(b)) A.alleati.push(b);
  if (!B.alleati.includes(a)) B.alleati.push(a);
}
export function breakAlliance(s: GameState, a: string, b: string) {
  const A = s.nazioni[a], B = s.nazioni[b];
  if (A) A.alleati = A.alleati.filter((x) => x !== b);
  if (B) B.alleati = B.alleati.filter((x) => x !== a);
}

export function warsOf(s: GameState, id: string) {
  return s.guerre.filter((w) => w.att.includes(id) || w.dif.includes(id));
}
export function atWar(s: GameState, a: string, b: string): boolean {
  if (a === b) return false;
  const A = s.nazioni[a], B = s.nazioni[b];
  if (A?.ribelle || B?.ribelle) return true;
  return s.guerre.some((w) => (w.att.includes(a) && w.dif.includes(b)) || (w.dif.includes(a) && w.att.includes(b)));
}
export function enemiesOf(s: GameState, id: string): string[] {
  const out = new Set<string>();
  for (const w of warsOf(s, id)) for (const e of w.att.includes(id) ? w.dif : w.att) out.add(e);
  return [...out];
}

export function fortLevel(s: GameState, p: Province) {
  return (p.edifici.mura ?? 0) + (p.capitale ? 1 : 0);
}

export function manpowerMax(s: GameState, id: string) {
  const n = s.nazioni[id];
  let tot = 0;
  for (const p of Object.values(s.province)) {
    if (p.owner !== id) continue;
    const mob = cultureOf(p.cultura).mobilitazione * (p.cultura === n.cultura ? 1 : 0.6);
    tot += p.pop * 1000 * mob * (1 + 0.2 * (p.edifici.caserma ?? 0));
  }
  if (n.tech.includes('leva')) tot *= 1.25;
  return Math.round(tot);
}
