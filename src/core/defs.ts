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

const genericheNomi = (n: string[]) => n;
const asiatica: Omit<CultureDef, 'nomiPersona'> = {
  gruppo: 'cinese',
  nomi: { pesante: 'Alabardieri', leggera: 'Fanteria leggera', tiratori: 'Balestrieri', cavalleria: 'Cavalleria', catafratti: 'Carri da guerra', macchine: 'Macchine d’assedio' },
  mod: { tiratori: { tiro: 1.25, difesa: 0.65 }, pesante: { difesa: 1.2 } },
  unita: ['pesante', 'leggera', 'tiratori', 'cavalleria', 'catafratti'],
  modello: { pesante: 0.4, leggera: 0.15, tiratori: 0.3, cavalleria: 0.1, catafratti: 0.05 },
  mobilitazione: 0.05,
};
const indiana: Omit<CultureDef, 'nomiPersona'> = {
  gruppo: 'indiana',
  nomi: { pesante: 'Fanteria con spadoni', leggera: 'Fanteria leggera', tiratori: 'Arcieri con arco lungo', cavalleria: 'Cavalleria', catafratti: 'Carri da guerra', elefanti: 'Elefanti da guerra' },
  mod: { tiratori: { tiro: 1.15 }, elefanti: { urto: 2.9 } },
  unita: ['pesante', 'leggera', 'tiratori', 'cavalleria', 'catafratti', 'elefanti'],
  modello: { pesante: 0.3, leggera: 0.2, tiratori: 0.25, cavalleria: 0.1, catafratti: 0.05, elefanti: 0.1 },
  mobilitazione: 0.035,
};
const tribaleGen: Omit<CultureDef, 'nomiPersona'> = {
  gruppo: 'tribale',
  nomi: { pesante: 'Guerrieri', leggera: 'Cacciatori armati', tiratori: 'Arcieri', cavalleria: 'Cavalieri' },
  mod: { pesante: { urto: 0.95, difesa: 0.8 }, leggera: { urto: 0.75 } },
  unita: ['pesante', 'leggera', 'tiratori'],
  modello: { pesante: 0.35, leggera: 0.4, tiratori: 0.25 },
  mobilitazione: 0.05,
};
Object.assign(CULTURES, {
  cinese: { ...asiatica, nomiPersona: ['Bai Qi', 'Lian Po', 'Li Mu', 'Wang Jian', 'Meng Tian', 'Fan Ju', 'Lü Buwei', 'Zhao She', 'Tian Dan', 'Yue Yi', 'Han Fei', 'Li Si'] },
  coreana: { ...asiatica, gruppo: 'coreana', nomi: { ...asiatica.nomi, tiratori: 'Arcieri', catafratti: 'Cavalleria corazzata' }, nomiPersona: ['Jun', 'Bu', 'Wiman', 'Seong', 'Gyeong', 'Yeong'] },
  giapponese: { ...tribaleGen, gruppo: 'giapponese', nomi: { pesante: 'Guerrieri con spada', leggera: 'Lancieri', tiratori: 'Arcieri' }, nomiPersona: ['Suisei', 'Annei', 'Itoku', 'Kōshō', 'Takeru', 'Hiko'] },
  tibetana: { ...asiatica, gruppo: 'tibetana', nomi: { pesante: 'Guerrieri di montagna', leggera: 'Montanari', tiratori: 'Arcieri', cavalleria: 'Cavalleria', catafratti: 'Cavalieri corazzati' }, mod: { leggera: { urto: 0.8 } }, nomiPersona: ['Ligmigya', 'Nyatri', 'Wuyi', 'Duotong', 'Zhuang Qiao', 'Drigum'] },
  austroasiatica: { ...tribaleGen, gruppo: 'austroasiatica', nomi: { pesante: 'Guerrieri con asce di bronzo', leggera: 'Fanteria della giungla', tiratori: 'Balestrieri', cavalleria: 'Cavalieri', elefanti: 'Elefanti da guerra' }, unita: ['pesante', 'leggera', 'tiratori', 'elefanti'], modello: { pesante: 0.3, leggera: 0.4, tiratori: 0.25, elefanti: 0.05 }, nomiPersona: ['Thục Phán', 'Lạc Long', 'Hùng', 'Wuzhu', 'Zhao Tuo', 'Tissa'] },
  austronesiana: { ...tribaleGen, gruppo: 'austronesiana', nomiPersona: ['Lapulapu', 'Maui', 'Tangaroa', 'Rangi', 'Datu'] },
  indiana: { ...indiana, nomiPersona: ['Ashoka', 'Bindusara', 'Chandragupta', 'Dasharatha', 'Samprati', 'Kunala', 'Mahendra', 'Tissa', 'Pushyamitra', 'Kautilya'] },
  dravidica: { ...indiana, gruppo: 'dravidica', nomiPersona: ['Karikala', 'Nedunjeliyan', 'Elara', 'Udiyan', 'Senguttuvan', 'Ilamchetchenni'] },
  sudarabica: { ...orientale, gruppo: 'sudarabica', nomi: { pesante: 'Fanteria sabea', leggera: 'Predoni', tiratori: 'Arcieri', cavalleria: 'Cammellieri' }, nomiPersona: ['Karib’il', 'Yada’il', 'Sumhu’alay', 'Yatha’amar', 'Shahr'] },
  kushita: { ...libica, gruppo: 'kushita', nomi: { pesante: 'Fanteria kushita', leggera: 'Schermagliatori', tiratori: 'Arcieri nubiani', cavalleria: 'Cavalleria', elefanti: 'Elefanti africani' }, mod: { tiratori: { tiro: 1.3 } }, unita: ['pesante', 'leggera', 'tiratori', 'cavalleria', 'elefanti'], modello: { pesante: 0.25, leggera: 0.25, tiratori: 0.35, cavalleria: 0.1, elefanti: 0.05 }, nomiPersona: ['Arakamani', 'Amanislo', 'Arnekhamani', 'Arqamani', 'Tabirqo'] },
  etiope: { ...libica, gruppo: 'etiope', nomi: { pesante: 'Fanteria con scudo', leggera: 'Lancieri', tiratori: 'Arcieri', cavalleria: 'Cavalleria' }, nomiPersona: ['Wa’ran', 'Ezana', 'Gadarat', 'Zoskales', 'Ella'] },
  bantu: { ...tribaleGen, gruppo: 'bantu', nomi: { pesante: 'Guerrieri con lancia', leggera: 'Schermagliatori', tiratori: 'Arcieri' }, nomiPersona: ['Kaya', 'Ade', 'Obi', 'Nok', 'Mansa', 'Sundi'] },
  germanica: { ...celtica, gruppo: 'germanica', nomi: { pesante: 'Guerrieri germani', leggera: 'Frameati', tiratori: 'Giavellottisti', cavalleria: 'Cavalleria germanica' }, mod: { pesante: { urto: 1.2, difesa: 0.85, morale: 1.1 } }, nomiPersona: ['Ariovisto', 'Boiorige', 'Teutobod', 'Hermund', 'Segimer', 'Yngve', 'Odoacre'] },
  baltica: { ...tribaleGen, gruppo: 'baltica', nomiPersona: ['Gediminas', 'Vytenis', 'Algis', 'Dovas'] },
  finnica: { ...tribaleGen, gruppo: 'finnica', nomiPersona: ['Väinö', 'Ilmari', 'Kalev', 'Lemmin'] },
  siberiana: { ...nomade, gruppo: 'siberiana', nomiPersona: ['Arig', 'Toyon', 'Khan Tengri', 'Ulgen'] },
  artica: { ...tribaleGen, gruppo: 'artica', nomiPersona: ['Aput', 'Nanuq', 'Siku', 'Taqqiq'] },
  amerindiana: { ...tribaleGen, gruppo: 'amerindiana', nomiPersona: ['Grande Alce', 'Lupo Grigio', 'Aquila Rossa', 'Orso Nero', 'Nuvola'] },
  mesoamericana: { ...tribaleGen, gruppo: 'mesoamericana', nomi: { pesante: 'Guerrieri con macuahuitl', leggera: 'Frombolieri', tiratori: 'Lanciatori di atlatl' }, mod: { pesante: { urto: 1.0, difesa: 0.9 } }, nomiPersona: ['K’uhul Kan', 'Ajaw Ixim', 'Coqui Bezelao', 'Balam', 'Chak', 'Itzam'] },
  andina: { ...tribaleGen, gruppo: 'andina', nomi: { pesante: 'Guerrieri con mazza', leggera: 'Frombolieri andini', tiratori: 'Frombolieri' }, nomiPersona: ['Mallku', 'Wari', 'Inti', 'Kuntur', 'Amaru'] },
  amazzonica: { ...tribaleGen, gruppo: 'amazzonica', nomiPersona: ['Arapuá', 'Tupã', 'Jaci', 'Raoni'] },
  aborigena: { ...tribaleGen, gruppo: 'aborigena', nomiPersona: ['Bunjil', 'Yarra', 'Wirra', 'Kulin'] },
});
void genericheNomi;

// ——— culture del 1490 ———
const europea: Omit<CultureDef, 'nomiPersona'> = {
  gruppo: 'europea',
  nomi: { pesante: 'Fanti', leggera: 'Fanteria leggera', tiratori: 'Balestrieri', cavalleria: 'Cavalleria leggera', catafratti: 'Cavalieri', macchine: 'Bombarde' },
  mod: { catafratti: { urto: 1.75, difesa: 1.4 } },
  unita: ['pesante', 'leggera', 'tiratori', 'cavalleria', 'catafratti', 'macchine'],
  modello: { pesante: 0.36, leggera: 0.14, tiratori: 0.2, cavalleria: 0.12, catafratti: 0.13, macchine: 0.05 },
  mobilitazione: 0.02,
};
const islamica: Omit<CultureDef, 'nomiPersona'> = {
  gruppo: 'islamica',
  nomi: { pesante: 'Fanteria', leggera: 'Azab', tiratori: 'Arcieri', cavalleria: 'Cavalleria leggera', catafratti: 'Sipahi', macchine: 'Cannoni' },
  mod: { tiratori: { tiro: 1.15 }, cavalleria: { aggiramento: 1.2 } },
  unita: ['pesante', 'leggera', 'tiratori', 'cavalleria', 'catafratti', 'macchine'],
  modello: { pesante: 0.28, leggera: 0.17, tiratori: 0.2, cavalleria: 0.2, catafratti: 0.11, macchine: 0.04 },
  mobilitazione: 0.022,
};
const med = (base: Omit<CultureDef, 'nomiPersona'>, nomiPersona: string[], extra: Partial<CultureDef> = {}): CultureDef => ({ ...base, ...extra, nomiPersona });
Object.assign(CULTURES, {
  spagnola: med(europea, ['Ferdinando', 'Alfonso', 'Pedro', 'Juan', 'Enrique', 'Carlos', 'Diego', 'Rodrigo', 'Gonzalo', 'Fernando'], { nomi: { ...europea.nomi, pesante: 'Rodeleros', catafratti: 'Hombres de armas' } }),
  portoghese: med(europea, ['João', 'Manuel', 'Afonso', 'Duarte', 'Pedro', 'Fernão', 'Vasco', 'Bartolomeu', 'Diogo']),
  francese: med(europea, ['Luigi', 'Carlo', 'Francesco', 'Enrico', 'Filippo', 'Giovanni', 'Renato', 'Gastone', 'Pietro'], { nomi: { ...europea.nomi, catafratti: 'Gendarmi' } }),
  inglese: med(europea, ['Enrico', 'Edoardo', 'Riccardo', 'Arturo', 'Tommaso', 'Guglielmo', 'Giovanni', 'Roberto'], { nomi: { ...europea.nomi, tiratori: 'Arcieri con arco lungo' }, mod: { tiratori: { tiro: 1.25 } } }),
  scozzese: med(europea, ['Giacomo', 'Alessandro', 'Roberto', 'Davide', 'Archibaldo', 'Patrizio']),
  irlandese: med(europea, ['Conn', 'Hugh', 'Gerald', 'Domhnall', 'Brian', 'Niall'], { nomi: { ...europea.nomi, pesante: 'Gallowglass', leggera: 'Kerne' }, mobilitazione: 0.035 }),
  tedesca: med(europea, ['Federico', 'Massimiliano', 'Alberto', 'Giovanni', 'Ludovico', 'Sigismondo', 'Ottone', 'Enrico', 'Filippo', 'Ulrico'], { nomi: { ...europea.nomi, pesante: 'Lanzichenecchi' } }),
  italiana: med(europea, ['Ludovico', 'Lorenzo', 'Galeazzo', 'Ferrante', 'Alfonso', 'Francesco', 'Giuliano', 'Agostino', 'Andrea', 'Cosimo', 'Ercole'], { nomi: { ...europea.nomi, pesante: 'Fanti', catafratti: 'Condottieri a cavallo' } }),
  ungherese: med(europea, ['Mattia', 'Ladislao', 'Giovanni', 'Stefano', 'Béla', 'Andrea', 'Paolo'], { nomi: { ...europea.nomi, cavalleria: 'Ussari' } }),
  polacca: med(europea, ['Casimiro', 'Giovanni Alberto', 'Alessandro', 'Sigismondo', 'Ladislao', 'Costantino'], { nomi: { ...europea.nomi, catafratti: 'Cavalleria pesante polacca' } }),
  russa: med(europea, ['Ivan', 'Vasilij', 'Dmitrij', 'Jurij', 'Andrej', 'Boris', 'Daniil'], { nomi: { ...europea.nomi, pesante: 'Fanteria russa', cavalleria: 'Cavalleria dei boiari' }, mobilitazione: 0.025 }),
  scandinava: med(europea, ['Giovanni', 'Cristiano', 'Sten', 'Svante', 'Erik', 'Olaf', 'Knut']),
  balcanica: med(europea, ['Vlad', 'Stefano', 'Radu', 'Mircea', 'Bogdan', 'Petru']),
  turca: med(islamica, ['Bayezid', 'Selim', 'Mehmed', 'Murad', 'Ahmed', 'Süleyman', 'Mustafa', 'Korkut'], { nomi: { ...islamica.nomi, pesante: 'Giannizzeri' }, mod: { pesante: { urto: 1.15, morale: 1.15 } } }),
  araba_m: med(islamica, ['Muhammad', 'Ahmad', 'Ali', 'Hasan', 'Yusuf', 'Qaitbay', 'Abd Allah', 'Umar'], { nomi: { ...islamica.nomi, catafratti: 'Mamelucchi' } }),
  persiana_m: med(islamica, ['Ya’qub', 'Ismail', 'Husayn', 'Rustam', 'Baysunghur', 'Shah Rukh', 'Murad'], { nomi: { ...islamica.nomi, catafratti: 'Qizilbash' } }),
  nomade_m: { ...nomade, gruppo: 'nomade', mobilitazione: 0.05, nomiPersona: ['Muhammad', 'Dayan', 'Batu', 'Mahmud', 'Burunduq', 'Esen', 'Ahmad', 'Toqta'] },
  cinese_m: { ...asiatica, gruppo: 'cinese', mobilitazione: 0.012, nomi: { ...asiatica.nomi, catafratti: 'Cavalleria corazzata', macchine: 'Cannoni' }, unita: [...asiatica.unita, 'macchine'], nomiPersona: ['Wang Shouren', 'Liu Jian', 'Li Dongyang', 'Xie Qian', 'Ma Wensheng', 'Qiu Jun', 'Wang Yue'] },
  coreana_m: { ...asiatica, gruppo: 'coreana', mobilitazione: 0.02, nomiPersona: ['Yi Geuk-don', 'Kim Jong-jik', 'Seong Hyeon', 'Yun Pil-sang', 'Han Myeong-hoe'] },
  giapponese_m: { ...asiatica, gruppo: 'giapponese', nomi: { pesante: 'Ashigaru', leggera: 'Ashigaru leggeri', tiratori: 'Arcieri', cavalleria: 'Samurai a cavallo', catafratti: 'Samurai' }, mobilitazione: 0.025, nomiPersona: ['Hosokawa Masamoto', 'Hōjō Sōun', 'Ōuchi Yoshioki', 'Takeda Nobutora', 'Uesugi Fusayoshi', 'Asakura Takakage'] },
  sudest: { ...indiana, gruppo: 'sudest', mobilitazione: 0.025, nomi: { ...indiana.nomi, pesante: 'Fanteria', tiratori: 'Arcieri' }, nomiPersona: ['Lê Hiến', 'Ramathibodi', 'Minkhaung', 'Mahmud', 'Bolkiah', 'Thommo', 'Visoun'] },
  indiana_m: { ...indiana, mobilitazione: 0.02, nomi: { ...indiana.nomi, macchine: 'Cannoni' }, unita: [...indiana.unita, 'macchine'], nomiPersona: ['Sikandar', 'Mahmud', 'Narasimha', 'Purushottama', 'Raimal', 'Ghiyas', 'Ibrahim', 'Krishna'] },
  africana_m: { ...libica, gruppo: 'africana', mobilitazione: 0.035, nomiPersona: ['Askia', 'Mahmud', 'Ali', 'Ozolua', 'Nzinga', 'Mutota', 'Musa', 'Idris'] },
  etiope_m: { ...libica, gruppo: 'etiope', mobilitazione: 0.03, nomiPersona: ['Eskender', 'Na’od', 'Lebna Dengel', 'Zara Yaqob', 'Amda Seyon'] },
  azteca: { ...tribaleGen, gruppo: 'mesoamericana', nomi: { pesante: 'Guerrieri aquila', leggera: 'Guerrieri giaguaro', tiratori: 'Arcieri e frombolieri' }, mobilitazione: 0.04, nomiPersona: ['Moctezuma', 'Tizoc', 'Cuitláhuac', 'Cuauhtémoc', 'Nezahualpilli', 'Tlacaélel'] },
  inca: { ...tribaleGen, gruppo: 'andina', nomi: { pesante: 'Guerrieri con mazza', leggera: 'Frombolieri andini', tiratori: 'Arcieri dell’Amazzonia' }, mobilitazione: 0.04, nomiPersona: ['Huayna Cápac', 'Atahualpa', 'Huáscar', 'Manco', 'Rumiñahui', 'Quizquiz'] },
  nativa: { ...tribaleGen, gruppo: 'amerindiana', nomiPersona: ['Hiawatha', 'Deganawida', 'Lupo Grigio', 'Aquila Rossa', 'Orso Nero'] },
});

// Nazioni con accesso agli elefanti da guerra all'inizio.
export const ELEPHANT_NATIONS = ['cartagine', 'egitto', 'seleucidi', 'epiro', 'maurya', 'kalinga', 'chola', 'pandya', 'chera', 'anuradhapura', 'mon'];

export function cultureOf(c: string): CultureDef {
  return CULTURES[c] ?? CULTURES.greca;
}

// ——— Terreni ———
export type Terreno = 'pianura' | 'colline' | 'montagna' | 'foresta' | 'deserto' | 'palude' | 'giungla' | 'tundra';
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
  giungla: { nome: 'Giungla', fronte: 10000, movimento: 0.5, difesa: 0.2, rifornimento: 0.6, mod: { cavalleria: 0.5, catafratti: 0.4, leggera: 1.3, tiratori: 0.8, pesante: 0.85 } },
  tundra: { nome: 'Tundra', fronte: 22000, movimento: 0.6, difesa: 0.05, rifornimento: 0.3, mod: {} },
  palude: { nome: 'Palude', fronte: 12000, movimento: 0.6, difesa: 0.2, rifornimento: 0.7, mod: { cavalleria: 0.6, catafratti: 0.5, elefanti: 0.5, pesante: 0.85 } },
};

// ——— Edifici ———
export type Edificio = 'fattorie' | 'mercato' | 'porto' | 'caserma' | 'tempio' | 'biblioteca' | 'mura' | 'acquedotto' | 'foro' | 'fucine' | 'granaio';
export const EDIFICI: Record<Edificio, { nome: string; costo: number; giorni: number; max: number; descr: string; req?: string }> = {
  fattorie: { nome: 'Fattorie', costo: 60, giorni: 120, max: 3, descr: '+crescita e +popolazione massima' },
  mercato: { nome: 'Mercato', costo: 80, giorni: 150, max: 3, descr: '+15% tasse della provincia' },
  porto: { nome: 'Porto', costo: 90, giorni: 180, max: 2, descr: '+commercio, permette di costruire flotte' },
  caserma: { nome: 'Caserma', costo: 70, giorni: 120, max: 2, descr: '+20% manodopera, addestramento più rapido' },
  tempio: { nome: 'Tempio', costo: 60, giorni: 150, max: 2, descr: '−8 malcontento' },
  biblioteca: { nome: 'Biblioteca', costo: 110, giorni: 200, max: 2, descr: '+3 sapere al mese' },
  mura: { nome: 'Mura', costo: 100, giorni: 240, max: 3, descr: '+1 livello di fortificazione' },
  acquedotto: { nome: 'Acquedotto', costo: 140, giorni: 300, max: 2, descr: '+20% popolazione massima, +crescita', req: 'acquedotti' },
  foro: { nome: 'Foro', costo: 120, giorni: 240, max: 1, descr: '−6 malcontento, +5% tasse', req: 'diritto' },
  fucine: { nome: 'Fucine', costo: 90, giorni: 180, max: 2, descr: '+50% produzione di ferro e +ferro anche senza miniere', req: 'ferro' },
  granaio: { nome: 'Granaio', costo: 70, giorni: 150, max: 2, descr: '+25% grano, +30% rifornimento, protegge dalle carestie', req: 'rotazione' },
};
export const EDIFICI_LIST = Object.keys(EDIFICI) as Edificio[];

// ——— Navi ———
export type ShipType = 'triremi' | 'quinqueremi';
export const SHIPS: Record<ShipType, { nome: string; forza: number; costo: number; mantenimento: number; velocita: number }> = {
  triremi: { nome: 'Triremi', forza: 1, costo: 3, mantenimento: 0.15, velocita: 70 },
  quinqueremi: { nome: 'Quinqueremi', forza: 1.9, costo: 6, mantenimento: 0.25, velocita: 60 },
};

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
