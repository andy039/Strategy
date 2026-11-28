// Politica interna ed estera: stabilità, rivolte, dinastie, elezioni, guerre, pace, vassalli.
import { cultureOf } from './defs';
import { landNeighbors, coastSeas, seaCoasts } from './map';
import { log } from './log';
import { armyStrength, canEnter, sameSide } from './military';
import { addAlliance, atWar, breakAlliance, composeArmy, enemiesOf, makeGenerale, makePersona, newArmy, warsOf } from './state';
import type { GameEvent, GameState, Nation, Persona, Province, War } from './types';
import { clamp, pick, rand, romanNumeral, totalMen } from './util';
import { budget } from './economy';

export const REBELS = 'ribelli';

export function ensureRebels(s: GameState) {
  if (s.nazioni[REBELS]) return s.nazioni[REBELS];
  const n: Nation = {
    id: REBELS, nome: 'Ribelli', colore: '#3a3a3a', governo: 'tribale', cultura: 'greca', capitale: '', dinastia: '',
    sovrano: { nome: '—', eta: 30, tratti: [], amm: 0, dip: 0, mil: 2 }, erede: null, regnanti: {}, oro: 0, sapere: 0,
    stabilita: 50, manodopera: 0, stanchezza: 0, tasse: 1, tech: [], ricerca: null, opinione: {}, alleati: [], signore: null,
    tregue: {}, generali: [], prestigio: 0, viva: true, elefanti: false, ribelle: true,
  };
  s.nazioni[REBELS] = n;
  return n;
}

export function provincesOf(s: GameState, id: string) {
  return Object.values(s.province).filter((p) => p.owner === id);
}
export function nationPop(s: GameState, id: string) {
  return provincesOf(s, id).reduce((t, p) => t + p.pop, 0);
}
export function nationPower(s: GameState, id: string) {
  let p = 0;
  for (const a of s.armate) if (a.owner === id && a.kind === 'terra') p += armyStrength(s, a);
  const n = s.nazioni[id];
  return p + (n?.manodopera ?? 0) * 0.4;
}
export function sidePower(s: GameState, id: string) {
  let p = nationPower(s, id);
  const n = s.nazioni[id];
  for (const a of n.alleati) p += nationPower(s, a) * 0.6;
  for (const v of Object.values(s.nazioni)) if (v.signore === id) p += nationPower(s, v.id) * 0.8;
  if (n.signore) p += nationPower(s, n.signore) * 0.8;
  return p;
}

// ——— Stabilità e malcontento (mensile) ———
export function monthlyInternal(s: GameState) {
  for (const n of Object.values(s.nazioni)) {
    if (!n.viva || n.ribelle) continue;
    const provs = provincesOf(s, n.id);
    const pop = provs.reduce((t, p) => t + p.pop, 0) || 1;
    const foreign = provs.filter((p) => p.cultura !== n.cultura).reduce((t, p) => t + p.pop, 0) / pop;
    const t = n.sovrano.tratti;
    let target = 52 + n.sovrano.amm * 2 + (t.includes('saggio') ? 5 : 0) + (n.tech.includes('diritto') ? 6 : 0)
      - (t.includes('debole') ? 8 : 0) - (t.includes('ambizioso') ? 2 : 0) - n.stanchezza * 0.35
      - [-5, 0, 10][n.tasse] - (n.oro < 0 ? 15 : 0) - foreign * (n.tech.includes('amministrazione') ? 8 : 16)
      + clamp(n.prestigio / 15, -10, 10) - (warsOf(s, n.id).length ? 3 : 0);
    if (n.erede === null && n.governo === 'monarchia') target -= 4;
    n.stabilita = clamp(n.stabilita + (target - n.stabilita) * 0.08, 0, 100);
    n.stanchezza = clamp(n.stanchezza + (warsOf(s, n.id).length ? 0.4 : -2), 0, 100);
    n.prestigio *= 0.98;
    for (const p of provs) {
      const army = s.armate.some((a) => a.owner === n.id && a.loc === p.id && a.kind === 'terra');
      let tg = (p.cultura !== n.cultura ? (n.tech.includes('amministrazione') ? 9 : 18) : 0) + Math.max(0, 50 - n.stabilita) * 0.6
        - 8 * (p.edifici.tempio ?? 0) - (t.includes('pio') ? 5 : 0) - (t.includes('crudele') ? 5 : 0)
        - (n.tech.includes('diritto') ? 5 : 0) + [-5, 0, 12][n.tasse] - (army ? 10 : 0) + (p.occupataDa ? 10 : 0);
      if (p.rivendicazioni.some((r) => r !== n.id && s.nazioni[r]?.viva && cultureOf(s.nazioni[r].cultura) === cultureOf(p.cultura))) tg += 6;
      p.malcontento = clamp(p.malcontento + (tg - p.malcontento) * 0.15 + (rand(s) - 0.5) * 3, 0, 100);
      if (p.malcontento > 60 && !army && p.controller === n.id && !p.assedio && rand(s) < (p.malcontento - 55) / 250) spawnRevolt(s, p);
    }
  }
  // secessioni
  for (const p of Object.values(s.province)) {
    if (p.controller === REBELS && p.occupataDa !== undefined && s.giorno - p.occupataDa > 150) secede(s, p);
  }
  // le armate ribelli senza scopo si sciolgono
  for (const a of s.armate) if (a.owner === REBELS && !a.path.length && a.morale < 0.3 && rand(s) < 0.2) a.units = {};
}

export function spawnRevolt(s: GameState, p: Province, pretendente?: string) {
  ensureRebels(s);
  const men = Math.max(2000, Math.round(p.pop * 1000 * 0.015 * (0.6 + p.malcontento / 100) / 500) * 500);
  const a = newArmy(s, REBELS, p.id, composeArmy(p.cultura, men), pretendente ? `Seguaci di ${pretendente}` : `Rivoltosi di ${p.citta}`);
  a.ribelli = pretendente ? `pretendente:${p.owner}` : p.id;
  a.morale = 0.9;
  a.generale = makeGenerale(s, p.cultura, 1 + Math.floor(rand(s) * 3));
  s.armate.push(a);
  p.malcontento = Math.max(20, p.malcontento - 25);
  log(s, pretendente
    ? `Guerra civile! ${pretendente} reclama il trono di ${s.nazioni[p.owner].nome} e solleva ${p.nome}.`
    : `Rivolta a ${p.citta}! ${men.toLocaleString('it-IT')} insorti prendono le armi contro ${s.nazioni[p.owner].nome}.`, 'rivolta', p.id, [p.owner]);
}

let libCounter = 0;
function secede(s: GameState, p: Province) {
  const old = s.nazioni[p.owner];
  // i ribelli di un pretendente prendono il trono invece di secedere
  const rebArmy = s.armate.find((a) => a.owner === REBELS && a.loc === p.id);
  if (rebArmy?.ribelli?.startsWith('pretendente:')) return;
  const id = `lib_${p.id}_${++libCounter}_${s.giorno}`;
  const grp = cultureOf(p.cultura).gruppo;
  const nome = ['ellenistica'].includes(grp) || p.cultura === 'greca' ? `Polis di ${p.citta}` : ['celtica', 'galata', 'iberica', 'lusitana', 'celtiberica', 'illirica', 'tracia', 'dacica', 'nomade', 'sarmatica', 'africana', 'araba'].includes(grp) ? `Tribù di ${p.nome}` : `Regno di ${p.nome}`;
  const h = Math.floor(rand(s) * 360);
  const n: Nation = {
    id, nome, colore: `hsl(${h} 45% 52%)`, governo: nome.startsWith('Polis') ? 'repubblica' : nome.startsWith('Tribù') ? 'tribale' : 'monarchia',
    cultura: p.cultura, capitale: p.id, dinastia: '', sovrano: makePersona(s, p.cultura, 30 + Math.floor(rand(s) * 20)), erede: null, regnanti: {},
    oro: 30, sapere: 0, stabilita: 45, manodopera: 1000, stanchezza: 0, tasse: 1, tech: [], ricerca: null, opinione: {}, alleati: [],
    signore: null, tregue: {}, generali: [], prestigio: 0, viva: true, elefanti: false,
  };
  n.dinastia = `Casa di ${n.sovrano.nome}`;
  if (n.governo === 'repubblica') n.elezione = s.giorno + 360;
  s.nazioni[id] = n;
  for (const o of Object.values(s.nazioni)) { o.opinione[id] = 0; n.opinione[o.id] = 0; }
  p.owner = id; p.controller = id; p.occupataDa = undefined; p.capitale = true; p.malcontento = 10;
  p.rivendicazioni.push(id);
  for (const a of s.armate) if (a.owner === REBELS && a.loc === p.id) { a.owner = id; a.ribelli = undefined; a.nome = `Esercito di ${p.citta}`; }
  if (old && old.viva) {
    s.guerre.push({ id: s.nextId++, nome: `Guerra d’indipendenza di ${p.citta}`, att: [id], dif: [old.id], inizio: s.giorno, punteggioBattaglie: 5 });
  }
  log(s, `${p.nome} proclama l’indipendenza da ${old?.nome ?? '—'}: nasce ${nome}.`, 'rivolta', p.id, [id, old?.id ?? '']);
}

// ——— Dinastie e successioni (mensile) ———
function deathChance(eta: number) {
  const annual = 0.005 + 0.0003 * Math.exp((eta - 20) / 8.5);
  return annual / 12;
}
export function monthlyDynasty(s: GameState, ask: (e: Omit<GameEvent, 'id'>) => void) {
  for (const n of Object.values(s.nazioni)) {
    if (!n.viva || n.ribelle) continue;
    n.sovrano.eta += 1 / 12;
    if (n.erede) n.erede.eta += 1 / 12;
    for (const g of n.generali) g.eta += 1 / 12;
    n.generali = n.generali.filter((g) => g.eta < 75 || rand(s) > 0.02);
    // nuovi generali
    const want = clamp(Math.round(s.armate.filter((a) => a.owner === n.id && a.kind === 'terra').length), 1, 6);
    if (n.generali.length < want && rand(s) < 0.08) n.generali.push(makeGenerale(s, n.cultura));
    if (n.erede && rand(s) < deathChance(n.erede.eta) * 0.8) {
      log(s, `${n.erede.nome}, erede di ${n.nome}, muore prematuramente.`, 'dinastia', undefined, [n.id]);
      n.erede = null;
      n.stabilita = clamp(n.stabilita - 5, 0, 100);
    }
    if (n.governo === 'monarchia' || n.governo === 'tribale') {
      if (!n.erede && n.sovrano.eta > 17 && n.sovrano.eta < 58 && rand(s) < 0.035) {
        n.erede = makePersona(s, n.cultura, 0);
        if (rand(s) < 0.35) n.erede.nome = n.sovrano.nome.replace(/ [IVX]+$/, '').split(' ')[0];
        if (n.id === s.giocatore) log(s, `Nasce un erede al trono: ${n.erede.nome}.`, 'dinastia', undefined, [n.id]);
      }
    }
    if (rand(s) < deathChance(n.sovrano.eta) * (n.sovrano.tratti.includes('malato') ? 3 : 1)) succession(s, n, ask);
    else if (n.governo !== 'monarchia' && n.governo !== 'tribale' && n.elezione !== undefined && s.giorno >= n.elezione) election(s, n, ask, false);
  }
}

function succession(s: GameState, n: Nation, ask: (e: Omit<GameEvent, 'id'>) => void) {
  const morto = n.sovrano;
  if (n.governo === 'repubblica' || n.governo === 'lega') {
    log(s, `${morto.nome}, alla guida di ${n.nome}, muore a ${Math.floor(morto.eta)} anni. Si indicono nuove elezioni.`, 'dinastia', undefined, [n.id]);
    n.stabilita = clamp(n.stabilita - 3, 0, 100);
    election(s, n, ask, true);
    return;
  }
  if (n.erede) {
    const e = n.erede;
    const base = e.nome.replace(/ [IVX]+$/, '');
    const c = (n.regnanti[base] ?? 0) + 1;
    n.regnanti[base] = c;
    e.nome = c > 1 ? `${base} ${romanNumeral(c)}` : base;
    n.sovrano = e;
    n.erede = null;
    if (e.eta < 16) {
      n.stabilita = clamp(n.stabilita - 12, 0, 100);
      log(s, `Muore ${morto.nome}. Sale al trono il giovane ${e.nome} (${Math.floor(e.eta)} anni): il regno è affidato a una reggenza.`, 'dinastia', undefined, [n.id]);
    } else {
      n.stabilita = clamp(n.stabilita - 4, 0, 100);
      log(s, `Muore ${morto.nome} a ${Math.floor(morto.eta)} anni. Gli succede ${e.nome}.`, 'dinastia', undefined, [n.id]);
    }
    return;
  }
  // crisi di successione
  const nuovo = makePersona(s, n.cultura, 25 + Math.floor(rand(s) * 25));
  n.sovrano = nuovo;
  n.stabilita = clamp(n.stabilita - 20, 0, 100);
  log(s, `Muore ${morto.nome} senza eredi: crisi di successione in ${n.nome}! Il trono passa a ${nuovo.nome}, un lontano parente.`, 'dinastia', undefined, [n.id]);
  if (rand(s) < 0.45) {
    const provs = provincesOf(s, n.id).filter((p) => p.controller === n.id && !p.capitale);
    if (provs.length) {
      const p = provs.sort((a, b) => b.malcontento - a.malcontento)[0];
      const pret = makePersona(s, n.cultura, 30 + Math.floor(rand(s) * 20));
      spawnRevolt(s, p, pret.nome);
      const a = s.armate[s.armate.length - 1];
      for (const k of Object.keys(a.units)) a.units[k as keyof typeof a.units]! *= 2;
      (n as Nation & { pretendente?: Persona }).pretendente = pret;
    }
  }
}

export function makeCandidates(s: GameState, n: Nation) {
  return [0, 1, 2].map(() => makePersona(s, n.cultura, 35 + Math.floor(rand(s) * 25)));
}
function election(s: GameState, n: Nation, ask: (e: Omit<GameEvent, 'id'>) => void, urgent: boolean) {
  const cands = makeCandidates(s, n);
  const termine = n.id === 'roma' ? 360 : 720;
  n.elezione = s.giorno + termine;
  if (n.id === s.giocatore) {
    ask({
      tipo: 'elezione', per: n.id, titolo: urgent ? 'Elezioni straordinarie' : 'Elezioni',
      testo: `Le assemblee di ${n.nome} devono scegliere chi guiderà lo Stato${n.id === 'roma' ? ' come console' : ''}. Quale candidato sosteniamo?`,
      scelte: cands.map((c) => ({ testo: `${c.nome} — amm ${c.amm}, dip ${c.dip}, mil ${c.mil}${c.tratti.length ? ` (${c.tratti.join(', ')})` : ''}`, azione: 'eleggi', dati: c })),
    });
    return;
  }
  const best = cands.sort((a, b) => b.amm + b.mil + b.dip - (a.amm + a.mil + a.dip))[0];
  n.sovrano = best;
}
export function applyElection(s: GameState, nid: string, p: Persona) {
  const n = s.nazioni[nid];
  n.sovrano = p;
  log(s, `${p.nome} è eletto alla guida di ${n.nome}.`, 'dinastia', undefined, [nid]);
}

// pretendenti vittoriosi: quando i ribelli di un pretendente prendono la capitale
export function checkPretenders(s: GameState) {
  for (const n of Object.values(s.nazioni)) {
    const pret = (n as Nation & { pretendente?: Persona }).pretendente;
    if (!pret) continue;
    const cap = s.province[n.capitale];
    const rebels = s.armate.filter((a) => a.ribelli === `pretendente:${n.id}`);
    if (cap && cap.controller === REBELS) {
      n.sovrano = pret;
      n.dinastia = `Casa di ${pret.nome.split(' ')[0]}`;
      n.erede = null;
      n.stabilita = 35;
      for (const p of Object.values(s.province)) if (p.owner === n.id && p.controller === REBELS) { p.controller = n.id; p.occupataDa = undefined; }
      for (const a of rebels) { a.owner = n.id; a.ribelli = undefined; a.nome = `Guardia di ${pret.nome}`; }
      delete (n as Nation & { pretendente?: Persona }).pretendente;
      log(s, `${pret.nome} conquista il trono di ${n.nome}: inizia la dinastia della ${n.dinastia}.`, 'dinastia', n.capitale, [n.id]);
    } else if (!rebels.length) {
      delete (n as Nation & { pretendente?: Persona }).pretendente;
      log(s, `La rivolta del pretendente ${pret.nome} è stata schiacciata.`, 'dinastia', undefined, [n.id]);
    }
  }
}

// ——— Opinioni ———
export function monthlyOpinion(s: GameState) {
  for (const n of Object.values(s.nazioni)) {
    if (!n.viva) continue;
    for (const m of Object.values(s.nazioni)) {
      if (m.id === n.id || !m.viva) continue;
      let base = n.cultura === m.cultura ? 10 : 0;
      if (n.alleati.includes(m.id)) base += 40;
      if (n.signore === m.id) base += 10;
      if (atWar(s, n.id, m.id)) base -= 60;
      if (m.sovrano.tratti.includes('crudele')) base -= 10;
      base += m.sovrano.dip * 2;
      const o = n.opinione[m.id] ?? 0;
      n.opinione[m.id] = clamp(o + (base - o) * 0.04, -100, 100);
    }
  }
}

// ——— Guerre ———
export function hasClaim(s: GameState, a: string, b: string) {
  return Object.values(s.province).some((p) => p.owner === b && p.rivendicazioni.includes(a));
}
export function canDeclareWar(s: GameState, a: string, b: string): string | null {
  const A = s.nazioni[a], B = s.nazioni[b];
  if (!A || !B || !B.viva || a === b) return 'Bersaglio non valido';
  if (B.ribelle) return 'Bersaglio non valido';
  if (atWar(s, a, b)) return 'Siamo già in guerra';
  if (A.signore) return 'Un vassallo non può dichiarare guerra';
  if (A.signore === b || B.signore === a) return 'Non si può attaccare il proprio signore o vassallo (annettilo invece)';
  return null;
}
export function declareWar(s: GameState, a: string, b: string, quiet = false) {
  const err = canDeclareWar(s, a, b);
  if (err) return err;
  const A = s.nazioni[a], B = s.nazioni[b];
  const target = B.signore ? s.nazioni[B.signore] : B;
  if (A.alleati.includes(target.id)) { breakAlliance(s, a, target.id); A.stabilita = clamp(A.stabilita - 20, 0, 100); log(s, `${A.nome} tradisce l’alleanza con ${target.nome}!`, 'diplomazia', undefined, [a, target.id]); }
  if ((A.tregue[target.id] ?? 0) > s.giorno) { A.stabilita = clamp(A.stabilita - 20, 0, 100); A.prestigio -= 20; }
  if (!hasClaim(s, a, target.id) && !hasClaim(s, a, b)) {
    A.stabilita = clamp(A.stabilita - 8, 0, 100);
    for (const o of Object.values(s.nazioni)) if (o.id !== a) o.opinione[a] = (o.opinione[a] ?? 0) - 8;
  }
  const w: War = { id: s.nextId++, nome: `Guerra ${aggettivo(A)}-${aggettivo(target)}`, att: [a], dif: [target.id], inizio: s.giorno, punteggioBattaglie: 0 };
  s.guerre.push(w);
  A.ultimaDichiarazione = s.giorno;
  // vassalli
  for (const v of Object.values(s.nazioni)) {
    if (!v.viva) continue;
    if (v.signore === a && !w.att.includes(v.id)) w.att.push(v.id);
    if (v.signore === target.id && !w.dif.includes(v.id)) w.dif.push(v.id);
  }
  // alleati del difensore
  for (const al of [...target.alleati]) {
    const N = s.nazioni[al];
    if (!N?.viva || w.att.includes(al) || w.dif.includes(al)) continue;
    if (al === s.giocatore || (N.opinione[target.id] ?? 0) > -10 && rand(s) < 0.85) { w.dif.push(al); log(s, `${N.nome} onora l’alleanza e scende in guerra al fianco di ${target.nome}.`, 'diplomazia', undefined, [al, target.id]); }
    else { breakAlliance(s, al, target.id); log(s, `${N.nome} abbandona l’alleato ${target.nome}.`, 'diplomazia', undefined, [al, target.id]); }
  }
  // alleati dell'attaccante
  for (const al of [...A.alleati]) {
    const N = s.nazioni[al];
    if (!N?.viva || w.att.includes(al) || w.dif.includes(al)) continue;
    if (al === s.giocatore || ((N.opinione[a] ?? 0) > 25 && (N.opinione[target.id] ?? 0) < 10 && rand(s) < 0.7)) {
      w.att.push(al);
      log(s, `${N.nome} si unisce a ${A.nome} contro ${target.nome}.`, 'diplomazia', undefined, [al, a]);
    }
  }
  if (!quiet) log(s, `${A.nome} dichiara guerra a ${target.nome}!`, 'guerra', target.capitale, [a, target.id]);
  return null;
}
function aggettivo(n: Nation) {
  const m: Record<string, string> = {
    roma: 'romano', cartagine: 'punica', siracusa: 'siracusana', macedonia: 'macedone', egitto: 'egizia', seleucidi: 'seleucide',
    epiro: 'epirota', atene: 'ateniese', sparta: 'spartana', rodi: 'rodia', pergamo: 'pergamena', galati: 'galatica',
  };
  return m[n.id] ?? n.nome.split(' ').slice(-1)[0].toLowerCase();
}

export function warScore(s: GameState, w: War) {
  // punteggio dal punto di vista degli attaccanti (−100..100)
  const occ = (side: string[], other: string[]) => {
    let tot = 0, held = 0;
    for (const p of Object.values(s.province)) {
      if (!other.includes(p.owner)) continue;
      tot += p.pop;
      if (side.includes(p.controller) || (p.controller !== p.owner && side.some((x) => sameSide(s, x, p.controller)))) held += p.pop * (p.capitale ? 1.5 : 1);
    }
    return tot ? (held / tot) * 100 : 0;
  };
  return clamp(occ(w.att, w.dif) - occ(w.dif, w.att) + w.punteggioBattaglie, -100, 100);
}

export type PeaceTerms = { tipo: 'bianca' | 'cessione' | 'tributo' | 'vassallo'; province?: string[]; oro?: number };
export function termsCost(s: GameState, w: War, t: PeaceTerms, loser: 'att' | 'dif') {
  const loserIds = loser === 'att' ? w.att : w.dif;
  if (t.tipo === 'bianca') return 0;
  if (t.tipo === 'cessione') {
    const tot = loserIds.reduce((x, id) => x + nationPop(s, id), 0) || 1;
    return (t.province ?? []).reduce((x, id) => x + (s.province[id].pop / tot) * 120 + 4 + (s.province[id].capitale ? 25 : 0), 0);
  }
  if (t.tipo === 'tributo') {
    const inc = Math.max(10, s.nazioni[loserIds[0]].bilancio?.entrate ?? 30);
    return ((t.oro ?? 0) / inc) * 4;
  }
  return 55 + clamp((nationPop(s, loserIds[0]) / Math.max(1, nationPop(s, loser === 'att' ? w.dif[0] : w.att[0]))) * 30, 0, 40);
}
export function aiAcceptsPeace(s: GameState, w: War, t: PeaceTerms, loser: 'att' | 'dif') {
  const score = loser === 'dif' ? warScore(s, w) : -warScore(s, w); // dal punto di vista del vincitore
  const lead = s.nazioni[loser === 'att' ? w.att[0] : w.dif[0]];
  const exhaust = lead.stanchezza * 0.35 + (s.giorno - w.inizio > 360 * 4 ? 10 : 0);
  // pace bianca: il nemico accetta se non sta vincendo e la guerra dura da almeno un anno, o se sta perdendo
  if (t.tipo === 'bianca') return (score + exhaust > -5 && s.giorno - w.inizio > 360) || score > 10 || s.giorno - w.inizio > 360 * 6;
  return score + exhaust >= termsCost(s, w, t, loser);
}

export function makePeace(s: GameState, w: War, t: PeaceTerms, winner: 'att' | 'dif') {
  const W = winner === 'att' ? w.att : w.dif, L = winner === 'att' ? w.dif : w.att;
  const wl = s.nazioni[W[0]], ll = s.nazioni[L[0]];
  let desc = 'pace bianca';
  if (t.tipo === 'cessione' && t.province?.length) {
    for (const id of t.province) {
      const p = s.province[id];
      const nuovo = W.includes(p.controller) ? p.controller : W[0];
      if (!p.rivendicazioni.includes(p.owner)) p.rivendicazioni.push(p.owner);
      p.owner = nuovo; p.controller = nuovo; p.occupataDa = undefined; p.malcontento = clamp(p.malcontento + 20, 0, 100);
      if (p.capitale) p.capitale = false;
      p.cantiere = undefined; p.addestramento = undefined;
    }
    desc = `cessione di ${t.province.map((id) => s.province[id].nome).join(', ')}`;
  } else if (t.tipo === 'tributo') {
    const oro = Math.min(t.oro ?? 0, Math.max(0, ll.oro) + 200);
    ll.oro -= oro; wl.oro += oro;
    desc = `tributo di ${Math.round(oro)} talenti`;
  } else if (t.tipo === 'vassallo') {
    ll.signore = wl.id;
    for (const a of [...ll.alleati]) breakAlliance(s, ll.id, a);
    desc = `${ll.nome} diventa vassallo di ${wl.nome}`;
  }
  endWar(s, w);
  wl.prestigio += t.tipo === 'bianca' ? 0 : 15;
  ll.prestigio -= t.tipo === 'bianca' ? 0 : 15;
  log(s, `Pace tra ${wl.nome} e ${ll.nome}: ${desc}.`, 'diplomazia', undefined, [wl.id, ll.id]);
  checkCapitals(s);
}
export function endWar(s: GameState, w: War) {
  s.guerre = s.guerre.filter((x) => x.id !== w.id);
  const all = [...w.att, ...w.dif];
  for (const a of w.att) for (const d of w.dif) {
    if (s.nazioni[a]) s.nazioni[a].tregue[d] = s.giorno + 360 * 5;
    if (s.nazioni[d]) s.nazioni[d].tregue[a] = s.giorno + 360 * 5;
  }
  for (const p of Object.values(s.province)) {
    if (p.controller !== p.owner && all.includes(p.controller) && all.includes(p.owner) && !atWar(s, p.controller, p.owner)) {
      p.controller = p.owner; p.occupataDa = undefined; p.assedio = undefined;
    }
    if (p.assedio && !atWar(s, p.assedio.assediante, p.controller)) p.assedio = undefined;
  }
  evacuate(s);
}
export function leaveWar(s: GameState, w: War, id: string) {
  if (w.att[0] === id || w.dif[0] === id) return;
  w.att = w.att.filter((x) => x !== id); w.dif = w.dif.filter((x) => x !== id);
  for (const p of Object.values(s.province)) if ((p.controller === id || p.owner === id) && p.controller !== p.owner && !atWar(s, p.controller, p.owner)) { p.controller = p.owner; p.occupataDa = undefined; }
  evacuate(s);
}
// armate rimaste in territori ora inaccessibili tornano a casa
export function evacuate(s: GameState) {
  for (const a of s.armate) {
    if (a.kind !== 'terra' || a.owner === REBELS || a.battaglia) continue;
    if (!s.province[a.loc]) continue;
    if (canEnter(s, a.owner, a.loc)) { if (a.path.length && !canEnter(s, a.owner, a.path[0])) a.path = []; continue; }
    const home = s.nazioni[a.owner]?.capitale;
    if (home && s.province[home]?.owner === a.owner) { a.loc = home; a.path = []; a.progress = 0; }
    else a.units = {};
  }
}
// nazioni distrutte e capitali perdute
export function checkCapitals(s: GameState) {
  for (const n of Object.values(s.nazioni)) {
    if (!n.viva || n.ribelle) continue;
    const provs = provincesOf(s, n.id);
    if (!provs.length) {
      n.viva = false;
      for (const w of [...s.guerre]) {
        if (w.att[0] === n.id || w.dif[0] === n.id) endWar(s, w);
        else { w.att = w.att.filter((x) => x !== n.id); w.dif = w.dif.filter((x) => x !== n.id); }
      }
      for (const a of s.armate) if (a.owner === n.id) a.units = {}, a.ships = {};
      for (const o of Object.values(s.nazioni)) { o.alleati = o.alleati.filter((x) => x !== n.id); if (o.signore === n.id) o.signore = null; }
      log(s, `${n.nome} cessa di esistere.`, 'guerra', undefined, [n.id]);
      continue;
    }
    if (!s.province[n.capitale] || s.province[n.capitale].owner !== n.id) {
      const nc = provs.sort((a, b) => b.pop - a.pop)[0];
      if (s.province[n.capitale]) s.province[n.capitale].capitale = false;
      n.capitale = nc.id; nc.capitale = true;
      n.stabilita = clamp(n.stabilita - 10, 0, 100);
      log(s, `${n.nome} trasferisce la capitale a ${nc.citta}.`, 'guerra', nc.id, [n.id]);
    }
  }
}

// ——— Diplomazia attiva ———
export function proposeAlliance(s: GameState, a: string, b: string): boolean {
  const A = s.nazioni[a], B = s.nazioni[b];
  if (!A || !B || atWar(s, a, b) || A.alleati.includes(b) || B.signore || A.signore) return false;
  const common = enemiesOf(s, a).filter((e) => enemiesOf(s, b).includes(e)).length;
  const op = B.opinione[a] ?? 0;
  const threat = sharedThreat(s, a, b);
  const score = op + common * 25 + threat * 20 - B.alleati.length * 8 - (warsOf(s, a).length && !common ? 25 : 0);
  if (score >= 30) { addAlliance(s, a, b); log(s, `${A.nome} e ${B.nome} stringono un’alleanza.`, 'diplomazia', undefined, [a, b]); return true; }
  return false;
}
function sharedThreat(s: GameState, a: string, b: string) {
  const nb = (x: string) => new Set(provincesOf(s, x).flatMap((p) => landNeighbors(p.id).map((n) => s.province[n.to]?.owner)));
  const na = nb(a), nbb = nb(b);
  let t = 0;
  for (const o of na) {
    if (!o || o === a || o === b || !nbb.has(o)) continue;
    if (nationPower(s, o) > nationPower(s, a) * 1.2) t++;
  }
  return t;
}
export function sendGift(s: GameState, a: string, b: string, oro: number) {
  const A = s.nazioni[a], B = s.nazioni[b];
  if (A.oro < oro || oro <= 0) return false;
  A.oro -= oro;
  B.oro += oro;
  const inc = Math.max(10, B.bilancio?.entrate ?? 20);
  B.opinione[a] = clamp((B.opinione[a] ?? 0) + Math.min(45, (oro / inc) * 20), -100, 100);
  return true;
}
export function demandVassal(s: GameState, a: string, b: string): boolean {
  const A = s.nazioni[a], B = s.nazioni[b];
  if (!A || !B || B.signore || atWar(s, a, b) || A.signore) return false;
  const ratio = sidePower(s, b) / Math.max(1, nationPower(s, a));
  const op = B.opinione[a] ?? 0;
  if (ratio < 0.25 && op > 20 && rand(s) < 0.8) {
    B.signore = a;
    for (const x of [...B.alleati]) breakAlliance(s, b, x);
    log(s, `${B.nome} accetta la protezione di ${A.nome} e ne diventa vassallo.`, 'diplomazia', undefined, [a, b]);
    return true;
  }
  B.opinione[a] = (B.opinione[a] ?? 0) - 10;
  return false;
}
export function annexCost(s: GameState, v: string) {
  return Math.round(nationPop(s, v) * 0.25 + 50);
}
export function annexVassal(s: GameState, a: string, v: string): string | null {
  const A = s.nazioni[a], V = s.nazioni[v];
  if (V.signore !== a) return 'Non è un nostro vassallo';
  if ((V.opinione[a] ?? 0) < 40) return 'Il vassallo non ci è abbastanza fedele (opinione < 40)';
  const c = annexCost(s, v);
  if (A.oro < c) return `Servono ${c} talenti`;
  A.oro -= c;
  for (const p of provincesOf(s, v)) { p.owner = a; p.controller = a; p.capitale = false; }
  for (const ar of s.armate) if (ar.owner === v) ar.owner = a;
  V.viva = false;
  log(s, `${A.nome} annette pacificamente ${V.nome}.`, 'diplomazia', undefined, [a, v]);
  return null;
}

// vassalli scontenti chiedono l'indipendenza
export function monthlyVassals(s: GameState) {
  for (const v of Object.values(s.nazioni)) {
    if (!v.viva || !v.signore || v.id === s.giocatore) continue;
    const lord = s.nazioni[v.signore];
    if (!lord?.viva) { v.signore = null; continue; }
    if (atWar(s, v.id, lord.id)) continue;
    const weak = nationPower(s, lord.id) < nationPower(s, v.id) * 1.2;
    if ((weak || (v.opinione[lord.id] ?? 0) < -30) && rand(s) < 0.04) {
      v.signore = null;
      s.guerre.push({ id: s.nextId++, nome: `Rivolta di ${v.nome}`, att: [v.id], dif: [lord.id], inizio: s.giorno, punteggioBattaglie: 0 });
      log(s, `${v.nome} rifiuta l’autorità di ${lord.nome} e proclama l’indipendenza!`, 'guerra', v.capitale, [v.id, lord.id]);
    }
  }
}

export function neighborsOf(s: GameState, id: string) {
  const out = new Set<string>();
  for (const p of provincesOf(s, id)) {
    for (const n of landNeighbors(p.id)) { const o = s.province[n.to]?.owner; if (o && o !== id) out.add(o); }
    for (const sea of coastSeas(p.id)) for (const c of seaCoasts(sea)) { const o = s.province[c]?.owner; if (o && o !== id) out.add(o); }
  }
  return [...out].filter((x) => s.nazioni[x]?.viva && !s.nazioni[x].ribelle);
}

export { budget, pick };
