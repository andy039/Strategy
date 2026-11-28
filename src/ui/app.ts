import { bestDemand, describeTerms } from '../ai/ai';
import { EDIFICI, EDIFICI_LIST, SHIPS, TATTICHE, TECH, TECHS, TERRAIN, TRATTI, UNITS, type Edificio, type ShipType, type Tattica, type UnitType } from '../core/defs';
import {
  budget, buildShips, buildingCost, buildingMax, canBuild, canBuildShips, canRecruit, provinceKnowledge, provinceTax, provinceTrade, recruit, recruitCost, recruitableUnits, startBuilding,
} from '../core/economy';
import { MP, isSea } from '../core/map';
import {
  armyStrength, disband, lastBattles, mergeArmies, nodeName, orderMove, pathDays, sameSide, splitArmy, unitName,
} from '../core/military';
import {
  aiAcceptsPeace, annexCost, annexVassal, canDeclareWar, declareWar, demandVassal, leaveWar, makePeace, nationPop, nationPower, neighborsOf,
  proposeAlliance, provincesOf, sendGift, termsCost, warScore, type PeaceTerms,
} from '../core/politics';
import { resolveEvent } from '../core/sim';
import { atWar, breakAlliance, fortLevel, makeGenerale, manpowerMax, newArmy, warsOf } from '../core/state';
import type { Army, Battle, GameState, Nation, Persona, Units, War } from '../core/types';
import { clamp, fmtMen, formatDate, totalMen, totalShips } from '../core/util';
import { START_YEAR } from '../data/world264';
import { ICON } from '../render/icons';
import { nodePos, type MapMode, type MapView } from '../render/mapview';
import { bar, h, icon, initials, lvl } from './dom';

export interface Game {
  state: GameState;
  speed: number; // 0 = pausa
  started: boolean;
  start(nid: string): void;
  save(): void;
  load(): boolean;
  hasSave(): boolean;
  setSpeed(n: number): void;
}

type PanelRef =
  | { k: 'prov'; id: string } | { k: 'army'; id: number } | { k: 'battle'; id: number } | { k: 'nation'; id: string }
  | { k: 'diplo' } | { k: 'tech' } | { k: 'armies' } | { k: 'log' } | { k: 'sea'; id: string };

const fmtPop = (k: number) => (k >= 1000 ? `${(k / 1000).toFixed(2).replace('.', ',')} mln` : `${Math.round(k)} mila`);
const sgn = (v: number, d = 1) => `${v >= 0 ? '+' : '−'}${Math.abs(v).toFixed(d).replace('.', ',')}`;
const num = (v: number, d = 0) => v.toLocaleString('it-IT', { maximumFractionDigits: d, minimumFractionDigits: d });
const GOV: Record<string, string> = { monarchia: 'Monarchia', repubblica: 'Repubblica', tribale: 'Confederazione tribale', lega: 'Lega di città' };
const MAJORS = ['roma', 'cartagine', 'macedonia', 'egitto', 'seleucidi', 'siracusa', 'epiro', 'atene', 'sparta', 'rodi', 'pergamo', 'bitinia', 'ponto', 'armenia', 'galati', 'illiri', 'arverni', 'massili', 'iberi', 'celtiberi', 'insubri', 'odrisi', 'sciti', 'nabatei', 'massalia'];

export class App {
  ui = document.getElementById('ui')!;
  panel: PanelRef | null = null;
  targeting: number | null = null;
  private top = h('div');
  private side = h('div');
  private panelEl: HTMLElement | null = null;
  private toastsEl = h('div', { class: 'toasts' });
  private tip = h('div', { class: 'hover-tip glass', style: 'display:none' });
  private scaleEl = h('div', { class: 'scale' });
  modalEl: HTMLElement | null = null;
  private startEl: HTMLElement | null = null;
  private hintEl: HTMLElement | null = null;
  private inPanel = false;
  private lastLog: unknown = null;
  private lastPanelRender = 0;
  private recruitDraft: Partial<Record<UnitType, number>> = {};
  private shipDraft: Partial<Record<ShipType, number>> = {};
  private diploSel: string | null = null;
  private peaceDraft: { war: number; tipo: PeaceTerms['tipo']; province: string[]; oro: number } | null = null;
  private logFilter = 'tutti';
  private startPick = 'roma';
  private msg: { text: string; ok: boolean; t: number } | null = null;

  constructor(public game: Game, public view: MapView) {
    this.ui.append(this.top, this.side, this.toastsEl, this.tip, this.scaleEl);
  }
  get s() { return this.game.state; }
  get me() { return this.s.nazioni[this.s.giocatore]; }

  // ——— schermata iniziale ———
  showStart() {
    this.top.replaceChildren(); this.side.replaceChildren();
    this.closePanel();
    const s = this.s;
    const list = h('div', { class: 'list' });
    const majors = MAJORS.filter((id) => s.nazioni[id]);
    const others = Object.values(s.nazioni).filter((n) => !MAJORS.includes(n.id) && !n.ribelle).sort((a, b) => a.nome.localeCompare(b.nome)).map((n) => n.id);
    const card = (id: string) => {
      const n = s.nazioni[id];
      const provs = provincesOf(s, id).length;
      const pop = nationPop(s, id);
      const diff = pop > 2000 ? ['f', 'Facile'] : pop > 700 ? ['m', 'Media'] : ['d', 'Difficile'];
      const el = h('button', { class: 'ncard' + (id === this.startPick ? ' on' : ''), onclick: () => { this.startPick = id; this.previewNation(id); this.showStart(); } },
        h('div', { class: 'sw', style: `background:${n.colore}` }, initials(n.nome)),
        h('div', { style: 'min-width:0' }, h('div', { class: 'nm' }, n.nome), h('div', { class: 's' }, `${n.sovrano.nome} · ${provs} province · ${fmtPop(pop)}`)),
        h('span', { class: `diff ${diff[0]}` }, diff[1]));
      return el;
    };
    list.append(...majors.map(card), h('div', { class: 'note', style: 'margin:8px 2px 2px' }, 'Altri popoli'), ...others.map(card));
    const n = s.nazioni[this.startPick];
    const el = h('div', { class: 'start' },
      h('div', { class: 'hero' }, h('h1', null, 'ECUMENE'), h('div', { class: 'tag-line' }, 'Il Mediterraneo, 264 a.C. — strategia politica e militare in tempo reale')),
      h('div', { class: 'pick glass' },
        h('h2', null, 'Scegli il tuo popolo'),
        h('div', { class: 'note' }, 'Guiderai uno Stato e la sua dinastia o classe dirigente. Non c’è vittoria né sconfitta: la storia continua finché vuoi. Puoi anche cliccare una provincia sulla mappa.'),
        list,
        h('div', { class: 'note', style: 'margin-bottom:10px' }, h('b', { style: `color:${n.colore}` }, n.nome), ` — ${GOV[n.governo]}, ${n.dinastia}. Al potere: ${n.sovrano.nome} (${Math.floor(n.sovrano.eta)} anni).`),
        h('div', { class: 'btns' },
          h('button', { class: 'btn primary', onclick: () => this.game.start(this.startPick) }, 'Inizia la partita'),
          this.game.hasSave() ? h('button', { class: 'btn', onclick: () => { if (this.game.load()) this.afterStart(); } }, 'Continua la partita salvata') : null)));
    this.startEl?.remove();
    this.startEl = el;
    this.ui.append(el);
  }
  previewNation(id: string) {
    const n = this.s.nazioni[id];
    const c = MP[n.capitale];
    this.view.selProv = n.capitale;
    if (c) this.view.centerOn(c.label[0] + (window.innerWidth > 760 ? 180 / this.view.cam.scale : 0), c.label[1]);
  }
  afterStart() {
    this.startEl?.remove(); this.startEl = null;
    this.view.selProv = null;
    this.lastLog = this.s.log[this.s.log.length - 1] ?? null;
    this.renderSide();
    this.renderTop();
    const c = MP[this.me.capitale];
    if (c) this.view.centerOn(c.city[0], c.city[1], Math.max(this.view.cam.scale, 0.9));
    this.open({ k: 'nation', id: this.s.giocatore });
  }

  // ——— barra superiore ———
  renderTop() {
    if (!this.game.started) return;
    const s = this.s, n = this.me;
    const b = budget(s, n.id);
    const pop = nationPop(s, n.id);
    const mpMax = manpowerMax(s, n.id);
    const res = (cls: string, ic: string, v: string, d?: string, dcls = '', title = '') =>
      h('div', { class: `res ${cls}`, title }, icon(ic), h('span', { class: 'v' }, v), d ? h('span', { class: `d ${dcls}` }, d) : null);
    const r = n.ricerca ? TECH[n.ricerca] : null;
    const stabColor = n.stabilita > 60 ? 'var(--good)' : n.stabilita > 35 ? 'var(--warn)' : 'var(--bad)';
    const speeds = [0, 1, 2, 3, 4, 5].map((i) => h('button', {
      class: `spd ${i === 0 ? 'pause' : ''} ${this.game.speed === i ? 'on' : ''}`, title: i === 0 ? 'Pausa (Spazio)' : `Velocità ${i}`,
      onclick: () => this.game.setSpeed(i), html: i === 0 ? ICON.pausa : String(i),
    }));
    this.top.className = 'topbar';
    this.top.replaceChildren(
      h('div', { class: 'nation-chip glass', onclick: () => this.open({ k: 'nation', id: n.id }) },
        h('div', { class: 'emblem', style: `background:${n.colore}` }, initials(n.nome)),
        h('div', { style: 'min-width:0' }, h('div', { class: 'nm' }, n.nome), h('div', { class: 'sub' }, `${n.sovrano.nome}, ${Math.floor(n.sovrano.eta)} anni`))),
      h('div', { class: 'resources glass' },
        res('pop', ICON.pop, fmtPop(pop), undefined, '', 'Popolazione'),
        res('oro', ICON.oro, num(n.oro), `${sgn(b.netto)}/mese`, b.netto >= 0 ? 'pos' : 'neg', 'Ricchezza (talenti) e saldo mensile'),
        res('sap', ICON.sapere, r ? `${Math.min(100, Math.floor((n.sapere / r.costo) * 100))}%` : num(n.sapere), r ? r.nome : `${sgn(b.sapere)}/mese`, '', 'Sapere: ricerca in corso'),
        h('div', { class: 'res stab', title: 'Stabilità' }, icon(ICON.stabilita), h('span', { class: 'v' }, Math.round(n.stabilita)), bar(n.stabilita / 100, stabColor, 46)),
        res('mp', ICON.manodopera, fmtMen(n.manodopera), `/ ${fmtMen(mpMax)}`, '', 'Manodopera: uomini disponibili per il reclutamento'),
        n.stanchezza >= 1 ? res('war', ICON.stanchezza, `${Math.round(n.stanchezza)}%`, 'stanchezza', '', 'Stanchezza di guerra: riduce la stabilità') : null),
      h('div', { class: 'clock glass' },
        h('div', null, h('div', { class: 'date' }, formatDate(s.giorno, START_YEAR)), h('div', { class: 'era' }, 'Era: Antichità')),
        ...speeds,
        h('button', { class: 'iconbtn', title: 'Salva', html: ICON.pergamena, onclick: () => { this.game.save(); this.flash('Partita salvata.', true); } })),
    );
  }

  renderSide() {
    const mode = (m: MapMode, ic: string, tip: string) => h('button', { class: `tool ${this.view.mode === m ? 'on' : ''}`, onclick: () => { this.view.mode = m; this.renderSide(); } }, icon(ic), h('span', { class: 'tip' }, tip));
    const pan = (k: PanelRef['k'], ic: string, tip: string, dot = false) => h('button', {
      class: `tool ${this.panel?.k === k && (k !== 'nation' || (this.panel as { id: string }).id === this.s.giocatore) ? 'on' : ''}`,
      onclick: () => (this.panel?.k === k ? this.closePanel() : this.open(k === 'nation' ? { k, id: this.s.giocatore } : ({ k } as PanelRef))),
    }, icon(ic), h('span', { class: 'tip' }, tip), dot ? h('i', { class: 'dot' }) : null);
    const atw = warsOf(this.s, this.s.giocatore).length > 0;
    this.side.className = 'sidebar glass';
    this.side.replaceChildren(
      mode('politico', ICON.mappa, 'Mappa politica'), mode('diplomatico', ICON.globo, 'Mappa diplomatica'),
      mode('malcontento', ICON.fuoco, 'Malcontento'), mode('fisico', ICON.monte, 'Mappa fisica'),
      h('div', { class: 'sep' }),
      pan('nation', ICON.corona, 'Il nostro Stato'), pan('diplo', ICON.stretta, 'Diplomazia', atw), pan('tech', ICON.provetta, 'Tecnologie'),
      pan('armies', ICON.spada, 'Eserciti e flotte'), pan('log', ICON.lista, 'Cronache'),
    );
  }

  // ——— pannelli ———
  open(p: PanelRef) {
    this.panel = p;
    if (p.k === 'prov') { this.view.selProv = p.id; this.view.selArmy = null; this.recruitDraft = {}; this.shipDraft = {}; }
    else if (p.k === 'army') { this.view.selArmy = p.id; this.view.selProv = null; }
    else if (p.k !== 'sea') { this.view.selArmy = null; }
    this.renderPanel(true);
    this.renderSide();
  }
  closePanel() {
    this.panel = null;
    this.panelEl?.remove(); this.panelEl = null;
    this.view.selProv = null; this.view.selArmy = null;
    this.setTargeting(null);
    this.renderSide();
  }
  refresh() { this.renderPanel(true); this.renderTop(); }

  renderPanel(force = false) {
    if (!this.panel) return;
    const now = performance.now();
    if (!force && (this.inPanel || now - this.lastPanelRender < 400)) return;
    this.lastPanelRender = now;
    let content: { head: HTMLElement; body: HTMLElement } | null = null;
    const p = this.panel;
    try {
      if (p.k === 'prov') content = this.provPanel(p.id);
      else if (p.k === 'army') content = this.armyPanel(p.id);
      else if (p.k === 'battle') content = this.battlePanel(p.id);
      else if (p.k === 'nation') content = this.nationPanel(p.id);
      else if (p.k === 'diplo') content = this.diploPanel();
      else if (p.k === 'tech') content = this.techPanel();
      else if (p.k === 'armies') content = this.armiesPanel();
      else if (p.k === 'log') content = this.logPanel();
      else if (p.k === 'sea') content = this.seaPanel(p.id);
    } catch (e) { console.error(e); }
    if (!content) { this.closePanel(); return; }
    const scroll = this.panelEl?.querySelector('.panel-body')?.scrollTop ?? 0;
    const el = h('div', { class: 'panel glass', onmouseenter: () => (this.inPanel = true), onmouseleave: () => (this.inPanel = false) },
      content.head, content.body);
    if (this.panelEl) this.panelEl.replaceWith(el); else this.ui.append(el);
    this.panelEl = el;
    const body = el.querySelector('.panel-body');
    if (body) body.scrollTop = scroll;
  }
  private head(title: string, sub: string | Node, color?: string, extra?: Node | null) {
    return h('div', { class: 'panel-head' },
      color ? h('div', { class: 'sw', style: `background:${color}` }) : null,
      h('div', { class: 'grow' }, h('h2', null, title), h('div', { class: 'sub' }, sub)),
      extra ?? null,
      h('button', { class: 'iconbtn', title: 'Chiudi (Esc)', html: ICON.chiudi, onclick: () => this.closePanel() }));
  }
  private act(fn: () => string | null | boolean | void, okMsg?: string) {
    const r = fn();
    if (typeof r === 'string') this.flash(r, false);
    else if (r === false) this.flash('Proposta respinta.', false);
    else if (okMsg) this.flash(okMsg, true);
    this.refresh();
  }
  // conferma dentro il gioco (le finestre del browser non sono sempre disponibili)
  ask(titolo: string, testo: string, conferma: string, onYes: () => void) {
    if (this.modalEl) return;
    const close = () => { this.modalEl?.remove(); this.modalEl = null; };
    this.modalEl = h('div', { class: 'modal-wrap', onclick: (e: Event) => { if (e.target === this.modalEl) close(); } },
      h('div', { class: 'modal glass' }, h('h2', null, titolo), h('p', null, testo),
        h('div', { class: 'btns' },
          h('button', { class: 'btn danger', onclick: () => { close(); onYes(); } }, conferma),
          h('button', { class: 'btn', onclick: close }, 'Annulla'))));
    this.ui.append(this.modalEl);
  }
  flash(text: string, ok: boolean) {
    this.msg = { text, ok, t: performance.now() };
    const t = h('div', { class: 'toast glass ' + (ok ? 'diplomazia' : 'guerra') }, h('div', null, text));
    this.toastsEl.prepend(t);
    setTimeout(() => { t.classList.add('fade'); setTimeout(() => t.remove(), 600); }, 3500);
  }
  private nlink(id: string) {
    const n = this.s.nazioni[id];
    if (!n) return h('span', null, '—');
    return h('a', { style: `color:${n.ribelle ? '#cbd5e1' : n.colore};cursor:pointer;font-weight:600;text-decoration:none`, onclick: (e: Event) => { e.stopPropagation(); if (!n.ribelle) this.open({ k: 'nation', id }); } }, n.nome);
  }

  // provincia
  private provPanel(id: string) {
    const s = this.s, p = s.province[id], n = s.nazioni[p.owner];
    const mine = p.owner === s.giocatore;
    const tags = h('div', { class: 'tags' },
      h('span', { class: 'tag' }, TERRAIN[p.terreno].nome),
      p.costiera ? h('span', { class: 'tag blue' }, 'Costiera') : null,
      p.capitale ? h('span', { class: 'tag amber' }, 'Capitale') : null,
      h('span', { class: 'tag' }, `Cultura ${p.cultura}`),
      p.controller !== p.owner ? h('span', { class: 'tag red' }, `Occupata da ${s.nazioni[p.controller]?.nome}`) : null,
      p.rivendicazioni.filter((r) => r !== p.owner && s.nazioni[r]?.viva).map((r) => h('span', { class: 'tag' }, `Rivendicata da ${s.nazioni[r].nome}`)));
    const fort = fortLevel(s, p);
    const tax = provinceTax(s, p), trade = provinceTrade(s, p);
    const body = h('div', { class: 'panel-body' },
      h('div', { class: 'sec' }, tags),
      h('div', { class: 'sec grid2' },
        stat('Popolazione', fmtPop(p.pop)),
        h('div', { class: 'stat' }, h('div', { class: 'k' }, 'Malcontento'), h('div', { class: 'v' }, `${Math.round(p.malcontento)}%`), bar(p.malcontento / 100, p.malcontento > 60 ? 'var(--bad)' : p.malcontento > 30 ? 'var(--warn)' : 'var(--good)')),
        stat('Entrate al mese', `${num(tax + trade, 1)} t`),
        stat('Sapere al mese', num(provinceKnowledge(p), 1)),
        stat('Fortificazione', fort ? `Livello ${fort}` : 'Nessuna'),
        stat('Guarnigione', fmtMen(p.guarnigione))),
    );
    if (p.assedio) {
      const as = p.assedio;
      body.append(h('div', { class: 'sec' }, h('h3', null, 'Assedio in corso'),
        h('div', { class: 'note' }, this.nlink(as.assediante), ` assedia ${p.citta} da ${as.giorni} giorni.`),
        h('div', { style: 'margin-top:6px' }, bar(as.progresso / 100, '#f59e0b')),
        h('div', { class: 'note', style: 'margin-top:4px' }, `Avanzamento ${Math.floor(as.progresso)}%`)));
    }
    if (mine) {
      // edifici
      const bsec = h('div', { class: 'sec' }, h('h3', null, 'Edifici', p.cantiere ? h('span', { class: 'tag amber' }, `In costruzione: ${EDIFICI[p.cantiere.e].nome} (${p.cantiere.giorni} g)`) : null));
      for (const e of EDIFICI_LIST) {
        const lv = p.edifici[e] ?? 0, max = buildingMax(n, e);
        if (e === 'porto' && !p.costiera) continue;
        const err = canBuild(s, s.giocatore, id, e);
        const { costo, giorni } = buildingCost(s, n, p, e);
        bsec.append(h('div', { class: 'row' },
          h('div', { class: 'grow' }, h('div', { class: 't' }, EDIFICI[e].nome, ' ', lvl(lv, max)), h('div', { class: 's' }, EDIFICI[e].descr)),
          lv < max ? h('button', { class: 'btn small', disabled: !!err, title: err ?? '', onclick: () => this.act(() => startBuilding(s, s.giocatore, id, e as Edificio), `Cantiere avviato: ${EDIFICI[e].nome}.`) }, `${costo} t · ${giorni} g`) : h('span', { class: 'tag' }, 'Max')));
      }
      body.append(bsec);
      // reclutamento
      if (p.controller === p.owner) {
        const rsec = h('div', { class: 'sec' }, h('h3', null, 'Reclutamento', h('span', { class: 'note' }, 'blocchi da 1.000 uomini')));
        const units: Units = {};
        for (const t of recruitableUnits(n)) {
          const k = this.recruitDraft[t] ?? 0;
          if (k) units[t] = k * 1000;
          const st = UNITS[t];
          rsec.append(h('div', { class: 'unit-row' },
            h('div', { class: 'nm' }, unitName(n, t)),
            stepper(k, (v) => { this.recruitDraft[t] = Math.max(0, v); this.renderPanel(true); }),
            h('div', { class: 'st' }, h('span', null, `urto ${st.urto}`), h('span', null, `tiro ${st.tiro}`), h('span', null, `dif ${st.difesa}`), h('span', null, `${st.costo} t`), h('span', null, `${st.velocita} km/g`))));
        }
        const c = recruitCost(units);
        const err = canRecruit(s, s.giocatore, id, units);
        rsec.append(h('div', { class: 'row' }, h('div', { class: 'grow s' }, `Totale: ${fmtMen(c.men)} uomini · ${c.oro} talenti · 45 giorni`),
          h('button', { class: 'btn primary small', disabled: !!err, title: err ?? '', onclick: () => this.act(() => { const r = recruit(s, s.giocatore, id, units); if (!r) this.recruitDraft = {}; return r; }, 'Addestramento iniziato.') }, 'Addestra')));
        if (p.addestramento?.length) rsec.append(h('div', { class: 'note' }, `In addestramento: ${p.addestramento.map((r) => `${fmtMen(totalMen(r.units))} (${r.giorni} g)`).join(', ')}`));
        body.append(rsec);
        if (p.costiera && ((p.edifici.porto ?? 0) > 0 || p.capitale)) {
          const ssec = h('div', { class: 'sec' }, h('h3', null, 'Cantiere navale', h('span', { class: 'note' }, 'squadre da 10 navi')));
          const ships: Partial<Record<ShipType, number>> = {};
          for (const t of ['triremi', 'quinqueremi'] as ShipType[]) {
            const k = this.shipDraft[t] ?? 0;
            if (k) ships[t] = k * 10;
            ssec.append(h('div', { class: 'unit-row' }, h('div', { class: 'nm' }, SHIPS[t].nome), stepper(k, (v) => { this.shipDraft[t] = Math.max(0, v); this.renderPanel(true); }),
              h('div', { class: 'st' }, h('span', null, `forza ${SHIPS[t].forza}`), h('span', null, `${SHIPS[t].costo * 10} t per squadra`), h('span', null, `${SHIPS[t].velocita} km/g`))));
          }
          const err2 = canBuildShips(s, s.giocatore, id, ships);
          ssec.append(h('div', { class: 'btns', style: 'margin-top:8px' }, h('button', { class: 'btn small primary', disabled: !!err2, title: err2 ?? '', onclick: () => this.act(() => { const r = buildShips(s, s.giocatore, id, ships); if (!r) this.shipDraft = {}; return r; }, 'Navi in costruzione (60 giorni).') }, 'Vara la flotta')));
          body.append(ssec);
        }
      }
    }
    const here = s.armate.filter((a) => a.loc === id);
    if (here.length) body.append(h('div', { class: 'sec' }, h('h3', null, 'Eserciti presenti'), here.map((a) => this.armyRow(a))));
    if (!mine) body.append(h('div', { class: 'sec btns' }, h('button', { class: 'btn', onclick: () => this.open({ k: 'nation', id: p.owner }) }, `Vedi ${n.nome}`)));
    return { head: this.head(p.nome, h('span', null, `${p.citta} · `, this.nlink(p.owner)), n?.colore), body };
  }
  private seaPanel(id: string) {
    const s = this.s;
    const here = s.armate.filter((a) => a.loc === id);
    const body = h('div', { class: 'panel-body' }, h('div', { class: 'sec note' }, 'Zona di mare. Le flotte vi combattono e scortano i trasporti: un esercito che attraversa un mare presidiato da navi nemiche senza scorta subisce gravi perdite.'),
      here.length ? h('div', { class: 'sec' }, h('h3', null, 'Flotte ed eserciti'), here.map((a) => this.armyRow(a))) : h('div', { class: 'sec note' }, 'Nessuna flotta presente.'));
    return { head: this.head(nodeName(s, id), 'Mare'), body };
  }
  private armyRow(a: Army) {
    const s = this.s, n = s.nazioni[a.owner];
    const size = a.kind === 'mare' ? `${Math.round(totalShips(a))} navi` : `${fmtMen(totalMen(a.units))} uomini`;
    const st = a.battaglia ? 'in battaglia' : a.ritirata > 0 ? 'in rotta' : a.path.length ? `verso ${nodeName(s, a.path[a.path.length - 1])}` : 'fermo';
    return h('div', { class: 'row click', onclick: () => { this.open({ k: 'army', id: a.id }); } },
      h('div', { class: 'sw', style: `width:8px;height:26px;border-radius:3px;background:${n?.colore}` }),
      h('div', { class: 'grow' }, h('div', { class: 't' }, a.nome), h('div', { class: 's' }, `${n?.nome} · ${size} · ${st}`)),
      bar(a.morale, a.morale > 0.6 ? 'var(--good)' : a.morale > 0.3 ? 'var(--warn)' : 'var(--bad)', 40));
  }

  // esercito
  private armyPanel(id: number) {
    const s = this.s;
    const a = s.armate.find((x) => x.id === id);
    if (!a) return null;
    const n = s.nazioni[a.owner];
    const mine = a.owner === s.giocatore;
    const loc = nodeName(s, a.loc);
    let status = a.battaglia ? 'In battaglia' : a.ritirata > 0 ? 'In rotta' : a.path.length ? `In marcia verso ${nodeName(s, a.path[a.path.length - 1])} · ${pathDays(s, a)} giorni` : `Fermo a ${loc}`;
    const pr = s.province[a.loc];
    if (pr?.assedio && sameSide(s, pr.assedio.assediante, a.owner) && !a.path.length) status = `Assedia ${pr.citta} · ${Math.floor(pr.assedio.progresso)}%`;
    const body = h('div', { class: 'panel-body' });
    body.append(h('div', { class: 'sec grid2' },
      stat(a.kind === 'mare' ? 'Navi' : 'Uomini', a.kind === 'mare' ? num(totalShips(a)) : fmtMen(totalMen(a.units))),
      h('div', { class: 'stat' }, h('div', { class: 'k' }, 'Morale'), h('div', { class: 'v' }, `${Math.round(a.morale * 100)}%`), bar(a.morale, a.morale > 0.6 ? 'var(--good)' : a.morale > 0.3 ? 'var(--warn)' : 'var(--bad)')),
      stat('Forza stimata', num(armyStrength(s, a) / 1000, 1)),
      stat('Posizione', loc)));
    body.append(h('div', { class: 'sec note' }, status));
    if (a.battaglia) body.append(h('div', { class: 'sec btns' }, h('button', { class: 'btn primary', onclick: () => this.open({ k: 'battle', id: a.battaglia! }) }, 'Segui la battaglia')));
    // composizione
    const comp = h('div', { class: 'sec' }, h('h3', null, 'Composizione'));
    if (a.kind === 'mare') for (const [t, k] of Object.entries(a.ships)) comp.append(h('div', { class: 'kv' }, h('span', { class: 'k' }, SHIPS[t as ShipType].nome), h('span', { class: 'v' }, num(k ?? 0))));
    else for (const [t, k] of Object.entries(a.units)) {
      const org = a.organico[t as UnitType] ?? k ?? 0;
      comp.append(h('div', { class: 'unit-row' }, h('div', { class: 'nm' }, unitName(n, t as UnitType)), h('div', { class: 'v', style: 'font-variant-numeric:tabular-nums;font-weight:600' }, `${fmtMen(k ?? 0)}${org > (k ?? 0) + 50 ? ` / ${fmtMen(org)}` : ''}`),
        h('div', { style: 'grid-column:1/-1' }, bar((k ?? 0) / Math.max(1, org), '#60a5fa'))));
    }
    body.append(comp);
    // generale
    const gsec = h('div', { class: 'sec' }, h('h3', null, a.kind === 'mare' ? 'Ammiraglio' : 'Generale'));
    if (a.generale) gsec.append(h('div', { class: 'row' }, h('div', { class: 'grow' }, h('div', { class: 't' }, a.generale.nome), h('div', { class: 's' }, `Abilità ${'★'.repeat(a.generale.abilita)}${'☆'.repeat(6 - a.generale.abilita)}${a.generale.tratto ? ` · ${a.generale.tratto}` : ''} · ${Math.floor(a.generale.eta)} anni`))));
    else gsec.append(h('div', { class: 'note' }, 'Nessun comandante: l’esercito combatte senza bonus tattici.'));
    if (mine) {
      const used = new Set(s.armate.filter((x) => x.owner === a.owner && x.generale && x.id !== a.id).map((x) => x.generale!.id));
      const free = n.generali.filter((g) => !used.has(g.id));
      const sel = h('select', { onchange: (e: Event) => { const v = Number((e.target as HTMLSelectElement).value); a.generale = n.generali.find((g) => g.id === v) ?? null; this.refresh(); } },
        h('option', { value: '0' }, '— nessuno —'), ...free.map((g) => h('option', { value: g.id, selected: a.generale?.id === g.id }, `${g.nome} (${g.abilita}${g.tratto ? ', ' + g.tratto : ''})`)));
      gsec.append(h('div', { style: 'display:flex;gap:8px;margin-top:6px' }, sel, h('button', { class: 'btn small', disabled: n.oro < 50, title: 'Costa 50 talenti', onclick: () => this.act(() => { n.oro -= 50; const g = makeGenerale(s, n.cultura); n.generali.push(g); a.generale = g; return null; }, 'Nuovo comandante nominato.') }, 'Nomina (50 t)')));
    }
    body.append(gsec);
    if (a.kind === 'terra') {
      const tsec = h('div', { class: 'sec' }, h('h3', null, 'Tattica preferita'));
      if (mine) {
        tsec.append(h('select', { onchange: (e: Event) => { a.tattica = (e.target as HTMLSelectElement).value as Tattica | 'auto'; this.refresh(); } },
          h('option', { value: 'auto', selected: a.tattica === 'auto' }, 'Decide il generale'),
          ...(Object.keys(TATTICHE) as Tattica[]).map((t) => h('option', { value: t, selected: a.tattica === t }, TATTICHE[t].nome))));
      } else tsec.append(h('div', { class: 'note' }, a.tattica === 'auto' ? 'Sconosciuta' : TATTICHE[a.tattica].nome));
      tsec.append(h('div', { class: 'note', style: 'margin-top:6px' }, a.tattica === 'auto' ? 'Il generale sceglie in base a terreno, composizione e (se abile) prevedendo la mossa nemica.' : TATTICHE[a.tattica].descr));
      body.append(tsec);
    }
    if (mine) {
      const others = s.armate.filter((x) => x.id !== a.id && x.owner === a.owner && x.loc === a.loc && x.kind === a.kind && !x.battaglia);
      const besieging = pr?.assedio && sameSide(s, pr.assedio.assediante, a.owner) && fortLevel(s, pr) > 0;
      body.append(h('div', { class: 'sec' }, h('h3', null, 'Ordini'), h('div', { class: 'btns' },
        h('button', { class: 'btn primary', disabled: !!a.battaglia || a.ritirata > 0, onclick: () => this.setTargeting(a.id) }, 'Muovi'),
        a.path.length ? h('button', { class: 'btn', onclick: () => this.act(() => { a.path = []; a.progress = 0; return null; }) }, 'Fermati') : null,
        besieging ? h('button', { class: 'btn danger', onclick: () => this.act(() => { a.assalto = true; return null; }, 'Assalto alle mura ordinato!') }, 'Assalta le mura') : null,
        others.length ? h('button', { class: 'btn', onclick: () => this.act(() => { for (const o of others) mergeArmies(s, a, o); return null; }, 'Eserciti riuniti.') }, `Unisci (${others.length})`) : null,
        a.kind === 'terra' ? h('button', { class: 'btn', disabled: !!a.path.length || !!a.battaglia, onclick: () => this.act(() => { const b = splitArmy(s, a, newArmy); return b ? null : 'Impossibile dividere'; }, 'Esercito diviso in due.') }, 'Dividi') : null,
        h('button', { class: 'btn danger', disabled: !!a.battaglia, onclick: () => this.ask(`Congedare ${a.nome}?`, 'Gli uomini tornano alle loro case: parte di loro rientra nella manodopera.', 'Congeda', () => this.act(() => { disband(s, a); this.closePanel(); return null; })) }, 'Congeda'))),
        h('div', { class: 'note', style: 'margin-top:8px' }, 'Suggerimento: con un esercito selezionato, clic destro sulla mappa per muoverlo.'));
    }
    return { head: this.head(a.nome, h('span', null, this.nlink(a.owner), a.kind === 'mare' ? ' · flotta' : ''), n?.colore), body };
  }

  // battaglia
  private battlePanel(id: number) {
    const s = this.s;
    const live = s.battaglie.find((b) => b.id === id);
    const b: (Battle & { vincitore?: string; fineGiorno?: number }) | undefined = live ?? lastBattles.find((x) => x.id === id);
    if (!b) return null;
    const side = (sd: Battle['a'], label: string) => {
      const n = s.nazioni[sd.nazione];
      const arms = sd.armate.map((i) => s.armate.find((a) => a.id === i)).filter(Boolean) as Army[];
      const now = arms.reduce((t, a) => t + (b.navale ? totalShips(a) : totalMen(a.units)), 0);
      const mor = arms.length ? arms.reduce((t, a) => t + a.morale, 0) / arms.length : 0;
      const gen = arms.map((a) => a.generale).filter(Boolean).sort((x, y) => y!.abilita - x!.abilita)[0];
      return h('div', { class: 'bcol' },
        h('div', { class: 'note' }, label),
        h('div', { class: 'nm' }, h('span', { class: 'sw', style: `background:${n?.colore}` }), n?.nome ?? '—'),
        !b.navale ? h('div', { class: 'note', style: 'margin-top:4px' }, `Tattica: ${TATTICHE[sd.tattica].nome}`) : null,
        gen ? h('div', { class: 'note' }, `Comandante: ${gen.nome} (${gen.abilita})`) : null,
        h('div', { class: 'kv' }, h('span', { class: 'k' }, b.navale ? 'Navi' : 'Uomini'), h('span', { class: 'v' }, b.navale ? num(now) : fmtMen(now))),
        h('div', { class: 'kv' }, h('span', { class: 'k' }, 'Perdite'), h('span', { class: 'v', style: 'color:var(--bad)' }, b.navale ? num(sd.perdite) : fmtMen(sd.perdite))),
        live ? h('div', null, h('div', { class: 'note' }, `Morale ${Math.round(mor * 100)}%`), bar(mor, mor > 0.5 ? 'var(--good)' : mor > 0.25 ? 'var(--warn)' : 'var(--bad)')) : null);
    };
    const luogo = nodeName(s, b.loc);
    const terr = !b.navale ? `${TERRAIN[s.province[b.loc].terreno].nome}${b.fiume ? ` · guado del ${b.fiume}` : ''}` : 'Battaglia navale';
    const body = h('div', { class: 'panel-body' },
      h('div', { class: 'sec tags' }, h('span', { class: 'tag' }, terr), h('span', { class: live ? 'tag red' : 'tag' }, live ? `${b.fase} · giorno ${b.giorno}` : b.vincitore ? `Vittoria di ${s.nazioni[b.vincitore]?.nome}` : 'Esito incerto')),
      h('div', { class: 'sec bside' }, side(b.a, 'Attaccante'), side(b.d, 'Difensore')),
      h('div', { class: 'sec' }, h('h3', null, 'Cronaca'), h('div', { class: 'blog' }, [...b.log].reverse().slice(0, 18).map((l) => h('p', null, l)))));
    return { head: this.head(b.navale ? `Battaglia navale nel ${luogo}` : `Battaglia di ${luogo}`, live ? 'In corso' : 'Conclusa'), body };
  }

  // nazione
  private nationPanel(id: string) {
    const s = this.s, n = s.nazioni[id];
    if (!n) return null;
    const mine = id === s.giocatore;
    const b = budget(s, id);
    const body = h('div', { class: 'panel-body' });
    const person = (p: Persona, role: string) => h('div', { class: 'person', style: 'margin-bottom:10px' },
      h('div', { class: 'avatar', style: `background:${n.colore}` }, p.nome[0]),
      h('div', { style: 'min-width:0' }, h('div', { class: 't', style: 'font-weight:700' }, p.nome), h('div', { class: 'note' }, `${role} · ${Math.floor(p.eta)} anni`),
        h('div', { class: 'pstats' }, h('span', null, 'Amm ', h('b', null, p.amm)), h('span', null, 'Dip ', h('b', null, p.dip)), h('span', null, 'Mil ', h('b', null, p.mil))),
        p.tratti.length ? h('div', { class: 'tags', style: 'margin-top:5px' }, p.tratti.map((t) => h('span', { class: 'tag', title: TRATTI[t] ?? '' }, t))) : null));
    const role = n.governo === 'monarchia' ? 'Sovrano' : n.governo === 'repubblica' ? (id === 'roma' ? 'Console' : 'Capo della repubblica') : n.governo === 'lega' ? 'Stratego' : 'Capo';
    const dsec = h('div', { class: 'sec' }, h('h3', null, n.governo === 'monarchia' || n.governo === 'tribale' ? `Dinastia: ${n.dinastia}` : `Classe dirigente: ${n.dinastia}`), person(n.sovrano, role));
    if (n.erede) dsec.append(person(n.erede, 'Erede'));
    else if (n.governo === 'monarchia') dsec.append(h('div', { class: 'note', style: 'color:var(--warn)' }, 'Nessun erede: alla morte del sovrano si aprirà una crisi di successione.'));
    if (n.elezione !== undefined && (n.governo === 'repubblica' || n.governo === 'lega')) dsec.append(h('div', { class: 'note' }, `Prossime elezioni: ${formatDate(n.elezione, START_YEAR)}`));
    body.append(h('div', { class: 'sec tags' }, h('span', { class: 'tag' }, GOV[n.governo]), h('span', { class: 'tag' }, `Cultura ${n.cultura}`), n.signore ? h('span', { class: 'tag amber' }, `Vassallo di ${s.nazioni[n.signore]?.nome}`) : null,
      !mine && atWar(s, s.giocatore, id) ? h('span', { class: 'tag red' }, 'In guerra con noi') : null, !mine && sameSide(s, s.giocatore, id) ? h('span', { class: 'tag green' }, 'Alleato') : null), dsec);
    body.append(h('div', { class: 'sec grid2' },
      h('div', { class: 'stat' }, h('div', { class: 'k' }, 'Stabilità'), h('div', { class: 'v' }, Math.round(n.stabilita)), bar(n.stabilita / 100, n.stabilita > 60 ? 'var(--good)' : n.stabilita > 35 ? 'var(--warn)' : 'var(--bad)')),
      stat('Tesoro', `${num(n.oro)} t`), stat('Popolazione', fmtPop(nationPop(s, id))), stat('Province', String(provincesOf(s, id).length)),
      stat('Potenza militare', num(nationPower(s, id) / 1000, 0)), stat('Prestigio', num(n.prestigio, 0))));
    if (mine) {
      const tsel = h('select', { onchange: (e: Event) => { n.tasse = Number((e.target as HTMLSelectElement).value) as 0 | 1 | 2; this.refresh(); } },
        ...['Basse (−30% entrate, +stabilità)', 'Normali', 'Alte (+35% entrate, −stabilità, +malcontento)'].map((t, i) => h('option', { value: i, selected: n.tasse === i }, t)));
      body.append(h('div', { class: 'sec' }, h('h3', null, 'Bilancio mensile'),
        h('div', { class: 'kv' }, h('span', { class: 'k' }, 'Tasse'), h('span', { class: 'v' }, num(b.tasse, 1))),
        h('div', { class: 'kv' }, h('span', { class: 'k' }, 'Commercio'), h('span', { class: 'v' }, num(b.commercio, 1))),
        b.occupazione ? h('div', { class: 'kv' }, h('span', { class: 'k' }, 'Requisizioni'), h('span', { class: 'v' }, num(b.occupazione, 1))) : null,
        b.tributiIn ? h('div', { class: 'kv' }, h('span', { class: 'k' }, 'Tributi dai vassalli'), h('span', { class: 'v' }, num(b.tributiIn, 1))) : null,
        h('div', { class: 'kv' }, h('span', { class: 'k' }, 'Eserciti'), h('span', { class: 'v', style: 'color:var(--bad)' }, '−' + num(b.eserciti, 1))),
        h('div', { class: 'kv' }, h('span', { class: 'k' }, 'Flotte'), h('span', { class: 'v', style: 'color:var(--bad)' }, '−' + num(b.flotte, 1))),
        b.tributiOut ? h('div', { class: 'kv' }, h('span', { class: 'k' }, 'Tributo al signore'), h('span', { class: 'v', style: 'color:var(--bad)' }, '−' + num(b.tributiOut, 1))) : null,
        h('div', { class: 'kv total' }, h('span', { class: 'k' }, 'Saldo'), h('span', { class: 'v', style: `color:${b.netto >= 0 ? 'var(--good)' : 'var(--bad)'}` }, sgn(b.netto))),
        h('div', { style: 'margin-top:8px' }, tsel)));
    }
    const wars = warsOf(s, id);
    if (wars.length) {
      body.append(h('div', { class: 'sec' }, h('h3', null, 'Guerre'), wars.map((w) => this.warRow(w, id))));
    }
    const allies = n.alleati.filter((x) => s.nazioni[x]?.viva), vass = Object.values(s.nazioni).filter((v) => v.signore === id && v.viva);
    if (allies.length || vass.length) body.append(h('div', { class: 'sec' }, h('h3', null, 'Alleati e vassalli'), h('div', { class: 'tags' },
      allies.map((x) => h('span', { class: 'tag green', style: 'cursor:pointer', onclick: () => this.open({ k: 'nation', id: x }) }, s.nazioni[x].nome)),
      vass.map((v) => h('span', { class: 'tag blue', style: 'cursor:pointer', onclick: () => this.open({ k: 'nation', id: v.id }) }, `${v.nome} (vassallo)`)))));
    if (!mine) body.append(h('div', { class: 'sec btns' }, h('button', { class: 'btn primary', onclick: () => { this.diploSel = id; this.open({ k: 'diplo' }); } }, 'Azioni diplomatiche'),
      h('button', { class: 'btn', onclick: () => { const c = MP[n.capitale]; if (c) this.view.centerOn(c.city[0], c.city[1]); } }, 'Mostra sulla mappa')));
    return { head: this.head(n.nome, mine ? 'Il nostro Stato' : `Opinione verso di noi: ${Math.round(n.opinione[s.giocatore] ?? 0)}`, n.colore), body };
  }
  private warRow(w: War, pov: string) {
    const s = this.s;
    const sc = warScore(s, w) * (w.att.includes(pov) ? 1 : -1);
    const enemies = (w.att.includes(pov) ? w.dif : w.att).map((x) => s.nazioni[x]?.nome).join(', ');
    return h('div', { class: 'row click', onclick: () => { if (pov === s.giocatore) { const enemy = w.att.includes(pov) ? w.dif[0] : w.att[0]; this.diploSel = enemy; this.open({ k: 'diplo' }); } } },
      h('div', { class: 'grow' }, h('div', { class: 't' }, w.nome), h('div', { class: 's' }, `contro ${enemies} · dal ${formatDate(w.inizio, START_YEAR).split(' ').slice(2).join(' ')}`),
        h('div', { class: 'scorebar', style: 'margin-top:6px' }, h('i', { style: sc >= 0 ? `left:50%;width:${sc / 2}%;background:var(--good)` : `right:50%;width:${-sc / 2}%;background:var(--bad)` }))),
      h('span', { class: 'v', style: `font-weight:700;color:${sc >= 0 ? 'var(--good)' : 'var(--bad)'}` }, `${sc >= 0 ? '+' : ''}${Math.round(sc)}%`));
  }

  // diplomazia
  private diploPanel() {
    const s = this.s, me = this.me;
    const nbs = new Set(neighborsOf(s, me.id));
    const nations = Object.values(s.nazioni).filter((n) => n.viva && !n.ribelle && n.id !== me.id).sort((a, b) => {
      const ra = (atWar(s, me.id, a.id) ? 0 : sameSide(s, me.id, a.id) ? 1 : nbs.has(a.id) ? 2 : 3);
      const rb = (atWar(s, me.id, b.id) ? 0 : sameSide(s, me.id, b.id) ? 1 : nbs.has(b.id) ? 2 : 3);
      return ra - rb || nationPower(s, b.id) - nationPower(s, a.id);
    });
    const body = h('div', { class: 'panel-body' });
    const myP = nationPower(s, me.id);
    for (const n of nations) {
      const war = atWar(s, me.id, n.id), ally = me.alleati.includes(n.id), vas = n.signore === me.id, lord = me.signore === n.id;
      const truce = (me.tregue[n.id] ?? 0) > s.giorno;
      const ratio = nationPower(s, n.id) / Math.max(1, myP);
      const open = this.diploSel === n.id;
      const row = h('div', { class: 'row click', onclick: () => { this.diploSel = open ? null : n.id; this.peaceDraft = null; this.renderPanel(true); } },
        h('div', { style: `width:10px;height:28px;border-radius:3px;background:${n.colore};flex:none` }),
        h('div', { class: 'grow' }, h('div', { class: 't' }, n.nome),
          h('div', { class: 's' }, `Opinione ${Math.round(n.opinione[me.id] ?? 0)} · forza ${ratio < 0.5 ? 'molto inferiore' : ratio < 0.85 ? 'inferiore' : ratio < 1.2 ? 'simile' : ratio < 2 ? 'superiore' : 'molto superiore'}${nbs.has(n.id) ? ' · confinante' : ''}`)),
        war ? h('span', { class: 'tag red' }, 'Guerra') : ally ? h('span', { class: 'tag green' }, 'Alleato') : vas ? h('span', { class: 'tag blue' }, 'Vassallo') : lord ? h('span', { class: 'tag amber' }, 'Signore') : truce ? h('span', { class: 'tag amber' }, 'Tregua') : null);
      body.append(row);
      if (open) body.append(this.diploActions(n));
    }
    return { head: this.head('Diplomazia', `${nations.length} nazioni conosciute`), body };
  }
  private diploActions(n: Nation) {
    const s = this.s, me = this.me;
    const box = h('div', { class: 'sec', style: 'margin:4px 0 12px;padding:10px;border:1px solid var(--line);border-radius:10px;background:rgba(15,23,42,.5)' });
    const war = s.guerre.find((w) => (w.att.includes(me.id) && w.dif.includes(n.id)) || (w.dif.includes(me.id) && w.att.includes(n.id)));
    if (war) {
      box.append(this.warRow(war, me.id));
      const leader = war.att[0] === me.id || war.dif[0] === me.id;
      const enemyLeader = war.att[0] === n.id || war.dif[0] === n.id;
      if (leader && enemyLeader) box.append(this.peaceBuilder(war));
      else if (!leader) box.append(h('div', { class: 'btns', style: 'margin-top:8px' }, h('button', { class: 'btn', onclick: () => this.act(() => { leaveWar(s, war, me.id); return null; }, 'Abbiamo firmato una pace separata.') }, 'Pace separata')),
        h('div', { class: 'note', style: 'margin-top:6px' }, 'Solo i capi delle due coalizioni possono negoziare i termini della pace.'));
      else box.append(h('div', { class: 'note', style: 'margin-top:6px' }, `Per trattare la pace rivolgiti al capo della coalizione nemica: ${s.nazioni[war.att[0] === me.id ? war.dif[0] : war.att[0]]?.nome}.`));
      return box;
    }
    const dwErr = canDeclareWar(s, me.id, n.id);
    const ally = me.alleati.includes(n.id);
    const gifts = [50, 100, 250].map((g) => h('button', { class: 'btn small', disabled: me.oro < g, onclick: () => this.act(() => sendGift(s, me.id, n.id, g), `Dono di ${g} talenti inviato.`) }, `Dono ${g} t`));
    box.append(h('div', { class: 'btns' },
      h('button', { class: 'btn danger', disabled: !!dwErr, title: dwErr ?? '', onclick: () => {
        const warn = ally ? ' Tradire un alleato costa molta stabilità.' : (me.tregue[n.id] ?? 0) > s.giorno ? ' Rompere una tregua costa stabilità e prestigio.' : '';
        this.ask(`Dichiarare guerra a ${n.nome}?`, `I loro alleati potrebbero intervenire.${warn}`, 'Dichiara guerra', () => this.act(() => declareWar(s, me.id, n.id), 'La guerra è dichiarata.'));
      } }, 'Dichiara guerra'),
      ally ? h('button', { class: 'btn', onclick: () => this.act(() => { breakAlliance(s, me.id, n.id); n.opinione[me.id] = (n.opinione[me.id] ?? 0) - 30; return null; }, 'Alleanza sciolta.') }, 'Rompi alleanza')
        : h('button', { class: 'btn', disabled: !!n.signore || !!me.signore, onclick: () => this.act(() => proposeAlliance(s, me.id, n.id), `${n.nome} accetta l’alleanza!`) }, 'Proponi alleanza'),
      n.signore === me.id ? h('button', { class: 'btn', title: `Costo ${annexCost(s, n.id)} talenti, serve opinione ≥ 40`, onclick: () => this.act(() => annexVassal(s, me.id, n.id), `${n.nome} è annessa.`) }, `Annetti (${annexCost(s, n.id)} t)`)
        : h('button', { class: 'btn', disabled: !!n.signore || !!me.signore, onclick: () => this.act(() => demandVassal(s, me.id, n.id), `${n.nome} accetta di diventare nostro vassallo.`) }, 'Chiedi vassallaggio'),
      ...gifts));
    box.append(h('div', { class: 'note', style: 'margin-top:8px' }, 'L’alleanza dipende dall’opinione e dai nemici comuni; il vassallaggio è accettato solo da chi è molto più debole e ci stima. Senza rivendicazioni, dichiarare guerra costa stabilità.'));
    return box;
  }
  private peaceBuilder(w: War) {
    const s = this.s, me = this.me;
    const mySide: 'att' | 'dif' = w.att.includes(me.id) ? 'att' : 'dif';
    const enemySide: 'att' | 'dif' = mySide === 'att' ? 'dif' : 'att';
    if (!this.peaceDraft || this.peaceDraft.war !== w.id) {
      const sug = bestDemand(s, w, mySide, Math.max(0, warScore(s, w) * (mySide === 'att' ? 1 : -1)));
      this.peaceDraft = { war: w.id, tipo: sug?.tipo ?? 'bianca', province: sug?.province ?? [], oro: sug?.oro ?? 100 };
    }
    const d = this.peaceDraft;
    const box = h('div', { style: 'margin-top:10px' }, h('h3', { style: 'margin:0 0 6px;font:600 11.5px Inter;color:var(--muted);text-transform:uppercase;letter-spacing:.08em' }, 'Trattato di pace'));
    const typeSel = h('select', { onchange: (e: Event) => { d.tipo = (e.target as HTMLSelectElement).value as PeaceTerms['tipo']; this.renderPanel(true); } },
      ...([['bianca', 'Pace bianca'], ['cessione', 'Cessione di province'], ['tributo', 'Tributo in oro'], ['vassallo', 'Vassallaggio']] as const).map(([v, t]) => h('option', { value: v, selected: d.tipo === v }, t)));
    box.append(typeSel);
    const enemyIds = mySide === 'att' ? w.dif : w.att;
    if (d.tipo === 'cessione') {
      const occ = Object.values(s.province).filter((p) => enemyIds.includes(p.owner) && p.controller !== p.owner && (p.controller === me.id || sameSide(s, me.id, p.controller)));
      if (!occ.length) box.append(h('div', { class: 'note', style: 'margin-top:6px' }, 'Non occupiamo ancora province nemiche.'));
      for (const p of occ) {
        const on = d.province.includes(p.id);
        box.append(h('label', { class: 'row', style: 'cursor:pointer' }, h('input', { type: 'checkbox', checked: on, onchange: () => { d.province = on ? d.province.filter((x) => x !== p.id) : [...d.province, p.id]; this.renderPanel(true); } }),
          h('div', { class: 'grow' }, h('div', { class: 't' }, p.nome), h('div', { class: 's' }, `${fmtPop(p.pop)} · di ${s.nazioni[p.owner]?.nome}`))));
      }
    }
    if (d.tipo === 'tributo') box.append(h('div', { style: 'display:flex;align-items:center;gap:10px;margin-top:8px' }, h('span', { class: 'note' }, 'Talenti'), stepper(d.oro, (v) => { d.oro = Math.max(0, v); this.renderPanel(true); }, 50)));
    const terms: PeaceTerms = d.tipo === 'cessione' ? { tipo: 'cessione', province: d.province } : d.tipo === 'tributo' ? { tipo: 'tributo', oro: d.oro } : { tipo: d.tipo };
    const cost = termsCost(s, w, terms, enemySide);
    const ok = aiAcceptsPeace(s, w, terms, enemySide);
    box.append(h('div', { class: 'note', style: 'margin-top:8px' }, `Valore richiesto: ${Math.round(cost)} · punteggio di guerra: ${Math.round(warScore(s, w) * (mySide === 'att' ? 1 : -1))}`),
      h('div', { class: ok ? 'ok' : 'err', style: 'margin-top:4px' }, ok ? 'Il nemico accetterebbe questi termini.' : 'Il nemico rifiuterebbe questi termini.'),
      h('div', { class: 'btns', style: 'margin-top:8px' },
        h('button', { class: 'btn primary', onclick: () => this.act(() => { if (!aiAcceptsPeace(s, w, terms, enemySide)) return false; makePeace(s, w, terms, mySide); this.peaceDraft = null; return null; }, 'La pace è firmata.') }, 'Proponi la pace')));
    if (warScore(s, w) * (mySide === 'att' ? 1 : -1) < -15) box.append(h('div', { class: 'note', style: 'margin-top:6px' }, `Il nemico chiede: ${describeTerms(s, bestDemand(s, w, enemySide, -warScore(s, w) * (mySide === 'att' ? 1 : -1)) ?? { tipo: 'bianca' })}.`),
      h('button', { class: 'btn danger small', style: 'margin-top:6px', onclick: () => this.act(() => { const t = bestDemand(s, w, enemySide, -warScore(s, w) * (mySide === 'att' ? 1 : -1)) ?? { tipo: 'bianca' as const }; makePeace(s, w, t, enemySide); return null; }, 'Abbiamo accettato le condizioni del nemico.') }, 'Accetta le loro condizioni'));
    return box;
  }

  // tecnologie
  private techPanel() {
    const me = this.me;
    const b = budget(this.s, me.id);
    const body = h('div', { class: 'panel-body' });
    const cur = me.ricerca ? TECH[me.ricerca] : null;
    body.append(h('div', { class: 'sec' }, h('h3', null, 'Ricerca in corso'),
      cur ? h('div', null, h('div', { class: 't', style: 'font-weight:700' }, cur.nome), h('div', { style: 'margin:6px 0' }, bar(me.sapere / cur.costo, 'var(--know)')),
        h('div', { class: 'note' }, `${num(me.sapere)} / ${cur.costo} · circa ${Math.max(0, Math.ceil((cur.costo - me.sapere) / Math.max(0.1, b.sapere)))} mesi (${num(b.sapere, 1)} sapere al mese)`))
        : h('div', { class: 'note' }, `Nessuna ricerca scelta. Sapere accumulato: ${num(me.sapere)} (+${num(b.sapere, 1)}/mese).`)));
    const list = h('div', { class: 'sec' }, h('h3', null, 'Tecnologie dell’Antichità', h('span', { class: 'note' }, `${me.tech.length}/${TECHS.length}`)));
    for (const t of TECHS) {
      const done = me.tech.includes(t.id);
      const avail = !done && t.req.every((r) => me.tech.includes(r));
      list.append(h('div', { class: 'row' + (avail ? ' click' : ''), onclick: avail ? () => { me.ricerca = t.id; this.refresh(); } : undefined, style: done ? 'opacity:.6' : '' },
        h('div', { class: 'grow' }, h('div', { class: 't' }, t.nome, me.ricerca === t.id ? h('span', { class: 'tag blue', style: 'margin-left:6px' }, 'in corso') : null),
          h('div', { class: 's' }, t.descr), t.req.length && !done ? h('div', { class: 's' }, `Richiede: ${t.req.map((r) => TECH[r].nome).join(', ')}`) : null),
        done ? h('span', { class: 'tag green' }, 'Scoperta') : h('span', { class: 'tag' }, `${t.costo}`)));
    }
    body.append(list);
    return { head: this.head('Tecnologie', 'Il sapere guida il progresso verso le ere successive'), body };
  }

  private armiesPanel() {
    const s = this.s;
    const mine = s.armate.filter((a) => a.owner === s.giocatore);
    const body = h('div', { class: 'panel-body' });
    const land = mine.filter((a) => a.kind === 'terra'), sea = mine.filter((a) => a.kind === 'mare');
    body.append(h('div', { class: 'sec' }, h('h3', null, 'Eserciti', h('span', { class: 'note' }, fmtMen(land.reduce((t, a) => t + totalMen(a.units), 0)))), land.length ? land.map((a) => this.armyRow(a)) : h('div', { class: 'note' }, 'Nessun esercito. Recluta truppe da una provincia.')));
    body.append(h('div', { class: 'sec' }, h('h3', null, 'Flotte'), sea.length ? sea.map((a) => this.armyRow(a)) : h('div', { class: 'note' }, 'Nessuna flotta. Costruiscile in una provincia con porto.')));
    const used = new Set(mine.map((a) => a.generale?.id));
    const free = this.me.generali.filter((g) => !used.has(g.id));
    body.append(h('div', { class: 'sec' }, h('h3', null, 'Comandanti disponibili'), free.length ? free.map((g) => h('div', { class: 'kv' }, h('span', { class: 'k' }, g.nome), h('span', { class: 'v' }, `${g.abilita}${g.tratto ? ' · ' + g.tratto : ''}`))) : h('div', { class: 'note' }, 'Tutti i comandanti sono assegnati.')));
    const battles = s.battaglie.filter((b) => [...b.a.armate, ...b.d.armate].some((id) => s.armate.find((a) => a.id === id)?.owner === s.giocatore));
    if (battles.length) body.append(h('div', { class: 'sec' }, h('h3', null, 'Battaglie in corso'), battles.map((b) => h('div', { class: 'row click', onclick: () => this.open({ k: 'battle', id: b.id }) }, h('div', { class: 'grow t' }, `Battaglia di ${nodeName(s, b.loc)}`), h('span', { class: 'tag red' }, `giorno ${b.giorno}`)))));
    return { head: this.head('Forze armate', `${land.length} eserciti · ${sea.length} flotte`), body };
  }

  private logPanel() {
    const s = this.s;
    const filters = [['tutti', 'Tutto'], ['nostri', 'Noi'], ['guerra', 'Guerra'], ['diplomazia', 'Diplomazia'], ['dinastia', 'Dinastie'], ['rivolta', 'Rivolte']];
    const body = h('div', { class: 'panel-body' });
    body.append(h('div', { class: 'sec btns' }, filters.map(([k, t]) => h('button', { class: 'btn small' + (this.logFilter === k ? ' primary' : ''), onclick: () => { this.logFilter = k; this.renderPanel(true); } }, t))));
    const items = [...s.log].reverse().filter((l) => this.logFilter === 'tutti' || (this.logFilter === 'nostri' ? l.nazioni?.includes(s.giocatore) : l.tipo === this.logFilter || (this.logFilter === 'guerra' && l.tipo === 'battaglia'))).slice(0, 150);
    body.append(h('div', { class: 'sec' }, items.map((l) => h('div', { class: 'row' + (l.luogo ? ' click' : ''), onclick: l.luogo ? () => this.focus(l.luogo!) : undefined },
      h('div', { class: 'grow' }, h('div', { style: 'font-size:13px' }, l.testo), h('div', { class: 's' }, formatDate(l.giorno, START_YEAR)))))));
    return { head: this.head('Cronache', 'Gli avvenimenti del mondo conosciuto'), body };
  }

  focus(node: string) {
    const [x, y] = nodePos(node);
    this.view.centerOn(x, y, Math.max(this.view.cam.scale, 1.2));
    if (!isSea(node)) this.open({ k: 'prov', id: node });
  }

  // ——— selezione del bersaglio di movimento ———
  setTargeting(id: number | null) {
    this.targeting = id;
    this.view.canvas.classList.toggle('targeting', id !== null);
    this.hintEl?.remove(); this.hintEl = null;
    if (id !== null) {
      this.hintEl = h('div', { class: 'targeting-hint glass' }, 'Scegli la destinazione sulla mappa · Esc per annullare');
      this.ui.append(this.hintEl);
    }
  }
  orderTo(armyId: number, node: string | null) {
    const s = this.s;
    const a = s.armate.find((x) => x.id === armyId);
    if (!a || !node || a.owner !== s.giocatore) return;
    if (a.kind === 'mare' && !isSea(node)) { this.flash('Le flotte navigano solo per mare: scegli una zona di mare.', false); return; }
    if (!orderMove(s, a, node)) this.flash(`Non c’è un percorso valido verso ${nodeName(s, node)} (servono guerra, alleanza o territorio proprio).`, false);
    else this.renderPanel(true);
  }

  // ——— notifiche ed eventi ———
  update() {
    if (!this.game.started) return;
    const s = this.s;
    // nuove voci del registro
    const last = s.log[s.log.length - 1];
    if (last && last !== this.lastLog) {
      let i = s.log.length - 1;
      const fresh = [];
      while (i >= 0 && s.log[i] !== this.lastLog && fresh.length < 30) fresh.push(s.log[i--]);
      this.lastLog = last;
      for (const l of fresh.reverse()) {
        const ours = l.nazioni?.includes(s.giocatore);
        const big = l.tipo === 'guerra' && /dichiara guerra|cessa di esistere/.test(l.testo) || l.tipo === 'diplomazia' && /^Pace/.test(l.testo) || /indipendenza|guerra civile/i.test(l.testo);
        if (!ours && !big) continue;
        this.toast(l.testo, l.tipo, l.luogo);
        if (ours && /dichiara guerra/.test(l.testo) && !l.testo.startsWith(this.me.nome)) this.game.setSpeed(0);
      }
    }
    // eventi per il giocatore
    const ev = s.eventi.find((e) => e.per === s.giocatore);
    if (ev && !this.modalEl) {
      this.game.setSpeed(0);
      this.modalEl = h('div', { class: 'modal-wrap' }, h('div', { class: 'modal glass' }, h('h2', null, ev.titolo), h('p', null, ev.testo),
        h('div', { class: 'choices' }, ev.scelte.map((c, i) => h('button', { class: 'btn' + (i === 0 ? ' primary' : ''), onclick: () => { resolveEvent(s, ev.id, i); this.modalEl?.remove(); this.modalEl = null; this.refresh(); } }, c.testo)))));
      this.ui.append(this.modalEl);
    }
    s.eventi = s.eventi.filter((e) => e.per === s.giocatore || false);
    this.renderTop();
    this.renderPanel();
    // scala
    const km = this.view.scaleKm() * 120;
    const nice = [10, 20, 50, 100, 200, 500, 1000].find((v) => v >= km * 0.6) ?? 1000;
    this.scaleEl.replaceChildren(h('span', null, `${nice} km`), h('i', { style: `width:${(nice / km) * 120}px` }));
  }
  toast(text: string, tipo: string, luogo?: string) {
    const t = h('div', { class: `toast glass ${tipo}`, onclick: () => luogo && this.focus(luogo) }, h('div', { style: 'flex:1' }, text));
    this.toastsEl.prepend(t);
    while (this.toastsEl.children.length > 5) this.toastsEl.lastElementChild?.remove();
    setTimeout(() => { t.classList.add('fade'); setTimeout(() => t.remove(), 600); }, 9000);
  }
  showTip(x: number, y: number, node: string | null) {
    if (!node || !this.game.started) { this.tip.style.display = 'none'; return; }
    const s = this.s;
    let t = '', sub = '';
    if (isSea(node)) { t = nodeName(s, node); sub = 'Mare'; }
    else {
      const p = s.province[node];
      t = `${p.nome} · ${p.citta}`;
      sub = `${s.nazioni[p.owner]?.nome ?? ''}${p.controller !== p.owner ? ` — occupata da ${s.nazioni[p.controller]?.nome}` : ''} · ${TERRAIN[p.terreno].nome}`;
    }
    this.tip.replaceChildren(h('div', { class: 't' }, t), h('div', { class: 's' }, sub));
    this.tip.style.display = 'block';
    this.tip.style.left = `${Math.min(x + 16, window.innerWidth - 260)}px`;
    this.tip.style.top = `${y + 18}px`;
  }
}

function stat(k: string, v: string) {
  return h('div', { class: 'stat' }, h('div', { class: 'k' }, k), h('div', { class: 'v' }, v));
}
function stepper(v: number, set: (v: number) => void, step = 1) {
  return h('div', { class: 'stepper' },
    h('button', { onclick: (e: Event) => { e.stopPropagation(); set(v - step); } }, '−'),
    h('span', null, String(v)),
    h('button', { onclick: (e: Event) => { e.stopPropagation(); set(v + step); } }, '+'));
}
export { clamp };
