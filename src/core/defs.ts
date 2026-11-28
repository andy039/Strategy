// Definizioni statiche: unità, culture, terreni, edifici, tecnologie, tattiche.

export type UnitType = 'pesante' | 'leggera' | 'tiratori' | 'cavalleria' | 'catafratti' | 'elefanti' | 'macchine';
export const UNIT_TYPES: UnitType[] = ['pesante', 'leggera', 'tiratori', 'cavalleria', 'catafratti', 'elefanti', 'macchine'];

export interface UnitStats {
  urto: number; tiro: number; difesa: number; morale: number;
  velocita: number; // km al giorno
  costo: number; mantenimento: number; // per 1000 uomini
  aggiramento: number; inseguimento: number;
  fianco: boolean; // combatte sulle ali
}

export const UNITS: Record<UnitType, UnitStats> = {
  pesante: { urto: 1.0, tiro: 0, difesa: 1.15, morale: 1.0, velocita: 20, costo: 24, mantenimento: 1.0, aggiramento: 0, inseguimento: 0.05, fianco: false },
  leggera: { urto: 0.6, tiro: 0.35, difesa: 0.7, morale: 0.85, velocita: 24, costo: 12, mantenimento: 0.5, aggiramento: 0.2, inseguimento: 0.15, fianco: false },
  tiratori: { urto: 0.3, tiro: 1.0, difesa: 0.55, morale: 0.75, velocita: 22, costo: 16, mantenimento: 0.6, aggiramento: 0, inseguimento: 0.05, fianco: false },
  cavalleria: { urto: 1.1, tiro: 0.1, difesa: 0.8, morale: 0.95, velocita: 34, costo: 40, mantenimento: 1.7, aggiramento: 1.0, inseguimento: 1.0, fianco: true },
  catafratti: { urto: 1.6, tiro: 0, difesa: 1.3, morale: 1.1, velocita: 26, costo: 65, mantenimento: 2.6, aggiramento: 0.6, inseguimento: 0.6, fianco: true },
  elefanti: { urto: 2.6, tiro: 0, difesa: 1.4, morale: 0.8, velocita: 18, costo: 80, mantenimento: 3.2, aggiramento: 0.1, inseguimento: 0.3, fianco: false },
  macchine: { urto: 0.1, tiro: 0.6, difesa: 0.4, morale: 0.6, velocita: 14, costo: 45, mantenimento: 1.6, aggiramento: 0, inseguimento: 0, fianco: false },
};

export const UNIT_GENERIC: Record<UnitType, string> = {
  pesante: 'Fanteria pesante', leggera: 'Fanteria leggera', tiratori: 'Tiratori', cavalleria: 'Cavalleria',
  catafratti: 'Cavalleria pesante', elefanti: 'Elefanti da guerra', macchine: 'Macchine d’assedio',
};

export interface CultureDef {
  gruppo: string;
  nomi: Partial<Record<UnitType, string>>;
  mod: Partial<Record<UnitType, Partial<UnitStats>>>;
  unita: UnitType[]; // reclutabili senza tecnologie speciali
  modello: Partial<Record<UnitType, number>>; // composizione preferita dall'IA
  nomiPersona: string[];
  mobilitazione: number; // frazione della popolazione mobilitabile
}

const ellenica: Omit<CultureDef, 'nomiPersona'> = {
  gruppo: 'ellenistica',
  nomi: { pesante: 'Falangiti', leggera: 'Peltasti', tiratori: 'Arcieri cretesi', cavalleria: 'Cavalleria tessala', catafratti: 'Eteri', elefanti: 'Elefanti da guerra', macchine: 'Elepoli e catapulte' },
  mod: { pesante: { urto: 1.2, difesa: 1.3, morale: 1.05 } },
  unita: ['pesante', 'leggera', 'tiratori', 'cavalleria', 'catafratti'],
  modello: { pesante: 0.5, leggera: 0.18, tiratori: 0.12, cavalleria: 0.12, catafratti: 0.08 },
  mobilitazione: 0.03,
};
const celtica: Omit<CultureDef, 'nomiPersona'> = {
  gruppo: 'celtica',
  nomi: { pesante: 'Guerrieri celti', leggera: 'Gesati', tiratori: 'Frombolieri', cavalleria: 'Cavalleria gallica', catafratti: 'Nobili a cavallo' },
  mod: { pesante: { urto: 1.25, difesa: 0.9, morale: 1.05 }, cavalleria: { urto: 1.2 } },
  unita: ['pesante', 'leggera', 'tiratori', 'cavalleria'],
  modello: { pesante: 0.55, leggera: 0.2, tiratori: 0.07, cavalleria: 0.18 },
  mobilitazione: 0.045,
};
const iberica: Omit<CultureDef, 'nomiPersona'> = {
  gruppo: 'iberica',
  nomi: { pesante: 'Scutati', leggera: 'Caetrati', tiratori: 'Frombolieri', cavalleria: 'Cavalleria iberica' },
  mod: { leggera: { urto: 0.75, difesa: 0.8 }, cavalleria: { urto: 1.15 } },
  unita: ['pesante', 'leggera', 'tiratori', 'cavalleria'],
  modello: { pesante: 0.4, leggera: 0.32, tiratori: 0.1, cavalleria: 0.18 },
  mobilitazione: 0.04,
};
const orientale: Omit<CultureDef, 'nomiPersona'> = {
  gruppo: 'orientale',
  nomi: { pesante: 'Fanteria di linea', leggera: 'Fanteria leggera', tiratori: 'Arcieri', cavalleria: 'Cavalleria', catafratti: 'Catafratti' },
  mod: { tiratori: { tiro: 1.2 } },
  unita: ['pesante', 'leggera', 'tiratori', 'cavalleria', 'catafratti'],
  modello: { pesante: 0.35, leggera: 0.2, tiratori: 0.22, cavalleria: 0.15, catafratti: 0.08 },
  mobilitazione: 0.03,
};
const nomade: Omit<CultureDef, 'nomiPersona'> = {
  gruppo: 'nomade',
  nomi: { pesante: 'Guerrieri appiedati', leggera: 'Razziatori', tiratori: 'Arcieri', cavalleria: 'Arcieri a cavallo', catafratti: 'Lancieri corazzati' },
  mod: { cavalleria: { tiro: 0.8, aggiramento: 1.4, inseguimento: 1.3 }, catafratti: { urto: 1.7 } },
  unita: ['leggera', 'tiratori', 'cavalleria', 'catafratti', 'pesante'],
  modello: { leggera: 0.15, tiratori: 0.1, cavalleria: 0.55, catafratti: 0.2 },
  mobilitazione: 0.06,
};
const libica: Omit<CultureDef, 'nomiPersona'> = {
  gruppo: 'africana',
  nomi: { pesante: 'Fanteria libica', leggera: 'Schermagliatori', tiratori: 'Giavellottisti', cavalleria: 'Cavalleria numida', elefanti: 'Elefanti nordafricani' },
  mod: { cavalleria: { urto: 0.95, tiro: 0.4, aggiramento: 1.5, inseguimento: 1.4, velocita: 40 } },
  unita: ['pesante', 'leggera', 'tiratori', 'cavalleria'],
  modello: { pesante: 0.25, leggera: 0.3, tiratori: 0.1, cavalleria: 0.35 },
  mobilitazione: 0.045,
};

export const CULTURES: Record<string, CultureDef> = {
  latina: {
    gruppo: 'italica',
    nomi: { pesante: 'Legionari', leggera: 'Veliti', tiratori: 'Frombolieri alleati', cavalleria: 'Equites', catafratti: 'Equites scelti', macchine: 'Baliste e testuggini' },
    mod: { pesante: { urto: 1.1, difesa: 1.2, morale: 1.2 }, cavalleria: { urto: 0.9 } },
    unita: ['pesante', 'leggera', 'tiratori', 'cavalleria'],
    modello: { pesante: 0.62, leggera: 0.2, tiratori: 0.06, cavalleria: 0.12 },
    nomiPersona: ['Marco', 'Lucio', 'Gaio', 'Publio', 'Quinto', 'Tiberio', 'Gneo', 'Aulo', 'Servio', 'Manio', 'Spurio', 'Tito', 'Decimo'],
    mobilitazione: 0.05,
  },
  italica: {
    gruppo: 'italica',
    nomi: { pesante: 'Socii italici', leggera: 'Veliti italici', tiratori: 'Frombolieri', cavalleria: 'Cavalleria italica' },
    mod: { pesante: { urto: 1.05, difesa: 1.1, morale: 1.1 } },
    unita: ['pesante', 'leggera', 'tiratori', 'cavalleria'],
    modello: { pesante: 0.55, leggera: 0.25, tiratori: 0.08, cavalleria: 0.12 },
    nomiPersona: ['Ovio', 'Stazio', 'Erennio', 'Pacuvio', 'Vibio', 'Numerio', 'Trebio'],
    mobilitazione: 0.045,
  },
  osca: { gruppo: 'italica', nomi: { pesante: 'Fanteria sannita', leggera: 'Veliti sanniti', cavalleria: 'Cavalleria campana' }, mod: { pesante: { urto: 1.1, difesa: 1.1 }, leggera: { urto: 0.8 } }, unita: ['pesante', 'leggera', 'tiratori', 'cavalleria'], modello: { pesante: 0.5, leggera: 0.3, cavalleria: 0.2 }, nomiPersona: ['Gavio', 'Papio', 'Egnazio', 'Stenio', 'Mario'], mobilitazione: 0.045 },
  etrusca: { gruppo: 'italica', nomi: { pesante: 'Opliti etruschi', leggera: 'Schermagliatori', cavalleria: 'Cavalieri etruschi' }, mod: {}, unita: ['pesante', 'leggera', 'tiratori', 'cavalleria'], modello: { pesante: 0.55, leggera: 0.25, tiratori: 0.08, cavalleria: 0.12 }, nomiPersona: ['Larth', 'Arnth', 'Vel', 'Aule', 'Laris', 'Thana'], mobilitazione: 0.035 },
  greca: { ...ellenica, nomiPersona: ['Demetrio', 'Alessandro', 'Filippo', 'Antioco', 'Tolomeo', 'Seleuco', 'Lisimaco', 'Nicanore', 'Aristone', 'Cleomene', 'Arato', 'Filopemene', 'Teodoro', 'Eumene', 'Attalo'] },
  macedone: { ...ellenica, mod: { pesante: { urto: 1.3, difesa: 1.35, morale: 1.1 }, catafratti: { urto: 1.7 } }, nomiPersona: ['Filippo', 'Demetrio', 'Antigono', 'Perseo', 'Alessandro', 'Cratero', 'Polispercone', 'Aminta'] },
  punica: {
    gruppo: 'punica',
    nomi: { pesante: 'Fanteria libio-fenicia', leggera: 'Mercenari iberici', tiratori: 'Frombolieri baleari', cavalleria: 'Cavalleria numida', catafratti: 'Cavalleria cartaginese', elefanti: 'Elefanti nordafricani', macchine: 'Macchine d’assedio' },
    mod: { tiratori: { tiro: 1.3 }, cavalleria: { aggiramento: 1.4, inseguimento: 1.3 } },
    unita: ['pesante', 'leggera', 'tiratori', 'cavalleria', 'catafratti', 'elefanti'],
    modello: { pesante: 0.4, leggera: 0.2, tiratori: 0.1, cavalleria: 0.2, elefanti: 0.05, catafratti: 0.05 },
    nomiPersona: ['Annone', 'Asdrubale', 'Amilcare', 'Annibale', 'Magone', 'Bomilcare', 'Imilcone', 'Cartalone', 'Gisgone', 'Adherbal'],
    mobilitazione: 0.025,
  },
  fenicia: { ...orientale, gruppo: 'punica', nomiPersona: ['Abdastarte', 'Eshmunazar', 'Tabnit', 'Bodashtart', 'Hiram', 'Azemilco'] },
  libica: { ...libica, nomiPersona: ['Zelalsan', 'Gala', 'Naravas', 'Massiva', 'Iarba', 'Bocco', 'Tacfarinas', 'Mastanabal'] },
  numida: { ...libica, nomiPersona: ['Gaia', 'Masinissa', 'Oezalce', 'Capussa', 'Lacumaze', 'Micipsa', 'Gulussa', 'Siface', 'Vermina'] },
  egizia: {
    gruppo: 'egizia',
    nomi: { pesante: 'Machimoi', leggera: 'Fanteria egizia', tiratori: 'Arcieri egizi', cavalleria: 'Cavalleria egizia' },
    mod: { pesante: { morale: 0.9 } },
    unita: ['pesante', 'leggera', 'tiratori', 'cavalleria'],
    modello: { pesante: 0.45, leggera: 0.2, tiratori: 0.25, cavalleria: 0.1 },
    nomiPersona: ['Petosiris', 'Horwennefer', 'Ankhwennefer', 'Nectanebo', 'Manetone', 'Harkhebi'],
    mobilitazione: 0.02,
  },
  iberica: { ...iberica, nomiPersona: ['Indibile', 'Mandonio', 'Edecone', 'Culcas', 'Attene', 'Bilistage', 'Allucio'] },
  celtiberica: { ...iberica, gruppo: 'celtiberica', mod: { pesante: { urto: 1.15, difesa: 1.1, morale: 1.1 }, cavalleria: { urto: 1.2 } }, nomiPersona: ['Olonico', 'Caro', 'Megara', 'Retogene', 'Ambone', 'Leucone'] },
  lusitana: { ...iberica, gruppo: 'lusitana', mod: { leggera: { urto: 0.85, difesa: 0.85, aggiramento: 0.5 } }, modello: { pesante: 0.3, leggera: 0.45, tiratori: 0.1, cavalleria: 0.15 }, nomiPersona: ['Punico', 'Caisaro', 'Viriato', 'Autalco', 'Tautalo', 'Cauceno'] },
  aquitana: { ...iberica, gruppo: 'aquitana', nomiPersona: ['Adiatuano', 'Piso', 'Tarusate', 'Elusate'] },
  celtica: { ...celtica, nomiPersona: ['Brenno', 'Viridomaro', 'Ambigato', 'Britomaro', 'Aneroesto', 'Concolitano', 'Comontorio', 'Bituito', 'Luernio', 'Segoveso', 'Belloveso', 'Ducario'] },
  galata: { ...celtica, gruppo: 'galata', nomiPersona: ['Leonnorio', 'Lutario', 'Ortiagonte', 'Comboloma', 'Gaizatorige', 'Deiotaro'] },
  ligure: { ...celtica, gruppo: 'ligure', nomi: { pesante: 'Guerrieri liguri', leggera: 'Montanari liguri', tiratori: 'Frombolieri', cavalleria: 'Cavalleria' }, mod: { leggera: { urto: 0.8, difesa: 0.9 } }, modello: { pesante: 0.35, leggera: 0.45, tiratori: 0.1, cavalleria: 0.1 }, nomiPersona: ['Epanterio', 'Cozio', 'Sabo', 'Albingauno'] },
  veneta: { ...celtica, gruppo: 'veneta', nomi: { pesante: 'Fanteria veneta', leggera: 'Schermagliatori', tiratori: 'Arcieri', cavalleria: 'Cavalleria veneta' }, mod: { cavalleria: { urto: 1.25 } }, nomiPersona: ['Ostiala', 'Voltiomno', 'Enno', 'Fugio'] },
  retica: { ...celtica, gruppo: 'retica', nomiPersona: ['Reto', 'Brenno', 'Genauno'] },
  corsa: { ...celtica, gruppo: 'sarda', nomi: { pesante: 'Guerrieri isolani', leggera: 'Pastori armati' }, nomiPersona: ['Sardo', 'Iolao', 'Ampsicora'] },
  sarda: { ...celtica, gruppo: 'sarda', nomi: { pesante: 'Guerrieri nuragici', leggera: 'Pastori armati' }, nomiPersona: ['Ampsicora', 'Iosto', 'Norace'] },
  illirica: { ...celtica, gruppo: 'illirica', nomi: { pesante: 'Fanteria illirica', leggera: 'Schermagliatori illirici', tiratori: 'Giavellottisti', cavalleria: 'Cavalleria' }, mod: { leggera: { urto: 0.75 } }, modello: { pesante: 0.4, leggera: 0.4, tiratori: 0.1, cavalleria: 0.1 }, nomiPersona: ['Pleurato', 'Agrone', 'Bardili', 'Glaucia', 'Genzio', 'Monunio', 'Longaro', 'Bato'] },
  tracia: { ...celtica, gruppo: 'tracia', nomi: { pesante: 'Romfaioi', leggera: 'Peltasti traci', tiratori: 'Arcieri traci', cavalleria: 'Cavalleria tracia' }, mod: { pesante: { urto: 1.35, difesa: 0.85 }, leggera: { urto: 0.8 } }, modello: { pesante: 0.3, leggera: 0.4, tiratori: 0.1, cavalleria: 0.2 }, nomiPersona: ['Seute', 'Coti', 'Teres', 'Rascuporide', 'Dromichete', 'Zalmodegico', 'Remaxo'] },
  dacica: { ...celtica, gruppo: 'dacica', nomi: { pesante: 'Falcarii daci', leggera: 'Comati', tiratori: 'Arcieri daci', cavalleria: 'Cavalleria dacica' }, mod: { pesante: { urto: 1.35, difesa: 0.9 } }, nomiPersona: ['Orole', 'Rubobosto', 'Burebista', 'Dicomes', 'Comosico'] },
  scitica: { ...nomade, nomiPersona: ['Ariapite', 'Scilure', 'Palaco', 'Agaro', 'Ateas', 'Skunkha'] },
  sarmatica: { ...nomade, gruppo: 'sarmatica', mod: { catafratti: { urto: 1.9, difesa: 1.4 }, cavalleria: { tiro: 0.7, aggiramento: 1.3 } }, modello: { cavalleria: 0.45, catafratti: 0.35, leggera: 0.2 }, nomiPersona: ['Gatalo', 'Tasio', 'Spadine', 'Amage', 'Sauaspe'] },
  persiana: { ...orientale, gruppo: 'iranica', nomiPersona: ['Artabazane', 'Mitridate', 'Ariobarzane', 'Farnace', 'Oxatre', 'Atropate', 'Datame', 'Orontobate'] },
  armena: { ...orientale, gruppo: 'armena', nomiPersona: ['Samo', 'Arsame', 'Serse', 'Abdissare', 'Oronte', 'Artavasde', 'Tigrane'] },
  anatolica: { ...orientale, gruppo: 'anatolica', nomiPersona: ['Ziaela', 'Nicomede', 'Prusia', 'Ariarate', 'Ariaramne', 'Mazeo', 'Tibio', 'Moagete'] },
  caucasica: { ...orientale, gruppo: 'caucasica', mod: { leggera: { urto: 0.75 } }, nomiPersona: ['Farnavaz', 'Saurmag', 'Mirvan', 'Kuji', 'Aran', 'Akeshes'] },
  aramaica: { ...orientale, gruppo: 'semitica', nomiPersona: ['Abgar', 'Ma’nu', 'Wa’el', 'Bar Hadad', 'Zabdibol'] },
  babilonese: { ...orientale, gruppo: 'semitica', nomiPersona: ['Berosso', 'Nabu-ahhe', 'Anu-uballit', 'Kidinnu', 'Bel-ibni'] },
  giudaica: { ...orientale, gruppo: 'semitica', nomi: { pesante: 'Fanteria giudaica', leggera: 'Schermagliatori', tiratori: 'Frombolieri' }, nomiPersona: ['Simone', 'Onia', 'Giovanni', 'Eleazaro', 'Giuseppe', 'Giuda'] },
  araba: {
    ...nomade, gruppo: 'araba',
    nomi: { pesante: 'Fanteria araba', leggera: 'Predoni', tiratori: 'Arcieri arabi', cavalleria: 'Cammellieri', catafratti: 'Cavalieri arabi' },
    mod: { cavalleria: { urto: 0.95, tiro: 0.6, aggiramento: 1.2 } },
    modello: { leggera: 0.3, tiratori: 0.2, cavalleria: 0.4, catafratti: 0.1 },
    nomiPersona: ['Areta', 'Obodas', 'Malico', 'Rabbel', 'Gindibu', 'Zabdiel', 'Imru'],
  },
};
// Nazioni con accesso agli elefanti da guerra all'inizio.
export const ELEPHANT_NATIONS = ['cartagine', 'egitto', 'seleucidi', 'epiro'];

export function cultureOf(c: string): CultureDef {
  return CULTURES[c] ?? CULTURES.greca;
}

// ——— Terreni ———
export type Terreno = 'pianura' | 'colline' | 'montagna' | 'foresta' | 'deserto' | 'palude';
export interface TerrainDef {
  nome: string; fronte: number; movimento: number; difesa: number; rifornimento: number;
  mod: Partial<Record<UnitType, number>>;
}
export const TERRAIN: Record<Terreno, TerrainDef> = {
  pianura: { nome: 'Pianura', fronte: 24000, movimento: 1, difesa: 0, rifornimento: 1, mod: { cavalleria: 1.15, catafratti: 1.2, elefanti: 1.1 } },
  colline: { nome: 'Colline', fronte: 18000, movimento: 0.8, difesa: 0.15, rifornimento: 0.85, mod: { cavalleria: 0.85, catafratti: 0.8, elefanti: 0.8, leggera: 1.1, pesante: 0.95 } },
  montagna: { nome: 'Montagna', fronte: 10000, movimento: 0.55, difesa: 0.35, rifornimento: 0.55, mod: { cavalleria: 0.55, catafratti: 0.45, elefanti: 0.4, leggera: 1.3, pesante: 0.85, tiratori: 1.1 } },
  foresta: { nome: 'Foresta', fronte: 14000, movimento: 0.7, difesa: 0.15, rifornimento: 0.8, mod: { cavalleria: 0.65, catafratti: 0.55, elefanti: 0.5, leggera: 1.25, tiratori: 0.8 } },
  deserto: { nome: 'Deserto', fronte: 26000, movimento: 0.65, difesa: 0, rifornimento: 0.35, mod: { cavalleria: 1.15, catafratti: 0.9, pesante: 0.9 } },
  palude: { nome: 'Palude', fronte: 12000, movimento: 0.6, difesa: 0.2, rifornimento: 0.7, mod: { cavalleria: 0.6, catafratti: 0.5, elefanti: 0.5, pesante: 0.85 } },
};

// ——— Edifici ———
export type Edificio = 'fattorie' | 'mercato' | 'porto' | 'caserma' | 'tempio' | 'biblioteca' | 'mura';
export const EDIFICI: Record<Edificio, { nome: string; costo: number; giorni: number; max: number; descr: string }> = {
  fattorie: { nome: 'Fattorie', costo: 60, giorni: 120, max: 3, descr: '+crescita e +popolazione massima' },
  mercato: { nome: 'Mercato', costo: 80, giorni: 150, max: 3, descr: '+15% tasse della provincia' },
  porto: { nome: 'Porto', costo: 90, giorni: 180, max: 2, descr: '+commercio, permette di costruire flotte' },
  caserma: { nome: 'Caserma', costo: 70, giorni: 120, max: 2, descr: '+20% manodopera, addestramento più rapido' },
  tempio: { nome: 'Tempio', costo: 60, giorni: 150, max: 2, descr: '−8 malcontento' },
  biblioteca: { nome: 'Biblioteca', costo: 110, giorni: 200, max: 2, descr: '+3 sapere al mese' },
  mura: { nome: 'Mura', costo: 100, giorni: 240, max: 3, descr: '+1 livello di fortificazione' },
};
export const EDIFICI_LIST = Object.keys(EDIFICI) as Edificio[];

// ——— Navi ———
export type ShipType = 'triremi' | 'quinqueremi';
export const SHIPS: Record<ShipType, { nome: string; forza: number; costo: number; mantenimento: number; velocita: number }> = {
  triremi: { nome: 'Triremi', forza: 1, costo: 3, mantenimento: 0.15, velocita: 70 },
  quinqueremi: { nome: 'Quinqueremi', forza: 1.9, costo: 6, mantenimento: 0.25, velocita: 60 },
};

// ——— Tecnologie (Antichità) ———
export interface TechDef { id: string; nome: string; costo: number; req: string[]; descr: string }
export const TECHS: TechDef[] = [
  { id: 'monetazione', nome: 'Monetazione', costo: 80, req: [], descr: '+10% entrate fiscali' },
  { id: 'irrigazione', nome: 'Agricoltura irrigua', costo: 90, req: [], descr: '+30% crescita della popolazione' },
  { id: 'filosofia', nome: 'Filosofia', costo: 110, req: [], descr: '+20% sapere' },
  { id: 'assedio', nome: 'Ingegneria d’assedio', costo: 120, req: [], descr: 'Sblocca le macchine d’assedio, +30% velocità d’assedio' },
  { id: 'quinquereme', nome: 'Quinquereme', costo: 110, req: [], descr: 'Sblocca le quinqueremi' },
  { id: 'fortificazioni', nome: 'Fortificazioni', costo: 120, req: [], descr: '+40% resistenza delle guarnigioni' },
  { id: 'strade', nome: 'Strade lastricate', costo: 130, req: ['monetazione'], descr: '+20% velocità nel proprio territorio' },
  { id: 'manipolo', nome: 'Tattiche manipolari', costo: 150, req: [], descr: '+10% morale della fanteria, −50% penalità del terreno per la fanteria pesante' },
  { id: 'cavalleria_pesante', nome: 'Cavalleria corazzata', costo: 150, req: [], descr: 'Sblocca la cavalleria pesante, +10% urto della cavalleria' },
  { id: 'corvo', nome: 'Corvo d’abbordaggio', costo: 140, req: ['quinquereme'], descr: '+35% forza nelle battaglie navali' },
  { id: 'diritto', nome: 'Diritto', costo: 160, req: ['filosofia'], descr: '+6 stabilità, −5 malcontento' },
  { id: 'logistica', nome: 'Logistica', costo: 150, req: ['strade'], descr: '+40% limite di rifornimento' },
  { id: 'elefanti', nome: 'Elefanti da guerra', costo: 170, req: ['cavalleria_pesante'], descr: 'Sblocca gli elefanti da guerra' },
  { id: 'architettura', nome: 'Architettura', costo: 160, req: ['monetazione'], descr: '−25% costo e tempo degli edifici' },
  { id: 'acciaio', nome: 'Acciaio temprato', costo: 220, req: ['manipolo'], descr: '+12% urto e difesa della fanteria' },
  { id: 'amministrazione', nome: 'Amministrazione provinciale', costo: 240, req: ['diritto'], descr: '−50% malcontento delle culture straniere' },
  { id: 'scienza', nome: 'Scienza alessandrina', costo: 260, req: ['filosofia', 'architettura'], descr: '+25% sapere, +1 livello massimo di biblioteca' },
  { id: 'leva', nome: 'Leva professionale', costo: 260, req: ['acciaio', 'logistica'], descr: '+25% manodopera, +10% morale' },
];
export const TECH: Record<string, TechDef> = Object.fromEntries(TECHS.map((t) => [t.id, t]));

// ——— Tattiche ———
export type Tattica = 'assalto' | 'difesa' | 'accerchiamento' | 'finta' | 'schermaglia';
export const TATTICHE: Record<Tattica, { nome: string; descr: string }> = {
  assalto: { nome: 'Assalto frontale', descr: '+20% urto, −10% difesa. Batte la schermaglia, teme la finta ritirata.' },
  difesa: { nome: 'Difesa a oltranza', descr: '+25% difesa, −15% urto, morale più saldo. Batte l’assalto, teme l’accerchiamento.' },
  accerchiamento: { nome: 'Accerchiamento', descr: 'Le ali puntano ad avvolgere il centro. Fortissimo con cavalleria superiore.' },
  finta: { nome: 'Finta ritirata', descr: 'Attira il nemico in una trappola. Devastante contro l’assalto frontale.' },
  schermaglia: { nome: 'Schermaglia', descr: 'Logora il nemico a distanza prima della mischia. Batte la difesa.' },
};
// moltiplicatore applicato a chi usa la tattica di riga contro quella di colonna
export const TACTIC_MATRIX: Record<Tattica, Partial<Record<Tattica, number>>> = {
  assalto: { schermaglia: 1.2, finta: 0.75, difesa: 0.85 },
  difesa: { assalto: 1.2, accerchiamento: 0.8, schermaglia: 0.85 },
  accerchiamento: { difesa: 1.25, assalto: 0.9 },
  finta: { assalto: 1.35, schermaglia: 0.85, difesa: 0.9 },
  schermaglia: { difesa: 1.2, assalto: 0.85, finta: 1.1 },
};

export const TRATTI: Record<string, string> = {
  saggio: 'Saggio: +5 stabilità', prudente: 'Prudente: +10% difesa in battaglia', stratega: 'Stratega: +2 abilità militare',
  audace: 'Audace: +10% urto in battaglia', mercante: 'Mercante: +10% entrate', erudito: 'Erudito: +15% sapere',
  ambizioso: 'Ambizioso: +prestigio, −2 stabilità', crudele: 'Crudele: −5 malcontento, −10 opinione altrui',
  debole: 'Debole: −8 stabilità', pio: 'Pio: −5 malcontento', malato: 'Malato: salute precaria',
};

export const MESI = ['Gennaio', 'Febbraio', 'Marzo', 'Aprile', 'Maggio', 'Giugno', 'Luglio', 'Agosto', 'Settembre', 'Ottobre', 'Novembre', 'Dicembre'];
