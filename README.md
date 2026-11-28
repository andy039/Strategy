# Ecumene

Strategia politica e militare **in tempo reale** sul mondo antico. Primo prototipo: **il Mediterraneo nel 264 a.C.**, all'inizio della Prima guerra punica.

Non c'è vittoria né sconfitta: guidi uno Stato e la sua dinastia (o classe dirigente) finché vuoi. Se la tua nazione viene distrutta, la storia del mondo prosegue.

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
| Chiudere un pannello | Esc | × |

Da lontano vedi la **mappa politica**, con i colori delle nazioni. Avvicinandoti, la mappa si trasforma gradualmente nella **cartina fisica** reale: rilievi, fiumi, deserti, città. La barra a sinistra offre anche le mappe diplomatica, del malcontento e fisica.

## Sistemi di gioco

- **Mappa reale**: 268 province e 41 zone di mare ricavate da dati veri: elevazione (Terrarium/AWS), coste, laghi, fiumi e deserti (Natural Earth). I confini seguono il terreno: le catene montuose fanno da frontiera.
- **69 nazioni storiche** del 264 a.C., con sovrani reali: Roma (consoli), Cartagine, Siracusa di Ierone II, la Macedonia di Antigono Gonata, l'Egitto di Tolomeo II, i Seleucidi, i regni ellenistici, le leghe greche, i popoli celti, iberici, numidi, sciti e molti altri. Guerre iniziali storiche: la Prima guerra punica e la Guerra cremonidea.
- **Risorse**: popolazione, ricchezza (talenti), sapere, stabilità, più manodopera e stanchezza di guerra.
- **Economia**: tasse, commercio marittimo, mantenimento di eserciti e flotte. Sette edifici: fattorie, mercato, porto, caserma, tempio, biblioteca, mura.
- **Combattimento avanzato**:
  - Le battaglie durano giorni e hanno fasi: schermaglie, mischia, battaglia campale.
  - Ogni esercito si schiera con centro, ali e tiratori; l'ampiezza del fronte dipende dal terreno.
  - La cavalleria che vince sulle ali aggira il centro nemico.
  - Il morale crolla con le perdite, e chi si rompe fugge inseguito dalla cavalleria.
  - Gli elefanti possono imbizzarrirsi; attraversare un fiume penalizza chi attacca.
  - **5 tattiche** si contrastano a vicenda: assalto, difesa, accerchiamento, finta ritirata, schermaglia. I generali abili prevedono la mossa nemica.
  - Le unità cambiano per cultura (legionari, falangiti, cavalleria numida, catafratti, frombolieri baleari…).
- **Assedi** con guarnigioni, macchine d'assedio, blocco navale e assalti alle mura.
- **Flotte**: triremi e quinqueremi. I trasporti senza scorta vengono affondati.
- **Rifornimenti e logoramento**: gli eserciti troppo grandi soffrono la fame, soprattutto d'inverno in montagna e d'estate nel deserto.
- **Diplomazia**: alleanze, doni, vassalli (tributi, annessione, guerre d'indipendenza), rivendicazioni, tregue. La pace si negozia con punteggio di guerra e termini: pace bianca, cessione di province, tributo, vassallaggio.
- **Dinastie e politica interna**:
  - Sovrani ed eredi invecchiano, muoiono e si succedono, con reggenze e crisi di successione. I pretendenti scatenano guerre civili e possono fondare una nuova dinastia.
  - Le repubbliche tengono elezioni periodiche, in cui scegli tu il candidato.
  - Il malcontento genera rivolte. Le province ribelli possono proclamare l'indipendenza: così nascono nuove nazioni.
- **Intelligenza artificiale**: ogni nazione recluta, costruisce, ricerca, dichiara guerre, stringe alleanze, assedia, si ritira davanti a forze superiori e tratta la pace.
- **18 tecnologie** dell'Antichità.

## Struttura del codice

```
scripts/build-map.ts   pipeline che genera la mappa (rilievo, province, confini, adiacenze)
src/data/world264.ts   scenario storico: province, nazioni, sovrani, guerre iniziali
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

## Piano per le versioni successive

1. **Ere e scala temporale variabile**: Preistoria, Antichità, Medioevo, Età moderna, Età industriale, Età atomica.
   - La velocità del tempo cambia con l'era: un giorno di gioco nell'Antichità, settimane o mesi nella Preistoria.
   - Ogni era porta nuove unità, edifici e tecnologie.
   - Si passa all'era successiva con il sapere accumulato e con degli eventi.
2. **Mappa del mondo intero**: la pipeline è già parametrica. Basta estendere i limiti geografici e aggiungere le province e gli scenari di partenza.
3. **Età atomica**:
   - Tensione globale e deterrenza.
   - Crisi che possono degenerare in escalation, fino al rischio di distruzione totale.
4. **Personaggi più ricchi**: matrimoni dinastici, consiglieri, complotti.
5. **Commercio**: rotte commerciali e risorse strategiche (ferro, cavalli, grano, legname).
