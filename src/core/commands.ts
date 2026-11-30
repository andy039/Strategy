// Comandi del giocatore: ogni azione è un oggetto semplice (serializzabile) eseguito sullo stato.
// In una partita a più giocatori i comandi viaggiano in rete e tutti i dispositivi li eseguono
// nello stesso ordine e nello stesso giorno, così il mondo resta identico ovunque.
import { bestDemand } from '../ai/ai';
import { TECH, type Bene } from './content';
import type { Edificio, ShipType, Tattica, UnitType } from './defs';
import { buildShips, colonize, recruit, startBuilding } from './economy';
import { buyNow, cancelOffer, postOffer, sellNow } from './market';
import { disband, mergeArmies, orderMove, splitArmy } from './military';
import { bumpMods } from './mods';
import {
  aiAcceptsPeace, annexVassal, appoint, changeLaw, declareWar, demandVassal, designateHeir, dismiss, leaveWar, makePeace, proposeAlliance,
  reformGovernment, rulerLeads, sendGift, warScore, type PeaceTerms,
} from './politics';
import { ask, resolveEvent } from './sim';
import { addAlliance, breakAlliance, isHuman, makeGenerale, newArmy } from './state';
import type { GameState } from './types';
import { log } from './log';

export type Cmd =
  | { k: 'focus'; p: string; v: string } | { k: 'colonize'; p: string } | { k: 'build'; p: string; e: Edificio }
  | { k: 'recruit'; p: string; units: Partial<Record<UnitType, number>> } | { k: 'ships'; p: string; ships: Partial<Record<ShipType, number>> }
  | { k: 'assignGen'; army: number; gen: number } | { k: 'newGen'; army?: number } | { k: 'tactic'; army: number; t: Tattica | 'auto' }
  | { k: 'stop'; army: number } | { k: 'assault'; army: number } | { k: 'merge'; army: number } | { k: 'split'; army: number }
  | { k: 'disband'; army: number } | { k: 'move'; army: number; to: string } | { k: 'heir'; i: number } | { k: 'taxes'; v: 0 | 1 | 2 }
  | { k: 'leaveWar'; war: number } | { k: 'gift'; to: string; oro: number } | { k: 'declare'; to: string } | { k: 'breakAlly'; to: string }
  | { k: 'ally'; to: string } | { k: 'annex'; to: string } | { k: 'vassal'; to: string }
  | { k: 'peace'; war: number; terms: PeaceTerms; side: 'att' | 'dif' } | { k: 'acceptDemand'; war: number; side: 'att' | 'dif' }
  | { k: 'research'; ramo: 'civile' | 'militare'; t: string } | { k: 'quota'; v: number } | { k: 'reform'; gov: string }
  | { k: 'law'; cat: string; v: string } | { k: 'dismiss'; r: string } | { k: 'appoint'; r: string; i: number } | { k: 'autoTrade'; v: boolean }
  | { k: 'cancelOffer'; id: number } | { k: 'buy'; b: Bene; q: number } | { k: 'sell'; b: Bene; q: number }
  | { k: 'offer'; tipo: 'vendita' | 'acquisto'; b: Bene; q: number; prezzo: number }
  | { k: 'trainGen'; gen: number } | { k: 'fireGen'; gen: number } | { k: 'lead'; army: number } | { k: 'resolve'; ev: number; i: number };

export { isHuman };

// risultato: null/void = riuscito, stringa = errore da mostrare, false = proposta respinta
export function exec(s: GameState, nid: string, c: Cmd): string | boolean | null | void {
  const r = run(s, nid, c);
  bumpMods();
  return r;
}

function run(s: GameState, nid: string, c: Cmd): string | boolean | null | void {
  const n = s.nazioni[nid];
  if (!n || !n.viva) return 'Nazione non valida';
  const army = 'army' in c && c.army !== undefined ? s.armate.find((a) => a.id === c.army && a.owner === nid) : undefined;
  if ('army' in c && c.army !== undefined && c.k !== 'newGen' && !army) return 'Esercito non disponibile';
  const war = 'war' in c ? s.guerre.find((w) => w.id === c.war) : undefined;
  switch (c.k) {
    case 'focus': {
      const p = s.province[c.p];
      if (!p || p.owner !== nid) return 'Provincia non nostra';
      if (p.focusDa !== undefined && s.giorno - p.focusDa < 360) return 'Il focus si può cambiare una volta l’anno';
      p.focus = c.v; p.focusDa = s.giorno; return null;
    }
    case 'colonize': return colonize(s, nid, c.p);
    case 'build': return startBuilding(s, nid, c.p, c.e);
    case 'recruit': return recruit(s, nid, c.p, c.units);
    case 'ships': return buildShips(s, nid, c.p, c.ships);
    case 'assignGen': {
      const used = new Set(s.armate.filter((x) => x.owner === nid && x.generale && x.id !== army!.id).map((x) => x.generale!.id));
      const g = n.generali.find((x) => x.id === c.gen && !used.has(x.id));
      army!.generale = g ?? null; return null;
    }
    case 'newGen': {
      if (n.oro < 50) return 'Servono 50 talenti';
      n.oro -= 50;
      const g = makeGenerale(s, n.cultura);
      n.generali.push(g);
      if (army) army.generale = g;
      return null;
    }
    case 'tactic': army!.tattica = c.t; return null;
    case 'stop': army!.path = []; army!.progress = 0; return null;
    case 'assault': army!.assalto = true; return null;
    case 'merge': {
      const others = s.armate.filter((x) => x.id !== army!.id && x.owner === nid && x.loc === army!.loc && x.kind === army!.kind && !x.battaglia);
      for (const o of others) mergeArmies(s, army!, o);
      return null;
    }
    case 'split': return splitArmy(s, army!, newArmy) ? null : 'Impossibile dividere';
    case 'disband': disband(s, army!); return null;
    case 'move': return orderMove(s, army!, c.to) ? null : 'Non c’è un percorso valido (servono guerra, alleanza o territorio proprio)';
    case 'heir': return designateHeir(s, nid, c.i);
    case 'taxes': n.tasse = c.v; return null;
    case 'leaveWar': if (!war) return 'Guerra non trovata'; leaveWar(s, war, nid); return null;
    case 'gift': return sendGift(s, nid, c.to, c.oro) ? null : 'Talenti insufficienti';
    case 'declare': return declareWar(s, nid, c.to);
    case 'breakAlly': {
      breakAlliance(s, nid, c.to);
      const o = s.nazioni[c.to];
      if (o) o.opinione[nid] = (o.opinione[nid] ?? 0) - 30;
      return null;
    }
    case 'ally': {
      // verso un altro giocatore: la proposta arriva come evento da accettare
      if (isHuman(s, c.to)) {
        ask(s, { tipo: 'alleanza', per: c.to, titolo: `Proposta d’alleanza da ${n.nome}`, testo: `${n.nome} propone un’alleanza: in caso di guerra ci si aiuta a vicenda.`, scelte: [{ testo: 'Accetta', azione: 'alleanza_accetta', dati: { da: nid } }, { testo: 'Rifiuta', azione: 'rifiuta' }] });
        return 'Proposta inviata: aspettiamo la risposta.';
      }
      return proposeAlliance(s, nid, c.to);
    }
    case 'annex': return annexVassal(s, nid, c.to);
    case 'vassal': {
      if (isHuman(s, c.to)) {
        ask(s, { tipo: 'vassallo', per: c.to, titolo: `${n.nome} chiede la nostra sottomissione`, testo: `${n.nome} ci chiede di diventare suo vassallo: perderemmo le alleanze, ma avremmo la sua protezione.`, scelte: [{ testo: 'Accetta', azione: 'vassallo_accetta', dati: { da: nid } }, { testo: 'Rifiuta', azione: 'rifiuta' }] });
        return 'Richiesta inviata: aspettiamo la risposta.';
      }
      return demandVassal(s, nid, c.to);
    }
    case 'peace': {
      if (!war) return 'Guerra non trovata';
      const enemySide = c.side === 'att' ? 'dif' : 'att';
      const leader = (enemySide === 'att' ? war.att : war.dif)[0];
      if (isHuman(s, leader)) {
        ask(s, { tipo: 'pace', per: leader, titolo: `Proposta di pace da ${n.nome}`, testo: `${n.nome} propone la pace: ${describePeace(c.terms)}.`, scelte: [{ testo: 'Accetta', azione: 'pace_accetta', dati: { war: war.id, terms: c.terms, winner: c.side } }, { testo: 'Rifiuta', azione: 'rifiuta' }] });
        return 'Proposta di pace inviata.';
      }
      if (!aiAcceptsPeace(s, war, c.terms, enemySide)) return false;
      makePeace(s, war, c.terms, c.side);
      return null;
    }
    case 'acceptDemand': {
      if (!war) return 'Guerra non trovata';
      const enemySide = c.side === 'att' ? 'dif' : 'att';
      const t = bestDemand(s, war, enemySide, -warScore(s, war) * (c.side === 'att' ? 1 : -1)) ?? { tipo: 'bianca' as const };
      makePeace(s, war, t, enemySide);
      return null;
    }
    case 'research': {
      const t = TECH[c.t];
      if (!t || n.tech.includes(t.id) || !t.req.every((r) => n.tech.includes(r))) return 'Tecnologia non disponibile';
      if (c.ramo === 'civile') n.ricerca = t.id; else n.ricercaM = t.id;
      return null;
    }
    case 'quota': n.quotaMil = Math.max(0, Math.min(1, c.v)); return null;
    case 'reform': return reformGovernment(s, nid, c.gov, (e) => ask(s, e));
    case 'law': return changeLaw(s, nid, c.cat, c.v);
    case 'dismiss': return dismiss(s, nid, c.r);
    case 'appoint': return appoint(s, nid, c.r, c.i);
    case 'autoTrade': n.autoScambi = c.v; return null;
    case 'cancelOffer': {
      const o = s.mercato?.offerte.find((x) => x.id === c.id);
      if (!o || o.nazione !== nid) return 'Offerta non trovata';
      cancelOffer(s, c.id); return null;
    }
    case 'buy': return buyNow(s, nid, c.b, c.q).got ? null : 'Nessuno vende a questo prezzo';
    case 'sell': return sellNow(s, nid, c.b, c.q).sold ? null : 'Nessuno compra';
    case 'offer': return postOffer(s, nid, c.tipo, c.b, c.q, c.prezzo);
    case 'trainGen': {
      const g = n.generali.find((x) => x.id === c.gen) as (typeof n.generali)[0] & { addestrato?: number } | undefined;
      if (!g || g.sovrano || g.abilita >= 6) return 'Generale non valido';
      if (s.giorno - (g.addestrato ?? -9999) < 720) return 'Un generale si addestra al massimo ogni due anni';
      const cost = 60 + g.abilita * 30;
      if (n.oro < cost) return `Servono ${cost} talenti`;
      n.oro -= cost; g.abilita++; g.addestrato = s.giorno;
      return null;
    }
    case 'fireGen': {
      const g = n.generali.find((x) => x.id === c.gen);
      if (!g || g.sovrano) return 'Generale non valido';
      n.generali = n.generali.filter((x) => x !== g);
      for (const a of s.armate) if (a.owner === nid && a.generale?.id === g.id) a.generale = null;
      return null;
    }
    case 'lead': return rulerLeads(s, nid, c.army);
    case 'resolve': {
      const e = s.eventi.find((x) => x.id === c.ev);
      if (!e || e.per !== nid) return 'Evento non trovato';
      const ch = e.scelte[c.i];
      if (ch?.azione === 'alleanza_accetta') {
        const da = (ch.dati as { da: string }).da;
        s.eventi = s.eventi.filter((x) => x.id !== e.id);
        if (s.nazioni[da]?.viva) { addAlliance(s, da, nid); log(s, `${s.nazioni[da].nome} e ${n.nome} stringono un’alleanza.`, 'diplomazia', undefined, [da, nid]); }
        return null;
      }
      if (ch?.azione === 'vassallo_accetta') {
        const da = (ch.dati as { da: string }).da;
        s.eventi = s.eventi.filter((x) => x.id !== e.id);
        if (s.nazioni[da]?.viva && !n.signore) {
          n.signore = da;
          for (const x of [...n.alleati]) breakAlliance(s, nid, x);
          log(s, `${n.nome} accetta la protezione di ${s.nazioni[da].nome} e ne diventa vassallo.`, 'diplomazia', undefined, [da, nid]);
        }
        return null;
      }
      resolveEvent(s, c.ev, c.i);
      return null;
    }
  }
}

function describePeace(t: PeaceTerms) {
  if (t.tipo === 'bianca') return 'pace bianca, senza condizioni';
  if (t.tipo === 'tributo') return `un tributo di ${t.oro} talenti`;
  if (t.tipo === 'vassallo') return 'che diventiamo suoi vassalli';
  return `la cessione di ${t.province?.length ?? 0} province`;
}
