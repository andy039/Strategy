import { describe, expect, it } from 'vitest';
import { canColonize, colonize, monthlyEconomy } from '../src/core/economy';
import { changeLaw, designateHeir, reformGovernment, appoint, councilCandidates } from '../src/core/politics';
import { tick } from '../src/core/sim';
import { createState, FREE } from '../src/core/state';
import { landNeighbors } from '../src/core/map';
import { nmods } from '../src/core/mods';

describe('sistemi di Stato', () => {
  it('ricerca civile e militare in parallelo', () => {
    const s = createState('roma', 1);
    const n = s.nazioni.roma;
    n.ricerca = 'scrittura' in Object.fromEntries(n.tech.map((t) => [t, 1])) ? 'filosofia' : 'scrittura';
    n.ricercaM = n.tech.includes('bronzo') ? 'ferro' : 'bronzo';
    const before = n.tech.length;
    for (let i = 0; i < 40; i++) monthlyEconomy(s);
    expect(n.tech.length).toBeGreaterThanOrEqual(before + 2);
  });
  it('le guerre storiche scoppiano dopo alcuni mesi, con preavviso', () => {
    const s = createState('roma', 2);
    expect(s.guerre.length).toBe(0);
    for (let i = 0; i < 150; i++) tick(s);
    expect(s.eventi.some((e) => e.titolo === 'Venti di guerra')).toBe(true);
    for (let i = 0; i < 80; i++) tick(s);
    expect(s.guerre.some((w) => w.nome === 'Prima guerra punica')).toBe(true);
  });
  it('riforma del governo, leggi e consiglio cambiano i modificatori', () => {
    const s = createState('roma', 3);
    const n = s.nazioni.roma;
    n.oro = 5000; n.stabilita = 80;
    const before = nmods(n).tasse ?? 0;
    expect(reformGovernment(s, 'roma', 'tirannide', () => {})).toBeNull();
    expect(n.governo).toBe('tirannide');
    expect(reformGovernment(s, 'roma', 'monarchia', () => {})).toMatch(/anni/);
    expect(changeLaw(s, 'roma', 'commercio', 'protezionismo')).toBeNull();
    expect(changeLaw(s, 'roma', 'commercio', 'libero')).toMatch(/anni/);
    n.consiglio.cancelliere = null;
    councilCandidates(s, n);
    expect(appoint(s, 'roma', 'cancelliere', 0)).toBeNull();
    expect((nmods(n).tasse ?? 0)).toBeGreaterThan(before);
  });
  it('colonizza terre libere e designa l’erede', () => {
    const s = createState('kush', 4);
    const n = s.nazioni.kush;
    n.oro = 2000; n.manodopera = 50000;
    const target = Object.values(s.province).filter((p) => p.owner === 'kush').flatMap((p) => landNeighbors(p.id).map((x) => x.to)).find((id) => s.province[id]?.owner === FREE);
    expect(target).toBeTruthy();
    expect(canColonize(s, 'kush', target!)).toBeNull();
    expect(colonize(s, 'kush', target!)).toBeNull();
    for (let i = 0; i < 250; i++) tick(s);
    expect(s.province[target!].owner).toBe('kush');
    n.famiglia.push({ nome: 'Tabirqo', eta: 12, tratti: [], amm: 3, dip: 3, mil: 3 });
    expect(designateHeir(s, 'kush', n.famiglia.length - 1)).toBeNull();
    expect(n.erede?.nome).toBe('Tabirqo');
  });
});
