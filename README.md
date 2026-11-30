# Ecumene

Strategia politica e militare **in tempo reale** sul mondo intero. Si parte nel **264 a.C.**: Roma e Cartagine alla vigilia della Prima guerra punica, i regni ellenistici, l'impero Maurya di Ashoka, la Cina dei Regni Combattenti, Kush, i regni dell'Arabia meridionale, i popoli delle steppe, la Mesoamerica e le Ande.

Non c'è vittoria né sconfitta: guidi uno Stato e la sua dinastia (o classe dirigente) finché vuoi.

## APK Android

A ogni push, GitHub Actions compila l'APK e lo pubblica nelle **Releases** del repository, con il nome `Ecumene.apk`. Scaricalo sul telefono e installalo, consentendo l'installazione da fonti sconosciute.

## Avvio

```bash
npm install
```

```bash
npm run dev
```

Poi apri l'indirizzo mostrato da Vite (di solito http://localhost:5173).

Altri comandi:

```bash
npm test          # test della simulazione
npm run build     # build di produzione in dist/
npm run map       # rigenera la mappa dai dati geografici (serve la rete)
```

## Comandi

| Azione | Mouse / tastiera | Tocco |
|---|---|---|
| Spostare la mappa | trascina, oppure WASD / frecce | trascina |
| Zoom | rotella, + / − | pizzico |
| Selezionare | clic su provincia, esercito o battaglia | tocco |
| Muovere un esercito | selezionalo, poi **clic destro** sulla destinazione (o "Muovi") | "Muovi", poi tocca la destinazione |
| Pausa / velocità | Spazio, tasti 1–5 | pulsanti in alto a destra |
| Chiudere pannelli o l'albero tecnologico | Esc | × |

La partita parte **in pausa**, con una presentazione della situazione. Le guerre storiche scoppiano solo dopo alcuni mesi, con un preavviso, e nei primi tre anni nessuna potenza dichiara guerra al giocatore.

## La mappa

- **Lontano**: mappa politica con i colori delle nazioni.
- **Vicino**: si dissolve in una **mappa fisica stilizzata e vettoriale**, nitida a ogni zoom. Contiene:
  - fasce di altitudine con ombre a gradoni, cime innevate, ghiacciai e deserti;
  - fondali a più profondità, laghi e fiumi;
  - biomi colorati secondo la latitudine.
- **Confini reali**: le 825 province sono costruite dalle 4.596 regioni amministrative di Natural Earth.
  - Sono raggruppate attorno a 404 città storiche e suddivise dove una regione ne contiene più d'una.
  - I confini sono condivisi in modo topologicamente esatto.
  - Le terre senza Stato si possono **colonizzare**.
- Altre mappe: diplomatica, del malcontento e delle risorse.

## Sistemi di gioco

- **Risorse**: popolazione, ricchezza (talenti), sapere, stabilità, manodopera, stanchezza di guerra.
- **Beni**: grano, cavalli e bestiame, ferro, legname, pietra, beni di lusso.
  - Ogni provincia produce un bene.
  - Le truppe consumano grano; la cavalleria richiede cavalli; la fanteria pesante e le macchine richiedono ferro; gli edifici richiedono pietra e legname.
  - Le eccedenze si vendono e le carenze si comprano automaticamente.
  - Senza grano arriva la carestia.
- **Province**: ognuna ha un focus (agricoltura, commercio, leva, ordine pubblico) e 11 tipi di edificio.
- **Governo**: 8 forme (monarchia, impero, tirannide, repubblica, oligarchia, teocrazia, lega, confederazione tribale), ciascuna con la propria successione.
  - Si possono riformare, con un costo in talenti e stabilità.
  - **Leggi** su reclutamento (anche mercenari), commercio, religione, proprietà della terra e giustizia.
  - **Consiglio** di quattro ministri, che nomini o congedi. I consiglieri ambiziosi possono ordire congiure.
- **Dinastia**: sovrano, famiglia ed erede designabile, reggenze, crisi di successione, pretendenti e guerre civili.
  - Le repubbliche tengono elezioni in cui scegli il candidato.
  - Il sovrano può guidare un esercito, ma se cade in battaglia si apre la successione.
- **Due alberi tecnologici** (civile e militare), con 84 avanzamenti dall'Antichità all'Alto Medioevo.
  - Le due ricerche avanzano in parallelo e scegli tu come ripartire il sapere.
  - Le tecnologie militari sbloccano unità e tattiche.
- **Combattimento**:
  - battaglie a fasi con schieramento su centro, ali e tiratori;
  - aggiramenti, morale, inseguimenti, elefanti, guadi;
  - 5 tattiche contrapposte;
  - generali che acquistano esperienza, si addestrano e si nominano;
  - assedi, flotte, trasporti affondabili, rifornimenti.
- **Diplomazia**: alleanze, doni, vassalli, tregue.
  - Trattati di pace in cui le province da ottenere **si scelgono cliccando sulla mappa**.
- **Intelligenza artificiale** per oltre 120 nazioni. Ricercano, colonizzano, nominano consiglieri, fanno guerre e paci.

## Struttura del codice

```
scripts/build-world.ts pipeline che genera la mappa del mondo (province, confini, mari, mappa fisica)
scripts/icons.ts       icone dell'app Android
android/               progetto Android (Capacitor)
src/data/world264.ts   scenario storico del Mediterraneo
src/data/world_extra.ts il resto del mondo: nazioni, città, mari
src/core/content.ts    alberi tecnologici, governi, leggi, beni, consiglio
src/core/mods.ts       somma dei modificatori di una nazione
src/core/              motore di gioco (puro TypeScript, testabile senza browser)
  defs.ts              unità, culture, terreni, edifici, tecnologie, tattiche
  state.ts             stato iniziale
  military.ts          movimento, battaglie, assedi, flotte, logoramento
  economy.ts           economia, edifici, reclutamento, ricerca
  politics.ts          stabilità, rivolte, dinastie, elezioni, guerre e pace
  sim.ts               ciclo giornaliero
src/ai/ai.ts           intelligenza artificiale
src/render/mapview.ts  disegno della mappa (Canvas 2D)
src/ui/app.ts          interfaccia
tests/                 test della simulazione
```

Lo stato di gioco è un unico oggetto serializzabile. Il salvataggio usa il browser (automatico ogni anno di gioco, oppure manuale).

## Multigiocatore (server su Render)

Il server è nella cartella `server/` (Node.js + WebSocket): crea le stanze con un codice, scandisce i giorni di gioco
e inoltra a tutti, nello stesso ordine, i comandi dei giocatori. Ogni dispositivo esegue la stessa simulazione;
se un dispositivo si disallinea, o rientra a partita iniziata, riceve dall'host una copia completa dello stato.

Per metterlo online su Render:

1. Su [render.com](https://render.com) scegli **New → Blueprint** e collega il repository: Render legge `render.yaml`
   e crea il servizio web `ecumene-server` (piano gratuito).
2. Quando il servizio è attivo, il suo indirizzo è `https://ecumene-server.onrender.com` (o simile).
   Nel gioco, in **Multigiocatore → Server**, l'indirizzo predefinito è `wss://ecumene-server.onrender.com`:
   se Render ha assegnato un nome diverso, scrivi lì `wss://<nome>.onrender.com`.
3. Sul piano gratuito il server si addormenta dopo 15 minuti senza giocatori: il primo collegamento può richiedere circa un minuto.

Per provarlo in locale: `cd server && npm install && node index.js`, poi usa `ws://localhost:8787` come server.

## Piano per le versioni successive

1. **Ere successive giocabili**: Medioevo, Età moderna, industriale, atomica.
   - Ogni era porta nuove unità e una scala temporale diversa.
   - Gli alberi tecnologici arrivano già all'Alto Medioevo.
2. **Età atomica**: tensione globale, deterrenza e rischio di distruzione totale.
3. **Personaggi più ricchi**: matrimoni dinastici e complotti più articolati.
4. **Rotte commerciali** visibili sulla mappa.
