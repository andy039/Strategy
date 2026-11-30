// Alberi tecnologici, governi, leggi, beni e consiglio. Tutti gli effetti sono espressi come "modificatori".
import type { Edificio, Tattica, UnitType } from './defs';

export interface Mods {
  tasse?: number; commercio?: number; sapere?: number; crescita?: number; popMax?: number; beni?: number;
  stabilita?: number; malcontento?: number; straniero?: number; diplomazia?: number; prestigio?: number;
  manodopera?: number; rifornimento?: number; attrito?: number; movimento?: number; assedio?: number; fortezza?: number;
  costoEdifici?: number; tempoEdifici?: number; costoUnita?: number; mantenimento?: number;
  morale?: number; navale?: number; generale?: number;
  urto?: Partial<Record<UnitType, number>>; difesa?: Partial<Record<UnitType, number>>; tiro?: Partial<Record<UnitType, number>>;
}
export const MOD_LABEL: Record<string, string> = {
  tasse: 'tasse', commercio: 'commercio', sapere: 'sapere', crescita: 'crescita', popMax: 'popolazione massima', beni: 'produzione di beni',
  stabilita: 'stabilità', malcontento: 'malcontento', straniero: 'malcontento delle culture straniere', diplomazia: 'opinione altrui', prestigio: 'prestigio',
  manodopera: 'manodopera', rifornimento: 'rifornimento', attrito: 'logoramento', movimento: 'velocità di marcia', assedio: 'velocità d’assedio',
  fortezza: 'resistenza delle fortezze', costoEdifici: 'costo degli edifici', tempoEdifici: 'tempo di costruzione', costoUnita: 'costo delle truppe',
  mantenimento: 'mantenimento delle truppe', morale: 'morale', navale: 'forza navale', generale: 'abilità dei generali',
};
const FLAT = new Set(['stabilita', 'malcontento', 'diplomazia', 'prestigio', 'generale']);
const UNIT_LBL: Record<string, string> = { pesante: 'fanteria pesante', leggera: 'fanteria leggera', tiratori: 'tiratori', cavalleria: 'cavalleria', catafratti: 'cavalleria pesante', elefanti: 'elefanti', macchine: 'macchine' };
export function describeMods(m: Mods): string[] {
  const out: string[] = [];
  for (const [k, v] of Object.entries(m)) {
    if (typeof v === 'number') {
      if (!v) continue;
      out.push(FLAT.has(k) ? `${v > 0 ? '+' : ''}${v} ${MOD_LABEL[k]}` : `${v > 0 ? '+' : ''}${Math.round(v * 100)}% ${MOD_LABEL[k] ?? k}`);
    } else if (v) {
      for (const [u, x] of Object.entries(v as Record<string, number>)) out.push(`${x > 0 ? '+' : ''}${Math.round(x * 100)}% ${k} ${UNIT_LBL[u] ?? u}`);
    }
  }
  return out;
}
export function addMods(a: Mods, b: Mods, k = 1): Mods {
  for (const [key, v] of Object.entries(b)) {
    if (typeof v === 'number') (a as Record<string, number>)[key] = ((a as Record<string, number>)[key] ?? 0) + v * k;
    else if (v) {
      const t = ((a as Record<string, Record<string, number>>)[key] ??= {});
      for (const [u, x] of Object.entries(v as Record<string, number>)) t[u] = (t[u] ?? 0) + x * k;
    }
  }
  return a;
}

// ——— Ere ———
export const ERE = ['Antichità', 'Età classica', 'Tarda antichità', 'Alto Medioevo', 'Basso Medioevo', 'Rinascimento', 'Età moderna', 'Età industriale', 'Età contemporanea', 'Era dell’informazione'];
// livello (colonna dell'albero) → era
const TIER_ERA = [0, 0, 0, 1, 1, 2, 3, 3, 4, 4, 5, 5, 6, 6, 7, 7, 8, 8, 9, 9];
export const tierEra = (tier: number) => TIER_ERA[Math.min(tier, TIER_ERA.length - 1)];
export const MAX_TIER = TIER_ERA.length - 1;

// ——— Tecnologie ———
export interface TechDef {
  id: string; nome: string; ramo: 'civile' | 'militare'; tier: number; req: string[]; descr?: string;
  eff: Mods; sblocca?: { edifici?: Edificio[]; unita?: UnitType[]; tattiche?: Tattica[]; governi?: string[]; navi?: string[] };
}
const COST = [60, 110, 170, 260, 380, 540, 760, 1050, 1400, 1800, 2300, 2900, 3600, 4400, 5300, 6300, 7400, 8600, 10000, 11500];
export const techCost = (t: TechDef) => COST[t.tier];
const C = (id: string, nome: string, tier: number, req: string[], eff: Mods, sblocca?: TechDef['sblocca'], descr?: string): TechDef => ({ id, nome, ramo: 'civile', tier, req, eff, sblocca, descr });
const M = (id: string, nome: string, tier: number, req: string[], eff: Mods, sblocca?: TechDef['sblocca'], descr?: string): TechDef => ({ id, nome, ramo: 'militare', tier, req, eff, sblocca, descr });

export const TECHS: TechDef[] = [
  // ——— civile ———
  C('scrittura', 'Scrittura alfabetica', 0, [], { sapere: 0.1 }),
  C('monetazione', 'Monetazione', 0, [], { tasse: 0.1 }),
  C('irrigazione', 'Irrigazione', 0, [], { crescita: 0.25 }),
  C('culto', 'Culti civici', 0, [], { stabilita: 3, malcontento: -2 }),
  C('navigazione', 'Navigazione costiera', 0, [], { commercio: 0.1, navale: 0.05 }),
  C('filosofia', 'Filosofia', 1, ['scrittura'], { sapere: 0.15 }),
  C('diritto', 'Diritto', 1, ['scrittura'], { stabilita: 4, malcontento: -3 }, { edifici: ['foro'] }),
  C('architettura', 'Architettura', 1, ['monetazione'], { costoEdifici: -0.15, tempoEdifici: -0.2 }),
  C('mercati', 'Mercati regolati', 1, ['monetazione'], { commercio: 0.15, tasse: 0.05 }),
  C('rotazione', 'Rotazione delle colture', 1, ['irrigazione'], { crescita: 0.2, beni: 0.1 }, { edifici: ['granaio'] }),
  C('sacerdozio', 'Sacerdozio organizzato', 1, ['culto'], { malcontento: -4 }, { governi: ['teocrazia'] }),
  C('cartografia', 'Cartografia', 1, ['navigazione'], { movimento: 0.05, navale: 0.05 }),
  C('matematica', 'Matematica', 2, ['filosofia'], { sapere: 0.15 }),
  C('retorica', 'Retorica e assemblee', 2, ['filosofia', 'diritto'], { diplomazia: 10 }, { governi: ['oligarchia', 'repubblica'] }),
  C('acquedotti', 'Acquedotti', 2, ['architettura'], { popMax: 0.1 }, { edifici: ['acquedotto'] }),
  C('strade', 'Strade lastricate', 2, ['architettura'], { movimento: 0.15, rifornimento: 0.1 }),
  C('banca', 'Banchieri e prestiti', 2, ['mercati'], { tasse: 0.1 }),
  C('aratro_ferro', 'Aratro in ferro', 2, ['rotazione'], { beni: 0.15, crescita: 0.1 }),
  C('calendario', 'Calendario astronomico', 2, ['culto', 'scrittura'], { stabilita: 2, crescita: 0.05 }),
  C('amministrazione', 'Amministrazione provinciale', 3, ['diritto', 'retorica'], { straniero: -0.4 }),
  C('scienza', 'Scienza ellenistica', 3, ['matematica'], { sapere: 0.25 }, undefined, '+1 livello massimo delle biblioteche'),
  C('ingegneria', 'Ingegneria', 3, ['acquedotti', 'matematica'], { costoEdifici: -0.1, assedio: 0.1 }),
  C('commercio_lungo', 'Commercio a lunga distanza', 3, ['banca', 'cartografia'], { commercio: 0.2 }),
  C('medicina', 'Medicina', 3, ['filosofia', 'irrigazione'], { crescita: 0.1, attrito: -0.15 }),
  C('censimento', 'Censimento', 3, ['diritto', 'calendario'], { tasse: 0.08, manodopera: 0.1 }),
  C('burocrazia', 'Burocrazia imperiale', 4, ['amministrazione', 'censimento'], { tasse: 0.1, stabilita: 3 }, { governi: ['impero'] }),
  C('astronomia', 'Astronomia', 4, ['scienza', 'calendario'], { navale: 0.1, sapere: 0.1 }),
  C('diritto_civile', 'Diritto civile', 4, ['amministrazione'], { malcontento: -5, stabilita: 3 }),
  C('moneta_argento', 'Moneta d’argento unificata', 4, ['commercio_lungo'], { tasse: 0.1, commercio: 0.1 }),
  C('idraulica', 'Idraulica', 4, ['ingegneria'], { popMax: 0.15, crescita: 0.1 }),
  C('storiografia', 'Storiografia', 4, ['scienza'], { prestigio: 10, stabilita: 2 }),
  C('codice', 'Codice delle leggi', 5, ['diritto_civile', 'burocrazia'], { stabilita: 5, straniero: -0.2 }),
  C('carta', 'Carta', 5, ['astronomia'], { sapere: 0.2 }),
  C('grandi_opere', 'Grandi opere pubbliche', 5, ['idraulica', 'ingegneria'], { tempoEdifici: -0.25 }),
  C('gilde', 'Corporazioni di mestiere', 5, ['moneta_argento'], { beni: 0.2, commercio: 0.1 }),
  C('diplomazia_perm', 'Ambasciate permanenti', 5, ['storiografia', 'retorica'], { diplomazia: 20 }),
  C('feudalesimo', 'Vassallaggio terriero', 6, ['codice'], { manodopera: 0.2, tasse: -0.05 }),
  C('monasteri', 'Monasteri e scriptoria', 6, ['carta'], { sapere: 0.15, malcontento: -3 }),
  C('mulino', 'Mulino ad acqua', 6, ['grandi_opere'], { beni: 0.25, crescita: 0.1 }),
  C('nav_altura', 'Navigazione d’altura', 6, ['astronomia', 'cartografia'], { navale: 0.15, commercio: 0.15 }),
  C('aratro_pesante', 'Aratro pesante', 7, ['mulino'], { crescita: 0.2, popMax: 0.15 }),
  C('scolastica', 'Scuole cattedrali', 7, ['monasteri'], { sapere: 0.25 }),
  C('lettere_cambio', 'Lettere di cambio', 7, ['gilde'], { commercio: 0.2, tasse: 0.05 }),
  C('bussola', 'Bussola', 7, ['nav_altura'], { navale: 0.1, movimento: 0.05 }),
  // ——— militare ———
  M('bronzo', 'Armature di bronzo', 0, [], { difesa: { pesante: 0.05 } }),
  M('arco_composito', 'Arco composito', 0, [], { tiro: { tiratori: 0.15 } }),
  M('equitazione', 'Equitazione', 0, [], { urto: { cavalleria: 0.1 } }),
  M('palizzate', 'Palizzate e terrapieni', 0, [], { fortezza: 0.15 }),
  M('trireme', 'Trireme', 0, [], { navale: 0.1 }),
  M('ferro', 'Lavorazione del ferro', 1, ['bronzo'], { urto: { pesante: 0.08, leggera: 0.08 }, difesa: { pesante: 0.08 } }, { edifici: ['fucine'] }),
  M('falange', 'Formazione serrata', 1, ['bronzo'], { difesa: { pesante: 0.15 } }),
  M('tiro_coordinato', 'Tiro coordinato', 1, ['arco_composito'], { tiro: { tiratori: 0.1 } }, { tattiche: ['schermaglia'] }),
  M('cavalleria_pesante', 'Cavalleria corazzata', 1, ['equitazione'], { urto: { cavalleria: 0.1 } }, { unita: ['catafratti'] }),
  M('mura_pietra', 'Mura in pietra', 1, ['palizzate'], { fortezza: 0.25 }),
  M('quinquereme', 'Quinquereme', 1, ['trireme'], {}, { navi: ['quinqueremi'] }),
  M('manipolo', 'Tattiche manipolari', 2, ['ferro', 'falange'], { morale: 0.08 }, undefined, 'Dimezza le penalità del terreno per la fanteria pesante'),
  M('tattica_ali', 'Tattica delle ali', 2, ['cavalleria_pesante'], { urto: { cavalleria: 0.05 } }, { tattiche: ['accerchiamento'] }),
  M('assedio', 'Ingegneria d’assedio', 2, ['mura_pietra'], { assedio: 0.3 }, { unita: ['macchine'] }),
  M('corvo', 'Corvo d’abbordaggio', 2, ['quinquereme'], { navale: 0.35 }),
  M('logistica', 'Logistica', 2, ['palizzate'], { rifornimento: 0.4, attrito: -0.2 }),
  M('elefanti', 'Elefanti da guerra', 2, ['cavalleria_pesante'], {}, { unita: ['elefanti'] }),
  M('finta_ritirata', 'Finta ritirata', 3, ['tattica_ali'], {}, { tattiche: ['finta'] }),
  M('acciaio', 'Acciaio temprato', 3, ['manipolo'], { urto: { pesante: 0.12 }, difesa: { pesante: 0.12 } }),
  M('leva', 'Leva professionale', 3, ['manipolo', 'logistica'], { manodopera: 0.25, morale: 0.05 }),
  M('torsione', 'Catapulte a torsione', 3, ['assedio'], { assedio: 0.25, tiro: { macchine: 0.3 } }),
  M('scuola_ufficiali', 'Scuola degli ufficiali', 3, ['tattica_ali', 'logistica'], { generale: 1 }),
  M('flotta_perm', 'Flotta permanente', 3, ['corvo'], { navale: 0.1 }),
  M('esercito_prof', 'Esercito professionale', 4, ['leva', 'acciaio'], { morale: 0.1, mantenimento: -0.1 }),
  M('castra', 'Accampamenti fortificati', 4, ['logistica', 'mura_pietra'], { attrito: -0.25, rifornimento: 0.2 }),
  M('fortezze_confine', 'Fortezze di confine', 4, ['torsione'], { fortezza: 0.3 }),
  M('balestra', 'Balestra', 4, ['tiro_coordinato', 'acciaio'], { tiro: { tiratori: 0.25 } }),
  M('cav_corazzata', 'Catafratti', 4, ['cavalleria_pesante', 'acciaio'], { urto: { catafratti: 0.15 }, difesa: { catafratti: 0.15 } }),
  M('arcieri_cavallo', 'Arcieri a cavallo', 5, ['cav_corazzata', 'arco_composito'], { tiro: { cavalleria: 0.4 } }),
  M('legioni_rif', 'Legioni riformate', 5, ['esercito_prof'], { urto: { pesante: 0.1 }, morale: 0.05 }),
  M('genieri', 'Genio militare', 5, ['fortezze_confine'], { assedio: 0.25, movimento: 0.05 }),
  M('spionaggio', 'Servizio di informazioni', 5, ['scuola_ufficiali'], { generale: 1 }),
  M('staffa', 'Staffa', 6, ['arcieri_cavallo'], { urto: { cavalleria: 0.2, catafratti: 0.15 } }),
  M('trabucco', 'Trabucco', 6, ['genieri'], { assedio: 0.4 }),
  M('castelli', 'Castelli', 6, ['fortezze_confine'], { fortezza: 0.4 }),
  M('dromone', 'Dromone', 6, ['flotta_perm'], { navale: 0.2 }),
  M('fuoco_greco', 'Fuoco greco', 7, ['dromone'], { navale: 0.3 }),
  M('cav_feudale', 'Cavalleria feudale', 7, ['staffa'], { urto: { catafratti: 0.25 } }),
  M('picche', 'Quadrati di picchieri', 7, ['legioni_rif'], { difesa: { pesante: 0.2 } }),
  M('arco_lungo', 'Arco lungo', 7, ['balestra'], { tiro: { tiratori: 0.2 } }),

  // ——— Basso Medioevo (8-9) ———
  C('universita', 'Università', 8, ['scolastica'], { sapere: 0.25 }),
  C('banche_mercantili', 'Banche mercantili', 8, ['lettere_cambio'], { commercio: 0.15, tasse: 0.08 }),
  C('comuni', 'Comuni e statuti cittadini', 8, ['codice', 'gilde'], { stabilita: 3, tasse: 0.05 }, { governi: ['repubblica', 'oligarchia'] }),
  C('tre_campi', 'Rotazione triennale', 8, ['aratro_pesante'], { crescita: 0.15, beni: 0.1 }),
  C('partita_doppia', 'Partita doppia', 9, ['banche_mercantili'], { tasse: 0.1, mantenimento: -0.05 }),
  C('portolani', 'Portolani e carte nautiche', 8, ['bussola'], { navale: 0.1, commercio: 0.1, movimento: 0.05 }),
  C('nav_oceanica', 'Navigazione oceanica', 9, ['portolani'], { navale: 0.15, commercio: 0.1 }, undefined, 'Caravelle e astrolabio: permette di attraversare gli oceani e fondare colonie oltremare'),
  C('stato_centrale', 'Monarchia centralizzata', 9, ['comuni', 'feudalesimo'], { tasse: 0.1, stabilita: 3, straniero: -0.15 }),
  M('polvere', 'Polvere da sparo', 8, ['trabucco'], { assedio: 0.3, tiro: { macchine: 0.4 } }),
  M('armatura_piastre', 'Armatura a piastre', 8, ['cav_feudale'], { difesa: { catafratti: 0.25, pesante: 0.1 } }),
  M('svizzeri', 'Fanterie a quadrato', 8, ['picche'], { difesa: { pesante: 0.2 }, morale: 0.05 }),
  M('bombarde', 'Bombarde', 9, ['polvere'], { assedio: 0.4, tiro: { macchine: 0.3 } }),
  M('archibugio', 'Archibugio', 9, ['polvere', 'arco_lungo'], { tiro: { tiratori: 0.3 } }),
  M('caracca', 'Caracca', 9, ['fuoco_greco'], { navale: 0.25 }),
  // ——— Rinascimento (10-11) ———
  C('stampa', 'Stampa a caratteri mobili', 10, ['universita', 'carta'], { sapere: 0.3, stabilita: 1 }),
  C('umanesimo', 'Umanesimo', 11, ['stampa'], { prestigio: 15, diplomazia: 10 }),
  C('compagnie_commercio', 'Compagnie commerciali', 10, ['partita_doppia', 'nav_oceanica'], { commercio: 0.25 }),
  C('colonie', 'Amministrazione coloniale', 10, ['nav_oceanica', 'stato_centrale'], { straniero: -0.25, tasse: 0.05 }, undefined, 'Le colonie costano e durano meno'),
  C('metodo_scientifico', 'Metodo scientifico', 11, ['stampa', 'portolani'], { sapere: 0.35 }),
  C('borsa', 'Borsa valori', 11, ['compagnie_commercio'], { tasse: 0.1, commercio: 0.15 }),
  C('ambasciate', 'Diplomazia moderna', 12, ['umanesimo', 'diplomazia_perm'], { diplomazia: 20 }),
  M('tercio', 'Tercio', 10, ['svizzeri', 'archibugio'], { urto: { pesante: 0.15 }, difesa: { pesante: 0.15 }, tiro: { pesante: 0.3 } }),
  M('fortezza_bastioni', 'Fortezze a bastioni', 10, ['bombarde', 'castelli'], { fortezza: 0.5 }),
  M('galeone', 'Galeone', 10, ['caracca', 'nav_oceanica'], { navale: 0.3 }),
  M('moschetto', 'Moschetto', 11, ['tercio'], { tiro: { tiratori: 0.3, pesante: 0.2 } }),
  M('artiglieria_campo', 'Artiglieria da campo', 11, ['bombarde'], { tiro: { macchine: 0.5 } }),
  M('dragoni', 'Dragoni', 11, ['archibugio', 'armatura_piastre'], { tiro: { cavalleria: 0.3 }, urto: { cavalleria: 0.1 } }),
  // ——— Età moderna (12-13) ———
  C('assolutismo', 'Assolutismo', 12, ['stato_centrale', 'borsa'], { tasse: 0.1, stabilita: 4 }, { governi: ['impero'] }),
  C('rivoluzione_agricola', 'Rivoluzione agricola', 12, ['tre_campi', 'metodo_scientifico'], { crescita: 0.3, popMax: 0.2, beni: 0.15 }),
  C('illuminismo', 'Illuminismo', 12, ['metodo_scientifico', 'umanesimo'], { sapere: 0.3, malcontento: -3 }),
  C('banca_centrale', 'Banca centrale', 13, ['borsa', 'assolutismo'], { tasse: 0.12, mantenimento: -0.05 }),
  C('costituzione', 'Costituzione', 13, ['illuminismo'], { stabilita: 5, straniero: -0.2 }, { governi: ['repubblica'] }),
  M('fucile_baionetta', 'Fucile e baionetta', 12, ['moschetto'], { urto: { pesante: 0.2 }, tiro: { pesante: 0.2, tiratori: 0.2 } }),
  M('vascello_linea', 'Vascello di linea', 12, ['galeone'], { navale: 0.4 }),
  M('stato_maggiore', 'Stato maggiore', 13, ['spionaggio', 'artiglieria_campo'], { generale: 1, morale: 0.08 }),
  M('leva_massa', 'Leva di massa', 13, ['fucile_baionetta', 'leva'], { manodopera: 0.5, costoUnita: -0.1 }),
  // ——— Età industriale (14-15) ———
  C('vapore', 'Macchina a vapore', 14, ['rivoluzione_agricola', 'illuminismo'], { beni: 0.35, commercio: 0.1 }),
  C('ferrovie', 'Ferrovie', 15, ['vapore'], { movimento: 0.3, rifornimento: 0.3, commercio: 0.15 }),
  C('vaccini', 'Vaccini e igiene', 15, ['illuminismo', 'medicina'], { crescita: 0.3, popMax: 0.3, attrito: -0.2 }),
  C('telegrafo', 'Telegrafo', 15, ['vapore'], { stabilita: 3, diplomazia: 10, generale: 1 }),
  C('istruzione', 'Istruzione pubblica', 14, ['costituzione', 'stampa'], { sapere: 0.35, malcontento: -2 }),
  M('fucile_retrocarica', 'Fucile a retrocarica', 15, ['fucile_baionetta', 'vapore'], { tiro: { pesante: 0.35, tiratori: 0.3, leggera: 0.3 } }),
  M('corazzata', 'Corazzata a vapore', 15, ['vascello_linea', 'vapore'], { navale: 0.6 }),
  M('mitragliatrice', 'Mitragliatrice', 16, ['fucile_retrocarica'], { tiro: { tiratori: 0.6 }, difesa: { pesante: 0.3 } }),
  M('artiglieria_pesante', 'Artiglieria pesante', 16, ['artiglieria_campo', 'ferrovie'], { tiro: { macchine: 0.6 }, assedio: 0.5 }),
  // ——— Età contemporanea (16-17) ———
  C('elettricita', 'Elettricità', 16, ['telegrafo'], { beni: 0.3, sapere: 0.2 }),
  C('petrolio', 'Petrolio e motore a scoppio', 16, ['ferrovie'], { movimento: 0.25, beni: 0.2 }),
  C('stato_sociale', 'Stato sociale', 16, ['istruzione', 'vaccini'], { malcontento: -8, stabilita: 5, tasse: -0.05 }),
  C('antibiotici', 'Antibiotici', 17, ['vaccini', 'elettricita'], { crescita: 0.3, popMax: 0.4, attrito: -0.3 }),
  C('radio', 'Radio e propaganda', 17, ['elettricita'], { stabilita: 4, morale: 0.05 }),
  M('carro_armato', 'Carro armato', 17, ['petrolio', 'mitragliatrice'], { urto: { catafratti: 0.8 }, difesa: { catafratti: 0.8 } }),
  M('aviazione', 'Aviazione militare', 17, ['petrolio'], { tiro: { macchine: 0.5 }, generale: 1 }),
  M('portaerei', 'Portaerei', 18, ['corazzata', 'aviazione'], { navale: 0.8 }),
  M('guerra_lampo', 'Guerra di movimento', 18, ['carro_armato', 'radio'], { movimento: 0.25, urto: { cavalleria: 0.5, catafratti: 0.3 } }),
  M('atomica', 'Bomba atomica', 18, ['aviazione', 'elettricita'], { prestigio: 40, diplomazia: -15, morale: 0.1 }, undefined, 'Deterrenza: le altre potenze esitano ad attaccare'),
  // ——— Era dell'informazione (18-19) ———
  C('computer', 'Computer', 18, ['elettricita', 'istruzione'], { sapere: 0.4, tasse: 0.05 }),
  C('rivoluzione_verde', 'Rivoluzione verde', 18, ['antibiotici', 'petrolio'], { crescita: 0.3, beni: 0.3, popMax: 0.3 }),
  C('globalizzazione', 'Globalizzazione', 19, ['computer', 'banca_centrale'], { commercio: 0.4 }),
  C('internet', 'Internet', 19, ['computer'], { sapere: 0.5, commercio: 0.2, stabilita: -2 }),
  C('energie_rinnovabili', 'Energie rinnovabili', 19, ['rivoluzione_verde', 'computer'], { beni: 0.3, stabilita: 3 }),
  C('intelligenza_artificiale', 'Intelligenza artificiale', 19, ['computer', 'metodo_scientifico'], { sapere: 0.6, tasse: 0.1 }),
  M('missili', 'Missili guidati', 19, ['atomica', 'computer'], { tiro: { macchine: 0.8, tiratori: 0.4 } }),
  M('elicotteri', 'Elicotteri d’assalto', 19, ['guerra_lampo', 'aviazione'], { urto: { cavalleria: 0.6 }, movimento: 0.15 }),
  M('forze_speciali', 'Forze speciali', 19, ['stato_maggiore', 'guerra_lampo'], { urto: { leggera: 0.6 }, morale: 0.1 }),
  M('satelliti', 'Satelliti e radar', 19, ['atomica', 'computer'], { generale: 2, navale: 0.3 }, undefined, 'In futuro: amplierà il raggio di vista delle truppe'),
  M('droni', 'Droni', 19, ['computer', 'aviazione'], { tiro: { macchine: 0.6, tiratori: 0.3 }, attrito: -0.2 }),
];
export const TECH: Record<string, TechDef> = Object.fromEntries(TECHS.map((t) => [t.id, t]));
export const BASE_TACTICS: Tattica[] = ['assalto', 'difesa'];

// tecnologie iniziali per livello di sviluppo
export const START_LEVEL: Record<string, number> = {
  ellenistica: 3, punica: 3, egizia: 3, iranica: 2, semitica: 3, anatolica: 2, armena: 2, italica: 2, cinese: 3, indiana: 3, dravidica: 2,
  sudarabica: 2, kushita: 2, caucasica: 1, celtica: 1, galata: 1, iberica: 1, celtiberica: 1, lusitana: 1, aquitana: 1, illirica: 1, tracia: 1, dacica: 1,
  nomade: 1, sarmatica: 1, africana: 1, araba: 1, coreana: 2, tibetana: 1, etiope: 1, mesoamericana: 1, andina: 1,
};

// ——— Governi ———
export interface GovDef { nome: string; succ: 'ereditaria' | 'elettiva' | 'vita' | 'tribale'; mandato?: number; descr: string; mods: Mods; req?: { tech?: string; province?: number } ; titolo: string }
export const GOVERNI: Record<string, GovDef> = {
  monarchia: { nome: 'Monarchia', titolo: 'Sovrano', succ: 'ereditaria', descr: 'Il trono passa all’erede designato. Stabile, ma esposta alle crisi di successione.', mods: { stabilita: 3 } },
  impero: { nome: 'Impero', titolo: 'Imperatore', succ: 'ereditaria', descr: 'Un sovrano assoluto governa popoli diversi con una burocrazia centrale.', mods: { tasse: 0.1, straniero: -0.25, prestigio: 10, stabilita: -2 }, req: { tech: 'burocrazia', province: 15 } },
  tirannide: { nome: 'Tirannide', titolo: 'Tiranno', succ: 'ereditaria', descr: 'Potere personale appoggiato sull’esercito. Forte in guerra, fragile in pace.', mods: { manodopera: 0.1, morale: 0.05, stabilita: -5, malcontento: 3 } },
  repubblica: { nome: 'Repubblica', titolo: 'Console', succ: 'elettiva', mandato: 360, descr: 'Magistrati eletti ogni anno. Favorisce il sapere e il commercio.', mods: { sapere: 0.1, commercio: 0.1, manodopera: -0.05, stabilita: 2 } },
  oligarchia: { nome: 'Oligarchia mercantile', titolo: 'Sufeta', succ: 'elettiva', mandato: 720, descr: 'Le grandi famiglie si spartiscono il potere. Ricca, ma il popolo mormora.', mods: { commercio: 0.2, tasse: 0.05, malcontento: 3 }, req: { tech: 'retorica' } },
  teocrazia: { nome: 'Teocrazia', titolo: 'Sommo sacerdote', succ: 'vita', descr: 'Il clero governa: il capo è eletto a vita dal collegio sacerdotale.', mods: { malcontento: -6, stabilita: 4, sapere: -0.1 }, req: { tech: 'sacerdozio' } },
  lega: { nome: 'Lega di città', titolo: 'Stratego', succ: 'elettiva', mandato: 360, descr: 'Una federazione di città con uno stratego eletto ogni anno.', mods: { commercio: 0.1, manodopera: -0.05, diplomazia: 10 } },
  tribale: { nome: 'Confederazione tribale', titolo: 'Capo', succ: 'tribale', descr: 'I clan scelgono il capo più forte. Molti guerrieri, poche entrate.', mods: { manodopera: 0.3, tasse: -0.3, sapere: -0.25 } },
};

// titoli dei capi di Stato nell'età moderna
const TITOLI_MODERNI: Record<string, string> = { repubblica: 'Gonfaloniere', oligarchia: 'Doge', lega: 'Landamano', teocrazia: 'Pontefice', tribale: 'Khan', tirannide: 'Signore' };
export function govTitle(gov: string, scenario?: string) {
  if (scenario === '1490' && TITOLI_MODERNI[gov]) return TITOLI_MODERNI[gov];
  return GOVERNI[gov]?.titolo ?? 'Capo';
}

// ——— Leggi ———
export interface LawOpt { nome: string; descr: string; mods: Mods }
export const LEGGI: Record<string, { nome: string; opzioni: Record<string, LawOpt>; default: string }> = {
  leva: {
    nome: 'Reclutamento', default: 'ordinaria', opzioni: {
      volontaria: { nome: 'Volontari', descr: 'Solo chi vuole combatte.', mods: { manodopera: -0.25, stabilita: 3 } },
      ordinaria: { nome: 'Leva dei possidenti', descr: 'I cittadini con beni servono in guerra.', mods: {} },
      obbligatoria: { nome: 'Leva generale', descr: 'Tutti gli uomini abili alle armi.', mods: { manodopera: 0.4, stabilita: -6, malcontento: 4 } },
      mercenari: { nome: 'Mercenari', descr: 'Soldati a pagamento: costano molto, ma risparmiano i cittadini.', mods: { costoUnita: 0.6, manodopera: 0.6, mantenimento: 0.3, morale: -0.05 } },
    },
  },
  commercio: {
    nome: 'Commercio', default: 'regolato', opzioni: {
      libero: { nome: 'Libero scambio', descr: 'Porti aperti a tutti.', mods: { commercio: 0.2, tasse: -0.03 } },
      regolato: { nome: 'Commercio regolato', descr: 'Dazi moderati.', mods: {} },
      protezionismo: { nome: 'Monopoli di Stato', descr: 'Lo Stato controlla i traffici.', mods: { tasse: 0.06, commercio: -0.15 } },
    },
  },
  religione: {
    nome: 'Religione', default: 'tradizione', opzioni: {
      tolleranza: { nome: 'Tolleranza', descr: 'Tutti i culti sono rispettati.', mods: { straniero: -0.3, stabilita: -2 } },
      tradizione: { nome: 'Culti tradizionali', descr: 'Si onorano gli dèi degli antenati.', mods: {} },
      culto_stato: { nome: 'Culto di Stato', descr: 'Un solo culto ufficiale, celebrato dallo Stato.', mods: { stabilita: 5, straniero: 0.25 } },
    },
  },
  terra: {
    nome: 'Proprietà della terra', default: 'mista', opzioni: {
      latifondo: { nome: 'Latifondi', descr: 'Grandi tenute dei nobili.', mods: { tasse: 0.1, crescita: -0.2, stabilita: -2 } },
      mista: { nome: 'Proprietà mista', descr: 'Equilibrio tra nobili e contadini.', mods: {} },
      piccola: { nome: 'Piccola proprietà', descr: 'Terre ai coltivatori-soldati.', mods: { crescita: 0.2, manodopera: 0.1, tasse: -0.06 } },
    },
  },
  giustizia: {
    nome: 'Giustizia', default: 'consuetudine', opzioni: {
      clemente: { nome: 'Clemenza', descr: 'Pene miti, ampie amnistie.', mods: { stabilita: 2, malcontento: 2 } },
      consuetudine: { nome: 'Diritto consuetudinario', descr: 'Le vecchie usanze.', mods: {} },
      severa: { nome: 'Pugno di ferro', descr: 'Punizioni esemplari contro ogni disordine.', mods: { malcontento: -6, diplomazia: -10, stabilita: -2 } },
    },
  },
};

// ——— Beni ———
export type Bene = 'grano' | 'bestiame' | 'ferro' | 'legname' | 'pietra' | 'lusso';
export const BENI: Record<Bene, { nome: string; prezzo: number; descr: string }> = {
  grano: { nome: 'Grano', prezzo: 0.6, descr: 'Sfama popolazione ed eserciti. Senza grano: carestia.' },
  bestiame: { nome: 'Cavalli e bestiame', prezzo: 1.0, descr: 'Serve per reclutare la cavalleria.' },
  ferro: { nome: 'Ferro', prezzo: 1.6, descr: 'Serve per la fanteria pesante, i catafratti e le macchine.' },
  legname: { nome: 'Legname', prezzo: 0.8, descr: 'Serve per le navi e gli edifici.' },
  pietra: { nome: 'Pietra', prezzo: 0.7, descr: 'Serve per mura, templi, fori e acquedotti.' },
  lusso: { nome: 'Beni di lusso', prezzo: 2.6, descr: 'Vino, olio, spezie, incenso, seta: commercio e stabilità.' },
};
export const BENI_LIST = Object.keys(BENI) as Bene[];
// beni richiesti per 1000 uomini reclutati
export const BENI_UNITA: Partial<Record<UnitType, Partial<Record<Bene, number>>>> = {
  pesante: { ferro: 3 }, cavalleria: { bestiame: 4 }, catafratti: { ferro: 4, bestiame: 5 }, macchine: { legname: 6, ferro: 2 }, elefanti: { bestiame: 6 },
};
export const BENI_EDIFICI: Partial<Record<Edificio, Partial<Record<Bene, number>>>> = {
  mura: { pietra: 25 }, tempio: { pietra: 12 }, foro: { pietra: 20 }, acquedotto: { pietra: 25 }, biblioteca: { pietra: 8, legname: 5 },
  porto: { legname: 15 }, caserma: { legname: 8 }, mercato: { legname: 6 }, fattorie: { legname: 4 }, fucine: { pietra: 6 }, granaio: { legname: 6 },
};

// ——— Focus provinciale ———
export const FOCUS: Record<string, { nome: string; descr: string }> = {
  nessuno: { nome: 'Nessuno', descr: 'Gestione ordinaria.' },
  agricoltura: { nome: 'Agricoltura', descr: '+30% beni, +20% crescita.' },
  commercio: { nome: 'Commercio', descr: '+25% tasse e commercio.' },
  leva: { nome: 'Leva', descr: '+40% manodopera della provincia.' },
  ordine: { nome: 'Ordine pubblico', descr: '−15 malcontento, −10% tasse.' },
};

// ——— Consiglio ———
export const RUOLI: Record<string, { nome: string; stat: 'amm' | 'dip' | 'mil'; descr: string }> = {
  cancelliere: { nome: 'Cancelliere', stat: 'amm', descr: '+1,5% tasse e +0,6 stabilità per punto di amministrazione' },
  tesoriere: { nome: 'Tesoriere', stat: 'amm', descr: '+3% commercio e −1,5% costi degli edifici per punto' },
  maresciallo: { nome: 'Maresciallo', stat: 'mil', descr: '+1,5% morale e +3% manodopera per punto militare' },
  sacerdote: { nome: 'Gran sacerdote', stat: 'dip', descr: '−0,8 malcontento e +3% sapere per punto di diplomazia' },
};
export function councilMods(ruolo: string, v: number): Mods {
  if (ruolo === 'cancelliere') return { tasse: 0.015 * v, stabilita: 0.6 * v };
  if (ruolo === 'tesoriere') return { commercio: 0.03 * v, costoEdifici: -0.015 * v };
  if (ruolo === 'maresciallo') return { morale: 0.015 * v, manodopera: 0.03 * v };
  return { malcontento: -0.8 * v, sapere: 0.03 * v };
}
