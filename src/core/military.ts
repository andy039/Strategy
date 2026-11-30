// Movimento, battaglie terrestri e navali, assedi, logoramento.
import { CULTURES, cultureOf, SHIPS, TATTICHE, TACTIC_MATRIX, TERRAIN, UNITS, UNIT_GENERIC, type ShipType, type Tattica, type Terreno, type UnitType } from './defs';
import { coastSeas, distanceKm, inAmerica, isSea, landNeighbors, MP, MS, SEA_NAME, seaCoasts, seaNeighbors } from './map';
import { log } from './log';
import { invalidateIndex } from './index';
import { mu, mv, unlockedTactics } from './mods';
import { atWar, fortLevel, isHuman } from './state';
import type { Army, Battle, BattleSide, GameState, Nation, Province, Units } from './types';
import { addUnits, armySpeed, clamp, fmtMen, pick, rand, totalMen, totalShips } from './util';

// ——— Accesso e grafo ———
export function sameSide(s: GameState, a: string, b: string) {
  if (a === b) return true;
  const A = s.nazioni[a], B = s.nazioni[b];
  if (!A || !B) return false;
  if (A.alleati.includes(b) || A.signore === b || B.signore === a) return true;
  if (A.signore && A.signore === B.signore) return true;
  return false;
}
export function canEnter(s: GameState, nation: string, id: string) {
  // prima della scoperta il Vecchio Mondo non conosce le Americhe (e viceversa)
  if (s.scoperte && !s.scoperte.america) {
    const n = s.nazioni[nation];
    if (n && !n.ribelle && inAmerica(id) !== inAmerica(n.capitale || id)) return false;
  }
  if (isSea(id)) return true;
  const p = s.province[id];
  if (!p) return false;
  if (s.nazioni[nation]?.ribelle) return true;
  if (p.owner === nation || p.controller === nation) return true;
  if (s.nazioni[p.owner]?.libera) return true;
  if (sameSide(s, nation, p.owner) || sameSide(s, nation, p.controller)) return true;
  return atWar(s, nation, p.owner) || atWar(s, nation, p.controller);
}
export function isFriendlyTerritory(s: GameState, nation: string, id: string) {
  const p = s.province[id];
  if (!p) return false;
  return p.controller === nation || sameSide(s, nation, p.controller);
}

export function edgeDays(s: GameState, a: Army, from: string, to: string): number {
  if (a.kind === 'mare') {
    let v = Infinity;
    for (const [t, n] of Object.entries(a.ships)) if ((n ?? 0) > 0) v = Math.min(v, SHIPS[t as ShipType].velocita);
    if (!isFinite(v)) v = 60;
    return Math.max(1, distanceKm(from, to) / v);
  }
  const fs = isSea(from), ts = isSea(to);
  if (fs && ts) return Math.max(1, distanceKm(from, to) / 60);
  if (!fs && ts) return 3 + distanceKm(from, to) / 60;
  if (fs && !ts) return 2 + distanceKm(from, to) / 60;
  const n = s.nazioni[a.owner];
  let v = armySpeed(a) * TERRAIN[s.province[to].terreno].movimento;
  v *= 1 + mv(n, 'movimento') * (isFriendlyTerritory(s, a.owner, to) ? 1 : 0.5);
  if (a.generale?.tratto === 'veloce') v *= 1.15;
  const e = landNeighbors(from).find((x) => x.to === to);
  let d = distanceKm(from, to) / v;
  if (e?.fiume) d += 1.5;
  if (e?.stretto) d += 2;
  return Math.max(1.5, d);
}

function neighborsFor(s: GameState, a: Army, id: string): string[] {
  if (a.kind === 'mare') return isSea(id) ? seaNeighbors(id) : coastSeas(id);
  if (isSea(id)) return [...seaNeighbors(id), ...seaCoasts(id).filter((p) => canEnter(s, a.owner, p))];
  return [...landNeighbors(id).map((n) => n.to).filter((p) => canEnter(s, a.owner, p)), ...coastSeas(id)];
}

export function findPath(s: GameState, a: Army, target: string): string[] | null {
  const start = a.loc;
  if (start === target) return [];
  if (a.kind === 'mare' && !isSea(target)) return null;
  const dist = new Map<string, number>([[start, 0]]);
  const prev = new Map<string, string>();
  const open = new MinHeap<string>();
  open.push(0, start);
  const seen = new Set<string>();
  while (open.size) {
    const [d, u] = open.pop()!;
    if (seen.has(u)) continue;
    seen.add(u);
    if (u === target) break;
    for (const v of neighborsFor(s, a, u)) {
      if (seen.has(v)) continue;
      let w = edgeDays(s, a, u, v);
      if (a.kind === 'terra' && isSea(v)) w *= 1.25;
      const nd = d + w;
      if (nd < (dist.get(v) ?? Infinity)) { dist.set(v, nd); prev.set(v, u); open.push(nd, v); }
    }
  }
  if (!prev.has(target)) return null;
  const path: string[] = [];
  for (let c = target; c !== start; c = prev.get(c)!) path.unshift(c);
  return path;
}

export function orderMove(s: GameState, a: Army, target: string): boolean {
  if (a.battaglia || a.ritirata > 0) return false;
  const p = findPath(s, a, target);
  if (!p) return false;
  const sameFirst = a.path.length && p.length && a.path[0] === p[0];
  a.path = p;
  if (!sameFirst) { a.progress = 0; a.edgeDays = p.length ? edgeDays(s, a, a.loc, p[0]) : 0; }
  a.assalto = false;
  return true;
}
export function pathDays(s: GameState, a: Army) {
  let t = a.edgeDays - a.progress, prev = a.path[0];
  for (let i = 1; i < a.path.length; i++) { t += edgeDays(s, a, prev, a.path[i]); prev = a.path[i]; }
  return a.path.length ? Math.ceil(t) : 0;
}

// ——— Statistiche effettive delle unità ———
export interface Eff { urto: number; tiro: number; difesa: number; morale: number; aggiramento: number; inseguimento: number }
export function eff(n: Nation | undefined, t: UnitType, terreno: Terreno): Eff {
  const base = UNITS[t];
  const c = cultureOf(n?.cultura ?? 'greca');
  const m = c.mod[t] ?? {};
  const e: Eff = {
    urto: base.urto * (m.urto ?? 1),
    tiro: m.tiro ?? base.tiro, difesa: base.difesa * (m.difesa ?? 1), morale: base.morale * (m.morale ?? 1),
    aggiramento: m.aggiramento ?? base.aggiramento, inseguimento: m.inseguimento ?? base.inseguimento,
  };
  let tm = TERRAIN[terreno].mod[t] ?? 1;
  if (t === 'pesante' && n?.tech.includes('manipolo') && tm < 1) tm = 1 - (1 - tm) / 2;
  e.urto *= tm * (1 + mu(n, 'urto', t));
  e.difesa *= 1 + mu(n, 'difesa', t);
  e.tiro = e.tiro * (1 + mu(n, 'tiro', t)) + (t === 'cavalleria' ? mu(n, 'tiro', t) * 0.5 : 0);
  e.morale *= 1 + mv(n, 'morale');
  return e;
}
// nomi delle truppe secondo le tecnologie raggiunte (dalla più moderna alla più antica)
const ERA_UNIT: Partial<Record<UnitType, [string, string][]>> = {
  pesante: [['forze_speciali', 'Fanteria meccanizzata'], ['fucile_retrocarica', 'Fanteria'], ['fucile_baionetta', 'Fanteria di linea'], ['moschetto', 'Moschettieri'], ['tercio', 'Tercios'], ['svizzeri', 'Picchieri']],
  leggera: [['forze_speciali', 'Forze speciali'], ['fucile_retrocarica', 'Bersaglieri'], ['fucile_baionetta', 'Cacciatori'], ['archibugio', 'Schermagliatori']],
  tiratori: [['missili', 'Lanciamissili'], ['mitragliatrice', 'Mitraglieri'], ['moschetto', 'Fucilieri'], ['archibugio', 'Archibugieri']],
  cavalleria: [['elicotteri', 'Elicotteri d’assalto'], ['guerra_lampo', 'Fanteria motorizzata'], ['dragoni', 'Dragoni']],
  catafratti: [['carro_armato', 'Carri armati'], ['fucile_baionetta', 'Corazzieri'], ['armatura_piastre', 'Cavalieri in armatura']],
  macchine: [['missili', 'Batterie missilistiche'], ['artiglieria_pesante', 'Artiglieria pesante'], ['artiglieria_campo', 'Cannoni'], ['bombarde', 'Bombarde']],
};
const ERA_SHIP: Record<string, [string, string][]> = {
  triremi: [['missili', 'Cacciatorpediniere'], ['corazzata', 'Incrociatori'], ['vascello_linea', 'Fregate'], ['nav_oceanica', 'Caravelle'], ['caracca', 'Galee']],
  quinqueremi: [['portaerei', 'Portaerei'], ['corazzata', 'Corazzate'], ['vascello_linea', 'Vascelli di linea'], ['galeone', 'Galeoni'], ['caracca', 'Caracche']],
};
export function unitName(n: Nation | undefined, t: UnitType) {
  for (const [tech, nome] of ERA_UNIT[t] ?? []) if (n?.tech.includes(tech)) return nome;
  return CULTURES[n?.cultura ?? '']?.nomi[t] ?? UNIT_GENERIC[t];
}
export function shipName(n: Nation | undefined, t: ShipType) {
  for (const [tech, nome] of ERA_SHIP[t] ?? []) if (n?.tech.includes(tech)) return nome;
  return SHIPS[t].nome;
}
export function armyStrength(s: GameState, a: Army, terreno: Terreno = 'pianura') {
  const n = s.nazioni[a.owner];
  if (a.kind === 'mare') return navalStrength(s, a);
  let p = 0;
  for (const [t, m] of Object.entries(a.units)) {
    const e = eff(n, t as UnitType, terreno);
    p += (m ?? 0) * (e.urto * 0.6 + e.difesa * 0.4 + e.tiro * 0.3);
  }
  return p * (0.5 + 0.5 * a.morale) * (1 + 0.06 * (a.generale?.abilita ?? 0));
}
function navalStrength(s: GameState, a: Army) {
  const n = s.nazioni[a.owner];
  let p = 0;
  for (const [t, m] of Object.entries(a.ships)) p += (m ?? 0) * SHIPS[t as ShipType].forza;
  p *= 1 + mv(n, 'navale');
  return p * (0.5 + 0.5 * a.morale) * (1 + 0.05 * (a.generale?.abilita ?? 0));
}

// ——— Movimento giornaliero ———
export function moveArmies(s: GameState) {
  for (const a of s.armate) {
    if (a.ritirata > 0) a.ritirata--;
    if (a.battaglia || !a.path.length) continue;
    if (a.assalto) a.assalto = false;
    a.progress += 1;
    if (a.progress >= a.edgeDays) {
      const prev = a.loc;
      a.loc = a.path.shift()!;
      a.progress = 0;
      a.edgeDays = a.path.length ? edgeDays(s, a, a.loc, a.path[0]) : 0;
      (a as Army & { _from?: string })._from = prev;
      // nemico presente? fermati e combatti
      if (!a.ritirata && s.armate.some((b) => b.loc === a.loc && b.kind === a.kind && b.id !== a.id && atWar(s, a.owner, b.owner) && !b.ritirata)) {
        a.path = [];
      }
      // il percorso può diventare impossibile (pace, cambio di controllo)
      if (a.path.length && !canEnter(s, a.owner, a.path[0]) && a.kind === 'terra') a.path = [];
    }
  }
}

// ——— Battaglie ———
function hostileGroups(s: GameState, all: Army[], kind: 'terra' | 'mare') {
  const here = all.filter((a) => a.kind === kind && !a.ritirata && !a.battaglia && (kind === 'mare' ? totalShips(a) > 0 : totalMen(a.units) > 0));
  if (here.length < 2) return null;
  for (let i = 0; i < here.length; i++) for (let j = i + 1; j < here.length; j++) {
    if (atWar(s, here[i].owner, here[j].owner)) return [here[i], here[j]] as const;
  }
  return null;
}

export function startBattles(s: GameState) {
  // unisciti a battaglie esistenti
  for (const b of s.battaglie) {
    for (const a of s.armate) {
      if (a.loc !== b.loc || a.battaglia || a.ritirata || (a.kind === 'mare') !== b.navale) continue;
      if (a.kind === 'mare' ? totalShips(a) <= 0 : totalMen(a.units) <= 0) continue;
      const aSide = !atWar(s, a.owner, b.a.nazione) && atWar(s, a.owner, b.d.nazione);
      const dSide = !atWar(s, a.owner, b.d.nazione) && atWar(s, a.owner, b.a.nazione);
      if (aSide) { b.a.armate.push(a.id); a.battaglia = b.id; a.path = []; b.a.iniziale += a.kind === 'mare' ? totalShips(a) : totalMen(a.units); b.log.push(`Giorno ${b.giorno + 1}: rinforzi per ${s.nazioni[a.owner].nome}: ${a.nome}.`); }
      else if (dSide) { b.d.armate.push(a.id); a.battaglia = b.id; a.path = []; b.d.iniziale += a.kind === 'mare' ? totalShips(a) : totalMen(a.units); b.log.push(`Giorno ${b.giorno + 1}: rinforzi per ${s.nazioni[a.owner].nome}: ${a.nome}.`); }
    }
  }
  const byLoc = new Map<string, Army[]>();
  for (const a of s.armate) (byLoc.get(a.loc) ?? byLoc.set(a.loc, []).get(a.loc)!).push(a);
  for (const [node, all] of byLoc) {
    if (all.length < 2) continue;
    for (const kind of ['terra', 'mare'] as const) {
      if (kind === 'terra' && isSea(node)) continue;
      if (s.battaglie.some((b) => b.loc === node && b.navale === (kind === 'mare'))) continue;
      const g = hostileGroups(s, all, kind);
      if (!g) continue;
      let [x, y] = g;
      // l'attaccante è chi si trova fuori dal proprio territorio o è arrivato per ultimo
      const p = s.province[node];
      if (p && (p.controller === x.owner || sameSide(s, x.owner, p.controller))) [x, y] = [y, x];
      createBattle(s, node, kind === 'mare', x, y);
    }
  }
}

function createBattle(s: GameState, node: string, navale: boolean, x: Army, y: Army) {
  const id = s.nextId++;
  const mk = (leader: Army, enemy: Army): BattleSide => {
    const armate = s.armate.filter((a) => a.loc === node && a.kind === leader.kind && !a.battaglia && !a.ritirata
      && !atWar(s, a.owner, leader.owner) && atWar(s, a.owner, enemy.owner));
    for (const a of armate) { a.battaglia = id; a.path = []; }
    const tot = armate.reduce((t, a) => t + (navale ? totalShips(a) : totalMen(a.units)), 0);
    const mor = armate.reduce((t, a) => t + a.morale * (navale ? totalShips(a) : totalMen(a.units)), 0) / Math.max(1, tot);
    return { nazione: leader.owner, armate: armate.map((a) => a.id), tattica: 'assalto', iniziale: tot, perdite: 0, moraleIniz: mor };
  };
  const A = mk(x, y), D = mk(y, x);
  const from = (x as Army & { _from?: string })._from;
  const fiume = !navale && from ? landNeighbors(from).find((n) => n.to === node)?.fiume : undefined;
  const b: Battle = { id, loc: node, navale, giorno: 0, inizio: s.giorno, a: A, d: D, fiume, log: [], fase: navale ? 'Manovre' : 'Schermaglie' };
  if (!navale) {
    b.a.tattica = chooseTactic(s, b, 'a');
    b.d.tattica = chooseTactic(s, b, 'd');
  }
  const luogo = navale ? SEA_NAME[node] : s.province[node].nome;
  const na = s.nazioni[x.owner].nome, nd = s.nazioni[y.owner].nome;
  b.log.push(navale
    ? `Le flotte di ${na} e ${nd} si scontrano nel ${luogo}.`
    : `${na} attacca ${nd} a ${luogo}${fiume ? `, guadando il ${fiume}` : ''}. Terreno: ${TERRAIN[s.province[node].terreno].nome.toLowerCase()}.`);
  if (!navale) b.log.push(`Tattiche: ${na} sceglie «${TATTICHE[b.a.tattica].nome}», ${nd} risponde con «${TATTICHE[b.d.tattica].nome}».`);
  s.battaglie.push(b);
  log(s, `${navale ? `Battaglia navale nel ${luogo}` : `Battaglia di ${luogo}`}: ${na} contro ${nd}.`, 'battaglia', node, [x.owner, y.owner]);
}

function sideArmies(s: GameState, side: BattleSide) {
  return side.armate.map((id) => s.armate.find((a) => a.id === id)!).filter(Boolean);
}
function sideUnits(arms: Army[]): Units {
  const u: Units = {};
  for (const a of arms) addUnits(u, a.units);
  return u;
}
function sideMorale(arms: Army[], navale: boolean) {
  const w = arms.map((a) => (navale ? totalShips(a) : totalMen(a.units)));
  const t = w.reduce((x, y) => x + y, 0);
  return t ? arms.reduce((m, a, i) => m + a.morale * w[i], 0) / t : 0;
}
function bestGeneral(arms: Army[]) {
  let g = null as Army['generale'];
  for (const a of arms) if (a.generale && (!g || a.generale.abilita > g.abilita)) g = a.generale;
  return g;
}

function chooseTactic(s: GameState, b: Battle, side: 'a' | 'd'): Tattica {
  const mine = sideArmies(s, b[side]), theirs = sideArmies(s, b[side === 'a' ? 'd' : 'a']);
  const forced = mine.find((a) => a.tattica !== 'auto')?.tattica;
  if (forced && forced !== 'auto' && unlockedTactics(s.nazioni[mine[0]?.owner]).includes(forced)) return forced;
  const u = sideUnits(mine), e = sideUnits(theirs);
  const cav = (u.cavalleria ?? 0) + (u.catafratti ?? 0), ecav = (e.cavalleria ?? 0) + (e.catafratti ?? 0);
  const men = totalMen(u), emen = totalMen(e);
  const ranged = (u.tiratori ?? 0) + (u.leggera ?? 0) * 0.4;
  const terreno = s.province[b.loc].terreno;
  const g = bestGeneral(mine);
  const skill = g?.abilita ?? 1;
  let t: Tattica = 'assalto';
  if (cav > ecav * 1.5 && cav > men * 0.15 && ['pianura', 'deserto'].includes(terreno)) t = 'accerchiamento';
  else if (men < emen * 0.8 && (side === 'd' || ['colline', 'montagna', 'foresta'].includes(terreno))) t = 'difesa';
  else if (ranged > men * 0.3) t = 'schermaglia';
  else if (cav > men * 0.3 && rand(s) < 0.4) t = 'finta';
  if (g?.tratto === 'cauto' && t === 'assalto') t = 'difesa';
  // un generale abile prevede la mossa avversaria
  const avail = unlockedTactics(s.nazioni[mine[0]?.owner]);
  if (!avail.includes(t)) t = men < emen * 0.8 ? 'difesa' : 'assalto';
  if (rand(s) < skill / 9) {
    const other = side === 'a' ? b.d.tattica : b.a.tattica;
    let best: Tattica = t, bv = TACTIC_MATRIX[t][other] ?? 1;
    for (const c of avail) {
      const v = TACTIC_MATRIX[c][other] ?? 1;
      if (c === 'accerchiamento' && cav < ecav) continue;
      if (v > bv) { bv = v; best = c; }
    }
    t = best;
  }
  return t;
}

interface Lines { flank: Units; center: Units; ranged: Units }
function deploy(u: Units, terreno: Terreno, gen: number): Lines {
  const F = TERRAIN[terreno].fronte * (1 + 0.05 * gen);
  const flankCap = F * 0.4;
  const flank: Units = {}, center: Units = {}, ranged: Units = {};
  let fl = 0, ce = 0;
  const put = (dst: Units, t: UnitType, n: number) => { dst[t] = (dst[t] ?? 0) + n; };
  for (const t of ['catafratti', 'cavalleria'] as UnitType[]) {
    const n = u[t] ?? 0, k = Math.min(n, Math.max(0, flankCap - fl));
    if (k > 0) { put(flank, t, k); fl += k; }
    if (n - k > 0) { put(center, t, n - k); ce += n - k; }
  }
  const rough = ['montagna', 'foresta', 'colline'].includes(terreno);
  for (const t of ['elefanti', 'pesante', 'leggera'] as UnitType[]) {
    let n = u[t] ?? 0;
    if (t === 'leggera' && rough) { const k = Math.min(n, Math.max(0, flankCap - fl)); if (k > 0) { put(flank, t, k); fl += k; n -= k; } }
    const k = Math.min(n, Math.max(0, F - ce));
    if (k > 0) { put(center, t, k); ce += k; }
  }
  for (const t of ['tiratori', 'macchine'] as UnitType[]) if (u[t]) put(ranged, t, Math.min(u[t]!, F * 0.6));
  return { flank, center, ranged };
}

function applyLosses(s: GameState, arms: Army[], group: Units, loss: number) {
  const tot = totalMen(group);
  if (tot <= 0 || loss <= 0) return 0;
  loss = Math.min(loss, tot * 0.9);
  let done = 0;
  for (const [t, n] of Object.entries(group)) {
    const share = (loss * (n ?? 0)) / tot;
    const owners = arms.filter((a) => (a.units[t as UnitType] ?? 0) > 0);
    const ot = owners.reduce((x, a) => x + (a.units[t as UnitType] ?? 0), 0);
    for (const a of owners) {
      const k = Math.min(a.units[t as UnitType]!, (share * a.units[t as UnitType]!) / ot);
      a.units[t as UnitType]! -= k;
      done += k;
    }
  }
  return done;
}

const K = 0.06;
export function battleDay(s: GameState, b: Battle) {
  if (b.navale) return navalDay(s, b);
  const p = s.province[b.loc];
  const terreno = p.terreno;
  const A = sideArmies(s, b.a), D = sideArmies(s, b.d);
  const uA = sideUnits(A), uD = sideUnits(D);
  const nA = s.nazioni[b.a.nazione], nD = s.nazioni[b.d.nazione];
  const gA = bestGeneral(A), gD = bestGeneral(D);
  const mA = sideMorale(A, false), mD = sideMorale(D, false);
  const lA = deploy(uA, terreno, gA?.abilita ?? 0), lD = deploy(uD, terreno, gD?.abilita ?? 0);
  const skirm = b.a.tattica === 'schermaglia' || b.d.tattica === 'schermaglia' ? 3 : 1;
  const inSkirm = b.giorno < skirm;
  b.fase = inSkirm ? 'Schermaglie' : b.giorno < skirm + 2 ? 'Mischia' : 'Battaglia campale';

  const power = (lines: Lines, n: Nation, tact: Tattica, enemyTact: Tattica, gen: Army['generale'], morale: number, attacker: boolean) => {
    let shock = 0, tir = 0, flank = 0, agg = 0, ins = 0, elef = 0;
    for (const [t, m] of Object.entries(lines.center)) { const e = eff(n, t as UnitType, terreno); shock += (m ?? 0) * e.urto; tir += (m ?? 0) * e.tiro * 0.5; if (t === 'elefanti') elef += m ?? 0; }
    for (const [t, m] of Object.entries(lines.flank)) { const e = eff(n, t as UnitType, terreno); flank += (m ?? 0) * e.urto * (1 + 0.3 * e.aggiramento); agg += (m ?? 0) * e.aggiramento; ins += (m ?? 0) * e.inseguimento; }
    for (const [t, m] of Object.entries(lines.ranged)) { const e = eff(n, t as UnitType, terreno); tir += (m ?? 0) * e.tiro; }
    let mult = (1 + 0.06 * ((gen?.abilita ?? 0) + mv(n, 'generale'))) * (TACTIC_MATRIX[tact][enemyTact] ?? 1) * (0.55 + 0.45 * morale);
    if (n.sovrano.tratti.includes('audace')) mult *= 1.05;
    if (tact === 'assalto') shock *= 1.2;
    if (tact === 'difesa') shock *= 0.85;
    if (tact === 'schermaglia') { tir *= 1.5; shock *= 0.8; }
    if (tact === 'accerchiamento') flank *= 1.35;
    if (attacker && b.fiume && b.giorno < 2) shock *= 0.75;
    if (inSkirm) { shock *= 0.3; flank *= 0.5; } else tir *= 0.45;
    return { shock, tir, flank, agg, ins, elef, mult };
  };
  const PA = power(lA, nA, b.a.tattica, b.d.tattica, gA, mA, true);
  const PD = power(lD, nD, b.d.tattica, b.a.tattica, gD, mD, false);
  const dice = () => 0.75 + rand(s) * 0.5;

  const defense = (lines: Lines, n: Nation, tact: Tattica, gen: Army['generale'], defender: boolean) => {
    const calc = (g: Units) => {
      let d = 0, m = 0;
      for (const [t, k] of Object.entries(g)) { d += (k ?? 0) * eff(n, t as UnitType, terreno).difesa; m += k ?? 0; }
      return m ? d / m : 1;
    };
    let bonus = 1 + (defender ? TERRAIN[terreno].difesa : 0) + (tact === 'difesa' ? 0.25 : 0) + (tact === 'assalto' ? -0.1 : 0);
    if (gen?.tratto === 'cauto' || n.sovrano.tratti.includes('prudente')) bonus += 0.05;
    return { c: calc({ ...lines.center, ...lines.ranged }) * bonus, f: calc(lines.flank) * bonus };
  };
  const DA = defense(lA, nA, b.a.tattica, gA, false), DD = defense(lD, nD, b.d.tattica, gD, true);

  // ali
  const flankRes = (X: typeof PA, Y: typeof PA) => {
    if (X.flank <= Y.flank * 1.3 || X.flank < 500) return 0;
    return Math.min(0.6, ((X.flank - 1.3 * Y.flank) / (Y.shock + Y.tir + 1000)) * 1.5);
  };
  const envA = inSkirm ? 0 : flankRes(PA, PD), envD = inSkirm ? 0 : flankRes(PD, PA);

  const dA = dice(), dD = dice();
  const toDcenter = ((PA.shock * (1 + envA) + PA.tir) * PA.mult * dA * K) / DD.c;
  const toDflank = (PA.flank * PA.mult * dA * K * 0.8) / DD.f;
  const toAcenter = ((PD.shock * (1 + envD) + PD.tir) * PD.mult * dD * K) / DA.c;
  const toAflank = (PD.flank * PD.mult * dD * K * 0.8) / DA.f;

  const before = { a: totalMen(uA), d: totalMen(uD) };
  let lossD = applyLosses(s, D, { ...lD.center, ...lD.ranged }, toDcenter) + applyLosses(s, D, lD.flank, toDflank);
  let lossA = applyLosses(s, A, { ...lA.center, ...lA.ranged }, toAcenter) + applyLosses(s, A, lA.flank, toAflank);

  // elefanti imbizzarriti
  const panic = (arms: Army[], P: typeof PA, mor: number, nome: string) => {
    if (P.elef > 0 && mor < 0.5 && rand(s) < 0.25) {
      const l = applyLosses(s, arms, sideUnits(arms), P.elef * 0.4);
      b.log.push(`Giorno ${b.giorno + 1}: gli elefanti di ${nome}, feriti e terrorizzati, si rivoltano contro le proprie linee!`);
      for (const a of arms) a.morale = Math.max(0, a.morale - 0.06);
      return l;
    }
    return 0;
  };
  lossA += panic(A, PA, mA, nA.nome);
  lossD += panic(D, PD, mD, nD.nome);

  // morale
  const moraleStat = (u: Units, n: Nation) => {
    let m = 0, t = 0;
    for (const [k, v] of Object.entries(u)) { m += (v ?? 0) * eff(n, k as UnitType, terreno).morale; t += v ?? 0; }
    return t ? m / t : 1;
  };
  const mLoss = (loss: number, men: number, stat: number, envBy: number, tact: Tattica, enemy: typeof PA, gen: Army['generale']) => {
    let x = ((loss / Math.max(1, men)) * 2.4) / stat + envBy * 0.09 + (enemy.elef > 0 && !inSkirm ? 0.02 : 0);
    if (tact === 'difesa') x *= 0.85;
    if (gen?.tratto === 'carismatico') x *= 0.85;
    return x;
  };
  const dmA = mLoss(lossA, before.a, moraleStat(uA, nA), envD, b.a.tattica, PD, gA);
  const dmD = mLoss(lossD, before.d, moraleStat(uD, nD), envA, b.d.tattica, PA, gD);
  for (const a of A) a.morale = Math.max(0, a.morale - dmA);
  for (const a of D) a.morale = Math.max(0, a.morale - dmD);
  b.a.perdite += lossA; b.d.perdite += lossD;
  b.ultimo = { a: lossA, d: lossD, moraleA: sideMorale(A, false), moraleD: sideMorale(D, false) };

  // cronaca
  const g = b.giorno + 1;
  if (inSkirm && (PA.tir > 500 || PD.tir > 500)) {
    const who = PA.tir > PD.tir ? nA : nD;
    b.log.push(`Giorno ${g}: una pioggia di dardi da ${who.nome} (${unitName(who, 'tiratori').toLowerCase()}) bersaglia le linee nemiche.`);
  }
  if (envA > 0.05) b.log.push(`Giorno ${g}: la cavalleria di ${nA.nome} (${unitName(nA, 'cavalleria').toLowerCase()}) travolge l’ala nemica e piomba sul fianco del centro!`);
  if (envD > 0.05) b.log.push(`Giorno ${g}: la cavalleria di ${nD.nome} (${unitName(nD, 'cavalleria').toLowerCase()}) aggira lo schieramento avversario!`);
  if (!inSkirm && (PA.elef > 0 || PD.elef > 0) && rand(s) < 0.4) b.log.push(`Giorno ${g}: gli elefanti caricano, seminando il panico tra le prime file.`);
  b.log.push(`Giorno ${g}: perdite ${nA.nome} ${fmtMen(lossA)}, ${nD.nome} ${fmtMen(lossD)}.`);

  b.giorno++;
  const mA2 = sideMorale(A, false), mD2 = sideMorale(D, false);
  const restA = A.reduce((t, a) => t + totalMen(a.units), 0), restD = D.reduce((t, a) => t + totalMen(a.units), 0);
  const brokeA = mA2 <= 0.15 || restA < b.a.iniziale * 0.12;
  const brokeD = mD2 <= 0.15 || restD < b.d.iniziale * 0.12;
  if (brokeA || brokeD) {
    const loserSide = brokeA && brokeD ? (mA2 < mD2 ? 'a' : 'd') : brokeA ? 'a' : 'd';
    endBattle(s, b, loserSide === 'a' ? 'd' : 'a', loserSide === 'a' ? PD : PA);
  } else if (b.giorno >= 12) {
    b.log.push('Nessuno dei due eserciti riesce a prevalere: l’attaccante si ritira.');
    endBattle(s, b, 'd', PD, true);
  }
}

function navalDay(s: GameState, b: Battle) {
  const A = sideArmies(s, b.a), D = sideArmies(s, b.d);
  const nA = s.nazioni[b.a.nazione], nD = s.nazioni[b.d.nazione];
  const pa = A.reduce((t, a) => t + navalStrength(s, a), 0), pd = D.reduce((t, a) => t + navalStrength(s, a), 0);
  const sink = (arms: Army[], dmg: number) => {
    const tot = arms.reduce((t, a) => t + totalShips(a), 0);
    let done = 0;
    for (const a of arms) for (const [t, n] of Object.entries(a.ships)) {
      const k = Math.min(n ?? 0, (dmg * (n ?? 0)) / Math.max(1, tot) / SHIPS[t as ShipType].forza);
      a.ships[t as ShipType] = (n ?? 0) - k; done += k;
    }
    return done;
  };
  const before = { a: A.reduce((t, a) => t + totalShips(a), 0), d: D.reduce((t, a) => t + totalShips(a), 0) };
  const lossD = sink(D, pa * 0.07 * (0.7 + rand(s) * 0.6));
  const lossA = sink(A, pd * 0.07 * (0.7 + rand(s) * 0.6));
  for (const a of A) a.morale = Math.max(0, a.morale - (lossA / Math.max(1, before.a)) * 2.2);
  for (const a of D) a.morale = Math.max(0, a.morale - (lossD / Math.max(1, before.d)) * 2.2);
  b.a.perdite += lossA; b.d.perdite += lossD;
  b.ultimo = { a: lossA, d: lossD, moraleA: sideMorale(A, true), moraleD: sideMorale(D, true) };
  b.giorno++;
  b.fase = b.giorno < 2 ? 'Speronamenti' : 'Abbordaggi';
  if (nA.tech.includes('corvo') && rand(s) < 0.3) b.log.push(`Giorno ${b.giorno}: i corvi di ${nA.nome} agganciano le navi nemiche, i fanti salgono all’abbordaggio!`);
  b.log.push(`Giorno ${b.giorno}: navi perdute — ${nA.nome} ${Math.round(lossA)}, ${nD.nome} ${Math.round(lossD)}.`);
  const mA2 = sideMorale(A, true), mD2 = sideMorale(D, true);
  const brokeA = mA2 <= 0.2 || before.a - lossA < 1, brokeD = mD2 <= 0.2 || before.d - lossD < 1;
  if (brokeA || brokeD) endBattle(s, b, brokeA && !brokeD ? 'd' : brokeD && !brokeA ? 'a' : mA2 > mD2 ? 'a' : 'd', null);
  else if (b.giorno >= 6) endBattle(s, b, 'd', null, true);
}

function retreatTarget(s: GameState, a: Army): string | null {
  const opts = a.kind === 'mare' ? seaNeighbors(a.loc) : isSea(a.loc) ? seaCoasts(a.loc) : landNeighbors(a.loc).map((n) => n.to);
  const hostileHere = (id: string) => s.armate.some((x) => x.loc === id && atWar(s, x.owner, a.owner) && (x.kind === a.kind));
  const ok = opts.filter((id) => !hostileHere(id) && (a.kind === 'mare' || isSea(id) || isFriendlyTerritory(s, a.owner, id)));
  if (ok.length) return pick(s, ok);
  const any = opts.filter((id) => !hostileHere(id) && (isSea(id) || canEnter(s, a.owner, id)));
  if (any.length) return pick(s, any);
  if (a.kind === 'terra' && !isSea(a.loc)) {
    const sea = coastSeas(a.loc).filter((id) => !hostileHere(id));
    if (sea.length) return pick(s, sea);
  }
  return null;
}

function endBattle(s: GameState, b: Battle, winner: 'a' | 'd', Pw: { ins: number } | null, stallo = false) {
  const loser = winner === 'a' ? 'd' : 'a';
  const W = sideArmies(s, b[winner]), L = sideArmies(s, b[loser]);
  const nW = s.nazioni[b[winner].nazione], nL = s.nazioni[b[loser].nazione];
  const luogo = b.navale ? `navale nel ${SEA_NAME[b.loc]}` : `di ${s.province[b.loc].nome}`;
  // inseguimento
  if (!b.navale && !stallo && Pw) {
    const lu = sideUnits(L);
    const extra = Math.min(totalMen(lu) * 0.4, Pw.ins * 0.3 + totalMen(lu) * 0.05);
    applyLosses(s, L, lu, extra);
    b[loser].perdite += extra;
    if (extra > 300) b.log.push(`I vincitori inseguono i fuggiaschi: altre ${fmtMen(extra)} perdite per ${nL.nome}.`);
  }
  for (const a of [...W, ...L]) a.battaglia = undefined;
  for (const a of W) {
    a.morale = Math.min(1, a.morale + 0.05);
    if (a.generale && !b.navale) {
      a.generale.esperienza = (a.generale.esperienza ?? 0) + 1;
      if (a.generale.abilita < 6 && a.generale.esperienza >= 3 + a.generale.abilita && rand(s) < 0.5) { a.generale.abilita++; a.generale.esperienza = 0; b.log.push(`${a.generale.nome} si fa una fama di condottiero (abilità ${a.generale.abilita}).`); }
    }
  }
  for (const a of L) {
    a.morale = Math.min(a.morale, 0.15);
    const t = retreatTarget(s, a);
    if (!t) {
      b.log.push(`${a.nome} di ${nL.nome} è circondato e viene annientato.`);
      a.units = {}; a.ships = {};
      continue;
    }
    a.path = [t]; a.progress = 0; a.edgeDays = edgeDays(s, a, a.loc, t); a.ritirata = Math.ceil(a.edgeDays) + 3;
  }
  // generali
  for (const a of L) if (a.generale && rand(s) < 0.12) {
    b.log.push(a.generale.sovrano ? `${a.generale.nome}, che guidava l’esercito in persona, cade sul campo!` : `Il generale ${a.generale.nome} cade sul campo.`);
    if (a.generale.sovrano) { s.nazioni[a.owner].sovrano.eta = 200; log(s, `${a.generale.nome} di ${s.nazioni[a.owner].nome} muore in battaglia!`, 'dinastia', b.loc, [a.owner]); }
    s.nazioni[a.owner].generali = s.nazioni[a.owner].generali.filter((g) => g.id !== a.generale!.id);
    a.generale = null;
  }
  // punteggio di guerra
  const totW = b[winner].perdite, totL = b[loser].perdite;
  const scale = b.navale ? 1 : 1000;
  const val = stallo ? 1 : clamp(((totL - totW) / Math.max(1, (b[winner].iniziale + b[loser].iniziale) / 2)) * 40 + (totL / scale) * 0.25 + 2, 1, 15);
  for (const w of s.guerre) {
    const wA = w.att.includes(nW.id) || w.att.some((x) => sameSide(s, x, nW.id));
    const lD = w.dif.includes(nL.id) || w.dif.some((x) => sameSide(s, x, nL.id));
    const wD = w.dif.includes(nW.id) || w.dif.some((x) => sameSide(s, x, nW.id));
    const lA = w.att.includes(nL.id) || w.att.some((x) => sameSide(s, x, nL.id));
    if (wA && lD) w.punteggioBattaglie = clamp(w.punteggioBattaglie + val, -40, 40);
    else if (wD && lA) w.punteggioBattaglie = clamp(w.punteggioBattaglie - val, -40, 40);
  }
  nW.prestigio += val; nL.prestigio -= val / 2;
  // stanchezza di guerra
  const unit = b.navale ? 20 : 3000;
  nW.stanchezza = clamp(nW.stanchezza + totW / unit, 0, 100);
  nL.stanchezza = clamp(nL.stanchezza + totL / unit, 0, 100);
  const esito = stallo ? `Battaglia ${luogo} senza vincitori` : `${nW.nome} vince la battaglia ${luogo}`;
  const perd = b.navale ? `navi perdute ${Math.round(totW)} contro ${Math.round(totL)}` : `perdite ${fmtMen(totW)} contro ${fmtMen(totL)}`;
  b.log.push(`${esito} (${perd}).`);
  log(s, `${esito}: ${perd}.`, 'battaglia', b.loc, [nW.id, nL.id]);
  (b as Battle & { finita?: boolean; vincitore?: string }).finita = true;
  (b as Battle & { vincitore?: string }).vincitore = stallo ? undefined : nW.id;
  s.battaglie = s.battaglie.filter((x) => x.id !== b.id);
  lastBattles.unshift({ ...b, fineGiorno: s.giorno, vincitore: stallo ? undefined : nW.id });
  if (lastBattles.length > 20) lastBattles.pop();
  cleanupArmies(s);
}
export const lastBattles: (Battle & { fineGiorno: number; vincitore?: string })[] = [];

export function cleanupArmies(s: GameState) {
  s.armate = s.armate.filter((a) => (a.kind === 'mare' ? totalShips(a) >= 0.5 : totalMen(a.units) >= 100));
  for (const a of s.armate) {
    for (const t of Object.keys(a.units) as UnitType[]) if ((a.units[t] ?? 0) < 1) delete a.units[t];
    for (const t of Object.keys(a.ships) as ShipType[]) if ((a.ships[t] ?? 0) < 0.5) delete a.ships[t];
  }
}

// ——— Trasporti intercettati in mare ———
export function seaInterception(s: GameState) {
  for (const a of s.armate) {
    if (a.kind !== 'terra' || !isSea(a.loc)) continue;
    const enemy = s.armate.find((f) => f.kind === 'mare' && f.loc === a.loc && atWar(s, f.owner, a.owner) && !f.battaglia);
    if (!enemy) continue;
    const escort = s.armate.some((f) => f.kind === 'mare' && f.loc === a.loc && sameSide(s, f.owner, a.owner));
    if (escort) continue;
    const before = totalMen(a.units);
    for (const t of Object.keys(a.units) as UnitType[]) a.units[t]! *= 0.9;
    a.morale = Math.max(0, a.morale - 0.08);
    if (rand(s) < 0.15) log(s, `La flotta di ${s.nazioni[enemy.owner].nome} affonda i trasporti di ${a.nome} (${s.nazioni[a.owner].nome}) nel ${SEA_NAME[a.loc]}: ${fmtMen(before * 0.1)} uomini annegati.`, 'battaglia', a.loc, [a.owner, enemy.owner]);
  }
}

// ——— Assedi e occupazione ———
export function sieges(s: GameState) {
  const byLoc = new Map<string, Army[]>();
  for (const a of s.armate) if (a.kind === 'terra' && !a.battaglia && !a.ritirata && !a.path.length && s.province[a.loc]) (byLoc.get(a.loc) ?? byLoc.set(a.loc, []).get(a.loc)!).push(a);
  for (const p of Object.values(s.province)) {
    const here = byLoc.get(p.id) ?? [];
    if (!here.length && !p.assedio) {
      if (p.controller === p.owner || s.nazioni[p.controller]?.libera) {
        const max = fortLevel(s, p) * 1500 * (1 + mv(s.nazioni[p.controller], 'fortezza'));
        if (p.guarnigione < max) p.guarnigione = Math.min(max, p.guarnigione + max * 0.01 + 5);
      }
      continue;
    }
    const hostile = here.filter((a) => atWar(s, a.owner, p.controller));
    const defenders = here.filter((a) => !atWar(s, a.owner, p.controller) && (a.owner === p.controller || sameSide(s, a.owner, p.controller)));
    // liberazione: il proprietario (o alleato) rientra in una provincia occupata
    if (!hostile.length) {
      if (p.assedio) p.assedio = undefined;
      const max = fortLevel(s, p) * 1500 * (1 + mv(s.nazioni[p.controller], 'fortezza'));
      p.guarnigione = Math.min(max, p.guarnigione + max * 0.01 + 5);
      continue;
    }
    if (defenders.length) continue; // prima va sconfitto l'esercito nemico
    const leader = hostile[0];
    const side = hostile.filter((a) => !atWar(s, a.owner, leader.owner));
    const men = side.reduce((t, a) => t + totalMen(a.units), 0);
    const fort = fortLevel(s, p);
    const nL = s.nazioni[leader.owner];
    if (!p.assedio || p.assedio.assediante !== leader.owner) p.assedio = { assediante: leader.owner, progresso: 0, giorni: 0 };
    const as = p.assedio;
    as.giorni++;
    if (fort === 0 || p.guarnigione < 50) {
      as.progresso += 100 / (5 + p.pop / 60);
    } else {
      const macchine = side.reduce((t, a) => t + (a.units.macchine ?? 0), 0);
      let rate = 100 * (men / (men + p.guarnigione * 3)) / (fort * 60);
      rate *= 1 + Math.min(1.2, (macchine / 1000) * 0.6);
      rate *= 1 + mv(nL, 'assedio');
      if (side.some((a) => a.generale?.tratto === 'assediatore')) rate *= 1.25;
      if (p.costiera) {
        const seas = coastSeas(p.id);
        const block = s.armate.some((f) => f.kind === 'mare' && seas.includes(f.loc) && sameSide(s, f.owner, leader.owner));
        const supply = s.armate.some((f) => f.kind === 'mare' && seas.includes(f.loc) && sameSide(s, f.owner, p.controller));
        if (block) rate *= 1.3; else if (supply) rate *= 0.6;
      }
      as.progresso += rate * (0.5 + rand(s));
      p.guarnigione *= 0.997;
      for (const a of side) for (const t of Object.keys(a.units) as UnitType[]) a.units[t]! *= 0.9993;
      // assalto ordinato
      const assault = side.find((a) => a.assalto);
      if (assault) {
        for (const a of side) a.assalto = false;
        const atk = side.reduce((t, a) => t + totalMen(a.units) * avgUrto(s, a), 0);
        const def = p.guarnigione * (1 + fort * 0.6) * (1 + mv(s.nazioni[p.controller], 'fortezza'));
        const chance = clamp(atk / (atk + def * 5) + as.progresso / 200, 0.05, 0.9);
        const loss = def * (0.4 + rand(s) * 0.4) + men * 0.03;
        applyLosses(s, side, sideUnits(side), loss);
        for (const a of side) a.morale = Math.max(0, a.morale - 0.15);
        if (rand(s) < chance) {
          log(s, `Assalto riuscito! ${nL.nome} espugna ${p.citta} (perdite ${fmtMen(loss)}).`, 'guerra', p.id, [leader.owner, p.controller]);
          as.progresso = 100;
        } else {
          p.guarnigione *= 0.8;
          as.progresso += 8;
          log(s, `L’assalto di ${nL.nome} alle mura di ${p.citta} è respinto (perdite ${fmtMen(loss)}).`, 'guerra', p.id, [leader.owner, p.controller]);
        }
        cleanupArmies(s);
      }
    }
    if (as.progresso >= 100) capture(s, p, leader.owner);
  }
}
function avgUrto(s: GameState, a: Army) {
  const n = s.nazioni[a.owner];
  let u = 0, m = 0;
  for (const [t, k] of Object.entries(a.units)) { u += (k ?? 0) * eff(n, t as UnitType, 'pianura').urto; m += k ?? 0; }
  return m ? u / m : 1;
}

export function capture(s: GameState, p: Province, by: string) {
  const old = p.controller;
  // se l'occupante è alleato del proprietario, la provincia torna al proprietario
  const newCtrl = by === p.owner || sameSide(s, by, p.owner) ? p.owner : by;
  p.controller = newCtrl;
  invalidateIndex();
  p.assedio = undefined;
  p.guarnigione = newCtrl === p.owner ? fortLevel(s, p) * 300 : 0;
  p.occupataDa = newCtrl === p.owner ? undefined : s.giorno;
  p.malcontento = clamp(p.malcontento + 8, 0, 100);
  const nB = s.nazioni[by];
  if (newCtrl === p.owner) log(s, `${nB.nome} libera ${p.citta}.`, 'guerra', p.id, [by, old]);
  else log(s, `${nB.nome} occupa ${p.citta} (${p.nome}).`, 'guerra', p.id, [by, p.owner]);
  if (p.capitale && newCtrl !== p.owner) {
    const n = s.nazioni[p.owner];
    if (n) n.stabilita = clamp(n.stabilita - 10, 0, 100);
  }
}

// ——— Logoramento, rinforzi e morale (mensile/giornaliero) ———
export function supplyLimit(s: GameState, id: string, owner: string) {
  const p = s.province[id];
  if (!p) return 30000;
  let lim = (5000 + p.pop * 100) * TERRAIN[p.terreno].rifornimento;
  if (!isFriendlyTerritory(s, owner, id)) lim *= 0.6;
  lim *= Math.max(0.3, 1 + mv(s.nazioni[owner], 'rifornimento')) * (1 + 0.3 * (p.edifici.granaio ?? 0));
  const mese = Math.floor((s.giorno % 360) / 30);
  if ((mese >= 11 || mese <= 1) && (p.terreno === 'montagna' || p.terreno === 'foresta')) lim *= 0.6;
  if (mese >= 5 && mese <= 7 && p.terreno === 'deserto') lim *= 0.6;
  return lim;
}

export function monthlyMilitary(s: GameState) {
  const groups = new Map<string, Army[]>();
  for (const a of s.armate) {
    if (a.kind !== 'terra') continue;
    const k = a.loc + '|' + a.owner;
    (groups.get(k) ?? groups.set(k, []).get(k)!).push(a);
  }
  for (const [k, arms] of groups) {
    const [loc, owner] = k.split('|');
    const n = s.nazioni[owner];
    const men = arms.reduce((t, a) => t + totalMen(a.units), 0);
    let frac = 0;
    if (isSea(loc)) frac = 0.02;
    else {
      const lim = supplyLimit(s, loc, owner);
      if (men > lim) frac += Math.min(0.1, (men / lim - 1) * 0.04);
      if (!isFriendlyTerritory(s, owner, loc)) frac += 0.005;
    }
    frac *= Math.max(0.2, 1 + mv(n, 'attrito'));
    if (frac > 0) {
      for (const a of arms) for (const t of Object.keys(a.units) as UnitType[]) a.units[t]! *= 1 - frac;
      if (frac > 0.03 && isHuman(s, owner)) log(s, `Le truppe a ${isSea(loc) ? SEA_NAME[loc] : s.province[loc].nome} soffrono la fame e le malattie (−${Math.round(frac * 100)}%).`, 'guerra', loc, [owner]);
    }
    // rinforzi in territorio proprio
    if (!isSea(loc) && s.province[loc].controller === owner && n && !arms.some((a) => a.battaglia)) {
      for (const a of arms) for (const [t, max] of Object.entries(a.organico)) {
        const cur = a.units[t as UnitType] ?? 0;
        const miss = (max ?? 0) - cur;
        if (miss < 50) continue;
        const add = Math.min(miss * 0.3, n.manodopera);
        const cost = (add / 1000) * UNITS[t as UnitType].costo * 0.5;
        if (add <= 0 || n.oro < cost) continue;
        a.units[t as UnitType] = cur + add;
        n.manodopera -= add; n.oro -= cost;
      }
    }
  }
  cleanupArmies(s);
}

export function dailyMorale(s: GameState) {
  for (const a of s.armate) {
    if (a.battaglia) continue;
    const own = isFriendlyTerritory(s, a.owner, a.loc) || (a.kind === 'mare');
    a.morale = Math.min(1, a.morale + (own ? 0.012 : 0.005));
  }
}

// ——— Azioni sulle armate ———
export function mergeArmies(s: GameState, keep: Army, other: Army) {
  if (keep.loc !== other.loc || keep.owner !== other.owner || keep.kind !== other.kind || keep.battaglia || other.battaglia) return false;
  const t1 = keep.kind === 'mare' ? totalShips(keep) : totalMen(keep.units), t2 = other.kind === 'mare' ? totalShips(other) : totalMen(other.units);
  keep.morale = (keep.morale * t1 + other.morale * t2) / Math.max(1, t1 + t2);
  addUnits(keep.units, other.units); addUnits(keep.organico, other.organico);
  for (const [t, n] of Object.entries(other.ships)) keep.ships[t as ShipType] = (keep.ships[t as ShipType] ?? 0) + (n ?? 0);
  if (!keep.generale || (other.generale && other.generale.abilita > keep.generale.abilita)) keep.generale = other.generale ?? keep.generale;
  s.armate = s.armate.filter((a) => a.id !== other.id);
  keep.path = []; keep.progress = 0;
  return true;
}
export function splitArmy(s: GameState, a: Army, nuovo: (s: GameState, owner: string, loc: string, units: Units) => Army): Army | null {
  if (a.battaglia || a.path.length || a.kind !== 'terra') return null;
  const half: Units = {};
  for (const [t, n] of Object.entries(a.units)) {
    const k = Math.floor((n ?? 0) / 2);
    if (k > 0) { half[t as UnitType] = k; a.units[t as UnitType] = (n ?? 0) - k; }
  }
  for (const [t, n] of Object.entries(a.organico)) a.organico[t as UnitType] = Math.ceil((n ?? 0) / 2);
  if (totalMen(half) < 100) return null;
  const b = nuovo(s, a.owner, a.loc, half);
  b.morale = a.morale;
  s.armate.push(b);
  return b;
}
export function disband(s: GameState, a: Army) {
  const n = s.nazioni[a.owner];
  if (a.battaglia) return;
  if (n && a.kind === 'terra' && isFriendlyTerritory(s, a.owner, a.loc)) n.manodopera += totalMen(a.units) * 0.7;
  if (a.generale && n) { /* il generale torna disponibile */ }
  s.armate = s.armate.filter((x) => x.id !== a.id);
}

export function nodeName(s: GameState, id: string) {
  return isSea(id) ? SEA_NAME[id] : s.province[id]?.nome ?? id;
}
export function nodeExists(id: string) { return !!(MP[id] || MS[id]); }

// coda di priorità minima per i percorsi
export class MinHeap<T> {
  private k: number[] = []; private v: T[] = [];
  get size() { return this.k.length; }
  push(key: number, val: T) {
    let i = this.k.length; this.k.push(key); this.v.push(val);
    while (i > 0) { const p = (i - 1) >> 1; if (this.k[p] <= key) break; this.k[i] = this.k[p]; this.v[i] = this.v[p]; i = p; }
    this.k[i] = key; this.v[i] = val;
  }
  pop(): [number, T] | undefined {
    if (!this.k.length) return undefined;
    const top: [number, T] = [this.k[0], this.v[0]];
    const key = this.k.pop()!, val = this.v.pop()!;
    if (this.k.length) {
      let i = 0;
      for (;;) { let c = 2 * i + 1; if (c >= this.k.length) break; if (c + 1 < this.k.length && this.k[c + 1] < this.k[c]) c++; if (this.k[c] >= key) break; this.k[i] = this.k[c]; this.v[i] = this.v[c]; i = c; }
      this.k[i] = key; this.v[i] = val;
    }
    return top;
  }
}
