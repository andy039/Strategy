import { NATIONS, START_ALLIANCES, START_VASSALS, START_WARS, START_YEAR, type NationDef } from '../data/world264';
import { ALLIANCES_1490, FLEETS_1490, NAMES_1490, NATIONS_1490, SEAS_1490, VASSALS_1490, WARS_1490, type Nation1490 } from '../data/world1490';
import { WORLD_NATIONS } from '../data/world_extra';
import { BENI_LIST, LEGGI, START_LEVEL, TECH, TECHS, type Bene } from './content';
import { cultureOf, ELEPHANT_NATIONS, type ShipType, type Terreno, type UnitType } from './defs';
import { applySeaNames, haversine, MAP, MS, terrainOf } from './map';
import type { Army, GameState, Generale, Nation, Persona, Province, Ships, Units } from './types';
import { clamp, pick, rand } from './util';
import { mv } from './mods';
import { index } from './index';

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
  roma: ['manipolo', 'mura_pietra'], cartagine: ['quinquereme', 'mercati', 'navigazione'], siracusa: ['assedio', 'quinquereme', 'monetazione'],
  macedonia: ['cavalleria_pesante', 'assedio', 'falange'], egitto: ['filosofia', 'irrigazione', 'quinquereme', 'matematica', 'scienza'],
  seleucidi: ['cavalleria_pesante', 'assedio', 'elefanti', 'amministrazione'], rodi: ['quinquereme', 'mercati'], atene: ['filosofia', 'retorica'],
  epiro: ['cavalleria_pesante', 'elefanti'], pergamo: ['filosofia', 'architettura'], qin: ['ferro', 'tiro_coordinato', 'diritto', 'censimento', 'strade'],
  zhao: ['cavalleria_pesante', 'equitazione'], qi: ['mercati', 'filosofia'], chu: ['ferro'], maurya: ['amministrazione', 'elefanti', 'censimento'],
  xiongnu: ['equitazione', 'arco_composito'], saka: ['equitazione', 'arco_composito'], sarmati: ['cavalleria_pesante'], saba: ['mercati', 'irrigazione'],
};
const STATIC_FLEETS: [string, string, ShipType, number][] = [
  ['cartagine', 'canale_sicilia', 'quinqueremi', 90], ['cartagine', 'mar_sardo', 'triremi', 40], ['roma', 'tirreno', 'triremi', 20],
  ['siracusa', 'ionio', 'quinqueremi', 25], ['egitto', 'egeo_s', 'quinqueremi', 80], ['egitto', 'mare_egizio', 'triremi', 60],
  ['macedonia', 'egeo_n', 'quinqueremi', 50], ['rodi', 'egeo_s', 'quinqueremi', 40], ['seleucidi', 'mare_siriaco', 'triremi', 40],
  ['massalia', 'golfo_leone', 'triremi', 25], ['bisanzio', 'propontide', 'triremi', 20], ['bosforo', 'ponto_n', 'triremi', 15],
  ['atene', 'egeo_c', 'triremi', 20], ['illiri', 'adriatico_s', 'triremi', 30], ['creta', 'egeo_s', 'triremi', 15],
  ['maurya', 'bengala', 'triremi', 30], ['chu', 'cinese_est', 'triremi', 20], ['qi', 'giallo', 'triremi', 20], ['saba', 'eritreo_s', 'triremi', 10],
];

function withPrereqs(ids: string[]) {
  const out = new Set<string>();
  const add = (id: string) => { if (!TECH[id] || out.has(id)) return; for (const r of TECH[id].req) add(r); out.add(id); };
  ids.forEach(add);
  return [...out];
}
function startTechs(s: GameState, n: NationDef): string[] {
  const lvl = START_LEVEL[cultureOf(n.cultura).gruppo] ?? 0;
  const ids: string[] = [...(START_TECH[n.id] ?? [])];
  for (const ramo of ['civile', 'militare'] as const) {
    const t0 = TECHS.filter((t) => t.ramo === ramo && t.tier === 0).map((t) => t.id);
    const t1 = TECHS.filter((t) => t.ramo === ramo && t.tier === 1).map((t) => t.id);
    if (lvl >= 2) ids.push(...t0); else for (let i = 0; i < lvl * 2; i++) ids.push(pick(s, t0));
    for (let i = 0; i < (lvl === 3 ? 3 : lvl === 2 ? 1 : 0); i++) ids.push(pick(s, t1));
  }
  return withPrereqs(ids);
}

export function pickBene(p: { id: string; terreno: Terreno; pop: number }): Bene {
  let h = 0;
  for (let i = 0; i < p.id.length; i++) h = (h * 31 + p.id.charCodeAt(i)) >>> 0;
  const r = (h % 1000) / 1000;
  switch (p.terreno) {
    case 'deserto': return r < 0.45 ? 'lusso' : 'bestiame';
    case 'montagna': return r < 0.5 ? 'ferro' : r < 0.8 ? 'pietra' : 'bestiame';
    case 'colline': return r < 0.35 ? 'lusso' : r < 0.55 ? 'ferro' : r < 0.7 ? 'pietra' : r < 0.85 ? 'bestiame' : 'grano';
    case 'foresta': return r < 0.6 ? 'legname' : r < 0.85 ? 'grano' : 'bestiame';
    case 'giungla': return r < 0.5 ? 'legname' : 'lusso';
    case 'tundra': return r < 0.6 ? 'bestiame' : 'legname';
    default: return r < 0.75 ? 'grano' : 'bestiame';
  }
}

export const FREE = 'nessuno';
// nazione guidata da una persona (in single player: il giocatore; online: tutti i partecipanti)
export function isHuman(s: GameState, id: string) {
  return s.umani ? s.umani.includes(id) : id === s.giocatore;
}

// ——— scenario del 1490: confini dai punti d'ancoraggio, nomi dell'epoca ———
interface Scen { defs: NationDef[]; owners: Record<string, string>; cult: Record<string, string>; names: Record<string, { citta?: string; nome?: string }>; src: Record<string, Nation1490> }
let SCEN_1490: Scen | null = null;
function scen1490(): Scen {
  if (SCEN_1490) return SCEN_1490;
  const owners: Record<string, string> = {};
  for (const p of MAP.provinces) {
    let best = 1, who = '';
    for (const n of NATIONS_1490) for (const [lon, lat, r] of n.anchors) {
      if (Math.abs(lat - p.clat) * 111 > r) continue;
      const d = haversine(lon, lat, p.clon, p.clat) / r;
      if (d < best) { best = d; who = n.id; }
    }
    if (who) owners[p.id] = who;
  }
  const near = (lon: number, lat: number, filter?: (id: string) => boolean) => {
    let best = Infinity, id = '';
    for (const p of MAP.provinces) {
      if (filter && !filter(p.id)) continue;
      const d = haversine(lon, lat, p.clon, p.clat);
      if (d < best) { best = d; id = p.id; }
    }
    return { id, d: best };
  };
  const defs: NationDef[] = [];
  for (const n of NATIONS_1490) {
    if (!Object.values(owners).includes(n.id)) continue;
    const cap = near(n.cap[0], n.cap[1], (id) => owners[id] === n.id).id;
    defs.push({ id: n.id, nome: n.nome, colore: n.colore, governo: n.governo as NationDef['governo'], cultura: n.cultura, capitale: cap, dinastia: n.dinastia, sovrano: n.sovrano, erede: n.erede });
  }
  const names: Scen['names'] = {};
  for (const [lon, lat, citta, nome] of NAMES_1490) {
    const { id, d } = near(lon, lat);
    if (d > 260) continue;
    names[id] ??= {};
    if (!names[id].citta) names[id].citta = citta;
    if (nome && !names[id].nome) names[id].nome = nome;
  }
  SCEN_1490 = { defs, owners, cult: Object.fromEntries(NATIONS_1490.map((n) => [n.id, n.cultura])), names, src: Object.fromEntries(NATIONS_1490.map((n) => [n.id, n])) };
  return SCEN_1490;
}
// tecnologie iniziali nel 1490: tutto fino al livello della nazione, metà del livello stesso (niente navigazione oceanica salvo eccezioni)
function startTechs1490(s: GameState, n: Nation1490): string[] {
  const no = new Set(['nav_oceanica', 'colonie']);
  const ids = TECHS.filter((t) => t.tier < n.livello && !no.has(t.id)).map((t) => t.id);
  for (const t of TECHS) if (t.tier === n.livello && !no.has(t.id) && rand(s) < 0.5) ids.push(t.id);
  return withPrereqs([...ids.filter((id) => TECH[id].req.every((r) => !no.has(r))), ...(n.extra ?? [])]);
}
export function startYearOf(s: GameState) { return s.anno0 ?? START_YEAR; }

export function createState(giocatore: string, seed = Date.now() % 2147483647, scenario = 'punica'): GameState {
  const s: GameState = {
    giorno: 0, seed, giocatore, province: {}, nazioni: {}, armate: [], battaglie: [], guerre: [], eventi: [], log: [], nextId: 1, guerreFuture: [],
    scenario, anno0: scenario === '1490' ? 1490 : START_YEAR,
  };
  const sc = scenario === '1490' ? scen1490() : null;
  if (sc) { s.scoperte = { america: false }; s.nomiMari = SEAS_1490; }
  applySeaNames(s.nomiMari);
  const defs = sc ? sc.defs : [...NATIONS, ...WORLD_NATIONS];
  const owners = new Set(sc ? Object.values(sc.owners) : MAP.provinces.map((p) => p.owner));
  for (const m of MAP.provinces) {
    const own0 = sc ? sc.owners[m.id] ?? FREE : m.owner;
    const owner = defs.some((d) => d.id === own0) ? own0 : FREE;
    const terreno = terrainOf(m.id);
    // nel 1490 la popolazione mondiale è circa due volte e mezzo quella dell'antichità
    const pop = sc ? Math.round(m.pop * (m.clon < -28 ? 2.4 : 2.6)) : m.pop;
    const nm = sc?.names[m.id];
    const p: Province = {
      id: m.id, nome: nm?.nome ?? m.nome, citta: nm?.citta ?? (m.citta || m.nome), owner, controller: owner,
      cultura: sc && owner !== FREE ? sc.cult[owner] : m.cultura, pop, popMax: Math.round(pop * 1.7),
      malcontento: 5, edifici: {}, terreno, costiera: m.seas.length > 0, capitale: false, guarnigione: 0, rivendicazioni: owner === FREE ? [] : [owner],
      bene: 'grano', focus: 'nessuno',
    };
    p.bene = pickBene(p);
    if (owner !== FREE && sc) {
      // città medievali: mura, mercati e porti più diffusi
      if (p.pop >= 300) { p.edifici.mura = 2; p.edifici.mercato = 1; p.edifici.fattorie = 1; }
      else if (p.pop >= 120) { p.edifici.mura = 1; if (rand(s) < 0.5) p.edifici.mercato = 1; }
      if (p.costiera && p.pop >= 80) p.edifici.porto = 1;
    } else if (owner !== FREE) {
      if (p.pop >= 200) { p.edifici.mura = 1; p.edifici.mercato = 1; }
      else if (p.pop >= 120 && rand(s) < 0.5) p.edifici.mura = 1;
      if (p.costiera && ['greca', 'punica', 'fenicia'].includes(p.cultura) && p.pop >= 50) p.edifici.porto = 1;
      if (p.pop >= 150) p.edifici.fattorie = 1;
    }
    s.province[m.id] = p;
  }
  const special: Record<string, Partial<Province['edifici']>> = {
    alessandria: { biblioteca: 2, porto: 2, mura: 2, mercato: 2 }, cartagine: { porto: 2, mura: 3, mercato: 2 },
    rodi: { porto: 2, mura: 2 }, siracusa: { mura: 3, porto: 2 }, attica: { biblioteca: 1, porto: 2, mura: 2 },
    corinto: { mura: 3 }, lazio: { mura: 2 }, siria: { mura: 2, mercato: 2 }, babilonia: { mercato: 2, fattorie: 2 },
    pergamo: { biblioteca: 1, mura: 2 }, bisanzio: { mura: 2, porto: 2 }, lilibeo: { mura: 3, porto: 1 }, massalia: { porto: 2, mura: 2 },
    fenicia: { porto: 2, mura: 2 }, giudea: { tempio: 2, mura: 1 }, menfi: { tempio: 2 }, pataliputra: { mura: 3, mercato: 2, biblioteca: 1 },
    xianyang: { mura: 2, mercato: 1 }, linzi: { mercato: 2, biblioteca: 1 }, handan: { mura: 2 }, meroe: { tempio: 2 }, marib: { mercato: 2 },
  };
  if (!sc) for (const [id, e] of Object.entries(special)) if (s.province[id]) Object.assign(s.province[id].edifici, e);

  // terre libere
  s.nazioni[FREE] = {
    id: FREE, nome: 'Terre libere', colore: '#6b7280', governo: 'tribale', cultura: 'celtica', capitale: '', dinastia: '',
    sovrano: { nome: '—', eta: 30, tratti: [], amm: 0, dip: 0, mil: 0 }, erede: null, regnanti: {}, oro: 0, sapere: 0, stabilita: 50,
    manodopera: 0, stanchezza: 0, tasse: 1, tech: [], ricerca: null, ricercaM: null, progC: 0, progM: 0, quotaMil: 0.4, leggi: {}, leggiDa: {},
    consiglio: {}, famiglia: [], beni: emptyBeni(), opinione: {}, alleati: [], signore: null, tregue: {}, generali: [], prestigio: 0, viva: true,
    elefanti: false, libera: true,
  };

  for (const d of defs) {
    if (!owners.has(d.id)) continue;
    const n: Nation = {
      id: d.id, nome: d.nome, colore: d.colore, governo: d.governo, cultura: d.cultura, capitale: d.capitale, dinastia: d.dinastia,
      sovrano: makePersona(s, d.cultura, d.sovrano.eta, d.sovrano.tratti ?? [], d.sovrano.nome),
      erede: d.erede ? makePersona(s, d.cultura, d.erede.eta, [], d.erede.nome) : null,
      regnanti: {}, oro: 0, sapere: 0, stabilita: 60, manodopera: 0, stanchezza: 0, tasse: 1,
      tech: sc ? startTechs1490(s, sc.src[d.id]) : startTechs(s, d), ricerca: null, ricercaM: null, progC: 0, progM: 0, quotaMil: 0.4,
      leggi: Object.fromEntries(Object.entries(LEGGI).map(([k, v]) => [k, v.default])), leggiDa: {},
      consiglio: { cancelliere: null, tesoriere: null, maresciallo: null, sacerdote: null }, famiglia: [], beni: emptyBeni(),
      opinione: {}, alleati: [], signore: null, tregue: {}, generali: [], prestigio: 0, viva: true,
      elefanti: ELEPHANT_NATIONS.includes(d.id) || (!!sc && ['indiana_m', 'sudest'].includes(d.cultura)),
    };
    if (n.governo === 'oligarchia' || n.governo === 'repubblica' || n.governo === 'lega' || n.governo === 'teocrazia') {
      if (n.governo !== 'teocrazia') n.elezione = 300 + Math.floor(rand(s) * 360);
    } else {
      const base = d.sovrano.nome.replace(/ [IVX]+( .*)?$/, '');
      n.regnanti[base] = romanToInt(d.sovrano.nome.match(/ ([IVX]+)(?: |$)/)?.[1] ?? 'I');
      if (n.erede) n.famiglia.push(n.erede);
    }
    // consiglio iniziale
    for (const r of Object.keys(n.consiglio)) if (rand(s) < 0.6) n.consiglio[r] = makePersona(s, n.cultura, 35 + Math.floor(rand(s) * 25));
    s.nazioni[d.id] = n;
    const own = Object.values(s.province).filter((p) => p.owner === d.id);
    if (!s.province[n.capitale] || s.province[n.capitale].owner !== d.id) n.capitale = own.sort((a, b) => b.pop - a.pop)[0].id;
    s.province[n.capitale].capitale = true;
    if (!special[n.capitale]) { const e = s.province[n.capitale].edifici; e.mura = Math.max(e.mura ?? 0, 2); e.mercato = Math.max(e.mercato ?? 0, 1); e.tempio = 1; }
  }
  for (const p of Object.values(s.province)) p.guarnigione = fortLevel(s, p) * 1500;

  // risorse iniziali e eserciti
  for (const n of Object.values(s.nazioni)) {
    if (n.libera) continue;
    const provs = Object.values(s.province).filter((p) => p.owner === n.id);
    const pop = provs.reduce((a, p) => a + p.pop, 0);
    const mpMax = manpowerMax(s, n.id);
    n.oro = Math.round(60 + pop * 0.06);
    n.manodopera = Math.round(mpMax * 0.5);
    for (const b of BENI_LIST) n.beni[b] = Math.round(pop * (b === 'grano' ? 0.08 : 0.015)) + 20;
    const gens = clamp(Math.round(pop / 600), 1, 4);
    for (let i = 0; i < gens; i++) n.generali.push(makeGenerale(s, n.cultura));
    const men = Math.max(3000, Math.round((mpMax * 0.4) / 1000) * 1000);
    const a = newArmy(s, n.id, n.capitale, composeArmy(n.cultura, men, n.elefanti));
    a.generale = n.generali[0];
    s.armate.push(a);
    if (pop > 800) {
      const second = provs.filter((p) => !p.capitale).sort((x, y) => y.pop - x.pop)[0];
      if (second) {
        const b = newArmy(s, n.id, second.id, composeArmy(n.cultura, Math.round(men * 0.6 / 1000) * 1000, n.elefanti));
        b.generale = n.generali[1] ?? null;
        s.armate.push(b);
      }
    }
  }
  const place = (owner: string, idx: number, loc: string) => {
    const arr = s.armate.filter((a) => a.owner === owner && a.kind === 'terra');
    if (arr[idx] && s.province[loc]) arr[idx].loc = loc;
  };
  if (!sc) {
    place('roma', 1, 'messana'); place('cartagine', 1, 'akragas'); place('macedonia', 1, 'corinto'); place('seleucidi', 1, 'cilicia');
    place('siracusa', 0, 'catana');
  }
  for (const [o, loc, t, n] of sc ? FLEETS_1490 : STATIC_FLEETS) if (s.nazioni[o] && MS[loc]) s.armate.push(newFleet(s, o, loc, { [t]: n }));

  // diplomazia
  for (const [a, b] of sc ? ALLIANCES_1490 : START_ALLIANCES) addAlliance(s, a, b);
  for (const [v, o] of sc ? VASSALS_1490 : START_VASSALS) { if (s.nazioni[v] && s.nazioni[o]) s.nazioni[v].signore = o; }
  // le guerre storiche scoppiano dopo qualche mese: c'è tempo per prepararsi
  if (sc) for (const w of WARS_1490) { if (w.att.every((x) => s.nazioni[x]) && w.dif.every((x) => s.nazioni[x])) s.guerreFuture.push({ giorno: w.giorno, nome: w.nome, att: [...w.att], dif: [...w.dif] }); }
  else {
    const delays: Record<string, number> = { 'Prima guerra punica': 200, 'Guerra cremonidea': 150 };
    for (const w of START_WARS) s.guerreFuture.push({ giorno: delays[w.nome] ?? 180, nome: w.nome, att: [...w.att], dif: [...w.dif] });
  }
  for (const n of Object.values(s.nazioni)) for (const m of Object.values(s.nazioni)) {
    if (n.id === m.id || n.libera || m.libera) continue;
    let o = 0;
    if (n.cultura === m.cultura) o += 10;
    if (n.alleati.includes(m.id)) o += 50;
    if (n.signore === m.id || m.signore === n.id) o += 30;
    if (s.guerreFuture.some((w) => (w.att.includes(n.id) && w.dif.includes(m.id)) || (w.dif.includes(n.id) && w.att.includes(m.id)))) o -= 40;
    n.opinione[m.id] = o;
  }
  if (!sc && s.province.messana) s.province.messana.rivendicazioni.push('cartagine');
  return s;
}

export function emptyBeni(): Record<Bene, number> {
  return Object.fromEntries(BENI_LIST.map((b) => [b, 0])) as Record<Bene, number>;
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
  if (A?.libera || B?.libera) return false;
  if (A?.ribelle || B?.ribelle) return true;
  return s.guerre.some((w) => (w.att.includes(a) && w.dif.includes(b)) || (w.dif.includes(a) && w.att.includes(b)));
}
export function enemiesOf(s: GameState, id: string): string[] {
  const out = new Set<string>();
  for (const w of warsOf(s, id)) for (const e of w.att.includes(id) ? w.dif : w.att) out.add(e);
  return [...out];
}

export function fortLevel(_s: GameState, p: Province) {
  return (p.edifici.mura ?? 0) + (p.capitale ? 1 : 0);
}

export function manpowerMax(s: GameState, id: string) {
  const n = s.nazioni[id];
  let tot = 0;
  for (const p of index(s).owner.get(id) ?? []) {
    const mob = cultureOf(p.cultura).mobilitazione * (p.cultura === n.cultura ? 1 : 0.6);
    tot += p.pop * 1000 * mob * (1 + 0.2 * (p.edifici.caserma ?? 0)) * (p.focus === 'leva' ? 1.4 : 1);
  }
  tot *= Math.max(0.2, 1 + mv(n, 'manodopera'));
  return Math.round(tot);
}
