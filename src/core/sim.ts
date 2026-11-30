// Ciclo di simulazione: un passo = un giorno.
import { aiArmies, aiDiplomacy, aiEconomy } from '../ai/ai';
import { dailyProduction, monthlyNation, monthlyPopulation } from './economy';
import { battleDay, cleanupArmies, dailyMorale, monthlyMilitary, moveArmies, seaInterception, sieges, startBattles } from './military';
import {
  applyElection, checkCapitals, checkPretenders, makePeace, monthlyDynasty, monthlyInternal, monthlyOpinion, monthlyVassals, rulerDies, scheduledWars,
} from './politics';
import type { GameEvent, GameState, Persona } from './types';
import { bumpMods } from './mods';
import { log } from './log';
import { inAmerica, MP } from './map';
import { FREE, isHuman } from './state';
import { GIORNO_SCOPERTA } from '../data/world1490';
import { dailyMarket, monthlyMarket } from './market';

const HASH = new Map<string, number>();
function hash(id: string) {
  const c = HASH.get(id);
  if (c !== undefined) return c;
  const v = hash0(id); HASH.set(id, v); return v;
}
function hash0(id: string) {
  let h = 0;
  for (let i = 0; i < id.length; i++) h = (h * 31 + id.charCodeAt(i)) | 0;
  return Math.abs(h);
}

export function ask(s: GameState, e: Omit<GameEvent, 'id'>) {
  s.eventi.push({ ...e, id: s.nextId++ });
}

export function tick(s: GameState) {
  s.giorno++;
  bumpMods();
  moveArmies(s);
  seaInterception(s);
  startBattles(s);
  for (const b of [...s.battaglie]) battleDay(s, b);
  sieges(s);
  dailyProduction(s);
  dailyMarket(s);
  dailyMorale(s);
  cleanupArmies(s);
  for (const n of Object.values(s.nazioni)) {
    if (!n.viva || isHuman(s, n.id) || n.libera) continue;
    if ((hash(n.id) + s.giorno) % 5 === 0) aiArmies(s, n.id);
  }
  // le decisioni mensili dell'IA sono distribuite sui 30 giorni (niente picchi di calcolo)
  for (const n of Object.values(s.nazioni)) {
    if (!n.viva || n.ribelle || n.libera) continue;
    const h = (hash(n.id) + s.giorno) % 30;
    if (h === 0) monthlyNation(s, n);
    if (h === 0 && !isHuman(s, n.id)) { aiEconomy(s, n.id); aiDiplomacy(s, n.id, (e) => ask(s, e)); }
  }
  checkPretenders(s);
  if (s.scoperte && !s.scoperte.america && s.giorno >= GIORNO_SCOPERTA) discoverAmerica(s);
  scheduledWars(s, (e) => ask(s, e));
  // sovrano caduto in battaglia
  for (const n of Object.values(s.nazioni)) if (n.viva && n.sovrano.eta >= 200 && !n.libera) { n.sovrano.eta = 60; rulerDies(s, n, (e) => ask(s, e)); }
  if (s.giorno % 30 === 0) monthly(s);
  // gli eventi interessano solo le nazioni guidate da persone
  if (s.eventi.length) s.eventi = s.eventi.filter((e) => isHuman(s, e.per));
}

// 12 ottobre 1492: le navi genovesi di Cristoforo Colombo raggiungono il Nuovo Mondo
export function discoverAmerica(s: GameState) {
  s.scoperte = { ...s.scoperte, america: true };
  const g = s.nazioni.genova;
  const chi = g?.viva ? g : Object.values(s.nazioni).find((n) => n.viva && n.tech.includes('nav_oceanica') && !inAmerica(n.capitale));
  const testo = chi?.id === 'genova'
    ? 'Cristoforo Colombo, navigatore della Repubblica di Genova, approda con le sue caravelle su un’isola oltre l’Oceano: non sono le Indie, ma un Nuovo Mondo.'
    : `Navigatori di ${chi?.nome ?? 'una potenza europea'} raggiungono terre sconosciute oltre l’Oceano: un Nuovo Mondo.`;
  log(s, `${testo} Comincia la corsa alle colonie.`, 'diplomazia', undefined, chi ? [chi.id] : []);
  // la prima colonia genovese nei Caraibi
  if (chi) {
    const cands = Object.values(s.province).filter((p) => p.owner === FREE && !p.colonia && p.costiera && inAmerica(p.id) && MP[p.id].clat > 10 && MP[p.id].clat < 24 && MP[p.id].clon > -86);
    const first = cands.sort((a, b) => MP[b.id].clon - MP[a.id].clon)[0];
    if (first) first.colonia = { owner: chi.id, giorni: 120 };
  }
  for (const per of s.umani ?? [s.giocatore]) ask(s, { tipo: 'info', per, titolo: 'La scoperta del Nuovo Mondo', testo: `${testo}\n\nLe nazioni con la navigazione oceanica possono ora fondare colonie oltremare sulle coste delle Americhe: scegli una provincia costiera libera e fonda una colonia.`, scelte: [{ testo: 'Verso il Nuovo Mondo', azione: 'ok' }] });
}

function monthly(s: GameState) {
  const asker = (e: Omit<GameEvent, 'id'>) => ask(s, e);
  monthlyPopulation(s);
  monthlyMarket(s);
  monthlyMilitary(s);
  monthlyInternal(s);
  monthlyDynasty(s, asker);
  monthlyOpinion(s);
  monthlyVassals(s);
  checkCapitals(s);
  // guerre vuote
  s.guerre = s.guerre.filter((w) => w.att.some((x) => s.nazioni[x]?.viva) && w.dif.some((x) => s.nazioni[x]?.viva));
  // eventi scaduti (oltre 6 mesi) vengono rifiutati automaticamente
  s.eventi = s.eventi.filter((e) => e.tipo !== 'pace' || s.guerre.some((w) => w.id === (e.scelte[0]?.dati as { war: number })?.war));
}

export function resolveEvent(s: GameState, id: number, choice: number) {
  const e = s.eventi.find((x) => x.id === id);
  if (!e) return;
  s.eventi = s.eventi.filter((x) => x.id !== id);
  const c = e.scelte[choice];
  if (!c) return;
  if (c.azione === 'pace_accetta') {
    const d = c.dati as { war: number; terms: Parameters<typeof makePeace>[2]; winner: 'att' | 'dif' };
    const w = s.guerre.find((x) => x.id === d.war);
    if (w) makePeace(s, w, d.terms, d.winner);
  } else if (c.azione === 'eleggi') {
    applyElection(s, e.per, c.dati as Persona);
  }
}
