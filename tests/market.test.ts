import { describe, expect, it } from 'vitest';
import { BENI_LIST } from '../src/core/content';
import { buyNow, cancelOffer, market, postOffer } from '../src/core/market';
import { tick } from '../src/core/sim';
import { createState } from '../src/core/state';
import { armyVisible, visibleNodes } from '../src/core/vision';

describe('mercato mondiale', () => {
  it('offerte di vendita e acquisto si incontrano, con deposito di merce e talenti', () => {
    const s = createState('roma', 11);
    const r = s.nazioni.roma, c = s.nazioni.cartagine;
    r.beni.ferro = 100; c.oro = 1000;
    const oroR = r.oro, oroC = c.oro;
    expect(postOffer(s, 'roma', 'vendita', 'ferro', 50, 2)).toBeNull();
    expect(r.beni.ferro).toBe(50); // in deposito
    expect(postOffer(s, 'cartagine', 'acquisto', 'ferro', 30, 2.5)).toBeNull();
    // scambio al prezzo dell'offerta più vecchia (2), con resto restituito al compratore
    expect(r.oro).toBeCloseTo(oroR + 60);
    expect(c.oro).toBeCloseTo(oroC - 60);
    const left = market(s).offerte.find((o) => o.nazione === 'roma' && !o.auto)!;
    expect(left.qta).toBe(20);
    cancelOffer(s, left.id);
    expect(r.beni.ferro).toBe(70);
  });
  it('acquisto immediato e prezzi stabili dopo anni di simulazione', () => {
    const s = createState('roma', 12);
    for (let i = 0; i < 720; i++) { tick(s); s.eventi = []; }
    const m = market(s);
    expect(m.offerte.length).toBeGreaterThan(10);
    for (const b of BENI_LIST) { expect(m.prezzi[b]).toBeGreaterThan(0); expect(m.storico[b].length).toBeGreaterThan(12); }
    const n = s.nazioni.roma; n.oro = 5000;
    const before = n.beni.legname;
    const res = buyNow(s, 'roma', 'legname', 20);
    expect(n.beni.legname).toBeCloseTo(before + res.got);
  });
});

describe('nebbia di guerra', () => {
  it('si vedono le proprie truppe e quelle vicine, non quelle lontane', () => {
    const s = createState('roma', 13);
    const v = visibleNodes(s);
    expect(v.has('lazio')).toBe(true);
    for (const a of s.armate.filter((x) => x.owner === 'roma')) expect(armyVisible(s, a)).toBe(true);
    const far = s.armate.find((a) => a.owner === 'qin');
    expect(far && armyVisible(s, far)).toBe(false);
  });
});
