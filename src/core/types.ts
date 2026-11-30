import type { Edificio, ShipType, Tattica, Terreno, UnitType } from './defs';
import type { Bene } from './content';

export type Units = Partial<Record<UnitType, number>>; // uomini per tipo
export type Ships = Partial<Record<ShipType, number>>;

export interface Persona {
  nome: string;
  eta: number; // anni
  tratti: string[];
  amm: number; dip: number; mil: number; // 0..6
}

export interface Generale {
  id: number;
  nome: string;
  abilita: number; // 1..6
  tratto?: 'aggiratore' | 'assediatore' | 'veloce' | 'carismatico' | 'cauto';
  eta: number;
  esperienza?: number;
  sovrano?: boolean; // è il sovrano in persona
}

export interface Province {
  id: string;
  nome: string;
  citta: string;
  owner: string;
  controller: string;
  cultura: string;
  pop: number; // migliaia
  popMax: number;
  malcontento: number; // 0..100
  edifici: Partial<Record<Edificio, number>>;
  cantiere?: { e: Edificio; giorni: number };
  addestramento?: { owner: string; units: Units; giorni: number }[];
  cantiereNavale?: { owner: string; ships: Ships; giorni: number }[];
  terreno: Terreno;
  costiera: boolean;
  capitale: boolean;
  guarnigione: number; // uomini
  assedio?: Assedio;
  rivendicazioni: string[]; // nazioni che la reclamano
  occupataDa?: number; // giorno di inizio occupazione
  bene: Bene;
  focus: string;
  focusDa?: number;
  colonia?: { owner: string; giorni: number };
}

export interface Assedio {
  assediante: string;
  progresso: number; // 0..100
  giorni: number;
}

export interface Army {
  id: number;
  owner: string;
  nome: string;
  kind: 'terra' | 'mare';
  loc: string; // id provincia o mare
  units: Units;
  organico: Units; // effettivi a pieno organico (rinforzi)
  ships: Ships;
  morale: number; // 0..1
  generale: Generale | null;
  path: string[]; // prossimi nodi
  progress: number; // giorni percorsi sull'arco corrente
  edgeDays: number; // durata dell'arco corrente
  tattica: Tattica | 'auto';
  battaglia?: number;
  ritirata: number; // giorni rimanenti di ritirata (non ingaggiabile)
  assalto?: boolean;
  ribelli?: string; // provincia d'origine della rivolta
  piano?: { verso: string; fino: number; ritiro?: boolean }; // IA: obiettivo mantenuto per un po' (niente andirivieni)
}

export interface BattleSide {
  nazione: string; // leader del lato
  armate: number[];
  tattica: Tattica;
  iniziale: number;
  perdite: number;
  moraleIniz: number;
}

export interface Battle {
  id: number;
  loc: string;
  navale: boolean;
  giorno: number;
  inizio: number;
  a: BattleSide; // attaccante
  d: BattleSide; // difensore
  fiume?: string;
  log: string[];
  fase: string;
  ultimo?: { a: number; d: number; moraleA: number; moraleD: number };
}

export interface War {
  id: number;
  nome: string;
  att: string[];
  dif: string[];
  inizio: number;
  punteggioBattaglie: number; // positivo = attaccanti
}

export interface Nation {
  id: string;
  nome: string;
  colore: string;
  governo: string;
  cultura: string;
  capitale: string;
  dinastia: string;
  sovrano: Persona;
  erede: Persona | null;
  regnanti: Record<string, number>; // contatore dei nomi regali
  oro: number;
  sapere: number;
  stabilita: number;
  manodopera: number;
  stanchezza: number;
  tasse: 0 | 1 | 2;
  tech: string[];
  ricerca: string | null; // ricerca civile
  ricercaM: string | null; // ricerca militare
  progC: number; progM: number;
  quotaMil: number; // quota del sapere alla ricerca militare (0..1)
  leggi: Record<string, string>;
  leggiDa: Record<string, number>;
  riformaDa?: number;
  consiglio: Record<string, Persona | null>;
  candidati?: { giorno: number; per: Record<string, Persona[]> };
  famiglia: Persona[];
  beni: Record<Bene, number>;
  flussi?: Record<Bene, { prod: number; cons: number; scambio: number }>;
  libera?: boolean;
  opinione: Record<string, number>;
  alleati: string[];
  signore: string | null;
  tregue: Record<string, number>; // giorno di scadenza
  generali: Generale[];
  prestigio: number;
  viva: boolean;
  elefanti: boolean;
  elezione?: number; // giorno della prossima elezione (repubbliche)
  ultimaDichiarazione?: number;
  ribelle?: boolean;
  bilancio?: { entrate: number; uscite: number; sapere: number; manodoperaMax: number };
  autoScambi?: boolean; // vende le eccedenze e compra ciò che manca da solo
  scambiMese?: { entrate: number; uscite: number }; // mercato: mese in corso
  scambiUltimo?: { entrate: number; uscite: number }; // mercato: mese scorso
}

export interface Offerta {
  id: number;
  nazione: string;
  tipo: 'vendita' | 'acquisto';
  bene: Bene;
  qta: number; // quantità ancora da scambiare
  iniziale: number;
  prezzo: number; // talenti per unità
  giorno: number;
  auto?: boolean; // offerta automatica dell'amministrazione
}
export interface Mercato {
  prezzi: Record<Bene, number>;
  storico: Record<Bene, number[]>; // un prezzo al mese
  offerte: Offerta[];
  scambi: { giorno: number; bene: Bene; qta: number; prezzo: number; da: string; a: string }[];
  volume: Record<Bene, number>; // volume del mese
}

export interface GameEvent {
  id: number;
  tipo: 'pace' | 'alleanza' | 'elezione' | 'info' | 'vassallo';
  titolo: string;
  testo: string;
  scelte: { testo: string; azione: string; dati?: unknown }[];
  per: string; // nazione destinataria
}

export interface LogEntry { giorno: number; testo: string; tipo: 'guerra' | 'battaglia' | 'diplomazia' | 'dinastia' | 'economia' | 'rivolta' | 'info'; luogo?: string; nazioni?: string[] }

export interface GameState {
  giorno: number;
  seed: number;
  giocatore: string;
  province: Record<string, Province>;
  nazioni: Record<string, Nation>;
  armate: Army[];
  battaglie: Battle[];
  guerre: War[];
  eventi: GameEvent[];
  log: LogEntry[];
  nextId: number;
  guerreFuture: { giorno: number; nome: string; att: string[]; dif: string[]; avvisato?: boolean }[];
  mercato?: Mercato;
  scenario?: string; // 'punica' | '1490'
  umani?: string[]; // nazioni guidate da giocatori (partita a più giocatori)
  anno0?: number; // anno d'inizio (negativo = a.C.)
  scoperte?: { america?: boolean };
  nomiMari?: Record<string, string>;
}
