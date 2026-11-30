// Economia: tasse, commercio, beni, mantenimento, edifici, reclutamento, ricerca, popolazione, colonie.
import { BENI, BENI_EDIFICI, BENI_LIST, BENI_UNITA, TECH, TECHS, techCost, type Bene, type TechDef } from './content';
import { cultureOf, EDIFICI, SHIPS, UNITS, type Edificio, type ShipType, type UnitType } from './defs';
import { coastSeas, inAmerica, landNeighbors, seaCoasts } from './map';
import { log } from './log';
import { autoTrade } from './market';
import { index, invalidateIndex } from './index';
import { hasUnlock, mv } from './mods';
import { FREE, manpowerMax, newArmy, newFleet } from './state';
import type { GameState, Nation, Province, Ships, Units } from './types';
import { clamp, totalMen } from './util';

const TAX = [0.7, 1, 1.35];

export function provinceTax(s: GameState, p: Province) {
  const n = s.nazioni[p.owner];
  if (!n || n.libera || p.controller !== p.owner) return 0;
  let t = p.pop * 0.035 * (1 + 0.15 * (p.edifici.mercato ?? 0) + 0.05 * (p.edifici.foro ?? 0)) * TAX[n.tasse];
  if (p.cultura !== n.cultura) t *= 0.8;
  if (p.focus === 'commercio') t *= 1.25;
  if (p.focus === 'ordine') t *= 0.9;
  t *= 1 - p.malcontento / 150;
  return t;
}
export function provinceTrade(s: GameState, p: Province) {
  if (!p.costiera || p.controller !== p.owner || s.nazioni[p.owner]?.libera) return 0;
  return p.pop * 0.008 * (1 + 0.6 * (p.edifici.porto ?? 0)) * (p.focus === 'commercio' ? 1.25 : 1);
}
export function provinceKnowledge(p: Province) {
  return p.pop * 0.004 + 3 * (p.edifici.biblioteca ?? 0) + (p.capitale ? 1.5 : 0);
}
// produzione mensile del bene della provincia (+ grano di base in pianura)
export function provinceGoods(s: GameState, p: Province): Partial<Record<Bene, number>> {
  const n = s.nazioni[p.owner];
  if (!n || n.libera || p.controller !== p.owner) return {};
  const k = (1 + mv(n, 'beni')) * (p.focus === 'agricoltura' ? 1.3 : 1);
  const out: Partial<Record<Bene, number>> = {};
  const base = p.pop * 0.02 * k;
  out[p.bene] = base * (p.bene === 'grano' ? 2.2 * (1 + 0.25 * (p.edifici.granaio ?? 0)) : 1);
  // ogni provincia produce anche un po' di grano per sé
  out.grano = (out.grano ?? 0) + p.pop * 0.016 * k * (1 + 0.15 * (p.edifici.fattorie ?? 0));
  if (p.edifici.fucine) out.ferro = (out.ferro ?? 0) * (1 + 0.5 * p.edifici.fucine) + 2 * p.edifici.fucine;
  return out;
}

export function nationMods(n: Nation) {
  return {
    tasse: Math.max(0.2, 1 + mv(n, 'tasse')),
    commercio: Math.max(0.2, 1 + mv(n, 'commercio')),
    sapere: Math.max(0.2, 1 + mv(n, 'sapere')),
    edifici: Math.max(0.3, 1 + mv(n, 'costoEdifici')),
    tempo: Math.max(0.3, 1 + mv(n, 'tempoEdifici')),
  };
}

export function budget(s: GameState, id: string) {
  const n = s.nazioni[id];
  const m = nationMods(n);
  let tasse = 0, commercio = 0, sapere = 0, occupazione = 0;
  const ix = index(s);
  for (const p of ix.owner.get(id) ?? []) { tasse += provinceTax(s, p) * m.tasse; commercio += provinceTrade(s, p) * m.commercio; if (p.controller === id) sapere += provinceKnowledge(p); }
  for (const p of ix.ctrl.get(id) ?? []) occupazione += p.pop * 0.012;
  sapere *= m.sapere;
  let tributiIn = 0, tributiOut = 0;
  const lordo = tasse + commercio;
  if (n.signore) tributiOut = lordo * 0.2;
  for (const v of Object.values(s.nazioni)) if (v.signore === id && v.viva) tributiIn += (v.bilancio?.entrate ?? 0) * 0.2;
  let eserciti = 0, flotte = 0;
  const mant = Math.max(0.3, 1 + mv(n, 'mantenimento'));
  for (const a of ix.army.get(id) ?? []) {
    for (const [t, k] of Object.entries(a.units)) eserciti += ((k ?? 0) / 1000) * UNITS[t as UnitType].mantenimento * mant;
    for (const [t, k] of Object.entries(a.ships)) flotte += (k ?? 0) * SHIPS[t as ShipType].mantenimento;
  }
  let consiglio = 0;
  for (const p of Object.values(n.consiglio ?? {})) if (p) consiglio += 1 + (p.amm + p.dip + p.mil) * 0.25;
  // il mercato paga e incassa subito: qui solo come informazione (mese scorso)
  const scambi = n.scambiUltimo ? n.scambiUltimo.entrate - n.scambiUltimo.uscite : 0;
  const entrate = tasse + commercio + occupazione + tributiIn;
  const uscite = eserciti + flotte + tributiOut + consiglio;
  return { tasse, commercio, occupazione, tributiIn, tributiOut, eserciti, flotte, consiglio, scambi, entrate, uscite, netto: entrate - uscite, sapere };
}

// ——— beni: produzione, consumo, scambi automatici ———
export function goodsFlow(s: GameState, n: Nation) {
  const prod = Object.fromEntries(BENI_LIST.map((b) => [b, 0])) as Record<Bene, number>;
  const cons = Object.fromEntries(BENI_LIST.map((b) => [b, 0])) as Record<Bene, number>;
  let pop = 0;
  const ix = index(s);
  for (const p of ix.owner.get(n.id) ?? []) {
    pop += p.pop;
    for (const [b, v] of Object.entries(provinceGoods(s, p))) prod[b as Bene] += v ?? 0;
  }
  let men = 0, horses = 0;
  for (const a of ix.army.get(n.id) ?? []) if (a.kind === 'terra') { men += totalMen(a.units); horses += (a.units.cavalleria ?? 0) + (a.units.catafratti ?? 0); }
  cons.grano = pop * 0.022 + men * 0.0006;
  cons.bestiame = horses * 0.0004;
  cons.lusso = pop * 0.002;
  cons.legname = pop * 0.002;
  return { prod, cons };
}
function monthlyGoods(s: GameState, n: Nation) {
  const { prod, cons } = goodsFlow(s, n);
  n.scambiUltimo = n.scambiMese ?? { entrate: 0, uscite: 0 };
  n.scambiMese = { entrate: 0, uscite: 0 };
  const trade = n.leggi?.commercio === 'libero' ? 1.15 : n.leggi?.commercio === 'protezionismo' ? 0.85 : 1;
  const mine = index(s).owner.get(n.id) ?? [];
  const coastal = mine.some((p) => p.costiera);
  const flussi = {} as Record<Bene, { prod: number; cons: number; scambio: number }>;
  for (const b of BENI_LIST) {
    let stock = (n.beni[b] ?? 0) + prod[b] - cons[b];
    const scambio = 0;
    const reserve = Math.max(30, cons[b] * 12);
    // eccedenze e carenze passano dal mercato mondiale (se l'amministrazione commercia da sola)
    if (n.autoScambi !== false || n.id !== s.giocatore) stock = autoTrade(s, n, b, stock, reserve, trade);
    if (b === 'grano' && stock < 0) {
      // carestia
      const granai = mine.some((p) => (p.edifici.granaio ?? 0) > 0);
      for (const p of mine) { p.pop *= granai ? 0.998 : 0.995; p.malcontento = clamp(p.malcontento + 2, 0, 100); }
      n.stabilita = clamp(n.stabilita - 1, 0, 100);
      if (n.id === s.giocatore && Math.floor(s.giorno / 30) % 3 === 0) log(s, 'Carestia! Il grano non basta a sfamare il popolo e le truppe.', 'economia', undefined, [n.id]);
    }
    if (b === 'lusso' && stock > reserve) n.stabilita = clamp(n.stabilita + 0.2, 0, 100);
    n.beni[b] = Math.max(0, stock);
    flussi[b] = { prod: prod[b], cons: cons[b], scambio };
  }
  n.flussi = flussi;
}

// bilancio mensile di una nazione: ogni nazione ha il suo giorno del mese (niente picchi di calcolo)
export function monthlyNation(s: GameState, n: Nation) {
  {
    if (!n.viva || n.ribelle || n.libera) return;
    monthlyGoods(s, n);
    const b = budget(s, n.id);
    const mpMax = manpowerMax(s, n.id);
    n.bilancio = { entrate: b.tasse + b.commercio, uscite: b.uscite, sapere: b.sapere, manodoperaMax: mpMax };
    n.oro += b.netto;
    n.manodopera = Math.min(mpMax, n.manodopera + mpMax / 48);
    research(s, n, b.sapere);
    if (n.oro < 0) {
      n.stabilita = clamp(n.stabilita - 1.5, 0, 100);
      for (const a of s.armate) if (a.owner === n.id) a.morale = Math.max(0, a.morale - 0.05);
      if (n.id === s.giocatore && Math.floor(s.giorno / 30) % 3 === 0) log(s, 'Il tesoro è vuoto: le truppe non ricevono la paga e il malcontento cresce.', 'economia', undefined, [n.id]);
    }
  }
}
export function monthlyEconomy(s: GameState) {
  for (const n of Object.values(s.nazioni)) monthlyNation(s, n);
  monthlyPopulation(s);
}
export function monthlyPopulation(s: GameState) {
  for (const p of Object.values(s.province)) {
    const n = s.nazioni[p.owner];
    const max = p.popMax * (1 + 0.2 * (p.edifici.acquedotto ?? 0)) * (1 + mv(n, 'popMax'));
    const rate = 0.004 * (1 + 0.3 * (p.edifici.fattorie ?? 0) + 0.15 * (p.edifici.acquedotto ?? 0)) * Math.max(0.2, 1 + mv(n, 'crescita')) * (p.focus === 'agricoltura' ? 1.2 : 1);
    let g = p.pop * rate * (1 - p.pop / max);
    if (p.assedio) g -= p.pop * 0.006;
    else if (p.controller !== p.owner) g -= p.pop * 0.002;
    p.pop = Math.max(3, p.pop + g);
  }
}

// ——— ricerca: due rami in parallelo ———
function research(s: GameState, n: Nation, sapere: number) {
  const cur = n.ricerca ? TECH[n.ricerca] : null, curM = n.ricercaM ? TECH[n.ricercaM] : null;
  let qm = clamp(n.quotaMil ?? 0.4, 0, 1);
  if (!cur && curM) qm = 1; else if (cur && !curM) qm = 0;
  if (!cur && !curM) { n.sapere += sapere; return; }
  n.progC += sapere * (1 - qm) + (cur ? Math.min(n.sapere, 5) : 0);
  n.progM += sapere * qm;
  if (cur) n.sapere = Math.max(0, n.sapere - Math.min(n.sapere, 5));
  const done = (t: TechDef) => {
    n.tech.push(t.id);
    if (t.id === 'elefanti') n.elefanti = true;
    if (n.id === s.giocatore) log(s, `I nostri studiosi completano: ${t.nome}.`, 'economia', undefined, [n.id]);
  };
  if (cur && n.progC >= techCost(cur)) { n.progC -= techCost(cur); done(cur); n.ricerca = null; }
  if (curM && n.progM >= techCost(curM)) { n.progM -= techCost(curM); done(curM); n.ricercaM = null; }
}
export function availableTechs(n: Nation, ramo?: TechDef['ramo']) {
  return TECHS.filter((t) => (!ramo || t.ramo === ramo) && !n.tech.includes(t.id) && t.req.every((r) => n.tech.includes(r)));
}
export function eraOf(n: Nation) {
  let tier = 0;
  for (const t of n.tech) tier = Math.max(tier, TECH[t]?.tier ?? 0);
  return tier;
}

// ——— edifici ———
export function buildingCost(_s: GameState, n: Nation, p: Province, e: Edificio) {
  const lvl = p.edifici[e] ?? 0;
  const m = nationMods(n);
  const beni: Partial<Record<Bene, number>> = {};
  for (const [b, v] of Object.entries(BENI_EDIFICI[e] ?? {})) beni[b as Bene] = Math.round((v ?? 0) * (1 + lvl * 0.5));
  return { costo: Math.round(EDIFICI[e].costo * (1 + lvl * 0.8) * m.edifici), giorni: Math.round(EDIFICI[e].giorni * m.tempo), beni };
}
export function buildingMax(n: Nation, e: Edificio) {
  return EDIFICI[e].max + (e === 'biblioteca' && n.tech.includes('scienza') ? 1 : 0);
}
export function canBuild(s: GameState, nid: string, pid: string, e: Edificio): string | null {
  const n = s.nazioni[nid], p = s.province[pid];
  if (!n || !p) return 'Provincia non valida';
  if (p.owner !== nid) return 'Non è una nostra provincia';
  if (p.controller !== nid) return 'La provincia è occupata';
  if (p.cantiere) return 'C’è già un cantiere aperto';
  const req = EDIFICI[e].req;
  if (req && !n.tech.includes(req)) return `Serve la tecnologia ${TECH[req]?.nome ?? req}`;
  if ((p.edifici[e] ?? 0) >= buildingMax(n, e)) return 'Livello massimo raggiunto';
  if (e === 'porto' && !p.costiera) return 'La provincia non ha sbocco sul mare';
  const { costo, beni } = buildingCost(s, n, p, e);
  if (n.oro < costo) return `Servono ${costo} talenti`;
  for (const [b, v] of Object.entries(beni)) if ((n.beni[b as Bene] ?? 0) < (v ?? 0)) return `Servono ${v} di ${BENI[b as Bene].nome.toLowerCase()}`;
  return null;
}
export function startBuilding(s: GameState, nid: string, pid: string, e: Edificio) {
  const err = canBuild(s, nid, pid, e);
  if (err) return err;
  const n = s.nazioni[nid], p = s.province[pid];
  const { costo, giorni, beni } = buildingCost(s, n, p, e);
  n.oro -= costo;
  for (const [b, v] of Object.entries(beni)) n.beni[b as Bene] -= v ?? 0;
  p.cantiere = { e, giorni };
  return null;
}

// ——— reclutamento ———
export function recruitableUnits(n: Nation): UnitType[] {
  const c = cultureOf(n.cultura);
  const out = new Set<UnitType>(c.unita.filter((u) => u !== 'elefanti' && u !== 'catafratti' && u !== 'macchine'));
  if (hasUnlock(n, 'unita', 'catafratti') || c.unita.includes('catafratti') && n.tech.includes('equitazione')) out.add('catafratti');
  if (n.elefanti || c.unita.includes('elefanti')) out.add('elefanti');
  if (hasUnlock(n, 'unita', 'macchine')) out.add('macchine');
  return UNIT_ORDER.filter((u) => out.has(u));
}
const UNIT_ORDER: UnitType[] = ['pesante', 'leggera', 'tiratori', 'cavalleria', 'catafratti', 'elefanti', 'macchine'];
export function recruitCost(n: Nation | undefined, units: Units) {
  let oro = 0, men = 0;
  const beni: Partial<Record<Bene, number>> = {};
  const k = n ? Math.max(0.3, 1 + mv(n, 'costoUnita')) : 1;
  const mercenari = n?.leggi?.leva === 'mercenari';
  for (const [t, q] of Object.entries(units)) {
    oro += ((q ?? 0) / 1000) * UNITS[t as UnitType].costo * k; men += q ?? 0;
    for (const [b, v] of Object.entries(BENI_UNITA[t as UnitType] ?? {})) beni[b as Bene] = (beni[b as Bene] ?? 0) + ((q ?? 0) / 1000) * (v ?? 0);
  }
  return { oro: Math.round(oro), men: mercenari ? Math.round(men * 0.3) : men, totale: men, beni };
}
export function canRecruit(s: GameState, nid: string, pid: string, units: Units): string | null {
  const n = s.nazioni[nid], p = s.province[pid];
  if (!p || p.owner !== nid || p.controller !== nid) return 'Si può reclutare solo in province proprie e libere';
  if (p.assedio) return 'La provincia è assediata';
  const { oro, men, totale, beni } = recruitCost(n, units);
  if (totale <= 0) return 'Nessuna unità selezionata';
  if (n.oro < oro) return `Servono ${oro} talenti`;
  if (n.manodopera < men) return 'Manodopera insufficiente';
  for (const [b, v] of Object.entries(beni)) if ((n.beni[b as Bene] ?? 0) < (v ?? 0)) return `Servono ${Math.ceil(v ?? 0)} di ${BENI[b as Bene].nome.toLowerCase()}`;
  const allowed = recruitableUnits(n);
  for (const t of Object.keys(units)) if (!allowed.includes(t as UnitType)) return 'Unità non disponibile';
  return null;
}
export function recruit(s: GameState, nid: string, pid: string, units: Units) {
  const err = canRecruit(s, nid, pid, units);
  if (err) return err;
  const n = s.nazioni[nid], p = s.province[pid];
  const { oro, men, beni } = recruitCost(n, units);
  n.oro -= oro; n.manodopera -= men;
  for (const [b, v] of Object.entries(beni)) n.beni[b as Bene] -= v ?? 0;
  const giorni = Math.round(45 * (1 - 0.2 * (p.edifici.caserma ?? 0)));
  (p.addestramento ??= []).push({ owner: nid, units, giorni });
  return null;
}
export function shipCost(ships: Ships) {
  let oro = 0, legname = 0;
  for (const [t, k] of Object.entries(ships)) { oro += (k ?? 0) * SHIPS[t as ShipType].costo; legname += (k ?? 0) * (t === 'quinqueremi' ? 2 : 1); }
  return { oro: Math.round(oro), legname };
}
export function canBuildShips(s: GameState, nid: string, pid: string, ships: Ships): string | null {
  const n = s.nazioni[nid], p = s.province[pid];
  if (!p || p.owner !== nid || p.controller !== nid) return 'Provincia non valida';
  if (!p.costiera) return 'Serve una provincia costiera';
  if (!(p.edifici.porto ?? 0) && !p.capitale) return 'Serve un porto';
  if ((ships.quinqueremi ?? 0) > 0 && !hasUnlock(n, 'navi', 'quinqueremi')) return 'Serve la tecnologia Quinquereme';
  const { oro, legname } = shipCost(ships);
  if (oro <= 0) return 'Nessuna nave';
  if (n.oro < oro) return `Servono ${oro} talenti`;
  if ((n.beni.legname ?? 0) < legname) return `Servono ${legname} di legname`;
  return null;
}
export function buildShips(s: GameState, nid: string, pid: string, ships: Ships) {
  const err = canBuildShips(s, nid, pid, ships);
  if (err) return err;
  const { oro, legname } = shipCost(ships);
  s.nazioni[nid].oro -= oro;
  s.nazioni[nid].beni.legname -= legname;
  (s.province[pid].cantiereNavale ??= []).push({ owner: nid, ships, giorni: 60 });
  return null;
}

// ——— colonizzazione delle terre libere ———
export function colonyCost(p: Province, n?: Nation, oltremare = false) {
  const k = n?.tech.includes('colonie') ? 0.75 : 1;
  return { oro: Math.round((50 + p.pop * 0.25) * (oltremare ? 1.6 : 1) * k), uomini: 1000, giorni: Math.round((oltremare ? 300 : 240) * k) };
}
// colonia oltremare: terre delle Americhe raggiungibili via oceano, dopo la scoperta e con la navigazione oceanica
export function overseas(s: GameState, n: Nation, pid: string) {
  const p = s.province[pid];
  if (!p || !s.scoperte?.america || !inAmerica(pid) || inAmerica(n.capitale)) return false;
  if (!n.tech.includes('nav_oceanica') || !p.costiera) return false;
  return (index(s).owner.get(n.id) ?? []).some((x) => x.costiera);
}
export function canColonize(s: GameState, nid: string, pid: string): string | null {
  const n = s.nazioni[nid], p = s.province[pid];
  if (!n || !p) return 'Provincia non valida';
  if (p.owner !== FREE) return 'La provincia appartiene già a qualcuno';
  if (p.colonia) return p.colonia.owner === nid ? 'Colonia già in fondazione' : 'Un’altra nazione la sta colonizzando';
  // nelle Americhe dal Vecchio Mondo si arriva solo con la colonizzazione oltremare
  const viaMare = !inAmerica(pid) || inAmerica(n.capitale);
  const near = landNeighbors(pid).some((x) => s.province[x.to]?.owner === nid)
    || (viaMare && coastSeas(pid).some((sea) => seaCoasts(sea).some((c) => s.province[c]?.owner === nid)));
  const far = !near && overseas(s, n, pid);
  if (!near && !far) return s.scoperte && !s.scoperte.america && inAmerica(pid) ? 'Terre sconosciute' : inAmerica(pid) && !n.tech.includes('nav_oceanica') && s.scoperte?.america ? 'Serve la navigazione oceanica' : 'Serve una nostra provincia confinante o sullo stesso mare';
  const max = n.tech.includes('colonie') ? 4 : n.tech.includes('nav_oceanica') ? 3 : 2;
  if (Object.values(s.province).filter((x) => x.colonia?.owner === nid).length >= max) return `Al massimo ${max} colonie alla volta`;
  const c = colonyCost(p, n, far);
  if (n.oro < c.oro) return `Servono ${c.oro} talenti`;
  if (n.manodopera < c.uomini) return 'Servono 1.000 coloni (manodopera)';
  return null;
}
export function colonize(s: GameState, nid: string, pid: string) {
  const err = canColonize(s, nid, pid);
  if (err) return err;
  const p = s.province[pid], n = s.nazioni[nid];
  const near = landNeighbors(pid).some((x) => s.province[x.to]?.owner === nid) || coastSeas(pid).some((sea) => seaCoasts(sea).some((c) => s.province[c]?.owner === nid));
  const c = colonyCost(p, n, !near);
  n.oro -= c.oro; n.manodopera -= c.uomini;
  p.colonia = { owner: nid, giorni: c.giorni };
  return null;
}

export function dailyProduction(s: GameState) {
  for (const p of Object.values(s.province)) {
    if (p.colonia && --p.colonia.giorni <= 0) {
      const nid = p.colonia.owner;
      p.colonia = undefined;
      if (s.nazioni[nid]?.viva && p.owner === FREE) {
        p.owner = nid; p.controller = nid; p.malcontento = 30; p.rivendicazioni.push(nid); p.pop += 1; invalidateIndex();
        log(s, `${s.nazioni[nid].nome} fonda una colonia in ${p.nome}.`, 'economia', p.id, [nid]);
      }
    }
    if (p.cantiere) {
      if (p.controller === p.owner && --p.cantiere.giorni <= 0) {
        const e = p.cantiere.e;
        p.edifici[e] = (p.edifici[e] ?? 0) + 1;
        if (e === 'fattorie') p.popMax *= 1.15;
        if (p.owner === s.giocatore) log(s, `Completato: ${EDIFICI[e].nome} (livello ${p.edifici[e]}) a ${p.citta}.`, 'economia', p.id, [p.owner]);
        p.cantiere = undefined;
      }
    }
    if (p.addestramento?.length) {
      for (const r of p.addestramento) r.giorni--;
      const ready = p.addestramento.filter((r) => r.giorni <= 0);
      p.addestramento = p.addestramento.filter((r) => r.giorni > 0);
      for (const r of ready) {
        if (p.controller !== r.owner) continue;
        const host = s.armate.find((a) => a.owner === r.owner && a.loc === p.id && a.kind === 'terra' && !a.path.length && !a.battaglia);
        if (host) {
          for (const [t, k] of Object.entries(r.units)) {
            host.units[t as UnitType] = (host.units[t as UnitType] ?? 0) + (k ?? 0);
            host.organico[t as UnitType] = (host.organico[t as UnitType] ?? 0) + (k ?? 0);
          }
        } else {
          const a = newArmy(s, r.owner, p.id, { ...r.units });
          a.morale = 0.8;
          s.armate.push(a);
        }
        if (r.owner === s.giocatore) log(s, `Nuove truppe pronte a ${p.citta} (${Math.round(totalMen(r.units))} uomini).`, 'guerra', p.id, [r.owner]);
      }
      if (!p.addestramento.length) p.addestramento = undefined;
    }
    if (p.cantiereNavale?.length) {
      for (const r of p.cantiereNavale) r.giorni--;
      const ready = p.cantiereNavale.filter((r) => r.giorni <= 0);
      p.cantiereNavale = p.cantiereNavale.filter((r) => r.giorni > 0);
      for (const r of ready) {
        const sea = coastSeas(p.id)[0];
        if (!sea) continue;
        const host = s.armate.find((a) => a.owner === r.owner && a.loc === sea && a.kind === 'mare' && !a.path.length && !a.battaglia);
        if (host) for (const [t, k] of Object.entries(r.ships)) host.ships[t as ShipType] = (host.ships[t as ShipType] ?? 0) + (k ?? 0);
        else s.armate.push(newFleet(s, r.owner, sea, { ...r.ships }));
        if (r.owner === s.giocatore) log(s, `Nuove navi varate a ${p.citta}.`, 'guerra', p.id, [r.owner]);
      }
      if (!p.cantiereNavale.length) p.cantiereNavale = undefined;
    }
  }
}
