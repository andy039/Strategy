// Ciclo di simulazione: un passo = un giorno.
import { aiArmies, aiDiplomacy, aiEconomy } from '../ai/ai';
import { dailyProduction, monthlyNation, monthlyPopulation } from './economy';
import { battleDay, cleanupArmies, dailyMorale, monthlyMilitary, moveArmies, seaInterception, sieges, startBattles } from './military';
import {
  applyElection, checkCapitals, checkPretenders, makePeace, monthlyDynasty, monthlyInternal, monthlyOpinion, monthlyVassals, rulerDies, scheduledWars,
} from './politics';
import type { GameEvent, GameState, Persona } from './types';
import { bumpMods } from './mods';
import { dailyMarket, monthlyMarket } from './market';

function hash(id: string) {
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
    if (!n.viva || n.id === s.giocatore || n.libera) continue;
    if ((hash(n.id) + s.giorno) % 5 === 0) aiArmies(s, n.id);
  }
  // le decisioni mensili dell'IA sono distribuite sui 30 giorni (niente picchi di calcolo)
  for (const n of Object.values(s.nazioni)) {
    if (!n.viva || n.ribelle || n.libera) continue;
    const h = (hash(n.id) + s.giorno) % 30;
    if (h === 0) monthlyNation(s, n);
    if (h === 0 && n.id !== s.giocatore) { aiEconomy(s, n.id); aiDiplomacy(s, n.id, (e) => ask(s, e)); }
  }
  checkPretenders(s);
  scheduledWars(s, (e) => ask(s, e));
  // sovrano caduto in battaglia
  for (const n of Object.values(s.nazioni)) if (n.viva && n.sovrano.eta >= 200 && !n.libera) { n.sovrano.eta = 60; rulerDies(s, n, (e) => ask(s, e)); }
  if (s.giorno % 30 === 0) monthly(s);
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
