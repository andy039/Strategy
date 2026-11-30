// Mercato mondiale dei beni: libro delle offerte di vendita e di acquisto di tutte le nazioni.
// Chi vende mette in deposito la merce, chi compra mette in deposito i talenti; gli scambi avvengono
// al prezzo dell'offerta già presente sul mercato. I prezzi mondiali si muovono con domanda e offerta.
import { BENI, BENI_LIST, type Bene } from './content';
import { log } from './log';
import type { GameState, Mercato, Nation, Offerta } from './types';
import { clamp, rand } from './util';
import { isHuman } from './state';

const MAX_STORICO = 36;
export const DURATA_OFFERTA = 360; // giorni

export function market(s: GameState): Mercato {
  if (!s.mercato) {
    const prezzi = {} as Record<Bene, number>, storico = {} as Record<Bene, number[]>, volume = {} as Record<Bene, number>;
    for (const b of BENI_LIST) { prezzi[b] = BENI[b].prezzo; storico[b] = [BENI[b].prezzo]; volume[b] = 0; }
    s.mercato = { prezzi, storico, offerte: [], scambi: [], volume };
  }
  return s.mercato;
}
export const price = (s: GameState, b: Bene) => market(s).prezzi[b];

function tally(n: Nation, k: 'entrate' | 'uscite', v: number) {
  n.scambiMese ??= { entrate: 0, uscite: 0 };
  n.scambiMese[k] += v;
}
const nomeBene = (b: Bene) => BENI[b].nome.toLowerCase();

// esegue uno scambio tra due offerte (o tra un'offerta e un acquirente/venditore immediato)
function settle(s: GameState, b: Bene, q: number, p: number, seller: Nation, buyer: Nation) {
  const m = market(s);
  seller.oro += q * p; tally(seller, 'entrate', q * p);
  buyer.beni[b] = (buyer.beni[b] ?? 0) + q; tally(buyer, 'uscite', q * p);
  m.volume[b] += q;
  m.scambi.push({ giorno: s.giorno, bene: b, qta: q, prezzo: p, da: seller.id, a: buyer.id });
  if (m.scambi.length > 60) m.scambi.splice(0, m.scambi.length - 60);
}

function refund(s: GameState, o: Offerta) {
  const n = s.nazioni[o.nazione];
  if (!n || o.qta <= 0) return;
  if (o.tipo === 'vendita') n.beni[o.bene] = (n.beni[o.bene] ?? 0) + o.qta;
  else n.oro += o.qta * o.prezzo;
  o.qta = 0;
}

// abbina le offerte di un bene: la più alta richiesta con la più bassa offerta, finché i prezzi si incontrano
export function matchGood(s: GameState, b: Bene) {
  const m = market(s);
  const sells = m.offerte.filter((o) => o.bene === b && o.tipo === 'vendita' && o.qta > 0).sort((x, y) => x.prezzo - y.prezzo || x.giorno - y.giorno);
  const buys = m.offerte.filter((o) => o.bene === b && o.tipo === 'acquisto' && o.qta > 0).sort((x, y) => y.prezzo - x.prezzo || x.giorno - y.giorno);
  for (const bu of buys) {
    for (const se of sells) {
      if (bu.qta <= 0) break;
      if (se.qta <= 0 || se.nazione === bu.nazione) continue;
      if (se.prezzo > bu.prezzo) break;
      const q = Math.min(se.qta, bu.qta);
      const p = se.giorno <= bu.giorno ? se.prezzo : bu.prezzo; // prezzo dell'offerta più vecchia
      const seller = s.nazioni[se.nazione], buyer = s.nazioni[bu.nazione];
      if (!seller || !buyer) continue;
      se.qta -= q; bu.qta -= q;
      // il compratore aveva depositato al suo prezzo: gli si restituisce la differenza
      buyer.oro += q * (bu.prezzo - p);
      settle(s, b, q, p, seller, buyer);
      for (const o of [se, bu]) if (o.qta <= 1e-6 && isHuman(s, o.nazione) && !o.auto)
        log(s, `Mercato: ${o.tipo === 'vendita' ? 'venduti' : 'comprati'} ${Math.round(o.iniziale)} di ${nomeBene(b)}.`, 'economia', undefined, [o.nazione]);
    }
  }
  m.offerte = m.offerte.filter((o) => o.qta > 1e-6);
}

export function postOffer(s: GameState, nid: string, tipo: Offerta['tipo'], b: Bene, qta: number, prezzo: number, auto = false): string | null {
  const n = s.nazioni[nid];
  qta = Math.floor(qta);
  if (!n || qta <= 0) return 'Quantità non valida';
  if (prezzo <= 0) return 'Prezzo non valido';
  if (tipo === 'vendita') {
    if ((n.beni[b] ?? 0) < qta) return `Abbiamo solo ${Math.floor(n.beni[b] ?? 0)} di ${nomeBene(b)}`;
    n.beni[b] -= qta;
  } else {
    if (n.oro < qta * prezzo) return 'Talenti insufficienti per coprire l’offerta';
    n.oro -= qta * prezzo;
  }
  market(s).offerte.push({ id: s.nextId++, nazione: nid, tipo, bene: b, qta, iniziale: qta, prezzo, giorno: s.giorno, auto });
  matchGood(s, b);
  return null;
}

export function cancelOffer(s: GameState, id: number) {
  const m = market(s);
  const o = m.offerte.find((x) => x.id === id);
  if (!o) return;
  refund(s, o);
  m.offerte = m.offerte.filter((x) => x !== o);
}

// acquisto immediato dalle offerte di vendita più convenienti (fino a un prezzo massimo)
export function buyNow(s: GameState, nid: string, b: Bene, qta: number, maxPrice = Infinity) {
  const n = s.nazioni[nid];
  const m = market(s);
  let got = 0, spent = 0;
  const sells = m.offerte.filter((o) => o.bene === b && o.tipo === 'vendita' && o.qta > 0 && o.nazione !== nid && o.prezzo <= maxPrice).sort((x, y) => x.prezzo - y.prezzo);
  for (const se of sells) {
    if (got >= qta) break;
    const q = Math.min(se.qta, qta - got, Math.floor(n.oro / se.prezzo));
    if (q <= 0) break;
    n.oro -= q * se.prezzo;
    se.qta -= q; got += q; spent += q * se.prezzo;
    settle(s, b, q, se.prezzo, s.nazioni[se.nazione], n);
  }
  m.offerte = m.offerte.filter((o) => o.qta > 1e-6);
  return { got, spent };
}
// vendita immediata alle richieste di acquisto più alte (fino a un prezzo minimo)
export function sellNow(s: GameState, nid: string, b: Bene, qta: number, minPrice = 0) {
  const n = s.nazioni[nid];
  const m = market(s);
  let sold = 0, earned = 0;
  qta = Math.min(qta, Math.floor(n.beni[b] ?? 0));
  const buys = m.offerte.filter((o) => o.bene === b && o.tipo === 'acquisto' && o.qta > 0 && o.nazione !== nid && o.prezzo >= minPrice).sort((x, y) => y.prezzo - x.prezzo);
  for (const bu of buys) {
    if (sold >= qta) break;
    const q = Math.min(bu.qta, qta - sold);
    n.beni[b] -= q;
    bu.qta -= q; sold += q; earned += q * bu.prezzo;
    settle(s, b, q, bu.prezzo, n, s.nazioni[bu.nazione]);
  }
  m.offerte = m.offerte.filter((o) => o.qta > 1e-6);
  return { sold, earned };
}
// anteprima del costo di un acquisto/vendita immediati
export function quoteNow(s: GameState, nid: string, b: Bene, tipo: 'compra' | 'vendi', qta: number) {
  const m = market(s);
  const list = m.offerte.filter((o) => o.bene === b && o.nazione !== nid && o.qta > 0 && o.tipo === (tipo === 'compra' ? 'vendita' : 'acquisto'))
    .sort((x, y) => (tipo === 'compra' ? x.prezzo - y.prezzo : y.prezzo - x.prezzo));
  let q = 0, v = 0;
  for (const o of list) { const k = Math.min(o.qta, qta - q); if (k <= 0) break; q += k; v += k * o.prezzo; }
  return { qta: q, valore: v, disponibile: list.reduce((t, o) => t + o.qta, 0) };
}
export function bestOffers(s: GameState, b: Bene) {
  const m = market(s);
  let ask: Offerta | null = null, bid: Offerta | null = null, askQ = 0, bidQ = 0;
  for (const o of m.offerte) {
    if (o.bene !== b || o.qta <= 0) continue;
    if (o.tipo === 'vendita') { askQ += o.qta; if (!ask || o.prezzo < ask.prezzo) ask = o; }
    else { bidQ += o.qta; if (!bid || o.prezzo > bid.prezzo) bid = o; }
  }
  return { ask, bid, askQ, bidQ };
}

// ——— scambi automatici dell'amministrazione (IA e giocatore, se attivi) ———
// stock: scorte dopo produzione e consumo del mese; restituisce le scorte aggiornate
export function autoTrade(s: GameState, n: Nation, b: Bene, stock: number, reserve: number, trade: number) {
  const m = market(s);
  const p = m.prezzi[b];
  // le offerte automatiche del mese scorso: la merce invenduta passa in parte ai mercanti stranieri
  for (const o of m.offerte) {
    if (o.nazione !== n.id || o.bene !== b || !o.auto || o.qta <= 0) continue;
    if (o.tipo === 'vendita') stock += o.qta;
    else n.oro += o.qta * o.prezzo;
    o.qta = 0;
  }
  m.offerte = m.offerte.filter((o) => o.qta > 1e-6);
  if (stock > reserve * 1.5) {
    // eccedenza: messa in vendita sul mercato mondiale
    const q = Math.floor((stock - reserve * 1.5) * 0.6);
    if (q > 0) {
      const pr = +(p * (isHuman(s, n.id) ? 0.97 : 0.9 + rand(s) * 0.14)).toFixed(3);
      stock -= q;
      m.offerte.push({ id: s.nextId++, nazione: n.id, tipo: 'vendita', bene: b, qta: q, iniziale: q, prezzo: pr, giorno: s.giorno, auto: true });
    }
  } else if (stock < 0 && n.oro > 5) {
    // carenza: si compra subito dal mercato, poi dai mercanti stranieri a caro prezzo
    n.beni[b] = 0;
    const r = buyNow(s, n.id, b, Math.ceil(-stock), p * 1.6);
    stock += r.got;
    if (stock < 0) {
      const ext = p * 1.6 / trade;
      const q = Math.min(-stock, (n.oro * 0.3) / ext);
      if (q > 0) { n.oro -= q * ext; tally(n, 'uscite', q * ext); stock += q; }
    }
  } else if (stock < reserve && !isHuman(s, n.id) && n.oro > 60) {
    // scorte basse: richiesta di acquisto sul mercato
    const q = Math.floor(Math.min((reserve - stock) * 0.5, (n.oro * 0.08) / (p * 1.05)));
    if (q > 0) {
      const pr = +(p * (1 + rand(s) * 0.1)).toFixed(3);
      n.oro -= q * pr;
      m.offerte.push({ id: s.nextId++, nazione: n.id, tipo: 'acquisto', bene: b, qta: q, iniziale: q, prezzo: pr, giorno: s.giorno, auto: true });
    }
  }
  return stock;
}

// ——— ogni mese: prezzi mondiali, scadenze, abbinamenti ———
export function monthlyMarket(s: GameState) {
  const m = market(s);
  for (const o of m.offerte) if (!o.auto && s.giorno - o.giorno > DURATA_OFFERTA) {
    if (isHuman(s, o.nazione)) log(s, `Mercato: l’offerta di ${o.tipo} di ${nomeBene(o.bene)} è scaduta.`, 'economia', undefined, [o.nazione]);
    refund(s, o);
  }
  m.offerte = m.offerte.filter((o) => o.qta > 1e-6 && s.nazioni[o.nazione]?.viva);
  for (const b of BENI_LIST) {
    matchGood(s, b);
    const { askQ, bidQ } = bestOffers(s, b);
    const S = askQ + m.volume[b], D = bidQ + m.volume[b];
    const base = BENI[b].prezzo;
    // i mercanti stranieri (il resto del mondo) comprano parte della merce offerta a prezzi non oltre quello mondiale
    for (const o of m.offerte) {
      if (o.bene !== b || o.tipo !== 'vendita' || o.qta <= 0 || o.prezzo > m.prezzi[b] * 1.05) continue;
      const seller = s.nazioni[o.nazione];
      if (!seller) continue;
      const q = Math.floor(o.qta * 0.75);
      if (q <= 0) continue;
      o.qta -= q;
      seller.oro += q * o.prezzo; tally(seller, 'entrate', q * o.prezzo);
      m.volume[b] += q;
      if (o.qta <= 1e-6 && isHuman(s, o.nazione) && !o.auto) log(s, `Mercato: venduti ${Math.round(o.iniziale)} di ${nomeBene(b)} ai mercanti stranieri.`, 'economia', undefined, [o.nazione]);
    }
    // la domanda insoddisfatta fa salire i prezzi, l'offerta invenduta li fa scendere; ritorno verso il prezzo di base
    let pr = m.prezzi[b] * (1 + 0.04 * clamp((D - S) / (D + S + 50), -1, 1));
    pr += (base - pr) * 0.15;
    m.prezzi[b] = +clamp(pr, base * 0.35, base * 3.5).toFixed(3);
    (m.storico[b] ??= []).push(m.prezzi[b]);
    if (m.storico[b].length > MAX_STORICO) m.storico[b].shift();
    m.volume[b] = 0;
  }
  m.offerte = m.offerte.filter((o) => o.qta > 1e-6);
}
// abbinamenti frequenti (ogni 5 giorni) per le offerte del giocatore
export function dailyMarket(s: GameState) {
  if (s.giorno % 5 === 0) for (const b of BENI_LIST) matchGood(s, b);
}
