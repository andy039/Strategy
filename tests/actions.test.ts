import { describe, expect, it } from 'vitest';
import { budget, recruit, startBuilding } from '../src/core/economy';
import { battleDay, findPath, orderMove, startBattles } from '../src/core/military';
import { aiAcceptsPeace, declareWar, makePeace, warScore } from '../src/core/politics';
import { resolveEvent, tick } from '../src/core/sim';
import { atWar, createState, newArmy } from '../src/core/state';
import { totalMen } from '../src/core/util';

describe('azioni del giocatore', () => {
  it('recluta truppe e costruisce edifici', () => {
    const s = createState('roma', 7);
    s.guerre = []; // in pace, per non subire occupazioni durante il test
    const n = s.nazioni.roma;
    n.oro = 1000;
    expect(recruit(s, 'roma', 'lazio', { pesante: 4000 })).toBeNull();
    expect(startBuilding(s, 'roma', 'campania', 'mercato')).toBeNull();
    expect(startBuilding(s, 'roma', 'campania', 'tempio')).toMatch(/cantiere/);
    const inLazio = () => s.armate.filter((a) => a.owner === 'roma' && a.loc === 'lazio').reduce((t, a) => t + totalMen(a.units), 0);
    const before = inLazio();
    for (let i = 0; i < 200; i++) tick(s);
    expect(s.province.campania.edifici.mercato).toBe(2);
    expect(s.province.lazio.addestramento).toBeUndefined();
    expect(inLazio()).toBeGreaterThan(before + 3000);
  });

  it('trova percorsi via terra e via mare e combatte', () => {
    const s = createState('roma', 3);
    declareWar(s, 'roma', 'cartagine'); // all'inizio la guerra punica non è ancora scoppiata
    const a = s.armate.find((x) => x.owner === 'roma' && x.loc === 'lazio')!;
    const p = findPath(s, a, 'cartagine');
    expect(p).toBeTruthy();
    expect(p!.some((x) => !s.province[x])).toBe(true); // attraversa il mare
    expect(orderMove(s, a, 'campania')).toBe(true);
    // battaglia forzata
    const foe = newArmy(s, 'cartagine', 'campania', { pesante: 3000 });
    s.armate.push(foe);
    a.loc = 'campania'; a.path = [];
    startBattles(s);
    expect(s.battaglie.length).toBeGreaterThan(0);
    const b = s.battaglie[0];
    for (let i = 0; i < 15 && s.battaglie.includes(b); i++) battleDay(s, b);
    expect(s.battaglie.includes(b)).toBe(false);
    expect(b.log.length).toBeGreaterThan(2);
  });

  it('dichiara guerra, occupa e firma la pace con cessione', () => {
    const s = createState('roma', 11);
    s.guerre = [];
    expect(declareWar(s, 'roma', 'insubri')).toBeNull();
    expect(atWar(s, 'roma', 'insubri')).toBe(true);
    const w = s.guerre[s.guerre.length - 1];
    for (const id of ['insubria', 'cenomania']) { s.province[id].controller = 'roma'; s.province[id].occupataDa = 0; }
    expect(warScore(s, w)).toBeGreaterThan(30);
    const terms = { tipo: 'cessione' as const, province: ['cenomania'] };
    expect(aiAcceptsPeace(s, w, terms, 'dif')).toBe(true);
    makePeace(s, w, terms, 'att');
    expect(s.province.cenomania.owner).toBe('roma');
    expect(s.province.insubria.owner).toBe('insubri');
    expect(s.province.insubria.controller).toBe('insubri');
    expect(atWar(s, 'roma', 'insubri')).toBe(false);
    expect(s.nazioni.roma.tregue.insubri).toBeGreaterThan(s.giorno);
  });

  it('le repubbliche tengono elezioni che il giocatore sceglie', () => {
    const s = createState('roma', 5);
    s.nazioni.roma.elezione = 29;
    for (let i = 0; i < 30; i++) tick(s);
    const ev = s.eventi.find((e) => e.tipo === 'elezione');
    expect(ev).toBeTruthy();
    const nome = (ev!.scelte[1].dati as { nome: string }).nome;
    resolveEvent(s, ev!.id, 1);
    expect(s.nazioni.roma.sovrano.nome).toBe(nome);
  });

  it('il bilancio è coerente', () => {
    const s = createState('cartagine', 9);
    const b = budget(s, 'cartagine');
    expect(b.entrate).toBeGreaterThan(0);
    expect(b.netto).toBeCloseTo(b.entrate - b.uscite);
  });
});
