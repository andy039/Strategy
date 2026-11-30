// Server multigiocatore di Ecumene.
// Ogni stanza ha un orologio: invia a tutti i giocatori, nello stesso ordine, i "giorni" che passano e i comandi
// dei giocatori. Ogni dispositivo esegue la stessa simulazione e il mondo resta identico ovunque.
// Se un dispositivo si disallinea (o entra a partita iniziata) riceve una copia completa dello stato dall'host.
import { createServer } from 'node:http';
import { randomInt } from 'node:crypto';
import { WebSocketServer } from 'ws';

const PORT = Number(process.env.PORT) || 8787;
const DPS = [0, 2, 6, 15]; // giorni al secondo per velocità (come nel gioco)
const MAX_PLAYERS = 8;
const rooms = new Map(); // codice → stanza

const http = createServer((req, res) => {
  res.writeHead(200, { 'content-type': 'text/plain; charset=utf-8', 'access-control-allow-origin': '*' });
  res.end(`Ecumene server: ${rooms.size} stanze attive\n`);
});
const wss = new WebSocketServer({ server: http, maxPayload: 32 * 1024 * 1024 });

function code() {
  const A = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789';
  let c;
  do { c = Array.from({ length: 5 }, () => A[randomInt(A.length)]).join(''); } while (rooms.has(c));
  return c;
}
const send = (ws, m) => { if (ws && ws.readyState === 1) ws.send(JSON.stringify(m)); };
function roster(r) {
  return r.players.map((p) => ({ id: p.id, name: p.name, nation: p.nation, online: !!p.ws, host: p.id === r.host }));
}
function broadcast(r, m) { const s = JSON.stringify(m); for (const p of r.players) if (p.ws && p.ws.readyState === 1) p.ws.send(s); }
function update(r) { broadcast(r, { t: 'room', code: r.code, scenario: r.scenario, players: roster(r), host: r.host, started: r.started, speed: r.speed }); }

// messaggi del "flusso" di gioco: numerati, uguali e nello stesso ordine per tutti
function stream(r, m) { m.n = ++r.seq; broadcast(r, m); }

function setSpeed(r, v) {
  r.speed = Math.max(0, Math.min(3, v | 0));
  clearInterval(r.timer); r.timer = null;
  if (r.started && r.speed > 0) r.timer = setInterval(() => { r.day++; stream(r, { t: 'tick', day: r.day }); }, 1000 / DPS[r.speed]);
  broadcast(r, { t: 'speed', v: r.speed });
}

function leave(r, p) {
  p.ws = null;
  if (r.host === p.id) {
    const next = r.players.find((x) => x.ws);
    if (next) r.host = next.id;
  }
  if (!r.players.some((x) => x.ws)) {
    setSpeed(r, 0);
    r.empty = Date.now();
  } else if (!r.started) {
    r.players = r.players.filter((x) => x.ws);
  }
  update(r);
}

wss.on('connection', (ws) => {
  let room = null, me = null;
  ws.on('message', (raw) => {
    let m;
    try { m = JSON.parse(raw); } catch { return; }
    if (m.t === 'hello') {
      const name = String(m.name || 'Giocatore').slice(0, 24);
      if (m.create) {
        room = { code: code(), scenario: m.create.scenario === '1490' ? '1490' : 'punica', players: [], host: null, started: false, speed: 0, day: 0, seq: 0, seed: randomInt(1, 2147483646), timer: null, hashes: new Map(), empty: 0, nextId: 1 };
        rooms.set(room.code, room);
      } else {
        room = rooms.get(String(m.room || '').toUpperCase().trim());
        if (!room) return send(ws, { t: 'error', msg: 'Partita non trovata: controlla il codice.' });
      }
      // rientro: stesso nome di un giocatore disconnesso
      me = room.players.find((p) => !p.ws && p.name === name);
      if (!me) {
        if (room.players.length >= MAX_PLAYERS) return send(ws, { t: 'error', msg: 'La partita è piena.' });
        if (room.started && !m.spectator && room.players.every((p) => p.ws)) { /* nuovo giocatore a partita iniziata: senza nazione */ }
        me = { id: room.nextId++, name, nation: null, ws: null };
        room.players.push(me);
      }
      me.ws = ws;
      room.empty = 0;
      if (!room.host || !room.players.find((p) => p.id === room.host && p.ws)) room.host = me.id;
      send(ws, { t: 'welcome', you: me.id, code: room.code, seed: room.seed });
      update(room);
      if (room.started) {
        send(ws, { t: 'start', seed: room.seed, scenario: room.scenario, players: roster(room), late: true });
        askState(room, me);
      }
      return;
    }
    if (!room || !me) return;
    switch (m.t) {
      case 'pick': {
        if (room.started) return;
        const nat = m.nation ? String(m.nation) : null;
        if (nat && room.players.some((p) => p !== me && p.nation === nat)) return send(ws, { t: 'error', msg: 'Questo paese è già stato scelto.' });
        me.nation = nat; update(room); break;
      }
      case 'scenario': if (me.id === room.host && !room.started) { room.scenario = m.id === '1490' ? '1490' : 'punica'; for (const p of room.players) p.nation = null; update(room); } break;
      case 'start': {
        if (me.id !== room.host || room.started) return;
        const ready = room.players.filter((p) => p.ws && p.nation);
        if (!ready.length) return send(ws, { t: 'error', msg: 'Nessun giocatore ha scelto un paese.' });
        room.players = room.players.filter((p) => p.nation);
        room.started = true; room.day = 0; room.seq = 0;
        broadcast(room, { t: 'start', seed: room.seed, scenario: room.scenario, players: roster(room) });
        update(room);
        break;
      }
      case 'speed': if (room.started) setSpeed(room, m.v); break;
      case 'cmd': if (room.started && me.nation) stream(room, { t: 'cmd', from: me.nation, pid: me.id, id: m.id, c: m.c }); break;
      case 'chat': broadcast(room, { t: 'chat', from: me.name, nation: me.nation, text: String(m.text || '').slice(0, 300) }); break;
      case 'hash': {
        // confronto con l'host: se diverso, il giocatore riceve lo stato completo
        const key = m.day;
        const h = room.hashes.get(key) ?? {};
        h[me.id] = m.h;
        room.hashes.set(key, h);
        if (room.hashes.size > 20) room.hashes.delete(room.hashes.keys().next().value);
        const hostH = h[room.host];
        if (hostH !== undefined) for (const p of room.players) if (p.id !== room.host && h[p.id] !== undefined && h[p.id] !== hostH && !h['sync' + p.id]) { h['sync' + p.id] = true; askState(room, p); }
        break;
      }
      case 'state': {
        // copia dello stato dall'host verso chi ne ha bisogno
        const target = room.players.find((p) => p.id === m.for);
        if (me.id === room.host && target) send(target.ws, { t: 'state', n: m.n, data: m.data });
        break;
      }
    }
  });
  ws.on('close', () => { if (room && me) leave(room, me); });
  ws.on('error', () => {});
});

function askState(r, p) {
  const host = r.players.find((x) => x.id === r.host);
  if (host && host.ws && host !== p) send(host.ws, { t: 'needState', for: p.id });
}

// pulizia delle stanze vuote da più di 30 minuti; ping per tenere vive le connessioni
setInterval(() => {
  for (const [c, r] of rooms) if (r.empty && Date.now() - r.empty > 30 * 60 * 1000) { clearInterval(r.timer); rooms.delete(c); }
  for (const ws of wss.clients) { try { ws.ping(); } catch { /* niente */ } }
}, 30000);

http.listen(PORT, () => console.log(`Ecumene server in ascolto sulla porta ${PORT}`));
