// Economia: tasse, commercio, mantenimento, edifici, reclutamento, ricerca, popolazione.
import { cultureOf, EDIFICI, SHIPS, TECH, TECHS, UNITS, type Edificio, type ShipType, type UnitType } from './defs';
import { coastSeas } from './map';
import { log } from './log';
import { manpowerMax, newArmy, newFleet } from './state';
import type { GameState, Nation, Province, Ships, Units } from './types';
import { clamp, totalMen } from './util';

const TAX = [0.7, 1, 1.35];

export function provinceTax(s: GameState, p: Province) {
  const n = s.nazioni[p.owner];
  if (!n || p.controller !== p.owner) return 0;
  let t = p.pop * 0.035 * (1 + 0.15 * (p.edifici.mercato ?? 0)) * TAX[n.tasse];
  if (p.cultura !== n.cultura) t *= 0.8;
  t *= 1 - p.malcontento / 150;
  return t;
}
export function provinceTrade(s: GameState, p: Province) {
  if (!p.costiera || p.controller !== p.owner) return 0;
  return p.pop * 0.008 * (1 + 0.6 * (p.edifici.porto ?? 0));
}
export function provinceKnowledge(p: Province) {
  return p.pop * 0.003 + 3 * (p.edifici.biblioteca ?? 0) + (p.capitale ? 1 : 0);
}

export function nationMods(n: Nation) {
  const t = n.sovrano.tratti;
  return {
    tasse: (n.tech.includes('monetazione') ? 1.1 : 1) * (t.includes('mercante') ? 1.1 : 1) * (1 + 0.03 * n.sovrano.amm),
    sapere: (n.tech.includes('filosofia') ? 1.2 : 1) * (n.tech.includes('scienza') ? 1.25 : 1) * (t.includes('erudito') ? 1.15 : 1),
    edifici: n.tech.includes('architettura') ? 0.75 : 1,
  };
}

export function budget(s: GameState, id: string) {
  const n = s.nazioni[id];
  const m = nationMods(n);
  let tasse = 0, commercio = 0, sapere = 0, occupazione = 0;
  for (const p of Object.values(s.province)) {
    if (p.owner === id) { tasse += provinceTax(s, p) * m.tasse; commercio += provinceTrade(s, p) * m.tasse; if (p.controller === id) sapere += provinceKnowledge(p); }
    else if (p.controller === id && p.owner !== id) occupazione += p.pop * 0.012;
  }
  sapere *= m.sapere;
  let tributiIn = 0, tributiOut = 0;
  const lordo = tasse + commercio;
  if (n.signore) tributiOut = lordo * 0.2;
  for (const v of Object.values(s.nazioni)) if (v.signore === id && v.viva) tributiIn += (v.bilancio?.entrate ?? 0) * 0.2;
  let eserciti = 0, flotte = 0;
  for (const a of s.armate) {
    if (a.owner !== id) continue;
    for (const [t, k] of Object.entries(a.units)) eserciti += ((k ?? 0) / 1000) * UNITS[t as UnitType].mantenimento;
    for (const [t, k] of Object.entries(a.ships)) flotte += (k ?? 0) * SHIPS[t as ShipType].mantenimento;
  }
  const entrate = tasse + commercio + occupazione + tributiIn;
  const uscite = eserciti + flotte + tributiOut;
  return { tasse, commercio, occupazione, tributiIn, tributiOut, eserciti, flotte, entrate, uscite, netto: entrate - uscite, sapere };
}

export function monthlyEconomy(s: GameState) {
  for (const n of Object.values(s.nazioni)) {
    if (!n.viva || n.ribelle) continue;
    const b = budget(s, n.id);
    const mpMax = manpowerMax(s, n.id);
    n.bilancio = { entrate: b.tasse + b.commercio, uscite: b.uscite, sapere: b.sapere, manodoperaMax: mpMax };
    n.oro += b.netto;
    n.sapere += b.sapere;
    n.manodopera = Math.min(mpMax, n.manodopera + mpMax / 48);
    // ricerca
    if (n.ricerca && TECH[n.ricerca] && n.sapere >= TECH[n.ricerca].costo) {
      n.sapere -= TECH[n.ricerca].costo;
      n.tech.push(n.ricerca);
      if (n.ricerca === 'elefanti') n.elefanti = true;
      if (n.id === s.giocatore) log(s, `I nostri studiosi completano: ${TECH[n.ricerca].nome}.`, 'economia', undefined, [n.id]);
      n.ricerca = null;
    }
    if (n.oro < 0) {
      n.stabilita = clamp(n.stabilita - 1.5, 0, 100);
      for (const a of s.armate) if (a.owner === n.id) a.morale = Math.max(0, a.morale - 0.05);
      if (n.id === s.giocatore && Math.floor(s.giorno / 30) % 3 === 0) log(s, 'Il tesoro è vuoto: le truppe non ricevono la paga e il malcontento cresce.', 'economia', undefined, [n.id]);
    }
  }
  // popolazione
  for (const p of Object.values(s.province)) {
    const n = s.nazioni[p.owner];
    let rate = 0.004 * (1 + 0.3 * (p.edifici.fattorie ?? 0)) * (n?.tech.includes('irrigazione') ? 1.3 : 1);
    let g = p.pop * rate * (1 - p.pop / p.popMax);
    if (p.assedio) g -= p.pop * 0.006;
    else if (p.controller !== p.owner) g -= p.pop * 0.002;
    p.pop = Math.max(5, p.pop + g);
  }
}

export function availableTechs(n: Nation) {
  return TECHS.filter((t) => !n.tech.includes(t.id) && t.req.every((r) => n.tech.includes(r)));
}

export function buildingCost(s: GameState, n: Nation, p: Province, e: Edificio) {
  const lvl = p.edifici[e] ?? 0;
  const m = nationMods(n).edifici;
  return { costo: Math.round(EDIFICI[e].costo * (1 + lvl * 0.8) * m), giorni: Math.round(EDIFICI[e].giorni * m) };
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
  if ((p.edifici[e] ?? 0) >= buildingMax(n, e)) return 'Livello massimo raggiunto';
  if (e === 'porto' && !p.costiera) return 'La provincia non ha sbocco sul mare';
  const { costo } = buildingCost(s, n, p, e);
  if (n.oro < costo) return `Servono ${costo} talenti`;
  return null;
}
export function startBuilding(s: GameState, nid: string, pid: string, e: Edificio) {
  const err = canBuild(s, nid, pid, e);
  if (err) return err;
  const n = s.nazioni[nid], p = s.province[pid];
  const { costo, giorni } = buildingCost(s, n, p, e);
  n.oro -= costo;
  p.cantiere = { e, giorni };
  return null;
}

export function recruitableUnits(n: Nation): UnitType[] {
  const c = cultureOf(n.cultura);
  const out = new Set<UnitType>(c.unita);
  if (n.tech.includes('cavalleria_pesante')) out.add('catafratti');
  if (n.elefanti) out.add('elefanti');
  if (n.tech.includes('assedio')) out.add('macchine');
  return [...out];
}
export function recruitCost(units: Units) {
  let oro = 0, men = 0;
  for (const [t, k] of Object.entries(units)) { oro += ((k ?? 0) / 1000) * UNITS[t as UnitType].costo; men += k ?? 0; }
  return { oro: Math.round(oro), men };
}
export function canRecruit(s: GameState, nid: string, pid: string, units: Units): string | null {
  const n = s.nazioni[nid], p = s.province[pid];
  if (!p || p.owner !== nid || p.controller !== nid) return 'Si può reclutare solo in province proprie e libere';
  if (p.assedio) return 'La provincia è assediata';
  const { oro, men } = recruitCost(units);
  if (men <= 0) return 'Nessuna unità selezionata';
  if (n.oro < oro) return `Servono ${oro} talenti`;
  if (n.manodopera < men) return 'Manodopera insufficiente';
  const allowed = recruitableUnits(n);
  for (const t of Object.keys(units)) if (!allowed.includes(t as UnitType)) return 'Unità non disponibile';
  return null;
}
export function recruit(s: GameState, nid: string, pid: string, units: Units) {
  const err = canRecruit(s, nid, pid, units);
  if (err) return err;
  const n = s.nazioni[nid], p = s.province[pid];
  const { oro, men } = recruitCost(units);
  n.oro -= oro; n.manodopera -= men;
  const giorni = Math.round(45 * (1 - 0.2 * (p.edifici.caserma ?? 0)));
  (p.addestramento ??= []).push({ owner: nid, units, giorni });
  return null;
}
export function canBuildShips(s: GameState, nid: string, pid: string, ships: Ships): string | null {
  const n = s.nazioni[nid], p = s.province[pid];
  if (!p || p.owner !== nid || p.controller !== nid) return 'Provincia non valida';
  if (!p.costiera) return 'Serve una provincia costiera';
  if (!(p.edifici.porto ?? 0) && !p.capitale) return 'Serve un porto';
  if ((ships.quinqueremi ?? 0) > 0 && !n.tech.includes('quinquereme')) return 'Serve la tecnologia Quinquereme';
  let oro = 0;
  for (const [t, k] of Object.entries(ships)) oro += (k ?? 0) * SHIPS[t as ShipType].costo;
  if (oro <= 0) return 'Nessuna nave';
  if (n.oro < oro) return `Servono ${Math.round(oro)} talenti`;
  return null;
}
export function buildShips(s: GameState, nid: string, pid: string, ships: Ships) {
  const err = canBuildShips(s, nid, pid, ships);
  if (err) return err;
  let oro = 0;
  for (const [t, k] of Object.entries(ships)) oro += (k ?? 0) * SHIPS[t as ShipType].costo;
  s.nazioni[nid].oro -= oro;
  (s.province[pid].cantiereNavale ??= []).push({ owner: nid, ships, giorni: 60 });
  return null;
}

export function dailyProduction(s: GameState) {
  for (const p of Object.values(s.province)) {
    if (p.cantiere) {
      if (p.controller !== p.owner) { /* lavori sospesi durante l'occupazione */ }
      else if (--p.cantiere.giorni <= 0) {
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
