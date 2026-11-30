import { bestDemand, describeTerms } from '../ai/ai';
import { EDIFICI, EDIFICI_LIST, SHIPS, TATTICHE, TERRAIN, TRATTI, UNITS, type Edificio, type ShipType, type Tattica, type UnitType } from '../core/defs';
import { BENI, BENI_LIST, ERE, FOCUS, GOVERNI, govTitle, LEGGI, MAX_TIER, RUOLI, TECH, TECHS, describeMods, techCost, tierEra, type Bene, type TechDef } from '../core/content';
import { bumpMods, unlockedTactics } from '../core/mods';
import {
  budget, buildShips, buildingCost, buildingMax, canBuild, canBuildShips, canRecruit, provinceKnowledge, provinceTax, provinceTrade, recruit, recruitCost, recruitableUnits, startBuilding,
} from '../core/economy';
import { MP, isSea } from '../core/map';
import {
  appoint, canChangeLaw, canReform, changeLaw, councilCandidates, designateHeir, dismiss, isHereditary, reformCost, reformGovernment, rulerLeads,
} from '../core/politics';
import { ask as askEvent } from '../core/sim';
import { availableTechs, canColonize, colonize, colonyCost, eraOf, goodsFlow, overseas, provinceGoods } from '../core/economy';
import {
  armyStrength, disband, lastBattles, mergeArmies, nodeName, orderMove, pathDays, sameSide, shipName, splitArmy, unitName,
} from '../core/military';
import {
  aiAcceptsPeace, annexCost, annexVassal, canDeclareWar, declareWar, demandVassal, leaveWar, makePeace, nationPop, nationPower, neighborsOf,
  proposeAlliance, provincesOf, sendGift, termsCost, warScore, type PeaceTerms,
} from '../core/politics';
import { resolveEvent } from '../core/sim';
import { atWar, breakAlliance, fortLevel, makeGenerale, manpowerMax, newArmy, startYearOf, warsOf } from '../core/state';
import type { Army, Battle, GameState, Nation, Persona, Units, War } from '../core/types';
import { clamp, fmtMen, formatDate, formatYear, totalMen, totalShips } from '../core/util';
import { ICON } from '../render/icons';
import { nodePos, type MapMode, type MapView } from '../render/mapview';
import { bar, grab, h, icon, initials, lvl, sheetDrag } from './dom';
import { bestOffers, buyNow, cancelOffer, market, postOffer, quoteNow, sellNow } from '../core/market';
import { armyVisible } from '../core/vision';
import { exec, type Cmd } from '../core/commands';

export interface Game {
  state: GameState;
  speed: number; // 0 = pausa
  started: boolean;
  start(nid: string): void;
  save(): void;
  load(): boolean;
  hasSave(): boolean;
  setSpeed(n: number): void;
  // partita online: i comandi passano dal server
  net?: { send(c: Cmd, okMsg?: string): void; chat(text: string): void; code: string; players: { name: string; nation: string | null; online: boolean }[] } | null;
}

type PanelRef =
  | { k: 'prov'; id: string } | { k: 'army'; id: number } | { k: 'battle'; id: number } | { k: 'nation'; id: string }
  | { k: 'diplo' } | { k: 'tech' } | { k: 'armies' } | { k: 'log' } | { k: 'sea'; id: string } | { k: 'stato' } | { k: 'economia' } | { k: 'mercato' };

const fmtPop = (k: number) => (k >= 1000 ? `${(k / 1000).toFixed(2).replace('.', ',')} mln` : `${Math.round(k)} mila`);
const sgn = (v: number, d = 1) => `${v >= 0 ? '+' : '−'}${Math.abs(v).toFixed(d).replace('.', ',')}`;
const num = (v: number, d = 0) => v.toLocaleString('it-IT', { maximumFractionDigits: d, minimumFractionDigits: d });
const GOV: Record<string, string> = { monarchia: 'Monarchia', repubblica: 'Repubblica', tribale: 'Confederazione tribale', lega: 'Lega di città' };
const MAJORS = ['roma', 'cartagine', 'macedonia', 'egitto', 'seleucidi', 'maurya', 'qin', 'chu', 'zhao', 'qi', 'siracusa', 'epiro', 'atene', 'sparta', 'rodi', 'pergamo', 'kush', 'saba', 'xiongnu', 'gojoseon', 'mirador', 'zapotechi', 'chavin', 'arverni', 'germani', 'britanni', 'massili', 'iberi', 'armenia', 'ponto', 'galati', 'sciti', 'kalinga', 'anuradhapura'];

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
  private hintEl: HTMLElement | null = null;
  private inPanel = false;
  layersOpen = false;
  private lastPanelKey = '';
  private lastPanelDay = -1;
  private treeEl: HTMLElement | null = null;
  private treeRamo: 'civile' | 'militare' = 'civile';
  private lastLog: unknown = null;
  private lastPanelRender = 0;
  private recruitDraft: Partial<Record<UnitType, number>> = {};
  private shipDraft: Partial<Record<ShipType, number>> = {};
  private diploSel: string | null = null;
  private peaceDraft: { war: number; tipo: PeaceTerms['tipo']; province: string[]; oro: number } | null = null;
  private logFilter = 'tutti';
  private msg: { text: string; ok: boolean; t: number } | null = null;
  private collapsed = false;
  private logSeen: unknown = null;
  private layersEl: HTMLElement | null = null;
  private mktSel: Bene | null = null;
  private mktQ = 20;
  private mktOffer: { tipo: 'vendita' | 'acquisto'; qta: number; prezzo: number } = { tipo: 'vendita', qta: 50, prezzo: 1 };

  constructor(public game: Game, public view: MapView) {
    this.ui.append(this.top, this.side, this.toastsEl, this.tip, this.scaleEl);
  }
  get s() { return this.game.state; }
  get me() { return this.s.nazioni[this.s.giocatore]; }

  afterStart() {
    this.view.selProv = null;
    this.lastLog = this.s.log[this.s.log.length - 1] ?? null;
    this.logSeen = this.s.log[this.s.log.length - 1] ?? null;
    this.renderSide();
    this.renderTop();
    const c = MP[this.me.capitale];
    if (c) this.view.centerOn(c.city[0], c.city[1], Math.max(this.view.cam.scale, 1.2));
    this.open({ k: 'nation', id: this.s.giocatore });
    if (this.s.giorno === 0) this.briefing();
  }
  // presentazione iniziale: si parte in pausa, con il tempo per guardarsi intorno
  private briefing() {
    const s = this.s, n = this.me;
    const neigh = neighborsOf(s, n.id).slice(0, 5).map((x) => s.nazioni[x].nome);
    const war = s.guerreFuture.find((w) => [...w.att, ...w.dif].includes(n.id));
    const enemy = war ? (war.att.includes(n.id) ? war.dif : war.att).map((x) => s.nazioni[x]?.nome).join(' e ') : '';
    const testo = [
      `${n.nome}, ${formatYear(0, startYearOf(s))} Al potere c’è ${n.sovrano.nome} (${GOVERNI[n.governo]?.nome.toLowerCase()}). Governi ${provincesOf(s, n.id).length} province con ${fmtPop(nationPop(s, n.id))} di abitanti.`,
      neigh.length ? `Confini con: ${neigh.join(', ')}.` : '',
      war ? `Attenzione: i rapporti con ${enemy} stanno precipitando. Tra circa ${Math.round(war.giorno / 30)} mesi scoppierà la ${war.nome}: hai tempo per prepararti.` : 'Per ora nessuna guerra ti minaccia: nei primi anni nessuna potenza ti dichiarerà guerra.',
      'Il gioco è in pausa. Scegli le ricerche nell’albero tecnologico, controlla il governo e le scorte di grano, poi premi 1–3 per far scorrere il tempo.',
    ].filter(Boolean).join('\n\n');
    const titolo = `Benvenuto, ${govTitle(n.governo, s.scenario).toLowerCase()}`;
    // online il benvenuto è solo locale: non deve cambiare il mondo condiviso
    if (this.game.net) {
      if (this.modalEl) return;
      const close = () => { this.modalEl?.remove(); this.modalEl = null; };
      this.modalEl = h('div', { class: 'modal-wrap' }, h('div', { class: 'modal glass' }, h('h2', null, titolo), ...testo.replace('Il gioco è in pausa.', 'Partita online: il tempo scorre per tutti insieme.').split('\n\n').map((t) => h('p', null, t)),
        h('div', { class: 'choices' }, h('button', { class: 'btn primary', onclick: close }, 'Iniziamo'))));
      this.ui.append(this.modalEl);
      return;
    }
    askEvent(s, { tipo: 'info', per: n.id, titolo, testo, scelte: [{ testo: 'Iniziamo', azione: 'ok' }] });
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
    const r = n.ricerca ? TECH[n.ricerca] : null, rm = n.ricercaM ? TECH[n.ricercaM] : null;
    const stabColor = n.stabilita > 60 ? 'var(--good)' : n.stabilita > 35 ? 'var(--warn)' : 'var(--bad)';
    const speeds = [0, 1, 2, 3].map((i) => h('button', {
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
        h('div', { class: 'res sap', title: 'Sapere: ricerche in corso (clicca per l’albero tecnologico)', style: 'cursor:pointer', onclick: () => this.openTree(n.ricerca || !n.ricercaM ? 'civile' : 'militare') }, icon(ICON.sapere),
          h('span', { class: 'v' }, `${sgn(b.sapere)}`), h('span', { class: 'd' }, [r ? `${r.nome} ${Math.min(99, Math.floor((n.progC / techCost(r)) * 100))}%` : 'civile: —', rm ? `${rm.nome} ${Math.min(99, Math.floor((n.progM / techCost(rm)) * 100))}%` : 'militare: —'].join(' · '))),
        h('div', { class: 'res', title: 'Grano: scorte e saldo mensile' }, h('span', { class: 'v', style: 'color:#e3c55a' }, '✦'), h('span', { class: 'v' }, num(n.beni.grano ?? 0)),
          h('span', { class: `d ${(n.flussi?.grano?.prod ?? 0) - (n.flussi?.grano?.cons ?? 0) >= 0 ? 'pos' : 'neg'}` }, `${sgn((n.flussi?.grano?.prod ?? 0) - (n.flussi?.grano?.cons ?? 0))} grano`)),
        h('div', { class: 'res stab', title: 'Stabilità' }, icon(ICON.stabilita), h('span', { class: 'v' }, Math.round(n.stabilita)), bar(n.stabilita / 100, stabColor, 46)),
        res('mp', ICON.manodopera, fmtMen(n.manodopera), `/ ${fmtMen(mpMax)}`, '', 'Manodopera: uomini disponibili per il reclutamento'),
        n.stanchezza >= 1 ? res('war', ICON.stanchezza, `${Math.round(n.stanchezza)}%`, 'stanchezza', '', 'Stanchezza di guerra: riduce la stabilità') : null),
      h('div', { class: 'clock glass' },
        h('div', null, h('div', { class: 'date' }, formatDate(s.giorno, startYearOf(this.s))), h('div', { class: 'era' }, `Era: ${ERE[tierEra(eraOf(n))]}`)),
        ...speeds,
        h('button', { class: 'iconbtn' + (this.layersOpen ? ' on' : ''), title: 'Tipo di mappa', html: LAYERS_ICON, onclick: (e: Event) => { e.stopPropagation(); this.layersOpen = !this.layersOpen; this.renderTop(); } }),
        this.game.net ? h('button', { class: 'iconbtn online', title: 'Partita online: giocatori e chat', onclick: () => this.toggleChat(), html: ONLINE_ICON }, this.chatUnread ? h('i', { class: 'dot' }) : null) : null,
        this.game.net ? null : h('button', { class: 'iconbtn save', title: 'Salva', html: ICON.pergamena, onclick: () => { this.game.save(); this.flash('Partita salvata.', true); } })),
    );
    this.renderLayers();
  }

  // menu dei tipi di mappa: un riquadro a sé, sotto la barra superiore (non copre tesoro e popolazione)
  private renderLayers() {
    this.layersEl?.remove(); this.layersEl = null;
    if (!this.layersOpen) return;
    const top = this.top.getBoundingClientRect().bottom + 8;
    this.layersEl = h('div', { class: 'layers glass', style: `top:${Math.round(top)}px` },
      ([['politico', 'Politica', '#c8323c'], ['fisico', 'Fisica', '#a3bf7f'], ['diplomatico', 'Diplomatica', '#3b82f6'], ['malcontento', 'Malcontento', '#f59e0b'], ['beni', 'Risorse', '#b04fc2']] as [MapMode, string, string][]).map(([m, nome, col]) =>
        h('button', { class: 'layer' + (this.view.mode === m ? ' on' : ''), onclick: (e: Event) => { e.stopPropagation(); this.view.mode = m; this.layersOpen = false; this.renderTop(); } },
          h('span', { class: 'lthumb', style: `background:${col}` }), nome)));
    this.ui.append(this.layersEl);
  }

  renderSide() {
    const pan = (k: PanelRef['k'], ic: string, tip: string, dot = false) => h('button', {
      class: `tool ${this.panel?.k === k && (k !== 'nation' || (this.panel as { id: string }).id === this.s.giocatore) ? 'on' : ''}`,
      onclick: () => { this.closeTree(); if (this.panel?.k === k && (k !== 'nation' || (this.panel as { id: string }).id === this.s.giocatore)) this.closePanel(); else this.open(k === 'nation' ? { k, id: this.s.giocatore } : ({ k } as PanelRef)); },
    }, icon(ic), h('span', { class: 'tip' }, tip), dot ? h('i', { class: 'dot' }) : null);
    const atw = warsOf(this.s, this.s.giocatore).length > 0;
    const noRes = !this.me.ricerca || !this.me.ricercaM;
    this.side.className = 'sidebar glass';
    this.side.replaceChildren(
      pan('nation', ICON.corona, 'Il nostro Stato e la dinastia'), pan('stato', ICON.stabilita, 'Governo, leggi e consiglio'), pan('economia', ICON.oro, 'Economia e province'),
      pan('diplo', ICON.stretta, 'Diplomazia', atw), h('button', { class: 'tool' + (this.treeEl ? ' on' : ''), onclick: () => (this.treeEl ? this.closeTree() : (this.closePanel(), this.openTree('civile'))) }, icon(ICON.provetta), h('span', { class: 'tip' }, 'Alberi tecnologici'), noRes ? h('i', { class: 'dot' }) : null),
      pan('mercato', ICON.mercato, 'Mercato mondiale'),
      pan('armies', ICON.spada, 'Eserciti, flotte e generali'), pan('log', ICON.lista, 'Cronache', this.hasNews()),
    );
  }

  // ——— pannelli ———
  open(p: PanelRef) {
    if (this.panel?.k !== p.k || JSON.stringify(this.panel) !== JSON.stringify(p)) this.collapsed = p.k === 'army';
    this.panel = p;
    if (p.k === 'log') this.logSeen = this.s.log[this.s.log.length - 1] ?? null;
    if (p.k === 'prov') { this.view.selProv = p.id; this.view.selArmy = null; this.recruitDraft = {}; this.shipDraft = {}; }
    else if (p.k === 'army') { this.view.selArmy = p.id; this.view.selProv = null; }
    else if (p.k !== 'sea') { this.view.selArmy = null; }
    this.renderPanel(true);
    this.renderSide();
  }
  closePanel() {
    this.panel = null;
    this.view.peaceSel = null; this.peaceDraft = null;
    this.inPanel = false;
    this.panelEl?.remove(); this.panelEl = null;
    this.view.selProv = null; this.view.selArmy = null;
    this.setTargeting(null);
    this.renderSide();
  }
  refresh() { this.renderPanel(true); this.renderTop(); }

  renderPanel(force = false) {
    if (!this.panel) return;
    const now = performance.now();
    if (!force && (this.inPanel || this.panelEl?.classList.contains('dragging') || now - this.lastPanelRender < 900 || this.lastPanelDay === this.s.giorno)) return;
    this.lastPanelDay = this.s.giorno;
    this.lastPanelRender = now;
    let content: { head: HTMLElement; body: HTMLElement; peek?: HTMLElement } | null = null;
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
      else if (p.k === 'stato') content = this.statoPanel();
      else if (p.k === 'economia') content = this.economiaPanel();
      else if (p.k === 'mercato') content = this.marketPanel();
    } catch (e) { console.error(e); }
    if (!content) { this.closePanel(); return; }
    const scroll = this.panelEl?.querySelector('.panel-body')?.scrollTop ?? 0;
    // il pannello resta lo stesso elemento: si aggiorna solo il contenuto (niente animazioni ripetute)
    if (!this.panelEl) {
      const el = h('div', { class: 'panel glass', onmouseenter: () => (this.inPanel = true), onmouseleave: () => (this.inPanel = false) });
      this.panelEl = el;
      // tendina: trascinando verso il basso si riduce o si chiude
      sheetDrag(el, {
        onClose: () => { if (this.panelEl === el) this.closePanel(); },
        collapsible: () => this.panel?.k === 'army',
        isCollapsed: () => this.collapsed,
        setCollapsed: (v) => { this.collapsed = v; this.renderPanel(true); },
      });
      this.ui.append(el);
    }
    const coll = p.k === 'army' && this.collapsed;
    this.panelEl.className = 'panel glass' + (p.k === 'army' ? ' dock' : '') + (coll ? ' collapsed' : '');
    this.panelEl.replaceChildren(grab(), content.head, ...(content.peek ? [content.peek] : []), ...(coll ? [] : [content.body]));
    const body = this.panelEl.querySelector('.panel-body');
    if (body && !force) body.scrollTop = scroll;
    else if (body && this.lastPanelKey === JSON.stringify(this.panel)) body.scrollTop = scroll;
    this.lastPanelKey = JSON.stringify(this.panel);
  }
  private head(title: string, sub: string | Node, color?: string, extra?: Node | null) {
    return h('div', { class: 'panel-head' },
      color ? h('div', { class: 'sw', style: `background:${color}` }) : null,
      h('div', { class: 'grow' }, h('h2', null, title), h('div', { class: 'sub' }, sub)),
      extra ?? null,
      h('button', { class: 'iconbtn', title: 'Chiudi (Esc)', html: ICON.chiudi, onclick: () => this.closePanel() }));
  }
  // ogni azione del giocatore è un comando: eseguito subito in locale, oppure inviato agli altri nella partita online
  private cmd(c: Cmd, okMsg?: string, onSent?: () => void) {
    if (this.game.net) { this.game.net.send(c, okMsg); onSent?.(); return; }
    const r = exec(this.s, this.s.giocatore, c);
    this.report(r, okMsg);
    if (typeof r !== 'string' && r !== false) onSent?.();
    this.refresh();
  }
  report(r: unknown, okMsg?: string) {
    if (typeof r === 'string') this.flash(r, !/inviat/.test(r));
    else if (r === false) this.flash('Proposta respinta.', false);
    else if (okMsg) this.flash(okMsg, true);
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
    if (!n?.libera) {
      const g = provinceGoods(s, p);
      body.append(h('div', { class: 'sec' }, h('h3', null, 'Risorsa e gestione'),
        h('div', { class: 'kv' }, h('span', { class: 'k' }, 'Bene principale'), h('span', { class: 'v' }, BENI[p.bene].nome)),
        h('div', { class: 'kv' }, h('span', { class: 'k' }, 'Produzione al mese'), h('span', { class: 'v' }, Object.entries(g).map(([b, v]) => `${BENI[b as Bene].nome.split(' ')[0]} ${num(v ?? 0, 1)}`).join(' · ') || '—')),
        mine ? h('div', { style: 'margin-top:6px' }, h('select', { onchange: (e: Event) => this.cmd({ k: 'focus', p: id, v: (e.target as HTMLSelectElement).value }, 'Focus della provincia aggiornato.') },
          ...Object.entries(FOCUS).map(([k, f]) => h('option', { value: k, selected: p.focus === k }, `Focus: ${f.nome} — ${f.descr}`)))) : null));
    } else {
      const c = colonyCost(p, this.me, overseas(s, this.me, id));
      const err = canColonize(s, s.giocatore, id);
      body.append(h('div', { class: 'sec' }, h('h3', null, 'Terra senza Stato'),
        h('div', { class: 'note' }, `Qui vivono popolazioni ${p.cultura} senza un regno organizzato. Puoi fondarvi una colonia: ${c.oro} talenti, 1.000 coloni, ${c.giorni} giorni.`),
        p.colonia ? h('div', { class: 'note', style: 'margin-top:6px' }, `Colonia di ${s.nazioni[p.colonia.owner]?.nome} in fondazione: ${p.colonia.giorni} giorni.`) : null,
        h('div', { class: 'btns', style: 'margin-top:8px' }, h('button', { class: 'btn primary', disabled: !!err, title: err ?? '', onclick: () => this.cmd({ k: 'colonize', p: id }, 'La spedizione dei coloni è partita.') }, 'Fonda una colonia')),
        err ? h('div', { class: 'note', style: 'margin-top:4px' }, err) : null));
    }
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
        const { costo, giorni, beni } = buildingCost(s, n, p, e);
        if (EDIFICI[e].req && !n.tech.includes(EDIFICI[e].req!) && !lv) continue;
        const mat = Object.entries(beni).map(([b, v]) => `${v} ${BENI[b as Bene].nome.split(' ')[0].toLowerCase()}`).join(', ');
        bsec.append(h('div', { class: 'row' },
          h('div', { class: 'grow' }, h('div', { class: 't' }, EDIFICI[e].nome, ' ', lvl(lv, max)), h('div', { class: 's' }, EDIFICI[e].descr + (mat ? ` · materiali: ${mat}` : ''))),
          lv < max ? h('button', { class: 'btn small', disabled: !!err, title: err ?? '', onclick: () => this.cmd({ k: 'build', p: id, e: e as Edificio }, `Cantiere avviato: ${EDIFICI[e].nome}.`) }, `${costo} t · ${giorni} g`) : h('span', { class: 'tag' }, 'Max')));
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
        const c = recruitCost(n, units);
        const err = canRecruit(s, s.giocatore, id, units);
        const mat = Object.entries(c.beni).map(([b, v]) => `${Math.ceil(v ?? 0)} ${BENI[b as Bene].nome.split(' ')[0].toLowerCase()}`).join(', ');
        rsec.append(h('div', { class: 'row' }, h('div', { class: 'grow s' }, `Totale: ${fmtMen(c.totale)} uomini${c.men !== c.totale ? ` (manodopera ${fmtMen(c.men)})` : ''} · ${c.oro} talenti${mat ? ` · ${mat}` : ''} · 45 giorni`),
          h('button', { class: 'btn primary small', disabled: !!err, title: err ?? '', onclick: () => this.cmd({ k: 'recruit', p: id, units }, 'Addestramento iniziato.', () => (this.recruitDraft = {})) }, 'Addestra')));
        if (p.addestramento?.length) rsec.append(h('div', { class: 'note' }, `In addestramento: ${p.addestramento.map((r) => `${fmtMen(totalMen(r.units))} (${r.giorni} g)`).join(', ')}`));
        body.append(rsec);
        if (p.costiera && ((p.edifici.porto ?? 0) > 0 || p.capitale)) {
          const ssec = h('div', { class: 'sec' }, h('h3', null, 'Cantiere navale', h('span', { class: 'note' }, 'squadre da 10 navi')));
          const ships: Partial<Record<ShipType, number>> = {};
          for (const t of ['triremi', 'quinqueremi'] as ShipType[]) {
            const k = this.shipDraft[t] ?? 0;
            if (k) ships[t] = k * 10;
            ssec.append(h('div', { class: 'unit-row' }, h('div', { class: 'nm' }, shipName(n, t)), stepper(k, (v) => { this.shipDraft[t] = Math.max(0, v); this.renderPanel(true); }),
              h('div', { class: 'st' }, h('span', null, `forza ${SHIPS[t].forza}`), h('span', null, `${SHIPS[t].costo * 10} t per squadra`), h('span', null, `${SHIPS[t].velocita} km/g`))));
          }
          const err2 = canBuildShips(s, s.giocatore, id, ships);
          ssec.append(h('div', { class: 'btns', style: 'margin-top:8px' }, h('button', { class: 'btn small primary', disabled: !!err2, title: err2 ?? '', onclick: () => this.cmd({ k: 'ships', p: id, ships }, 'Navi in costruzione (60 giorni).', () => (this.shipDraft = {})) }, 'Vara la flotta')));
          body.append(ssec);
        }
      }
    }
    const here = s.armate.filter((a) => a.loc === id && armyVisible(s, a));
    if (here.length) body.append(h('div', { class: 'sec' }, h('h3', null, 'Eserciti presenti'), here.map((a) => this.armyRow(a))));
    if (!mine && !n?.libera) body.append(h('div', { class: 'sec btns' }, h('button', { class: 'btn', onclick: () => this.open({ k: 'nation', id: p.owner }) }, `Vedi ${n.nome}`)));
    return { head: this.head(p.nome, h('span', null, `${p.citta} · `, this.nlink(p.owner)), n?.colore), body };
  }
  private seaPanel(id: string) {
    const s = this.s;
    const here = s.armate.filter((a) => a.loc === id && armyVisible(s, a));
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
    if (!a || !armyVisible(s, a)) return null;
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

    // composizione
    const comp = h('div', { class: 'sec' }, h('h3', null, 'Composizione'));
    if (a.kind === 'mare') for (const [t, k] of Object.entries(a.ships)) comp.append(h('div', { class: 'kv' }, h('span', { class: 'k' }, shipName(n, t as ShipType)), h('span', { class: 'v' }, num(k ?? 0))));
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
      const sel = h('select', { onchange: (e: Event) => this.cmd({ k: 'assignGen', army: a.id, gen: Number((e.target as HTMLSelectElement).value) }) },
        h('option', { value: '0' }, '— nessuno —'), ...free.map((g) => h('option', { value: g.id, selected: a.generale?.id === g.id }, `${g.nome} (${g.abilita}${g.tratto ? ', ' + g.tratto : ''})`)));
      gsec.append(h('div', { style: 'display:flex;gap:8px;margin-top:6px' }, sel, h('button', { class: 'btn small', disabled: n.oro < 50, title: 'Costa 50 talenti', onclick: () => this.cmd({ k: 'newGen', army: a.id }, 'Nuovo comandante nominato.') }, 'Nomina (50 t)')));
    }
    body.append(gsec);
    if (a.kind === 'terra') {
      const tsec = h('div', { class: 'sec' }, h('h3', null, 'Tattica preferita'));
      if (mine) {
        tsec.append(h('select', { onchange: (e: Event) => this.cmd({ k: 'tactic', army: a.id, t: (e.target as HTMLSelectElement).value as Tattica | 'auto' }) },
          h('option', { value: 'auto', selected: a.tattica === 'auto' }, 'Decide il generale'),
          ...unlockedTactics(n).map((t) => h('option', { value: t, selected: a.tattica === t }, TATTICHE[t].nome))));
        const locked = (Object.keys(TATTICHE) as Tattica[]).filter((t) => !unlockedTactics(n).includes(t));
        if (locked.length) tsec.append(h('div', { class: 'note', style: 'margin-top:4px' }, `Da sbloccare con l’albero militare: ${locked.map((t) => TATTICHE[t].nome).join(', ')}.`));
      } else tsec.append(h('div', { class: 'note' }, a.tattica === 'auto' ? 'Sconosciuta' : TATTICHE[a.tattica].nome));
      tsec.append(h('div', { class: 'note', style: 'margin-top:6px' }, a.tattica === 'auto' ? 'Il generale sceglie in base a terreno, composizione e (se abile) prevedendo la mossa nemica.' : TATTICHE[a.tattica].descr));
      body.append(tsec);
    }
    // tendina ridotta: dimensioni, stato e (se è nostro) gli ordini subito a portata di mano
    const peek = h('div', { class: 'peek' },
      h('div', { class: 'peek-head' }, h('b', null, a.kind === 'mare' ? `${num(totalShips(a))} navi` : `${fmtMen(totalMen(a.units))} uomini`), ` · ${status}`,
        h('span', { class: 'peek-mor' }, bar(a.morale, a.morale > 0.6 ? 'var(--good)' : a.morale > 0.3 ? 'var(--warn)' : 'var(--bad)', 46))));
    if (mine) {
      const others = s.armate.filter((x) => x.id !== a.id && x.owner === a.owner && x.loc === a.loc && x.kind === a.kind && !x.battaglia);
      const besieging = pr?.assedio && sameSide(s, pr.assedio.assediante, a.owner) && fortLevel(s, pr) > 0;
      peek.append(h('div', { class: 'btns' },
        h('button', { class: 'btn primary', disabled: !!a.battaglia || a.ritirata > 0, onclick: () => this.setTargeting(a.id) }, 'Muovi'),
        a.path.length ? h('button', { class: 'btn', onclick: () => this.cmd({ k: 'stop', army: a.id }) }, 'Fermati') : null,
        besieging ? h('button', { class: 'btn danger', onclick: () => this.cmd({ k: 'assault', army: a.id }, 'Assalto alle mura ordinato!') }, 'Assalta') : null,
        others.length ? h('button', { class: 'btn', onclick: () => this.cmd({ k: 'merge', army: a.id }, 'Eserciti riuniti.') }, `Unisci (${others.length})`) : null,
        a.kind === 'terra' ? h('button', { class: 'btn', disabled: !!a.path.length || !!a.battaglia, onclick: () => this.cmd({ k: 'split', army: a.id }, 'Esercito diviso in due.') }, 'Dividi') : null,
        a.battaglia ? h('button', { class: 'btn danger', onclick: () => this.open({ k: 'battle', id: a.battaglia! }) }, 'Battaglia') : null,
        h('button', { class: 'btn danger', disabled: !!a.battaglia, onclick: () => this.ask(`Congedare ${a.nome}?`, 'Gli uomini tornano alle loro case: parte di loro rientra nella manodopera.', 'Congeda', () => { this.closePanel(); this.cmd({ k: 'disband', army: a.id }); }) }, 'Congeda')));
    } else if (a.battaglia) peek.append(h('div', { class: 'btns' }, h('button', { class: 'btn', onclick: () => this.open({ k: 'battle', id: a.battaglia! }) }, 'Segui la battaglia')));
    peek.append(h('div', { class: 'peek-more note' }, this.collapsed ? 'Trascina in su per i dettagli' : ''));
    if (mine) body.append(h('div', { class: 'note', style: 'margin-top:12px' }, 'Suggerimento: con un esercito selezionato, clic destro sulla mappa per muoverlo.'));
    return { head: this.head(a.nome, h('span', null, this.nlink(a.owner), a.kind === 'mare' ? ' · flotta' : ''), n?.colore), body, peek };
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
    const role = govTitle(n.governo, s.scenario);
    const ered = isHereditary(n);
    const dsec = h('div', { class: 'sec' }, h('h3', null, ered ? `Dinastia: ${n.dinastia}` : `Classe dirigente: ${n.dinastia}`), person(n.sovrano, role));
    if (n.erede) dsec.append(person(n.erede, 'Erede designato'));
    else if (ered) dsec.append(h('div', { class: 'note', style: 'color:var(--warn)' }, 'Nessun erede: alla morte del sovrano si aprirà una crisi di successione.'));
    if (n.elezione !== undefined && !ered) dsec.append(h('div', { class: 'note' }, `Prossime elezioni: ${formatDate(n.elezione, startYearOf(this.s))}`));
    if (mine && ered && n.famiglia.length) {
      dsec.append(h('div', { class: 'note', style: 'margin:6px 0 4px' }, 'Famiglia regnante — puoi designare un erede diverso dal primogenito (costa prestigio e un po’ di stabilità).'));
      n.famiglia.forEach((f, i) => dsec.append(h('div', { class: 'row' }, h('div', { class: 'grow' }, h('div', { class: 't' }, f.nome, n.erede === f ? ' · erede' : ''), h('div', { class: 's' }, `${Math.floor(f.eta)} anni · amm ${f.amm}, dip ${f.dip}, mil ${f.mil}${f.tratti.length ? ' · ' + f.tratti.join(', ') : ''}`)),
        n.erede !== f ? h('button', { class: 'btn small', onclick: () => this.cmd({ k: 'heir', i }, `${f.nome} è il nuovo erede.`) }, 'Designa erede') : null)));
    }
    body.append(h('div', { class: 'sec tags' }, h('span', { class: 'tag' }, GOVERNI[n.governo]?.nome ?? GOV[n.governo]), h('span', { class: 'tag' }, `Cultura ${n.cultura}`), n.signore ? h('span', { class: 'tag amber' }, `Vassallo di ${s.nazioni[n.signore]?.nome}`) : null,
      !mine && atWar(s, s.giocatore, id) ? h('span', { class: 'tag red' }, 'In guerra con noi') : null, !mine && sameSide(s, s.giocatore, id) ? h('span', { class: 'tag green' }, 'Alleato') : null), dsec);
    body.append(h('div', { class: 'sec grid2' },
      h('div', { class: 'stat' }, h('div', { class: 'k' }, 'Stabilità'), h('div', { class: 'v' }, Math.round(n.stabilita)), bar(n.stabilita / 100, n.stabilita > 60 ? 'var(--good)' : n.stabilita > 35 ? 'var(--warn)' : 'var(--bad)')),
      stat('Tesoro', `${num(n.oro)} t`), stat('Popolazione', fmtPop(nationPop(s, id))), stat('Province', String(provincesOf(s, id).length)),
      stat('Potenza militare', num(nationPower(s, id) / 1000, 0)), stat('Prestigio', num(n.prestigio, 0))));
    if (mine) {
      const tsel = h('select', { onchange: (e: Event) => this.cmd({ k: 'taxes', v: Number((e.target as HTMLSelectElement).value) as 0 | 1 | 2 }) },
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
      body.append(this.inventory());
    }
    const wars = warsOf(s, id);
    if (wars.length) {
      body.append(h('div', { class: 'sec' }, h('h3', null, 'Guerre'), wars.map((w) => this.warRow(w, id))));
    }
    const allies = n.alleati.filter((x) => s.nazioni[x]?.viva), vass = Object.values(s.nazioni).filter((v) => v.signore === id && v.viva);
    if (allies.length || vass.length) body.append(h('div', { class: 'sec' }, h('h3', null, 'Alleati e vassalli'), h('div', { class: 'tags' },
      allies.map((x) => h('span', { class: 'tag green', style: 'cursor:pointer', onclick: () => this.open({ k: 'nation', id: x }) }, s.nazioni[x].nome)),
      vass.map((v) => h('span', { class: 'tag blue', style: 'cursor:pointer', onclick: () => this.open({ k: 'nation', id: v.id }) }, `${v.nome} (vassallo)`)))));
    if (!mine) body.append(h('div', { class: 'sec btns' }, h('button', { class: 'btn primary', onclick: () => { this.diploSel = id; this.peaceDraft = null; this.open({ k: 'diplo' }); const b = this.panelEl?.querySelector('.panel-body'); if (b) b.scrollTop = 0; } }, 'Azioni diplomatiche'),
      h('button', { class: 'btn', onclick: () => { const c = MP[n.capitale]; if (c) this.view.centerOn(c.city[0], c.city[1]); } }, 'Mostra sulla mappa')));
    return { head: this.head(n.nome, mine ? 'Il nostro Stato' : `Opinione verso di noi: ${Math.round(n.opinione[s.giocatore] ?? 0)}`, n.colore), body };
  }
  private warRow(w: War, pov: string) {
    const s = this.s;
    const sc = warScore(s, w) * (w.att.includes(pov) ? 1 : -1);
    const enemies = (w.att.includes(pov) ? w.dif : w.att).map((x) => s.nazioni[x]?.nome).join(', ');
    return h('div', { class: 'row click', onclick: () => { if (pov === s.giocatore) { const enemy = w.att.includes(pov) ? w.dif[0] : w.att[0]; this.diploSel = enemy; this.open({ k: 'diplo' }); } } },
      h('div', { class: 'grow' }, h('div', { class: 't' }, w.nome), h('div', { class: 's' }, `contro ${enemies} · dal ${formatDate(w.inizio, startYearOf(this.s)).split(' ').slice(2).join(' ')}`),
        h('div', { class: 'scorebar', style: 'margin-top:6px' }, h('i', { style: sc >= 0 ? `left:50%;width:${sc / 2}%;background:var(--good)` : `right:50%;width:${-sc / 2}%;background:var(--bad)` }))),
      h('span', { class: 'v', style: `font-weight:700;color:${sc >= 0 ? 'var(--good)' : 'var(--bad)'}` }, `${sc >= 0 ? '+' : ''}${Math.round(sc)}%`));
  }

  // diplomazia
  private diploPanel() {
    const s = this.s, me = this.me;
    const nbs = new Set(neighborsOf(s, me.id));
    const pw = new Map<string, number>();
    const power = (id: string) => pw.get(id) ?? pw.set(id, nationPower(s, id)).get(id)!;
    const rank = (id: string) => (atWar(s, me.id, id) ? 0 : sameSide(s, me.id, id) ? 1 : nbs.has(id) ? 2 : 3);
    const nations = Object.values(s.nazioni).filter((n) => n.viva && !n.ribelle && !n.libera && n.id !== me.id)
      // la nazione scelta (dalla mappa o dalla sua scheda) compare subito in cima all'elenco
      .sort((a, b) => (b.id === this.diploSel ? 1 : 0) - (a.id === this.diploSel ? 1 : 0) || rank(a.id) - rank(b.id) || power(b.id) - power(a.id));
    const body = h('div', { class: 'panel-body' });
    const myP = power(me.id);
    for (const n of nations) {
      const war = atWar(s, me.id, n.id), ally = me.alleati.includes(n.id), vas = n.signore === me.id, lord = me.signore === n.id;
      const truce = (me.tregue[n.id] ?? 0) > s.giorno;
      const ratio = power(n.id) / Math.max(1, myP);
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
      else if (!leader) box.append(h('div', { class: 'btns', style: 'margin-top:8px' }, h('button', { class: 'btn', onclick: () => this.cmd({ k: 'leaveWar', war: war.id }, 'Abbiamo firmato una pace separata.') }, 'Pace separata')),
        h('div', { class: 'note', style: 'margin-top:6px' }, 'Solo i capi delle due coalizioni possono negoziare i termini della pace.'));
      else box.append(h('div', { class: 'note', style: 'margin-top:6px' }, `Per trattare la pace rivolgiti al capo della coalizione nemica: ${s.nazioni[war.att[0] === me.id ? war.dif[0] : war.att[0]]?.nome}.`));
      return box;
    }
    const dwErr = canDeclareWar(s, me.id, n.id);
    const ally = me.alleati.includes(n.id);
    const gifts = [50, 100, 250].map((g) => h('button', { class: 'btn small', disabled: me.oro < g, onclick: () => this.cmd({ k: 'gift', to: n.id, oro: g }, `Dono di ${g} talenti inviato.`) }, `Dono ${g} t`));
    box.append(h('div', { class: 'btns' },
      h('button', { class: 'btn danger', disabled: !!dwErr, title: dwErr ?? '', onclick: () => {
        const warn = ally ? ' Tradire un alleato costa molta stabilità.' : (me.tregue[n.id] ?? 0) > s.giorno ? ' Rompere una tregua costa stabilità e prestigio.' : '';
        this.ask(`Dichiarare guerra a ${n.nome}?`, `I loro alleati potrebbero intervenire.${warn}`, 'Dichiara guerra', () => this.cmd({ k: 'declare', to: n.id }, 'La guerra è dichiarata.'));
      } }, 'Dichiara guerra'),
      ally ? h('button', { class: 'btn', onclick: () => this.cmd({ k: 'breakAlly', to: n.id }, 'Alleanza sciolta.') }, 'Rompi alleanza')
        : h('button', { class: 'btn', disabled: !!n.signore || !!me.signore, onclick: () => this.cmd({ k: 'ally', to: n.id }, `${n.nome} accetta l’alleanza!`) }, 'Proponi alleanza'),
      n.signore === me.id ? h('button', { class: 'btn', title: `Costo ${annexCost(s, n.id)} talenti, serve opinione ≥ 40`, onclick: () => this.cmd({ k: 'annex', to: n.id }, `${n.nome} è annessa.`) }, `Annetti (${annexCost(s, n.id)} t)`)
        : h('button', { class: 'btn', disabled: !!n.signore || !!me.signore, onclick: () => this.cmd({ k: 'vassal', to: n.id }, `${n.nome} accetta di diventare nostro vassallo.`) }, 'Chiedi vassallaggio'),
      ...gifts));
    box.append(h('div', { class: 'note', style: 'margin-top:8px' }, 'L’alleanza dipende dall’opinione e dai nemici comuni; il vassallaggio è accettato solo da chi è molto più debole e ci stima. Senza rivendicazioni, dichiarare guerra costa stabilità.'));
    return box;
  }
  // clic su un paese della mappa con la diplomazia aperta: le sue azioni compaiono subito
  diploPick(id: string) {
    const n = this.s.nazioni[id];
    if (!n || n.libera || n.ribelle || id === this.s.giocatore) return false;
    this.diploSel = id; this.peaceDraft = null;
    this.renderPanel(true);
    const body = this.panelEl?.querySelector('.panel-body');
    if (body) body.scrollTop = 0;
    return true;
  }
  peaceSelecting() { return !!this.view.peaceSel && this.panel?.k === 'diplo' && this.peaceDraft?.tipo === 'cessione'; }
  togglePeaceProvince(id: string) {
    const d = this.peaceDraft, sel = this.view.peaceSel;
    if (!d || !sel || !sel.eligible.has(id)) return false;
    d.province = d.province.includes(id) ? d.province.filter((x) => x !== id) : [...d.province, id];
    this.renderPanel(true);
    return true;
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
      this.view.peaceSel = { eligible: new Set(occ.map((p) => p.id)), selected: new Set(d.province) };
      if (!occ.length) box.append(h('div', { class: 'note', style: 'margin-top:6px' }, 'Non occupiamo ancora province nemiche.'));
      else {
        box.append(h('div', { class: 'note', style: 'margin-top:6px;color:#fde68a' }, `Clicca sulla mappa le province tratteggiate in giallo per aggiungerle o toglierle dal trattato (${occ.length} disponibili).`),
          h('div', { class: 'tags', style: 'margin-top:6px' }, d.province.map((id) => h('span', { class: 'tag amber', style: 'cursor:pointer', title: 'Clicca per togliere', onclick: () => this.togglePeaceProvince(id) }, `${s.province[id].nome} ✕`))),
          h('div', { class: 'btns', style: 'margin-top:6px' }, h('button', { class: 'btn small', onclick: () => { const ids = [...this.view.peaceSel!.eligible]; const b = ids[0] && MP[ids[0]]; if (b) this.view.centerOn(b.city[0], b.city[1], Math.max(this.view.cam.scale, 1.6)); } }, 'Mostra sulla mappa')));
      }
    } else this.view.peaceSel = null;
    if (d.tipo === 'tributo') box.append(h('div', { style: 'display:flex;align-items:center;gap:10px;margin-top:8px' }, h('span', { class: 'note' }, 'Talenti'), stepper(d.oro, (v) => { d.oro = Math.max(0, v); this.renderPanel(true); }, 50)));
    const terms: PeaceTerms = d.tipo === 'cessione' ? { tipo: 'cessione', province: d.province } : d.tipo === 'tributo' ? { tipo: 'tributo', oro: d.oro } : { tipo: d.tipo };
    const cost = termsCost(s, w, terms, enemySide);
    const ok = aiAcceptsPeace(s, w, terms, enemySide);
    box.append(h('div', { class: 'note', style: 'margin-top:8px' }, `Valore richiesto: ${Math.round(cost)} · punteggio di guerra: ${Math.round(warScore(s, w) * (mySide === 'att' ? 1 : -1))}`),
      h('div', { class: ok ? 'ok' : 'err', style: 'margin-top:4px' }, ok ? 'Il nemico accetterebbe questi termini.' : 'Il nemico rifiuterebbe questi termini.'),
      h('div', { class: 'btns', style: 'margin-top:8px' },
        h('button', { class: 'btn primary', onclick: () => this.cmd({ k: 'peace', war: w.id, terms, side: mySide }, 'La pace è firmata.', () => (this.peaceDraft = null)) }, 'Proponi la pace')));
    if (warScore(s, w) * (mySide === 'att' ? 1 : -1) < -15) box.append(h('div', { class: 'note', style: 'margin-top:6px' }, `Il nemico chiede: ${describeTerms(s, bestDemand(s, w, enemySide, -warScore(s, w) * (mySide === 'att' ? 1 : -1)) ?? { tipo: 'bianca' })}.`),
      h('button', { class: 'btn danger small', style: 'margin-top:6px', onclick: () => this.cmd({ k: 'acceptDemand', war: w.id, side: mySide }, 'Abbiamo accettato le condizioni del nemico.') }, 'Accetta le loro condizioni'));
    return box;
  }

  // ——— albero tecnologico (schermo intero) ———
  private techPanel() {
    this.openTree('civile');
    return null;
  }
  openTree(ramo: 'civile' | 'militare') {
    this.treeRamo = ramo;
    const first = !this.treeEl;
    this.renderTree();
    if (first) this.renderSide();
  }
  closeTree() { if (!this.treeEl) return; this.treeEl.remove(); this.treeEl = null; this.renderSide(); }
  renderTree() {
    const me = this.me, s = this.s;
    const b = budget(s, me.id);
    const ramo = this.treeRamo;
    const techs = TECHS.filter((t) => t.ramo === ramo);
    const CW = 196, CH = 74, GX = 78, GY = 34, PADX = 24, PADY = 70;
    // ordinamento per baricentro: ogni tecnologia vicino ai suoi prerequisiti e ai suoi successori
    const tiers: TechDef[][] = [];
    for (const t of techs) (tiers[t.tier] ??= []).push(t);
    const row: Record<string, number> = {};
    tiers.forEach((l) => l.forEach((t, i) => (row[t.id] = i)));
    const kids: Record<string, string[]> = {};
    for (const t of techs) for (const r of t.req) (kids[r] ??= []).push(t.id);
    const avg = (ids: string[]) => ids.length ? ids.reduce((a, x) => a + (row[x] ?? 0), 0) / ids.length : -1;
    for (let it = 0; it < 6; it++) {
      for (const l of it % 2 ? [...tiers].reverse() : tiers) {
        if (!l) continue;
        const key = (t: TechDef) => { const v = avg(it % 2 ? (kids[t.id] ?? []) : t.req.filter((r) => row[r] !== undefined)); return v < 0 ? row[t.id] : v; };
        l.sort((x, y) => key(x) - key(y) || row[x.id] - row[y.id]);
        l.forEach((t, i) => (row[t.id] = i));
      }
    }
    const left = (tier: number) => PADX + tier * (CW + GX);
    const top = (r: number) => PADY + r * (CH + GY);
    const pos: Record<string, [number, number]> = {};
    for (const t of techs) pos[t.id] = [left(t.tier), top(row[t.id])];
    const maxRows = Math.max(...tiers.filter(Boolean).map((l) => l.length));
    const nTiers = MAX_TIER + 1;
    const width = PADX * 2 + nTiers * (CW + GX), height = PADY + maxRows * (CH + GY) + 20;
    // frecce ortogonali in corsie separate
    interface E { from: TechDef; to: TechDef; xs: number; ys: number; xe: number; ye: number; c1?: number; c2?: number; lane?: number; gapRow?: number }
    const edges: E[] = [];
    for (const t of techs) for (const r of t.req) if (TECH[r]?.ramo === ramo) edges.push({ from: TECH[r], to: t, xs: 0, ys: 0, xe: 0, ye: 0 });
    const outs: Record<string, E[]> = {}, ins: Record<string, E[]> = {};
    for (const e of edges) { (outs[e.from.id] ??= []).push(e); (ins[e.to.id] ??= []).push(e); }
    const port = (list: E[], e: E, sortKey: (x: E) => number) => { const l = [...list].sort((a, b) => sortKey(a) - sortKey(b)); const i = l.indexOf(e); return (i - (l.length - 1) / 2) * Math.min(12, 44 / Math.max(1, l.length)); };
    for (const e of edges) {
      e.xs = pos[e.from.id][0] + CW; e.ys = pos[e.from.id][1] + CH / 2 + port(outs[e.from.id], e, (x) => row[x.to.id] + x.to.tier * 0.01);
      e.xe = pos[e.to.id][0]; e.ye = pos[e.to.id][1] + CH / 2 + port(ins[e.to.id], e, (x) => row[x.from.id] + x.from.tier * 0.01);
    }
    // corsie verticali nei canali tra le colonne
    const chans: Record<number, { e: E; which: 1 | 2; y: number }[]> = {};
    for (const e of edges) {
      (chans[e.from.tier] ??= []).push({ e, which: 1, y: e.ys });
      if (e.to.tier - e.from.tier > 1) (chans[e.to.tier - 1] ??= []).push({ e, which: 2, y: e.ye });
    }
    for (const [c, list] of Object.entries(chans)) {
      list.sort((a, b) => a.y - b.y);
      const x0 = left(Number(c)) + CW;
      list.forEach((it, i) => { const x = x0 + (GX * (i + 1)) / (list.length + 1); if (it.which === 1) it.e.c1 = x; else it.e.c2 = x; });
    }
    // corsie orizzontali negli spazi tra le righe (solo per frecce che saltano colonne)
    const gaps: Record<number, E[]> = {};
    for (const e of edges) if (e.to.tier - e.from.tier > 1) { e.gapRow = row[e.to.id]; (gaps[e.gapRow] ??= []).push(e); }
    for (const list of Object.values(gaps)) list.forEach((e, i) => (e.lane = i));
    const rounded = (pts: [number, number][]) => {
      let d = `M${pts[0][0]},${pts[0][1]}`;
      for (let i = 1; i < pts.length - 1; i++) {
        const [px, py] = pts[i - 1], [x, y] = pts[i], [nx, ny] = pts[i + 1];
        const r = Math.min(7, Math.hypot(x - px, y - py) / 2, Math.hypot(nx - x, ny - y) / 2);
        const ax = x - Math.sign(x - px) * r, ay = y - Math.sign(y - py) * r, bx = x + Math.sign(nx - x) * r, by = y + Math.sign(ny - y) * r;
        d += ` L${ax},${ay} Q${x},${y} ${bx},${by}`;
      }
      return d + ` L${pts[pts.length - 1][0]},${pts[pts.length - 1][1]}`;
    };
    const cur = ramo === 'civile' ? me.ricerca : me.ricercaM;
    const prog = ramo === 'civile' ? me.progC : me.progM;
    const ns = 'http://www.w3.org/2000/svg';
    const svg = document.createElementNS(ns, 'svg');
    svg.setAttribute('width', String(width)); svg.setAttribute('height', String(height));
    svg.setAttribute('class', 'tree-svg');
    svg.setAttribute('style', 'position:absolute;left:0;top:0;width:' + width + 'px;height:' + height + 'px;pointer-events:none');
    for (const e of edges) {
      let pts: [number, number][];
      if (e.to.tier - e.from.tier <= 1) pts = [[e.xs, e.ys], [e.c1!, e.ys], [e.c1!, e.ye], [e.xe, e.ye]];
      else {
        const n = gaps[e.gapRow!].length;
        const yg = top(e.gapRow!) - GY + (GY * (e.lane! + 1)) / (n + 1);
        pts = [[e.xs, e.ys], [e.c1!, e.ys], [e.c1!, yg], [e.c2!, yg], [e.c2!, e.ye], [e.xe, e.ye]];
      }
      const path = document.createElementNS(ns, 'path');
      path.setAttribute('d', rounded(pts));
      const done = me.tech.includes(e.from.id);
      path.setAttribute('class', done ? 'edge done' : 'edge');
      path.dataset.a = e.from.id; path.dataset.b = e.to.id;
      svg.append(path);
    }
    const focus = (id: string | null) => {
      svg.classList.toggle('focus', !!id);
      svg.querySelectorAll('path').forEach((p) => p.classList.toggle('hl', !!id && ((p as SVGPathElement).dataset.a === id || (p as SVGPathElement).dataset.b === id)));
    };
    const canvas = h('div', { style: `position:relative;width:${width}px;height:${height}px` });
    canvas.append(svg);
    for (let e = 0; e < ERE.length; e++) {
      const tiers = Array.from({ length: nTiers }, (_, i) => i).filter((t) => tierEra(t) === e);
      if (!tiers.length) continue;
      const x0 = PADX + tiers[0] * (CW + GX), x1 = PADX + tiers[tiers.length - 1] * (CW + GX) + CW;
      canvas.append(h('div', { class: 'era-band', style: `left:${x0 - 10}px;width:${x1 - x0 + 20}px` }, ERE[e]));
    }
    for (const t of techs) {
      const [x, y] = pos[t.id];
      const done = me.tech.includes(t.id), avail = !done && t.req.every((r) => me.tech.includes(r)), active = cur === t.id;
      const eff = [...describeMods(t.eff), ...(t.sblocca?.unita ?? []).map((u) => `sblocca ${UNIT_LABEL[u] ?? u}`), ...(t.sblocca?.tattiche ?? []).map((u) => `tattica «${TATTICHE[u].nome}»`),
        ...(t.sblocca?.edifici ?? []).map((u) => `edificio ${EDIFICI[u].nome}`), ...(t.sblocca?.governi ?? []).map((u) => `governo ${GOVERNI[u].nome}`), ...(t.sblocca?.navi ?? []).map(() => 'quinqueremi'), ...(t.descr ? [t.descr] : [])];
      const card = h('button', {
        class: `tnode ${done ? 'done' : avail ? 'avail' : 'locked'} ${active ? 'active' : ''}`,
        style: `left:${x}px;top:${y}px;width:${CW}px;height:${CH}px`,
        title: eff.join('\n'),
        onmouseenter: () => focus(t.id), onmouseleave: () => focus(null),
        onclick: () => { if (!avail) return; this.cmd({ k: 'research', ramo, t: t.id }); this.renderTree(); this.renderTop(); this.renderSide(); },
      }, h('div', { class: 'tn' }, t.nome), h('div', { class: 'te' }, eff.slice(0, 2).join(' · ')),
        h('div', { class: 'tc' }, done ? 'Scoperta' : `${techCost(t)} sapere`),
        active ? h('div', { class: 'tp' }, h('i', { style: `width:${Math.min(100, (prog / techCost(t)) * 100)}%` })) : null);
      canvas.append(card);
    }
    const curC = me.ricerca ? TECH[me.ricerca] : null, curM = me.ricercaM ? TECH[me.ricercaM] : null;
    const q = Math.round((me.quotaMil ?? 0.4) * 100);
    const head = h('div', { class: 'tree-head' },
      h('div', null, h('h2', null, 'Albero tecnologico'), h('div', { class: 'note' }, `Era attuale: ${ERE[tierEra(eraOf(me))]} · sapere ${num(b.sapere, 1)} al mese · ${me.tech.length}/${TECHS.length} scoperte`)),
      h('div', { class: 'btns' },
        h('button', { class: 'btn' + (ramo === 'civile' ? ' primary' : ''), onclick: () => this.openTree('civile') }, `Civile${curC ? ` · ${curC.nome}` : ' · nessuna ricerca'}`),
        h('button', { class: 'btn' + (ramo === 'militare' ? ' primary' : ''), onclick: () => this.openTree('militare') }, `Militare${curM ? ` · ${curM.nome}` : ' · nessuna ricerca'}`)),
      h('div', { class: 'quota' }, h('span', { class: 'note' }, `Civile ${100 - q}%`),
        h('input', { type: 'range', min: '0', max: '100', step: '5', value: String(q), oninput: (e: Event) => { const v = Number((e.target as HTMLInputElement).value); (e.target as HTMLInputElement).previousElementSibling!.textContent = `Civile ${100 - v}%`; (e.target as HTMLInputElement).nextElementSibling!.textContent = `Militare ${v}%`; }, onchange: (e: Event) => this.cmd({ k: 'quota', v: Number((e.target as HTMLInputElement).value) / 100 }) }),
        h('span', { class: 'note' }, `Militare ${q}%`)),
      h('button', { class: 'iconbtn', html: ICON.chiudi, title: 'Chiudi', onclick: () => this.closeTree() }));
    const scroller = h('div', { class: 'tree-scroll' }, canvas);
    const el = h('div', { class: 'tree glass' }, head, scroller);
    const prevScroll = this.treeEl?.querySelector('.tree-scroll');
    const sl = prevScroll?.scrollLeft ?? 0, st = prevScroll?.scrollTop ?? 0;
    if (this.treeEl) this.treeEl.replaceWith(el); else this.ui.append(el);
    this.treeEl = el;
    scroller.scrollLeft = sl; scroller.scrollTop = st;
    void availableTechs;
  }

  // ——— governo, leggi, consiglio ———
  private statoPanel() {
    const s = this.s, n = this.me;
    const g = GOVERNI[n.governo];
    const body = h('div', { class: 'panel-body' });
    body.append(h('div', { class: 'sec' }, h('h3', null, 'Forma di governo'),
      h('div', { class: 't', style: 'font-weight:700;font-size:15px' }, g.nome),
      h('div', { class: 'note', style: 'margin:4px 0 6px' }, g.descr),
      h('div', { class: 'tags' }, describeMods(g.mods).map((d) => h('span', { class: 'tag' }, d)),
        h('span', { class: 'tag blue' }, g.succ === 'ereditaria' ? 'Successione ereditaria' : g.succ === 'elettiva' ? `Elezioni ogni ${Math.round((g.mandato ?? 360) / 360)} ${(g.mandato ?? 360) > 360 ? 'anni' : 'anno'}` : g.succ === 'vita' ? 'Eletto a vita' : 'Scelta dei clan'))));
    const rsec = h('div', { class: 'sec' }, h('h3', null, 'Riforma dello Stato', h('span', { class: 'note' }, `${reformCost(s, n.id)} t · −20 stabilità`)));
    for (const [id, gd] of Object.entries(GOVERNI)) {
      if (id === n.governo) continue;
      const err = canReform(s, n.id, id);
      rsec.append(h('div', { class: 'row' }, h('div', { class: 'grow' }, h('div', { class: 't' }, gd.nome), h('div', { class: 's' }, describeMods(gd.mods).join(', ') || gd.descr), err ? h('div', { class: 's', style: 'color:var(--warn)' }, err) : null),
        h('button', { class: 'btn small', disabled: !!err, onclick: () => this.ask(`Riformare lo Stato in ${gd.nome.toLowerCase()}?`, `${gd.descr} La riforma costa ${reformCost(s, n.id)} talenti e 20 punti di stabilità, e non si potrà ripetere per 15 anni.`, 'Riforma', () => this.cmd({ k: 'reform', gov: id }, `Ora siamo: ${gd.nome}.`)) }, 'Adotta')));
    }
    body.append(rsec);
    // leggi
    const lsec = h('div', { class: 'sec' }, h('h3', null, 'Leggi', h('span', { class: 'note' }, 'cambio: −5 stabilità, poi 5 anni di attesa')));
    const tsel = h('select', { onchange: (e: Event) => this.cmd({ k: 'taxes', v: Number((e.target as HTMLSelectElement).value) as 0 | 1 | 2 }) },
      ...['Tasse basse (−30% entrate, +stabilità)', 'Tasse normali', 'Tasse alte (+35% entrate, −stabilità)'].map((t, i) => h('option', { value: i, selected: n.tasse === i }, t)));
    lsec.append(h('div', { class: 'law' }, h('div', { class: 'k' }, 'Tassazione'), tsel));
    for (const [cat, L] of Object.entries(LEGGI)) {
      const err = canChangeLaw(s, n.id, cat);
      const cur = n.leggi[cat];
      const sel = h('select', { disabled: !!err, onchange: (e: Event) => this.cmd({ k: 'law', cat, v: (e.target as HTMLSelectElement).value }, 'Legge cambiata.') },
        ...Object.entries(L.opzioni).map(([k, o]) => h('option', { value: k, selected: cur === k }, `${o.nome}${describeMods(o.mods).length ? ' — ' + describeMods(o.mods).join(', ') : ''}`)));
      lsec.append(h('div', { class: 'law' }, h('div', { class: 'k' }, L.nome), sel, h('div', { class: 's' }, L.opzioni[cur]?.descr + (err ? ` · ${err}` : ''))));
    }
    body.append(lsec);
    // consiglio
    const csec = h('div', { class: 'sec' }, h('h3', null, 'Consiglio'));
    const cands = councilCandidates(s, n);
    for (const [r, R] of Object.entries(RUOLI)) {
      const c = n.consiglio[r];
      const v = c ? c[R.stat] : 0;
      csec.append(h('div', { class: 'row' }, h('div', { class: 'grow' }, h('div', { class: 't' }, R.nome, c ? `: ${c.nome}` : ' — vacante'),
        h('div', { class: 's' }, c ? `${R.stat === 'amm' ? 'Amministrazione' : R.stat === 'mil' ? 'Militare' : 'Diplomazia'} ${v} · ${Math.floor(c.eta)} anni${c.tratti.length ? ' · ' + c.tratti.join(', ') : ''}` : R.descr)),
        c ? h('button', { class: 'btn small', onclick: () => this.cmd({ k: 'dismiss', r }, `${c.nome} lascia il consiglio.`) }, 'Congeda') : null));
      if (!c) for (const [i, k] of cands[r].entries()) {
        const cost = 20 + (k.amm + k.dip + k.mil) * 5;
        csec.append(h('div', { class: 'row', style: 'padding-left:14px' }, h('div', { class: 'grow s' }, `${k.nome} — ${R.stat} ${k[R.stat]}${k.tratti.length ? ` (${k.tratti.join(', ')})` : ''}`),
          h('button', { class: 'btn small', disabled: n.oro < cost, onclick: () => this.cmd({ k: 'appoint', r, i }, `${k.nome} entra nel consiglio.`) }, `Nomina (${cost} t)`)));
      }
    }
    csec.append(h('div', { class: 'note' }, 'I consiglieri ambiziosi, se la stabilità crolla, possono ordire congiure e scatenare una guerra civile.'));
    body.append(csec);
    return { head: this.head('Governo', `${g.nome} · ${n.nome}`, n.colore), body };
  }

  // ——— economia: beni, bilancio, province ———
  private economiaPanel() {
    const s = this.s, n = this.me;
    const b = budget(s, n.id);
    const { prod, cons } = goodsFlow(s, n);
    const body = h('div', { class: 'panel-body' });
    const gsec = h('div', { class: 'sec' }, h('h3', null, 'Magazzini dello Stato', h('span', { class: 'note' }, 'al mese')));
    gsec.append(h('div', { class: 'gtable head' }, h('span', null, 'Bene'), h('span', null, 'Scorte'), h('span', null, 'Prod.'), h('span', null, 'Cons.'), h('span', null, 'Saldo')));
    for (const g of BENI_LIST) {
      const net = prod[g] - cons[g];
      gsec.append(h('div', { class: 'gtable', title: BENI[g].descr }, h('span', null, BENI[g].nome), h('span', null, num(n.beni[g] ?? 0)), h('span', null, num(prod[g], 1)), h('span', null, num(cons[g], 1)),
        h('span', { style: `color:${net >= 0 ? 'var(--good)' : 'var(--bad)'}` }, (net >= 0 ? '+' : '') + num(net, 1))));
    }
    gsec.append(h('div', { class: 'note', style: 'margin-top:6px' }, `Gli scambi passano dal mercato mondiale: il mese scorso saldo di ${b.scambi >= 0 ? '+' : '−'}${num(Math.abs(b.scambi), 1)} talenti. Il ferro e i cavalli servono per reclutare, la pietra e il legname per costruire.`),
      h('div', { class: 'btns', style: 'margin-top:6px' }, h('button', { class: 'btn small', onclick: () => this.open({ k: 'mercato' }) }, 'Apri il mercato mondiale')));
    body.append(gsec);
    body.append(h('div', { class: 'sec' }, h('h3', null, 'Bilancio mensile'),
      kv('Tasse', num(b.tasse, 1)), kv('Commercio', num(b.commercio, 1)), b.occupazione ? kv('Requisizioni', num(b.occupazione, 1)) : null, b.tributiIn ? kv('Tributi dei vassalli', num(b.tributiIn, 1)) : null,

      kv('Eserciti', '−' + num(b.eserciti, 1), true), kv('Flotte', '−' + num(b.flotte, 1), true), b.consiglio ? kv('Consiglio', '−' + num(b.consiglio, 1), true) : null,
      b.tributiOut ? kv('Tributo al signore', '−' + num(b.tributiOut, 1), true) : null,
      h('div', { class: 'kv total' }, h('span', { class: 'k' }, 'Saldo'), h('span', { class: 'v', style: `color:${b.netto >= 0 ? 'var(--good)' : 'var(--bad)'}` }, sgn(b.netto))),
      b.scambi ? h('div', { class: 'note', style: 'margin-top:4px' }, `Mercato (mese scorso, già incassato): ${(b.scambi >= 0 ? '+' : '−') + num(Math.abs(b.scambi), 1)} t`) : null));
    // province
    const provs = Object.values(s.province).filter((p) => p.owner === n.id).sort((a, c) => c.pop - a.pop);
    const psec = h('div', { class: 'sec' }, h('h3', null, 'Province', h('span', { class: 'note' }, `${provs.length}`)));
    for (const p of provs) {
      psec.append(h('div', { class: 'row click', onclick: () => this.focus(p.id) },
        h('div', { class: 'grow' }, h('div', { class: 't' }, p.nome, p.capitale ? ' ★' : ''), h('div', { class: 's' }, `${fmtPop(p.pop)} · ${BENI[p.bene].nome.toLowerCase()} · focus ${FOCUS[p.focus]?.nome.toLowerCase()}${p.cantiere ? ` · cantiere: ${EDIFICI[p.cantiere.e].nome}` : ''}${p.controller !== p.owner ? ' · OCCUPATA' : ''}`)),
        h('div', { style: 'width:54px;text-align:right', title: 'Malcontento' }, h('div', { class: 's' }, `${Math.round(p.malcontento)}%`), bar(p.malcontento / 100, p.malcontento > 60 ? 'var(--bad)' : p.malcontento > 30 ? 'var(--warn)' : 'var(--good)'))));
    }
    body.append(psec);
    return { head: this.head('Economia', `${num(n.oro)} talenti in cassa`, n.colore), body };
  }


  // ——— mercato mondiale ———
  private marketPanel() {
    const s = this.s, n = this.me, m = market(s);
    const body = h('div', { class: 'panel-body' });
    const su = n.scambiUltimo ?? { entrate: 0, uscite: 0 };
    body.append(h('div', { class: 'sec' },
      h('label', { class: 'check' }, h('input', { type: 'checkbox', checked: n.autoScambi !== false, onchange: (e: Event) => this.cmd({ k: 'autoTrade', v: (e.target as HTMLInputElement).checked }) }),
        h('span', null, 'Scambi automatici', h('span', { class: 'note', style: 'display:block' }, 'L’amministrazione mette in vendita le eccedenze e compra ciò che manca.'))),
      h('div', { class: 'note', style: 'margin-top:6px' }, `Mese scorso: incassati ${num(su.entrate, 1)} t · spesi ${num(su.uscite, 1)} t`)));
    const list = h('div', { class: 'sec' }, h('h3', null, 'Listino mondiale', h('span', { class: 'note' }, 'talenti per unità')));
    list.append(h('div', { class: 'mtable head' }, h('span', null, 'Bene'), h('span', null, 'Prezzo'), h('span', null, '1 anno'), h('span', null, 'Scorte')));
    for (const b of BENI_LIST) {
      const hist = m.storico[b] ?? [];
      const p0 = hist[Math.max(0, hist.length - 13)] ?? m.prezzi[b];
      const ch = p0 ? (m.prezzi[b] / p0 - 1) * 100 : 0;
      const open = this.mktSel === b;
      list.append(h('div', { class: 'mtable click' + (open ? ' on' : ''), onclick: () => { this.mktSel = open ? null : b; this.mktOffer = { tipo: (n.beni[b] ?? 0) > 50 ? 'vendita' : 'acquisto', qta: 50, prezzo: +m.prezzi[b].toFixed(2) }; this.renderPanel(true); } },
        h('span', null, BENI[b].nome), h('span', null, num(m.prezzi[b], 2)),
        h('span', { style: `color:${ch > 0.5 ? 'var(--good)' : ch < -0.5 ? 'var(--bad)' : 'var(--muted)'}` }, `${ch > 0 ? '+' : ''}${Math.round(ch)}%`),
        h('span', null, num(n.beni[b] ?? 0))));
      if (open) list.append(this.marketDetail(b));
    }
    body.append(list);
    // le nostre offerte
    const mine = m.offerte.filter((o) => o.nazione === n.id && !o.auto);
    const auto = m.offerte.filter((o) => o.nazione === n.id && o.auto);
    const osec = h('div', { class: 'sec' }, h('h3', null, 'Le nostre offerte', h('span', { class: 'note' }, `${mine.length}`)));
    if (!mine.length) osec.append(h('div', { class: 'note' }, 'Nessuna offerta aperta. Scegli un bene dal listino per vendere o comprare.'));
    for (const o of mine) osec.append(h('div', { class: 'row' },
      h('div', { class: 'grow' }, h('div', { class: 't' }, `${o.tipo === 'vendita' ? 'Vendiamo' : 'Compriamo'} ${num(o.qta)} ${BENI[o.bene].nome.toLowerCase()}`),
        h('div', { class: 's' }, `a ${num(o.prezzo, 2)} t l’uno · ${o.qta < o.iniziale ? `già scambiati ${num(o.iniziale - o.qta)} · ` : ''}scade tra ${Math.max(0, 360 - (s.giorno - o.giorno))} giorni`)),
      h('button', { class: 'btn small', onclick: () => this.cmd({ k: 'cancelOffer', id: o.id }, 'Offerta ritirata: merce e talenti tornano nei magazzini.') }, 'Ritira')));
    if (auto.length) osec.append(h('div', { class: 'note', style: 'margin-top:6px' }, `Offerte automatiche dell’amministrazione: ${auto.map((o) => `${o.tipo === 'vendita' ? 'vende' : 'compra'} ${num(o.qta)} ${BENI[o.bene].nome.toLowerCase()}`).join(', ')}.`));
    body.append(osec);
    // ultimi scambi nel mondo
    const last = [...m.scambi].reverse().slice(0, 8);
    if (last.length) body.append(h('div', { class: 'sec' }, h('h3', null, 'Ultimi scambi'), last.map((x) => h('div', { class: 'kv' },
      h('span', { class: 'k' }, `${s.nazioni[x.da]?.nome ?? '—'} → ${s.nazioni[x.a]?.nome ?? '—'}`), h('span', { class: 'v' }, `${num(x.qta)} ${BENI[x.bene].nome.split(' ')[0].toLowerCase()} · ${num(x.prezzo, 2)}`)))));
    return { head: this.head('Mercato mondiale', `${num(n.oro)} talenti in cassa`, n.colore), body };
  }
  private marketDetail(b: Bene) {
    const s = this.s, n = this.me, m = market(s);
    const box = h('div', { class: 'peace-box mkt' });
    // andamento del prezzo
    const hist = m.storico[b] ?? [];
    if (hist.length > 1) {
      const W = 300, H = 46, lo = Math.min(...hist), hi = Math.max(...hist), span = Math.max(0.01, hi - lo);
      const pts = hist.map((v, i) => `${((i / (hist.length - 1)) * W).toFixed(1)},${(H - 4 - ((v - lo) / span) * (H - 8)).toFixed(1)}`).join(' ');
      box.append(h('div', { class: 'spark', html: `<svg viewBox="0 0 ${W} ${H}" preserveAspectRatio="none"><polyline points="${pts}" fill="none" stroke="#38bdf8" stroke-width="2" vector-effect="non-scaling-stroke"/></svg>` }),
        h('div', { class: 'note' }, `Ultimi ${hist.length} mesi: min ${num(lo, 2)} · max ${num(hi, 2)}`));
    }
    // libro delle offerte
    const sells = m.offerte.filter((o) => o.bene === b && o.tipo === 'vendita' && o.qta > 0).sort((x, y) => x.prezzo - y.prezzo).slice(0, 4);
    const buys = m.offerte.filter((o) => o.bene === b && o.tipo === 'acquisto' && o.qta > 0).sort((x, y) => y.prezzo - x.prezzo).slice(0, 4);
    const col = (title: string, list: typeof sells) => h('div', { class: 'book' }, h('div', { class: 'note' }, title),
      list.length ? list.map((o) => h('div', { class: 'kv' }, h('span', { class: 'k' }, s.nazioni[o.nazione]?.nome ?? '—'), h('span', { class: 'v' }, `${num(o.qta)} · ${num(o.prezzo, 2)}`))) : h('div', { class: 'note' }, '—'));
    box.append(h('div', { class: 'book2' }, col('In vendita', sells), col('Richieste', buys)));
    // compra o vendi subito
    const q = this.mktQ;
    const qb = quoteNow(s, n.id, b, 'compra', q), qs = quoteNow(s, n.id, b, 'vendi', Math.min(q, Math.floor(n.beni[b] ?? 0)));
    box.append(h('h4', null, 'Scambio immediato'),
      h('div', { class: 'mrow' }, stepper(q, (v) => { this.mktQ = Math.max(10, v); this.renderPanel(true); }, 10),
        h('button', { class: 'btn small primary', disabled: qb.qta <= 0 || n.oro < qb.valore, onclick: () => this.cmd({ k: 'buy', b, q }, `Acquistati ${num(Math.min(q, qb.qta))} di ${BENI[b].nome.toLowerCase()}.`) },
          qb.qta ? `Compra ${num(qb.qta)} · ${num(qb.valore, 1)} t` : 'Nessuno vende'),
        h('button', { class: 'btn small', disabled: qs.qta <= 0, onclick: () => this.cmd({ k: 'sell', b, q }, `Venduti ${num(qs.qta)} di ${BENI[b].nome.toLowerCase()}.`) },
          qs.qta ? `Vendi ${num(qs.qta)} · ${num(qs.valore, 1)} t` : 'Nessuno compra')));
    // nuova offerta
    const d = this.mktOffer;
    const step = Math.max(0.01, +(m.prezzi[b] * 0.05).toFixed(2));
    box.append(h('h4', null, 'Nuova offerta'),
      h('div', { class: 'btns' }, (['vendita', 'acquisto'] as const).map((t) => h('button', { class: 'btn small' + (d.tipo === t ? ' primary' : ''), onclick: () => { d.tipo = t; this.renderPanel(true); } }, t === 'vendita' ? 'Vendere' : 'Comprare'))),
      h('div', { class: 'mrow' }, h('span', { class: 'note' }, 'Quantità'), stepper(d.qta, (v) => { d.qta = Math.max(10, v); this.renderPanel(true); }, 10)),
      h('div', { class: 'mrow' }, h('span', { class: 'note' }, 'Prezzo'), h('div', { class: 'stepper' },
        h('button', { onclick: (e: Event) => { e.stopPropagation(); d.prezzo = Math.max(0.01, +(d.prezzo - step).toFixed(2)); this.renderPanel(true); } }, '−'),
        h('span', { style: 'min-width:52px' }, num(d.prezzo, 2)),
        h('button', { onclick: (e: Event) => { e.stopPropagation(); d.prezzo = +(d.prezzo + step).toFixed(2); this.renderPanel(true); } }, '+')),
        h('span', { class: 'note' }, `mondiale ${num(m.prezzi[b], 2)}`)),
      h('div', { class: 'note' }, d.tipo === 'vendita' ? `La merce va in deposito finché qualcuno non la compra (scorte: ${num(n.beni[b] ?? 0)}). I mercanti stranieri comprano ogni mese parte della merce offerta a prezzi non oltre quello mondiale.` : `Mettiamo in deposito ${num(d.qta * d.prezzo, 1)} talenti; se compriamo a meno, la differenza torna in cassa.`),
      h('div', { class: 'btns', style: 'margin-top:6px' }, h('button', { class: 'btn primary', onclick: () => this.cmd({ k: 'offer', tipo: d.tipo, b, q: d.qta, prezzo: d.prezzo }, 'Offerta pubblicata sul mercato mondiale.') }, 'Pubblica l’offerta')));
    const { ask, bid } = bestOffers(s, b);
    if (ask || bid) box.append(h('div', { class: 'note', style: 'margin-top:4px' }, `Migliore offerta di vendita: ${ask ? num(ask.prezzo, 2) : '—'} · migliore richiesta: ${bid ? num(bid.prezzo, 2) : '—'}`));
    return box;
  }
  // inventario dei beni (pannello «Il nostro Stato»)
  private inventory() {
    const n = this.me;
    const m = market(this.s);
    const sec = h('div', { class: 'sec' }, h('h3', null, 'Inventario dei beni', h('button', { class: 'btn small', onclick: () => this.open({ k: 'mercato' }) }, icon(ICON.mercato), 'Mercato')));
    sec.append(h('div', { class: 'gtable inv head' }, h('span', null, 'Bene'), h('span', null, 'Scorte'), h('span', null, 'Al mese'), h('span', null, 'Valore')));
    const { prod, cons } = goodsFlow(this.s, n);
    for (const b of BENI_LIST) {
      const net = prod[b] - cons[b];
      sec.append(h('div', { class: 'gtable inv', title: BENI[b].descr }, h('span', null, BENI[b].nome), h('span', null, num(n.beni[b] ?? 0)),
        h('span', { style: `color:${net >= 0 ? 'var(--good)' : 'var(--bad)'}` }, (net >= 0 ? '+' : '') + num(net, 1)), h('span', null, `${num((n.beni[b] ?? 0) * m.prezzi[b])} t`)));
    }
    const dep = m.offerte.filter((o) => o.nazione === n.id && o.tipo === 'vendita');
    if (dep.length) sec.append(h('div', { class: 'note', style: 'margin-top:6px' }, `In deposito sul mercato: ${dep.map((o) => `${num(o.qta)} ${BENI[o.bene].nome.split(' ')[0].toLowerCase()}`).join(', ')}.`));
    return sec;
  }

  private armiesPanel() {
    const s = this.s;
    const mine = s.armate.filter((a) => a.owner === s.giocatore);
    const body = h('div', { class: 'panel-body' });
    const land = mine.filter((a) => a.kind === 'terra'), sea = mine.filter((a) => a.kind === 'mare');
    body.append(h('div', { class: 'sec' }, h('h3', null, 'Eserciti', h('span', { class: 'note' }, fmtMen(land.reduce((t, a) => t + totalMen(a.units), 0)))), land.length ? land.map((a) => this.armyRow(a)) : h('div', { class: 'note' }, 'Nessun esercito. Recluta truppe da una provincia.')));
    body.append(h('div', { class: 'sec' }, h('h3', null, 'Flotte'), sea.length ? sea.map((a) => this.armyRow(a)) : h('div', { class: 'note' }, 'Nessuna flotta. Costruiscile in una provincia con porto.')));
    const me = this.me;
    const gsec = h('div', { class: 'sec' }, h('h3', null, 'Generali', h('button', { class: 'btn small', disabled: me.oro < 50, onclick: () => this.cmd({ k: 'newGen' }, 'Nuovo generale nominato.') }, 'Nomina (50 t)')));
    for (const g of me.generali) {
      const army = mine.find((a) => a.generale?.id === g.id);
      gsec.append(h('div', { class: 'row' },
        h('div', { class: 'grow' }, h('div', { class: 't' }, g.nome, g.sovrano ? ' ★' : ''), h('div', { class: 's' }, `Abilità ${'★'.repeat(g.abilita)}${'☆'.repeat(6 - g.abilita)}${g.tratto ? ' · ' + g.tratto : ''} · ${Math.floor(g.eta)} anni · ${army ? `comanda ${army.nome}` : 'senza comando'}`)),
        !g.sovrano && g.abilita < 6 ? h('button', { class: 'btn small', disabled: me.oro < 60 + g.abilita * 30, title: 'Addestramento: +1 abilità', onclick: () => this.cmd({ k: 'trainGen', gen: g.id }, `${g.nome} migliora le sue capacità.`) }, `Addestra (${60 + g.abilita * 30} t)`) : null,
        !g.sovrano ? h('button', { class: 'btn small danger', onclick: () => this.cmd({ k: 'fireGen', gen: g.id }, `${g.nome} è congedato.`) }, 'Congeda') : null));
    }
    const leadSel = h('select', { onchange: (e: Event) => { const v = Number((e.target as HTMLSelectElement).value); if (v) this.cmd({ k: 'lead', army: v }, `${me.sovrano.nome} assume il comando.`); } },
      h('option', { value: '0' }, `${me.sovrano.nome} (mil ${me.sovrano.mil}) guida un esercito…`), ...land.map((a) => h('option', { value: a.id }, a.nome)));
    gsec.append(h('div', { style: 'margin-top:8px' }, leadSel), h('div', { class: 'note', style: 'margin-top:4px' }, 'Il sovrano al comando ispira le truppe, ma se cade in battaglia si apre la successione.'));
    body.append(gsec);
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
      h('div', { class: 'grow' }, h('div', { style: 'font-size:13px' }, l.testo), h('div', { class: 's' }, formatDate(l.giorno, startYearOf(this.s))))))));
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
    this.cmd({ k: 'move', army: a.id, to: node });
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
      // le cronache non compaiono sullo schermo: restano nel pannello Cronache (con un pallino per le novità)
      let news = false;
      for (const l of fresh.reverse()) {
        const ours = l.nazioni?.includes(s.giocatore);
        if (ours) news = true;
        if (ours && /dichiara guerra/.test(l.testo) && !l.testo.startsWith(this.me.nome) && !this.game.net) this.game.setSpeed(0);
      }
      if (news && this.panel?.k !== 'log') this.renderSide();
      if (this.panel?.k === 'log') this.logSeen = last;
    }
    // eventi per il giocatore
    const ev = s.eventi.find((e) => e.per === s.giocatore);
    if (ev && !this.modalEl) {
      if (!this.game.net) this.game.setSpeed(0);
      this.modalEl = h('div', { class: 'modal-wrap' }, h('div', { class: 'modal glass' }, h('h2', null, ev.titolo), ...ev.testo.split('\n\n').map((t) => h('p', null, t)),
        h('div', { class: 'choices' }, ev.scelte.map((c, i) => h('button', { class: 'btn' + (i === 0 ? ' primary' : ''), onclick: () => { this.modalEl?.remove(); this.modalEl = null; this.cmd({ k: 'resolve', ev: ev.id, i }); } }, c.testo)))));
      this.ui.append(this.modalEl);
    }
    this.renderTop();
    this.renderPanel();
    // scala
    const km = this.view.scaleKm() * 120;
    const nice = [10, 20, 50, 100, 200, 500, 1000].find((v) => v >= km * 0.6) ?? 1000;
    this.scaleEl.replaceChildren(h('span', null, `${nice} km`), h('i', { style: `width:${(nice / km) * 120}px` }));
  }
  // ——— chat della partita online ———
  private chatLog: { from: string; text: string }[] = [];
  private chatEl: HTMLElement | null = null;
  private chatUnread = 0;
  chatMsg(from: string, text: string) {
    this.chatLog.push({ from, text });
    if (this.chatLog.length > 50) this.chatLog.shift();
    if (this.chatEl) this.renderChat(); else { this.chatUnread++; this.toast(`${from}: ${text}`, 'diplomazia'); this.renderTop(); }
  }
  toggleChat() {
    if (this.chatEl) { this.chatEl.remove(); this.chatEl = null; return; }
    this.chatUnread = 0; this.renderTop(); this.renderChat();
  }
  private renderChat() {
    const net = this.game.net;
    if (!net) return;
    const input = h('input', { class: 'inp', placeholder: 'Scrivi un messaggio…', maxlength: '300' }) as HTMLInputElement;
    const sendMsg = () => { const t = input.value.trim(); if (!t) return; net.chat(t); input.value = ''; };
    input.addEventListener('keydown', (e) => { e.stopPropagation(); if (e.key === 'Enter') sendMsg(); });
    const list = h('div', { class: 'chat-list' }, this.chatLog.length ? this.chatLog.map((m) => h('div', null, h('b', null, m.from + ': '), m.text)) : h('div', { class: 'note' }, 'Nessun messaggio.'));
    const el = h('div', { class: 'chat glass' },
      h('div', { class: 'chat-head' }, h('b', null, `Partita ${net.code}`), h('button', { class: 'iconbtn', html: ICON.chiudi, onclick: () => this.toggleChat() })),
      h('div', { class: 'chat-players' }, net.players.map((p) => h('div', { class: p.online ? '' : 'off' }, h('span', { class: 'cdot', style: `background:${p.nation ? this.s.nazioni[p.nation]?.colore : '#666'}` }), `${p.name} · ${p.nation ? this.s.nazioni[p.nation]?.nome ?? '' : 'spettatore'}${p.online ? '' : ' (non connesso)'}`))),
      list, h('div', { class: 'row-in' }, input, h('button', { class: 'btn primary small', onclick: sendMsg }, 'Invia')));
    this.chatEl?.replaceWith(el);
    if (!this.chatEl) this.ui.append(el);
    this.chatEl = el;
    list.scrollTop = 1e6;
  }
  private hasNews() {
    const s = this.s;
    for (let i = s.log.length - 1; i >= 0 && s.log[i] !== this.logSeen; i--) if (s.log[i].nazioni?.includes(s.giocatore)) return true;
    return false;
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

const UNIT_LABEL: Record<string, string> = { catafratti: 'la cavalleria pesante', elefanti: 'gli elefanti da guerra', macchine: 'le macchine d’assedio' };
function kv(k: string, v: string, bad = false) {
  return h('div', { class: 'kv' }, h('span', { class: 'k' }, k), h('span', { class: 'v', style: bad ? 'color:var(--bad)' : '' }, v));
}

const ONLINE_ICON = '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round"><circle cx="9" cy="8" r="3"/><path d="M3 19c0-3.3 2.7-5.5 6-5.5s6 2.2 6 5.5"/><path d="M16 4.5a3 3 0 0 1 0 6"/><path d="M18 13.6c1.9.7 3 2.6 3 5.4"/></svg>';
const LAYERS_ICON = '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linejoin="round"><path d="M12 3l9 5-9 5-9-5z"/><path d="M3 13l9 5 9-5"/><path d="M3 17.5l9 5 9-5" opacity=".6"/></svg>';
