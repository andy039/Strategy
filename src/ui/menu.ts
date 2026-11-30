// Menu principale, scelta dello scenario e scelta del paese direttamente sulla mappa.
import { GOVERNI, govTitle } from '../core/content';
import { ARCS, latY, lonX, MAP, MP, PROV_INDEX } from '../core/map';
import { createState } from '../core/state';
import { nationPop, provincesOf } from '../core/politics';
import type { GameState } from '../core/types';
import { fmtMen, totalMen } from '../core/util';
import type { MapView } from '../render/mapview';
import { grab, h, sheetDrag } from './dom';
import { savedName, savedServer, type Net } from '../net/net';

export const SCENARI = [
  {
    id: 'punica', nome: 'La Prima guerra punica', anno: '264 a.C.',
    descr: 'Roma ha appena unificato l’Italia e guarda alla Sicilia, dove Cartagine domina il mare. In Grecia Atene e Sparta si ribellano alla Macedonia; in India regna Ashoka; in Cina i Regni Combattenti si contendono il potere e Qin è il più forte. Il mondo intero è tuo da plasmare.',
    centro: [4600, 1350] as [number, number], rect: [3700, 1050, 5600, 1700],
  },
  {
    id: '1490', nome: 'L’età delle scoperte', anno: '1490 d.C.',
    descr: 'Le caravelle sono pronte a sfidare l’Oceano: tra due anni il genovese Cristoforo Colombo raggiungerà un Nuovo Mondo e le potenze europee si lanceranno nella corsa alle colonie. Gli Ottomani regnano a Costantinopoli, i Ming in Cina, gli Aztechi e gli Inca nelle Americhe. Da qui fino ai giorni nostri.',
    centro: [lonX(-5), latY(42)] as [number, number], rect: [lonX(-105), latY(60), lonX(45), latY(-10)],
  },
];

const DESCR: Record<string, string> = {
  roma: 'Una repubblica di contadini-soldati che ha appena unificato la penisola. Le legioni sono le migliori fanterie del mondo, ma la flotta è quasi inesistente.',
  cartagine: 'La regina dei mari: flotte, commerci, miniere d’argento e mercenari di ogni popolo. Governata dalle grandi famiglie mercantili.',
  macedonia: 'Il regno di Antigono Gonata domina la Grecia con le guarnigioni e la falange, ma Atene e Sparta stanno per insorgere.',
  egitto: 'Il regno più ricco del mondo: il grano del Nilo, la biblioteca di Alessandria e una grande flotta nell’Egeo.',
  seleucidi: 'Un impero immenso dall’Egeo all’Asia centrale, ricco ma difficile da tenere unito: satrapi ambiziosi e confini lunghissimi.',
  maurya: 'Ashoka regna su quasi tutta l’India: eserciti sterminati, centinaia di elefanti e una burocrazia efficiente. Il Kalinga resiste ancora.',
  qin: 'Il più temibile dei Regni Combattenti: leggi severe, contadini-soldati e generali spietati. Il sogno è unificare la Cina.',
  chu: 'Il regno più vasto della Cina, ricco di fiumi e risaie, ma ferito dalle sconfitte contro Qin.',
  zhao: 'Regno di frontiera con la migliore cavalleria cinese, a guardia contro i nomadi del nord e contro Qin.',
  qi: 'Il regno costiero più ricco della Cina: sale, ferro, commerci e l’accademia di Jixia.',
  siracusa: 'La grande città greca di Sicilia, protetta da mura formidabili. Ierone II deve scegliere tra Roma e Cartagine.',
  kush: 'Il regno nubiano di Meroe: arcieri leggendari, oro e ferro, a sud dell’Egitto.',
  saba: 'Il regno dell’incenso: carovane e templi nell’Arabia felice.',
  xiongnu: 'La confederazione nomade delle steppe mongole: arcieri a cavallo che terrorizzano la Cina.',
  atene: 'La città della filosofia, oggi decaduta, cerca di liberarsi dal dominio macedone.',
  sparta: 'Pochi guerrieri leggendari e un passato glorioso: Sparta vuole tornare a contare.',
  mirador: 'La più grande città maya del suo tempo, con piramidi colossali nella foresta.',
  gojoseon: 'Il più antico regno coreano, tra la penisola e la Manciuria.',
  // 1490
  spagna: 'Isabella e Ferdinando hanno unito Castiglia e Aragona: resta Granada, l’ultimo emirato. Presto finanzieranno le navi verso occidente.',
  portogallo: 'I navigatori portoghesi esplorano le coste africane: la rotta per le Indie attorno all’Africa è vicina.',
  genova: 'La città di Cristoforo Colombo: banchieri, mercanti e marinai. Tra due anni il suo navigatore scoprirà un Nuovo Mondo.',
  venezia: 'La Serenissima domina l’Adriatico e il Levante con le sue galee, ma gli Ottomani premono.',
  francia: 'Il regno più popoloso d’Europa: Carlo VIII sogna la conquista di Napoli.',
  inghilterra: 'Enrico VII Tudor ha chiuso la guerra delle Due Rose: un regno da ricostruire, tra mare e commerci.',
  ottomani: 'L’impero che ha preso Costantinopoli domina i Balcani e l’Anatolia, con i giannizzeri e i cannoni più temuti.',
  moscovia: 'Ivan III ha unito le terre russe e si è liberato dei Tatari: Mosca si proclama Terza Roma.',
  ming: 'L’impero più popoloso del mondo, ripiegato dietro la Grande Muraglia dopo i grandi viaggi di Zheng He.',
  aztechi: 'Tenochtitlan, sulla laguna, è una delle città più grandi del mondo: la Triplice alleanza domina il Messico.',
  inca: 'Il Tawantinsuyu si estende per migliaia di chilometri lungo le Ande, unito da strade e messaggeri.',
  austria: 'Gli Asburgo portano la corona del Sacro Romano Impero e tessono matrimoni in tutta Europa.',
  papato: 'Il papa governa l’Italia centrale e la cristianità occidentale, tra arte, politica e intrighi.',
  napoli: 'Il regno più vasto d’Italia, conteso tra Aragona e Francia.',
  milano: 'Il ducato degli Sforza: ricco, raffinato, con Leonardo da Vinci alla corte di Ludovico il Moro.',
  firenze: 'La Firenze di Lorenzo il Magnifico, cuore del Rinascimento.',
};

export class Menu {
  root: HTMLElement | null = null;
  card: HTMLElement | null = null;
  selecting = false;
  sat: HTMLImageElement | null = null;
  constructor(private ui: HTMLElement, private view: MapView, private getState: () => GameState, private hasSave: () => boolean,
    private onPlay: (nid: string) => void, private onContinue: () => void, private onScenario: (id: string) => void) {}
  private previews = new Map<string, GameState>();
  // partita online: stanza in corso e connessione
  lobby: Net | null = null;
  onOnline: ((o: { name: string; server: string; create?: { scenario: string }; room?: string }) => Promise<string | null>) | null = null;
  onLeave: (() => void) | null = null;

  private clear() { this.root?.remove(); this.root = null; this.card?.remove(); this.card = null; this.view.selProv = null; }

  showMain() {
    this.clear();
    this.selecting = false;
    // dietro il menu: il mondo senza Stati né eserciti, nessuno scenario
    this.view.mode = 'neutro';
    this.view.centerOn(4300, 1500, Math.max(this.view.minScale(), Math.max(this.view.w / MAP.width, this.view.h / MAP.height) * 1.0));
    this.root = h('div', { class: 'menu' },
      h('div', { class: 'menu-box' },
        h('h1', null, 'ECUMENE'),
        h('div', { class: 'tag-line' }, 'Strategia politica e militare in tempo reale'),
        h('div', { class: 'menu-btns' },
          h('button', { class: 'mbtn primary', onclick: () => this.showScenarios() }, 'Gioca'),
          h('button', { class: 'mbtn', onclick: () => this.showOnline() }, 'Multigiocatore'),
          this.hasSave() ? h('button', { class: 'mbtn', onclick: () => this.onContinue() }, 'Continua la partita') : null,
          h('button', { class: 'mbtn', onclick: () => this.showHelp() }, 'Come si gioca'))));
    this.ui.append(this.root);
  }

  private showHelp() {
    const box = h('div', { class: 'modal-wrap', onclick: (e: Event) => { if (e.target === box) box.remove(); } },
      h('div', { class: 'modal glass' }, h('h2', null, 'Come si gioca'),
        h('p', null, 'Guidi uno Stato e la sua classe dirigente: nell’antichità (264 a.C.) o all’alba dell’età moderna (1490). Il tempo scorre in tempo reale: mettilo in pausa con Spazio o con il pulsante in alto, e scegli la velocità da 1 a 3.'),
        h('p', null, 'Trascina per spostare la mappa e usa la rotella (o due dita) per lo zoom. Clicca una provincia o un esercito per vederne i dettagli. Per muovere un esercito selezionalo e fai clic destro sulla destinazione, oppure usa il pulsante “Muovi”.'),
        h('p', null, 'Il pulsante con i livelli, in alto a destra, cambia il tipo di mappa: politica, fisica, diplomatica, malcontento e risorse. Avvicinandoti molto compare comunque la cartina fisica.'),
        h('p', null, 'Non c’è vittoria né sconfitta: costruisci, commercia, ricerca, stringi alleanze, fai guerre e lascia un segno nella storia.'),
        h('div', { class: 'btns' }, h('button', { class: 'btn primary', onclick: () => box.remove() }, 'Ho capito'))));
    this.ui.append(box);
  }

  showScenarios() {
    this.clear();
    this.view.mode = 'neutro';
    const list = h('div', { class: 'scen-list' }, SCENARI.map((sc) => {
      const img = h('canvas', { class: 'scen-img', width: '640', height: '300' }) as HTMLCanvasElement;
      const prev = this.previews.get(sc.id) ?? createState('nessuno', 1, sc.id);
      this.previews.set(sc.id, prev);
      this.paintPolitical(img, sc.rect, prev);
      return h('button', { class: 'scen glass', onclick: () => { this.onScenario(sc.id); this.startSelection(sc.centro); } },
        img, h('div', { class: 'scen-body' }, h('div', { class: 'scen-year' }, sc.anno), h('h2', null, sc.nome), h('p', null, sc.descr), h('span', { class: 'btn primary' }, 'Scegli lo scenario')));
    }), h('div', { class: 'note', style: 'text-align:center' }, 'Altri scenari arriveranno con le prossime ere.'));
    this.root = h('div', { class: 'menu scen-wrap' },
      h('div', { class: 'scen-head' }, h('button', { class: 'btn', onclick: () => this.showMain() }, '← Indietro'), h('h2', null, 'Scegli lo scenario')), list);
    this.ui.append(this.root);
  }

  private startSelection(centro: [number, number]) {
    this.clear();
    this.selecting = true;
    this.view.mode = 'politico';
    this.view.centerOn(centro[0], centro[1], Math.max(this.view.cam.scale, 0.55));
    this.root = h('div', { class: 'select-hint glass' },
      h('button', { class: 'btn small', onclick: () => this.showScenarios() }, '←'),
      h('div', null, h('b', null, 'Scegli il tuo paese'), h('div', { class: 'note' }, 'Clicca una nazione sulla mappa. Puoi spostarti e zoomare liberamente.')));
    this.ui.append(this.root);
  }

  // clic sulla mappa durante la scelta
  pick(pid: string | null) {
    if (!this.selecting) return;
    if (!pid) { this.card?.remove(); this.card = null; this.view.selProv = null; return; }
    const s = this.getState();
    const nid = s.province[pid]?.owner;
    const n = s.nazioni[nid];
    this.card?.remove();
    if (!n || n.libera) {
      this.view.selProv = pid;
      this.card = h('div', { class: 'ccard glass small' }, h('div', { class: 'cbody' }, h('h2', null, s.province[pid]?.nome ?? '—'),
        h('p', { class: 'note' }, 'Terre senza uno Stato organizzato: qui vivono tribù e villaggi indipendenti. Non si possono guidare, ma potrai colonizzarle.')));
      this.ui.append(this.card);
      return;
    }
    this.view.selProv = n.capitale;
    const provs = provincesOf(s, nid);
    const men = s.armate.filter((a) => a.owner === nid && a.kind === 'terra').reduce((t, a) => t + totalMen(a.units), 0);
    const ships = s.armate.filter((a) => a.owner === nid && a.kind === 'mare').reduce((t, a) => t + Object.values(a.ships).reduce((x, y) => x + (y ?? 0), 0), 0);
    const pop = nationPop(s, nid);
    const diff = pop > 2000 ? ['f', 'Facile'] : pop > 700 ? ['m', 'Media'] : ['d', 'Difficile'];
    const war = s.guerreFuture.find((w) => [...w.att, ...w.dif].includes(nid));
    const enemy = war ? (war.att.includes(nid) ? war.dif : war.att).map((x) => s.nazioni[x]?.nome).join(', ') : '';
    const img = h('canvas', { class: 'cimg', width: '720', height: '380' }) as HTMLCanvasElement;
    const fmtP = (k: number) => (k >= 1000 ? `${(k / 1000).toFixed(2).replace('.', ',')} mln` : `${Math.round(k)} mila`);
    const card = h('div', { class: 'ccard glass collapsed' },
      grab(),
      h('div', { class: 'cimg-wrap' }, img, h('div', { class: 'cimg-title' }, h('span', { class: 'cdot', style: `background:${n.colore}` }), n.nome)),
      h('div', { class: 'cpick btns' },
        this.lobby ? this.lobbyPickButton(nid) : h('button', { class: 'btn primary big', onclick: () => this.onPlay(nid) }, 'Scegli paese'),
        h('button', { class: 'btn', onclick: () => sheet.setCollapsed(!card.classList.contains('collapsed')) }, 'Dettagli')),
      h('div', { class: 'cbody cmore' },
        h('p', { class: 'cdesc' }, DESCR[nid] ?? `${GOVERNI[n.governo]?.nome ?? ''} di cultura ${n.cultura}, guidata dalla ${n.dinastia}.`),
        h('div', { class: 'cgrid' },
          kv('Governo', GOVERNI[n.governo]?.nome ?? n.governo), kv(govTitle(n.governo, s.scenario), `${n.sovrano.nome}, ${Math.floor(n.sovrano.eta)} anni`),
          kv('Capitale', s.province[n.capitale]?.citta ?? '—'), kv('Province', String(provs.length)),
          kv('Popolazione', fmtP(pop)), kv('Esercito', `${fmtMen(men)} uomini${ships ? ` · ${Math.round(ships)} navi` : ''}`),
          kv('Tesoro', `${Math.round(n.oro)} talenti`), kv('Difficoltà', diff[1])),
        war ? h('div', { class: 'cwarn' }, `Tra qualche mese: ${war.nome} contro ${enemy}.`) : null));
    this.card = card;
    // tendina: in su per i dati del paese, in giù per ridurla o chiuderla
    const sheet = sheetDrag(card, {
      onClose: () => { if (this.card === card) { card.remove(); this.card = null; this.view.selProv = null; } },
      collapsible: () => true,
      isCollapsed: () => card.classList.contains('collapsed'),
      setCollapsed: (v) => card.classList.toggle('collapsed', v),
    });
    this.ui.append(card);
    this.withSat(() => this.paintNation(img, nid));
  }

  private withSat(fn: () => void) {
    if (this.sat?.complete && this.sat.naturalWidth) { fn(); return; }
    if (!this.sat) { this.sat = new Image(); this.sat.src = import.meta.env.BASE_URL + 'map/satellite.jpg'; }
    this.sat.addEventListener('load', () => fn(), { once: true });
  }
  // ritaglio dell'immagine satellitare: rect = [x0, y0, x1, y1] in coordinate della mappa
  private paintSat(c: HTMLCanvasElement, rect: number[], mask: { paths: Path2D[]; outline: Path2D } | null) {
    const g = c.getContext('2d')!;
    const k = MAP.width / (this.sat!.naturalWidth || MAP.width);
    let [x0, y0, x1, y1] = rect;
    const ar = c.width / c.height;
    if ((x1 - x0) / (y1 - y0) > ar) { const hh = (x1 - x0) / ar, cy = (y0 + y1) / 2; y0 = cy - hh / 2; y1 = cy + hh / 2; }
    else { const ww = (y1 - y0) * ar, cx = (x0 + x1) / 2; x0 = cx - ww / 2; x1 = cx + ww / 2; }
    g.imageSmoothingQuality = 'high';
    g.drawImage(this.sat!, x0 / k, y0 / k, (x1 - x0) / k, (y1 - y0) / k, 0, 0, c.width, c.height);
    const sc = c.width / (x1 - x0);
    if (mask) {
      const o = document.createElement('canvas'); o.width = c.width; o.height = c.height;
      const og = o.getContext('2d')!;
      og.fillStyle = 'rgba(6,10,20,0.62)'; og.fillRect(0, 0, o.width, o.height);
      og.setTransform(sc, 0, 0, sc, -x0 * sc, -y0 * sc);
      og.globalCompositeOperation = 'destination-out';
      for (const p of mask.paths) og.fill(p, 'evenodd');
      g.drawImage(o, 0, 0);
      g.save();
      g.setTransform(sc, 0, 0, sc, -x0 * sc, -y0 * sc);
      g.lineJoin = 'round';
      g.shadowColor = 'rgba(251,191,36,0.9)'; g.shadowBlur = 10;
      g.strokeStyle = 'rgba(253,230,138,0.95)'; g.lineWidth = 2 / sc;
      g.stroke(mask.outline);
      g.restore();
    }
    // vignettatura e luce
    const v = g.createRadialGradient(c.width / 2, c.height / 2, c.height * 0.3, c.width / 2, c.height / 2, c.width * 0.7);
    v.addColorStop(0, 'rgba(0,0,0,0)'); v.addColorStop(1, 'rgba(0,0,0,0.45)');
    g.fillStyle = v; g.fillRect(0, 0, c.width, c.height);
    const lg = g.createLinearGradient(0, c.height * 0.55, 0, c.height);
    lg.addColorStop(0, 'rgba(5,8,16,0)'); lg.addColorStop(1, 'rgba(5,8,16,0.75)');
    g.fillStyle = lg; g.fillRect(0, 0, c.width, c.height);
  }
  // anteprima politica dello scenario (colori delle nazioni)
  private paintPolitical(c: HTMLCanvasElement, rect: number[], s: GameState) {
    const g = c.getContext('2d')!;
    let [x0, y0, x1, y1] = rect;
    const ar = c.width / c.height;
    if ((x1 - x0) / (y1 - y0) > ar) { const hh = (x1 - x0) / ar, cy = (y0 + y1) / 2; y0 = cy - hh / 2; y1 = cy + hh / 2; }
    else { const ww = (y1 - y0) * ar, cx = (x0 + x1) / 2; x0 = cx - ww / 2; x1 = cx + ww / 2; }
    const sc = c.width / (x1 - x0);
    g.fillStyle = '#142233'; g.fillRect(0, 0, c.width, c.height);
    g.setTransform(sc, 0, 0, sc, -x0 * sc, -y0 * sc);
    for (const p of MAP.provinces) {
      const b = p.bbox;
      if (b[0] > x1 || b[2] < x0 || b[1] > y1 || b[3] < y0) continue;
      const pth = this.view.provincePath(p.id);
      if (!pth) continue;
      const n = s.nazioni[s.province[p.id].owner];
      g.fillStyle = n && !n.libera ? n.colore : '#3b4250';
      g.fill(pth, 'evenodd');
    }
    g.strokeStyle = 'rgba(6,8,14,0.85)'; g.lineWidth = 1.2 / sc; g.lineJoin = 'round';
    const own = MAP.provinces.map((p) => s.province[p.id].owner);
    const nat = new Path2D();
    for (let i = 0; i < ARCS.length; i++) {
      const [a, b] = MAP.arcPairs[i];
      if (b >= 0 && own[a] === own[b]) continue;
      const arc = ARCS[i];
      if (arc[0] < x0 - 200 || arc[0] > x1 + 200) continue;
      for (let k = 0; k < arc.length; k += 2) k ? nat.lineTo(arc[k], arc[k + 1]) : nat.moveTo(arc[k], arc[k + 1]);
    }
    g.stroke(nat);
    g.setTransform(1, 0, 0, 1, 0, 0);
    const lg = g.createLinearGradient(0, c.height * 0.5, 0, c.height);
    lg.addColorStop(0, 'rgba(5,8,16,0)'); lg.addColorStop(1, 'rgba(5,8,16,0.6)');
    g.fillStyle = lg; g.fillRect(0, 0, c.width, c.height);
  }
  private paintNation(c: HTMLCanvasElement, nid: string) {
    const s = this.getState();
    const ids = Object.values(s.province).filter((p) => p.owner === nid).map((p) => p.id);
    const set = new Set(ids.map((id) => PROV_INDEX[id]));
    let x0 = Infinity, y0 = Infinity, x1 = -Infinity, y1 = -Infinity;
    for (const id of ids) {
      const b = MP[id].bbox;
      if (b[2] - b[0] > MAP.width / 2) continue;
      x0 = Math.min(x0, b[0]); y0 = Math.min(y0, b[1]); x1 = Math.max(x1, b[2]); y1 = Math.max(y1, b[3]);
    }
    const w = Math.max(60, x1 - x0), hh = Math.max(40, y1 - y0);
    const pad = Math.max(w, hh) * 0.35;
    const outline = new Path2D();
    for (let i = 0; i < ARCS.length; i++) {
      const [a, b] = MAP.arcPairs[i];
      if (set.has(a) === (b >= 0 && set.has(b))) continue;
      const arc = ARCS[i];
      for (let k = 0; k < arc.length; k += 2) k ? outline.lineTo(arc[k], arc[k + 1]) : outline.moveTo(arc[k], arc[k + 1]);
    }
    this.paintSat(c, [x0 - pad, y0 - pad, x1 + pad, y1 + pad], { paths: ids.map((id) => this.view.provincePath(id)).filter(Boolean) as Path2D[], outline });
  }

  close() { this.clear(); this.selecting = false; this.roomEl?.remove(); this.roomEl = null; }

  // ——— multigiocatore ———
  private showOnline(msg = '') {
    this.clear();
    this.view.mode = 'neutro';
    const name = h('input', { class: 'inp', placeholder: 'Il tuo nome', value: savedName(), maxlength: '24' }) as HTMLInputElement;
    const server = h('input', { class: 'inp small', value: savedServer() }) as HTMLInputElement;
    const codeIn = h('input', { class: 'inp code', placeholder: 'CODICE', maxlength: '5' }) as HTMLInputElement;
    let scen = 'punica';
    const status = h('div', { class: 'note', style: 'min-height:18px;text-align:center' }, msg);
    const scenBtns = h('div', { class: 'btns', style: 'justify-content:center' });
    const drawScen = () => scenBtns.replaceChildren(...SCENARI.map((sc) => h('button', { class: 'btn' + (scen === sc.id ? ' primary' : ''), onclick: () => { scen = sc.id; drawScen(); } }, `${sc.nome} (${sc.anno})`)));
    drawScen();
    const go = async (o: { create?: { scenario: string }; room?: string }) => {
      const nm = name.value.trim();
      if (!nm) { status.textContent = 'Scrivi il tuo nome.'; name.focus(); return; }
      status.textContent = 'Collegamento al server… (la prima volta può servire un minuto)';
      const err = await this.onOnline?.({ name: nm, server: server.value.trim(), ...o });
      if (err) status.textContent = err;
    };
    this.root = h('div', { class: 'menu' },
      h('div', { class: 'menu-box online glass' },
        h('h2', null, 'Multigiocatore'),
        h('p', { class: 'note' }, 'Gioca nello stesso mondo con amici: ognuno guida un paese, gli altri sono guidati dal computer. Il tempo scorre per tutti insieme.'),
        name,
        h('div', { class: 'sep-t' }, 'Crea una nuova partita'),
        scenBtns,
        h('button', { class: 'mbtn primary', onclick: () => go({ create: { scenario: scen } }) }, 'Crea la partita'),
        h('div', { class: 'sep-t' }, 'oppure entra con un codice'),
        h('div', { class: 'row-in' }, codeIn, h('button', { class: 'mbtn', onclick: () => go({ room: codeIn.value.trim().toUpperCase() }) }, 'Unisciti')),
        status,
        h('details', { class: 'srv' }, h('summary', null, 'Server'), server),
        h('button', { class: 'btn', onclick: () => this.showMain() }, '← Indietro')));
    this.ui.append(this.root);
  }
  private roomEl: HTMLElement | null = null;
  // stanza: codice, giocatori e scelta del paese sulla mappa
  showRoom(n: Net) {
    this.lobby = n;
    if (!this.selecting) {
      this.clear();
      this.selecting = true;
      this.view.mode = 'politico';
      const sc = SCENARI.find((x) => x.id === n.scenario) ?? SCENARI[0];
      this.view.centerOn(sc.centro[0], sc.centro[1], Math.max(this.view.cam.scale, 0.45));
    }
    this.refreshRoom();
  }
  refreshRoom() {
    const n = this.lobby;
    if (!n) return;
    const s = this.getState();
    const sc = SCENARI.find((x) => x.id === n.scenario) ?? SCENARI[0];
    const ready = n.players.filter((p) => p.nation && p.online).length;
    const el = h('div', { class: 'room glass' },
      h('div', { class: 'room-head' }, h('div', null, h('div', { class: 'note' }, 'Codice della partita'), h('div', { class: 'room-code' }, n.code)),
        h('button', { class: 'btn small', onclick: () => { this.lobby = null; this.onLeave?.(); } }, 'Esci')),
      h('div', { class: 'note' }, `${sc.nome} · ${sc.anno}`),
      n.isHost ? h('div', { class: 'btns', style: 'margin-top:6px' }, SCENARI.map((x) => h('button', { class: 'btn small' + (x.id === n.scenario ? ' primary' : ''), onclick: () => n.setScenario(x.id) }, x.anno))) : null,
      h('div', { class: 'room-players' }, n.players.map((p) => h('div', { class: 'rp' + (p.online ? '' : ' off') },
        h('span', { class: 'cdot', style: `background:${p.nation ? s.nazioni[p.nation]?.colore ?? '#888' : 'transparent'}` }),
        h('b', null, p.name + (p.id === n.you ? ' (tu)' : '')), p.host ? h('span', { class: 'tag' }, 'host') : null,
        h('span', { class: 'note' }, p.nation ? s.nazioni[p.nation]?.nome ?? p.nation : 'sta scegliendo…')))),
      h('div', { class: 'note', style: 'margin-top:6px' }, 'Clicca un paese sulla mappa per sceglierlo. Condividi il codice con gli amici.'),
      n.isHost ? h('button', { class: 'btn primary', disabled: !ready, style: 'margin-top:8px;width:100%;justify-content:center', onclick: () => n.start() }, `Avvia la partita (${ready} pront${ready === 1 ? 'o' : 'i'})`)
        : h('div', { class: 'note', style: 'margin-top:8px' }, 'In attesa che l’host avvii la partita.'));
    this.roomEl?.replaceWith(el);
    if (!this.roomEl) this.ui.append(el);
    this.roomEl = el;
  }
  private lobbyPickButton(nid: string) {
    const n = this.lobby!;
    const by = n.players.find((p) => p.nation === nid && p.id !== n.you);
    if (by) return h('button', { class: 'btn big', disabled: true }, `Scelto da ${by.name}`);
    if (n.myNation === nid) return h('button', { class: 'btn big', onclick: () => { n.pick(null); this.card?.remove(); this.card = null; } }, 'Cambia paese');
    return h('button', { class: 'btn primary big', onclick: () => { n.pick(nid); this.card?.remove(); this.card = null; } }, 'Scegli paese');
  }
}

function kv(k: string, v: string) {
  return h('div', { class: 'ckv' }, h('span', { class: 'k' }, k), h('span', { class: 'v' }, v));
}
