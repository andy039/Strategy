// Intelligenza artificiale delle nazioni.
import { cultureOf, EDIFICI_LIST, type Edificio, type UnitType } from '../core/defs';
import { availableTechs, budget, buildShips, buildingCost, canBuild, recruit, recruitableUnits, startBuilding } from '../core/economy';
import { coastSeas, inAmerica, isSea, landNeighbors, seaCoasts, seaNeighbors } from '../core/map';
import { armyStrength, canEnter, edgeDays, MinHeap, sameSide } from '../core/military';
import {
  aiAcceptsPeace, canDeclareWar, declareWar, demandVassal, hasClaim, leaveWar, makePeace, nationPower, neighborsOf, proposeAlliance,
  provincesOf, REBELS, sidePower, termsCost, warScore, type PeaceTerms,
} from '../core/politics';
import { atWar, composeArmy, enemiesOf, fortLevel, FREE, warsOf } from '../core/state';
import { appoint, councilCandidates } from '../core/politics';
import { canColonize, colonize } from '../core/economy';
import type { Army, GameEvent, GameState, Nation, War } from '../core/types';
import { clamp, pick, rand, totalMen, totalShips } from '../core/util';

// ——— Distanze dal punto di vista di un'armata ———
function neighbors(s: GameState, a: Army, id: string) {
  if (a.kind === 'mare') return isSea(id) ? seaNeighbors(id) : [];
  if (isSea(id)) return [...seaNeighbors(id), ...seaCoasts(id).filter((p) => canEnter(s, a.owner, p))];
  return [...landNeighbors(id).map((n) => n.to).filter((p) => canEnter(s, a.owner, p)), ...coastSeas(id)];
}
function dangerousSea(s: GameState, a: Army, sea: string) {
  const enemy = s.armate.some((f) => f.kind === 'mare' && f.loc === sea && atWar(s, f.owner, a.owner));
  if (!enemy) return false;
  return !s.armate.some((f) => f.kind === 'mare' && f.loc === sea && sameSide(s, f.owner, a.owner));
}
export function distances(s: GameState, a: Army, maxDays = 60) {
  const dist = new Map<string, number>([[a.loc, 0]]);
  const prev = new Map<string, string>();
  const done = new Set<string>();
  const open = new MinHeap<string>();
  open.push(0, a.loc);
  while (open.size) {
    const [d, u] = open.pop()!;
    if (done.has(u)) continue;
    done.add(u);
    for (const v of neighbors(s, a, u)) {
      if (done.has(v)) continue;
      if (a.kind === 'terra' && isSea(v) && dangerousSea(s, a, v)) continue;
      let w = edgeDays(s, a, u, v);
      if (a.kind === 'terra' && isSea(v)) w *= 1.3;
      const nd = d + w;
      if (nd > maxDays) continue;
      if (nd < (dist.get(v) ?? Infinity)) { dist.set(v, nd); prev.set(v, u); open.push(nd, v); }
    }
  }
  const pathTo = (t: string) => {
    if (!prev.has(t)) return null;
    const p: string[] = [];
    for (let c = t; c !== a.loc; c = prev.get(c)!) p.unshift(c);
    return p;
  };
  return { dist, pathTo };
}
function go(s: GameState, a: Army, path: string[]) {
  const same = a.path[0] === path[0];
  a.path = path;
  if (!same) { a.progress = 0; a.edgeDays = path.length ? edgeDays(s, a, a.loc, path[0]) : 0; }
}

// eserciti per luogo (anche quelli a metà strada verso il luogo), ricalcolato ogni giorno
let NEAR: { s: GameState; day: number; n: number; m: Map<string, Army[]> } | null = null;
function armiesNear(s: GameState, node: string) {
  if (!NEAR || NEAR.s !== s || NEAR.day !== s.giorno || NEAR.n !== s.armate.length) {
    const m = new Map<string, Army[]>();
    for (const a of s.armate) {
      (m.get(a.loc) ?? m.set(a.loc, []).get(a.loc)!).push(a);
      if (a.path[0] && a.progress > a.edgeDays * 0.5) (m.get(a.path[0]) ?? m.set(a.path[0], []).get(a.path[0])!).push(a);
    }
    NEAR = { s, day: s.giorno, n: s.armate.length, m };
  }
  return NEAR.m.get(node) ?? [];
}
function strengthAt(s: GameState, node: string, pred: (a: Army) => boolean, kind: 'terra' | 'mare' = 'terra') {
  let t = 0;
  for (const a of armiesNear(s, node)) if (a.kind === kind && (a.loc === node || a.path[0] === node && a.progress > a.edgeDays * 0.5) && pred(a)) t += armyStrength(s, a, s.province[node]?.terreno);
  return t;
}

// ——— Ordini alle armate (ogni 5 giorni per nazione) ———
export function aiArmies(s: GameState, nid: string) {
  const n = s.nazioni[nid];
  const enemies = n.ribelle ? null : enemiesOf(s, nid);
  const mine = s.armate.filter((a) => a.owner === nid && !a.battaglia && a.ritirata <= 0);
  for (const a of mine) {
    if (a.kind === 'mare') { aiFleet(s, a); continue; }
    if (n.ribelle) { aiRebel(s, a); continue; }
    if (enemies && enemies.length) aiWarArmy(s, a, enemies);
    else aiPeaceArmy(s, a);
  }
  // fusioni di armate ferme nello stesso luogo
  const idle = mine.filter((a) => a.kind === 'terra' && !a.path.length && s.armate.includes(a));
  for (let i = 0; i < idle.length; i++) for (let j = i + 1; j < idle.length; j++) {
    const x = idle[i], y = idle[j];
    if (x.loc === y.loc && s.armate.includes(x) && s.armate.includes(y) && totalMen(x.units) + totalMen(y.units) < 60000) {
      mergeInto(s, x, y);
    }
  }
}
function mergeInto(s: GameState, keep: Army, other: Army) {
  const t1 = totalMen(keep.units), t2 = totalMen(other.units);
  keep.morale = (keep.morale * t1 + other.morale * t2) / Math.max(1, t1 + t2);
  for (const [t, k] of Object.entries(other.units)) keep.units[t as UnitType] = (keep.units[t as UnitType] ?? 0) + (k ?? 0);
  for (const [t, k] of Object.entries(other.organico)) keep.organico[t as UnitType] = (keep.organico[t as UnitType] ?? 0) + (k ?? 0);
  if (!keep.generale || (other.generale && other.generale.abilita > keep.generale.abilita)) keep.generale = other.generale ?? keep.generale;
  s.armate = s.armate.filter((a) => a.id !== other.id);
}

function aiWarArmy(s: GameState, a: Army, enemies: string[]) {
  const my = armyStrength(s, a);
  const { dist, pathTo } = distances(s, a, 45);
  const hostile = (x: Army) => atWar(s, x.owner, a.owner);
  // minaccia: nemico molto più forte vicino → ripiega
  const here = a.loc;
  // forza nemica in un luogo e nei dintorni
  const near = (node: string) => [node, ...landNeighbors(node).map((n) => n.to)].reduce((m, x) => Math.max(m, strengthAt(s, x, hostile)), 0);
  const threat = near(here);
  // un piano preso si mantiene: niente andirivieni attorno agli eserciti più forti
  if (a.piano && s.giorno < a.piano.fino) {
    if (a.piano.ritiro && !a.path.length && threat > my * 0.8) return; // al riparo: si resta lì
    if (a.path.length && threat <= my * 1.6) return;
  } else a.piano = undefined;
  if (threat > my * 1.6 && !isSea(here)) {
    let best: string | null = null, bv = -Infinity;
    for (const [node, d] of dist) {
      if (isSea(node) || d > 20) continue;
      const p = s.province[node];
      if (p.controller !== a.owner && !sameSide(s, a.owner, p.controller)) continue;
      const friends = strengthAt(s, node, (x) => sameSide(s, x.owner, a.owner) && x.id !== a.id);
      const danger = strengthAt(s, node, hostile);
      const v = friends * 1.2 + fortLevel(s, p) * my * 0.3 - danger * 2 - d * my * 0.01;
      if (v > bv) { bv = v; best = node; }
    }
    if (best && best !== here) { const p = pathTo(best); if (p) { go(s, a, p); a.piano = { verso: best, fino: s.giorno + 45, ritiro: true }; return; } }
    // nessun rifugio migliore: si resta fermi e si difende
    a.path = []; a.piano = { verso: here, fino: s.giorno + 30, ritiro: true };
    return;
  }
  // se stiamo assediando con successo, resta (ed eventualmente assalta)
  const ph = s.province[here];
  if (ph?.assedio && sameSide(s, ph.assedio.assediante, a.owner) && !a.path.length) {
    if (ph.assedio.progresso > 35 && totalMen(a.units) > ph.guarnigione * 5 && rand(s) < 0.25) a.assalto = true;
    return;
  }
  if (a.path.length && rand(s) < 0.6) return; // continua il piano
  let best: string | null = null, bv = 0;
  for (const [node, d] of dist) {
    if (isSea(node)) continue;
    const p = s.province[node];
    const danger = strengthAt(s, node, hostile);
    let v = 0;
    // mai verso un nemico più forte (nemmeno nelle province accanto): si eviterebbe solo di girargli attorno
    if (danger === 0 && (enemies.includes(p.controller) || atWar(s, a.owner, p.controller)) && near(node) > my * 1.1) continue;
    if (danger > 0) {
      if (my > danger * 1.25) v = (danger / 1000) * 3 / (d + 3);
    } else if (enemies.includes(p.controller) || (atWar(s, a.owner, p.controller) && p.controller !== REBELS)) {
      if (p.assedio && p.assedio.assediante !== a.owner && sameSide(s, p.assedio.assediante, a.owner)) v = 0.3 / (d + 5);
      else v = (p.pop * (p.capitale ? 3 : 1) * (fortLevel(s, p) ? 0.7 : 1.2)) / 100 / (d + 5);
      // preferisci bersagli vicini al proprio territorio
      if (landNeighbors(node).some((nb) => sameSide(s, s.province[nb.to]?.controller ?? '', a.owner))) v *= 1.5;
    } else if ((p.controller === a.owner || sameSide(s, a.owner, p.controller)) && p.assedio && atWar(s, p.assedio.assediante, a.owner)) {
      const sieg = strengthAt(s, node, hostile);
      if (my > sieg * 1.1) v = (p.pop * (p.capitale ? 4 : 2)) / 100 / (d + 3);
    }
    if (v > bv) { bv = v; best = node; }
  }
  if (best) { const p = pathTo(best); if (p && p.length) { go(s, a, p); a.piano = { verso: best, fino: s.giorno + 30 }; } }
  else if (!a.path.length) {
    // nessun bersaglio: avvicinati al fronte
    const front = provincesOf(s, a.owner).find((p) => landNeighbors(p.id).some((nb) => enemies.includes(s.province[nb.to]?.controller)));
    if (front && front.id !== a.loc) { const p = pathTo(front.id); if (p) go(s, a, p); }
  }
}

function aiPeaceArmy(s: GameState, a: Army) {
  if (a.path.length) return;
  const n = s.nazioni[a.owner];
  const p = s.province[a.loc];
  if (p && p.owner === a.owner) {
    // sopprimi il malcontento dove serve
    const hot = provincesOf(s, a.owner).filter((x) => x.malcontento > 50 && !s.armate.some((y) => y.owner === a.owner && y.loc === x.id));
    if (hot.length && rand(s) < 0.5) { const { pathTo } = distances(s, a, 40); const t = pathTo(hot[0].id); if (t) go(s, a, t); }
    return;
  }
  const { pathTo } = distances(s, a, 120);
  const t = pathTo(n.capitale);
  if (t) go(s, a, t);
}

function aiRebel(s: GameState, a: Army) {
  const p = s.province[a.loc];
  if (!p) return;
  if (p.controller !== REBELS) return; // assedia
  if (a.path.length) return;
  const old = p.owner;
  const targets = landNeighbors(a.loc).map((x) => s.province[x.to]).filter((x) => x && x.owner === old && x.controller === old && x.malcontento > 35);
  if (targets.length && rand(s) < 0.3) go(s, a, [pick(s, targets).id]);
}

function aiFleet(s: GameState, f: Army) {
  const enemies = enemiesOf(s, f.owner);
  const my = armyStrength(s, f);
  const { dist, pathTo } = distances(s, f, 30);
  if (enemies.length) {
    let best: string | null = null, bv = 0;
    for (const [node, d] of dist) {
      const foe = strengthAt(s, node, (x) => atWar(s, x.owner, f.owner), 'mare');
      const transports = s.armate.some((x) => x.kind === 'terra' && x.loc === node && atWar(s, x.owner, f.owner));
      let v = 0;
      if (foe > 0 && my > foe * 1.2) v = foe / (d + 2);
      else if (transports && foe === 0) v = 50 / (d + 1);
      else if (foe === 0) {
        // blocca i porti nemici assediati
        const besieged = seaCoasts(node).some((c) => s.province[c]?.assedio && sameSide(s, s.province[c].assedio!.assediante, f.owner));
        if (besieged) v = 20 / (d + 2);
      }
      if (foe > my * 1.3 && node === f.loc) { v = -1; }
      if (v > bv) { bv = v; best = node; }
    }
    const here = strengthAt(s, f.loc, (x) => atWar(s, x.owner, f.owner), 'mare');
    if (here > my * 1.3) {
      const home = coastSeas(s.nazioni[f.owner].capitale)[0];
      if (home) { const p = pathTo(home); if (p) go(s, f, p); }
      return;
    }
    if (best && best !== f.loc) { const p = pathTo(best); if (p) go(s, f, p); }
  } else if (!f.path.length && rand(s) < 0.1) {
    const home = coastSeas(s.nazioni[f.owner].capitale)[0];
    if (home && home !== f.loc) { const p = pathTo(home); if (p) go(s, f, p); }
  }
}

// ——— Economia, ricerca, reclutamento (mensile) ———
const NAVAL = new Set(['cartagine', 'roma', 'egitto', 'rodi', 'siracusa', 'macedonia', 'seleucidi', 'massalia', 'bisanzio', 'atene', 'illiri', 'bosforo', 'creta']);
export function aiEconomy(s: GameState, nid: string) {
  const n = s.nazioni[nid];
  const b = budget(s, nid);
  const war = warsOf(s, nid).length > 0;
  n.tasse = n.stabilita < 35 ? 0 : n.oro < 0 ? 2 : n.stabilita > 70 && war ? 2 : 1;
  if (!n.ricerca) {
    const av = availableTechs(n, 'civile');
    if (av.length) n.ricerca = av.sort((x, y) => x.tier - y.tier + (rand(s) - 0.5) * 1.5)[0].id;
  }
  if (!n.ricercaM) {
    const av = availableTechs(n, 'militare');
    if (av.length) n.ricercaM = av.sort((x, y) => x.tier - y.tier + (rand(s) - 0.5) * 1.5)[0].id;
  }
  n.quotaMil = war ? 0.6 : 0.4;
  // consiglio: riempi i posti vacanti
  if (n.oro > 80) {
    const cand = councilCandidates(s, n);
    for (const r of Object.keys(n.consiglio)) if (!n.consiglio[r] && rand(s) < 0.3) {
      const best = cand[r].map((c, i) => [c.amm + c.dip + c.mil, i]).sort((a, b) => b[0] - a[0])[0];
      if (best) appoint(s, nid, r, best[1]);
      break;
    }
  }
  // colonizzazione oltremare (dopo la scoperta delle Americhe)
  if (s.scoperte?.america && n.tech.includes('nav_oceanica') && n.oro > 220 && rand(s) < 0.45) {
    const mineAm = new Set(provincesOf(s, nid).filter((p) => inAmerica(p.id)).flatMap((p) => landNeighbors(p.id).map((x) => x.to)));
    const cands = Object.values(s.province).filter((p) => p.owner === FREE && !p.colonia && p.costiera && inAmerica(p.id) && !canColonize(s, nid, p.id));
    const pickC = cands.sort((a, b) => (mineAm.has(b.id) ? 1000 : 0) + b.pop - ((mineAm.has(a.id) ? 1000 : 0) + a.pop))[Math.floor(rand(s) * Math.min(3, cands.length))];
    if (pickC) colonize(s, nid, pickC.id);
  }
  // colonizzazione delle terre libere vicine
  if (n.oro > 160 && !war && rand(s) < 0.12) {
    const cands = provincesOf(s, nid).flatMap((p) => landNeighbors(p.id).map((x) => x.to)).filter((id) => s.province[id]?.owner === FREE && !canColonize(s, nid, id));
    if (cands.length) colonize(s, nid, cands.sort((a, b) => s.province[b].pop - s.province[a].pop)[0]);
  }
  // generali senza armata
  const assigned = new Set(s.armate.filter((a) => a.owner === nid && a.generale).map((a) => a.generale!.id));
  for (const g of n.generali) {
    if (assigned.has(g.id)) continue;
    const a = s.armate.filter((x) => x.owner === nid && x.kind === 'terra' && !x.generale).sort((x, y) => totalMen(y.units) - totalMen(x.units))[0];
    if (a) { a.generale = g; assigned.add(g.id); }
  }
  // reclutamento
  const income = b.tasse + b.commercio + b.tributiIn;
  const target = income * (war ? 0.8 : 0.5);
  if (b.eserciti < target * 0.85 && n.oro > 30 && n.manodopera > 2000) {
    const per1000 = 1.1, cost1000 = 26;
    const men = Math.min(n.manodopera * 0.7, ((target - b.eserciti) / per1000) * 1000, (n.oro * 0.8 / cost1000) * 1000);
    if (men >= 1500) {
      const allowed = recruitableUnits(n);
      const u = composeArmy(n.cultura, men, n.elefanti && rand(s) < 0.5);
      for (const k of Object.keys(u) as UnitType[]) if (!allowed.includes(k)) delete u[k];
      if (n.tech.includes('assedio') && war && rand(s) < 0.3) u.macchine = 1000;
      const enemies = enemiesOf(s, nid);
      const provs = provincesOf(s, nid).filter((p) => p.controller === nid && !p.assedio);
      const front = provs.filter((p) => landNeighbors(p.id).some((x) => enemies.includes(s.province[x.to]?.controller)));
      const loc = (front.length ? front.sort((x, y) => y.pop - x.pop)[0] : provs.find((p) => p.capitale) ?? provs[0]);
      if (loc) recruit(s, nid, loc.id, u);
    }
  }
  // flotte
  if (NAVAL.has(nid) || n.tech.includes('quinquereme')) {
    const cap = s.province[n.capitale];
    const ports = provincesOf(s, nid).filter((p) => p.costiera && p.controller === nid && ((p.edifici.porto ?? 0) > 0 || p.capitale));
    if (b.flotte < income * (war ? 0.2 : 0.12) && n.oro > 80 && ports.length) {
      const port = ports.find((p) => p.id === cap?.id) ?? ports[0];
      const q = n.tech.includes('quinquereme');
      buildShips(s, nid, port.id, q ? { quinqueremi: 10 } : { triremi: 10 });
    }
  }
  // congedo se in rosso e in pace
  if (!war && b.netto < 0 && n.oro < 30) {
    const arm = s.armate.filter((a) => a.owner === nid && a.kind === 'terra').sort((x, y) => totalMen(x.units) - totalMen(y.units));
    if (arm.length > 1) s.armate = s.armate.filter((a) => a.id !== arm[0].id);
    else if (arm[0]) for (const k of Object.keys(arm[0].units) as UnitType[]) arm[0].units[k]! *= 0.8;
  }
  // edifici
  const reserve = war ? 220 : 90;
  if (n.oro > reserve) {
    const provs = provincesOf(s, nid).filter((p) => p.controller === nid && !p.cantiere);
    const choices: [number, string, Edificio][] = [];
    for (const p of provs) {
      for (const e of EDIFICI_LIST) {
        if (canBuild(s, nid, p.id, e)) continue;
        const { costo } = buildingCost(s, n, p, e);
        let v = 0;
        if (e === 'mercato') v = p.pop * 0.035 * 0.15 * 12;
        if (e === 'fattorie') v = p.pop * 0.02 * 12 * (p.pop / p.popMax > 0.75 ? 1.5 : 0.6);
        if (e === 'tempio') v = p.malcontento > 30 ? p.malcontento * 0.6 : 2;
        if (e === 'biblioteca') v = p.capitale ? 30 : p.pop > 200 ? 12 : 0;
        if (e === 'porto') v = p.costiera ? p.pop * 0.008 * 0.6 * 12 + (NAVAL.has(nid) ? 10 : 0) : 0;
        if (e === 'mura') v = (p.capitale ? 25 : 0) + (landNeighbors(p.id).some((x) => s.province[x.to]?.owner !== nid) ? 8 : 0);
        if (e === 'caserma') v = p.pop > 150 && cultureOf(p.cultura) === cultureOf(n.cultura) ? 10 : 0;
        if (v > 0) choices.push([v / costo, p.id, e]);
      }
    }
    choices.sort((x, y) => y[0] - x[0]);
    if (choices.length) startBuilding(s, nid, choices[0][1], choices[0][2]);
  }
}

// ——— Diplomazia (mensile) ———
function aggressivita(n: Nation) {
  const t = n.sovrano.tratti;
  let a = 0.45 + (t.includes('audace') ? 0.25 : 0) + (t.includes('ambizioso') ? 0.25 : 0) - (t.includes('prudente') ? 0.2 : 0) - (t.includes('saggio') ? 0.1 : 0);
  if (n.governo === 'tribale') a += 0.1;
  return clamp(a, 0.1, 1);
}

export function aiDiplomacy(s: GameState, nid: string, ask: (e: Omit<GameEvent, 'id'>) => void) {
  const n = s.nazioni[nid];
  if (n.ribelle || !n.viva || n.libera) return;
  const wars = warsOf(s, nid);
  // pace
  for (const w of wars) aiPeace(s, w, nid, ask);
  // uscita separata se partecipante minore e in difficoltà
  for (const w of warsOf(s, nid)) {
    if (w.att[0] === nid || w.dif[0] === nid) continue;
    if (n.signore && (w.att.includes(n.signore) || w.dif.includes(n.signore))) continue;
    const mySide = w.att.includes(nid) ? 1 : -1;
    if (warScore(s, w) * mySide < -25 && n.stanchezza > 20 && rand(s) < 0.2) {
      leaveWar(s, w, nid);
      s.log.push({ giorno: s.giorno, testo: `${n.nome} firma una pace separata e lascia la ${w.nome}.`, tipo: 'diplomazia', nazioni: [nid] });
    }
  }
  // dichiarazioni di guerra
  // nei primi tempi nessuno dichiara guerre nuove (e il giocatore ha tre anni di respiro)
  const recently = (n.ultimaDichiarazione !== undefined && s.giorno - n.ultimaDichiarazione < 360 * 3) || s.giorno < 360;
  if (!warsOf(s, nid).length && !recently && n.stabilita > 45 && n.oro > 0 && !n.signore) {
    const myP = sidePower(s, nid);
    const agg = aggressivita(n);
    const cands = neighborsOf(s, nid).filter((x) => !canDeclareWar(s, nid, x) && !n.alleati.includes(x) && (n.tregue[x] ?? 0) < s.giorno
      && x !== s.nazioni[nid].signore && s.nazioni[x].signore !== nid);
    let best: string | null = null, bv = 0;
    for (const c of cands) {
      const target = s.nazioni[c].signore ?? c;
      const tp = sidePower(s, target);
      if (tp > myP * 0.6) continue;
      let v = (myP / Math.max(1, tp)) * (hasClaim(s, nid, c) ? 2 : 1) * (1 - (n.opinione[c] ?? 0) / 150);
      if (c === s.giocatore) v *= 1.1;
      if (v > bv) { bv = v; best = c; }
    }
    if (best && (best === s.giocatore || s.nazioni[best].signore === s.giocatore) && s.giorno < 360 * 3) best = null;
    if (best && rand(s) < agg * 0.08 * Math.min(3, bv / 2)) declareWar(s, nid, best);
  }
  // alleanze contro una minaccia
  if (n.alleati.length < 3 && rand(s) < 0.08) {
    const nbs = neighborsOf(s, nid);
    const myP = nationPower(s, nid);
    const threat = nbs.filter((x) => nationPower(s, x) > myP * 1.3).sort((a, b) => nationPower(s, b) - nationPower(s, a))[0];
    const pool = nbs.filter((x) => x !== threat && !n.alleati.includes(x) && !atWar(s, nid, x) && x !== s.giocatore && (n.opinione[x] ?? 0) > 0);
    if (pool.length) proposeAlliance(s, nid, pick(s, pool));
  }
  // vassallaggio di vicini piccolissimi
  if (rand(s) < 0.03) {
    const small = neighborsOf(s, nid).filter((x) => x !== s.giocatore && !s.nazioni[x].signore && nationPower(s, x) < nationPower(s, nid) * 0.15);
    if (small.length) demandVassal(s, nid, pick(s, small));
  }
}

function aiPeace(s: GameState, w: War, nid: string, ask: (e: Omit<GameEvent, 'id'>) => void) {
  const isAtt = w.att[0] === nid, isDif = w.dif[0] === nid;
  if (!isAtt && !isDif) return;
  const other = isAtt ? w.dif[0] : w.att[0];
  const myScore = isAtt ? warScore(s, w) : -warScore(s, w);
  const n = s.nazioni[nid];
  const dur = s.giorno - w.inizio;
  if (dur < 180) return;
  const winnerSide: 'att' | 'dif' = isAtt ? 'att' : 'dif';
  const loserSide: 'att' | 'dif' = isAtt ? 'dif' : 'att';
  if (myScore >= 20) {
    const terms = bestDemand(s, w, winnerSide, myScore);
    if (!terms) return;
    if (other === s.giocatore) {
      if (rand(s) < 0.25 && !s.eventi.some((e) => e.tipo === 'pace' && e.per === other)) {
        ask({ tipo: 'pace', per: other, titolo: `Proposta di pace da ${n.nome}`, testo: `${n.nome} offre la pace in cambio di: ${describeTerms(s, terms)}. Punteggio di guerra a nostro sfavore: ${Math.round(myScore)}%.`, scelte: [{ testo: 'Accettiamo', azione: 'pace_accetta', dati: { war: w.id, terms, winner: winnerSide } }, { testo: 'Rifiutiamo, la guerra continua', azione: 'pace_rifiuta' }] });
      }
      return;
    }
    if (aiAcceptsPeace(s, w, terms, loserSide)) makePeace(s, w, terms, winnerSide);
  } else if (myScore <= -20 || (n.stanchezza > 40 && myScore < 10)) {
    // offri concessioni
    const terms = bestDemand(s, w, loserSide, -myScore) ?? { tipo: 'bianca' as const };
    if (other === s.giocatore) {
      if (rand(s) < 0.2 && !s.eventi.some((e) => e.tipo === 'pace' && e.per === other)) {
        ask({ tipo: 'pace', per: other, titolo: `${n.nome} chiede la pace`, testo: `${n.nome} è disposta a concedere: ${describeTerms(s, terms)}.`, scelte: [{ testo: 'Accettiamo', azione: 'pace_accetta', dati: { war: w.id, terms, winner: loserSide } }, { testo: 'Rifiutiamo', azione: 'pace_rifiuta' }] });
      }
      return;
    }
    if (rand(s) < 0.3) makePeace(s, w, terms, loserSide);
  } else if (dur > 360 * 5 && Math.abs(myScore) < 15 && rand(s) < 0.1) {
    if (other === s.giocatore) {
      if (!s.eventi.some((e) => e.tipo === 'pace' && e.per === other)) ask({ tipo: 'pace', per: other, titolo: `${n.nome} propone una pace bianca`, testo: 'Dopo anni di guerra senza vincitori, il nemico propone di tornare ai confini di prima.', scelte: [{ testo: 'Accettiamo', azione: 'pace_accetta', dati: { war: w.id, terms: { tipo: 'bianca' }, winner: 'att' } }, { testo: 'Rifiutiamo', azione: 'pace_rifiuta' }] });
    } else makePeace(s, w, { tipo: 'bianca' }, 'att');
  }
}

export function bestDemand(s: GameState, w: War, winner: 'att' | 'dif', score: number): PeaceTerms | null {
  const W = winner === 'att' ? w.att : w.dif, L = winner === 'att' ? w.dif : w.att;
  const loser: 'att' | 'dif' = winner === 'att' ? 'dif' : 'att';
  const occ = Object.values(s.province).filter((p) => L.includes(p.owner) && (W.includes(p.controller) || W.some((x) => sameSide(s, x, p.controller)) && p.controller !== p.owner));
  occ.sort((a, b) => b.pop - a.pop);
  const chosen: string[] = [];
  for (const p of occ) {
    const t: PeaceTerms = { tipo: 'cessione', province: [...chosen, p.id] };
    if (termsCost(s, w, t, loser) <= score) chosen.push(p.id);
  }
  // non togliere tutte le province (evita annessioni totali)
  const lprov = provincesOf(s, L[0]).length;
  if (chosen.length && chosen.filter((id) => s.province[id].owner === L[0]).length >= lprov) chosen.pop();
  if (chosen.length) return { tipo: 'cessione', province: chosen };
  const oro = Math.round(((s.nazioni[L[0]].bilancio?.entrate ?? 30) * score) / 4);
  if (oro > 20) return { tipo: 'tributo', oro: Math.min(oro, Math.max(30, s.nazioni[L[0]].oro + 100)) };
  return score > 5 ? { tipo: 'bianca' } : null;
}
export function describeTerms(s: GameState, t: PeaceTerms) {
  if (t.tipo === 'bianca') return 'pace bianca, senza condizioni';
  if (t.tipo === 'cessione') return `cessione di ${(t.province ?? []).map((id) => s.province[id].nome).join(', ')}`;
  if (t.tipo === 'tributo') return `tributo di ${t.oro} talenti`;
  return 'vassallaggio';
}

export { totalShips };
