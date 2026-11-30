// Collegamento al server multigiocatore: stanza, giocatori e flusso dei giorni e dei comandi.
import type { Cmd } from '../core/commands';

export interface NetPlayer { id: number; name: string; nation: string | null; online: boolean; host: boolean }
export type StreamMsg = { t: 'tick'; n: number; day: number } | { t: 'cmd'; n: number; from: string; pid: number; id: number; c: Cmd };

export const DEFAULT_SERVER = 'wss://ecumene-server.onrender.com';
const KEY_SERVER = 'ecumene-server', KEY_NAME = 'ecumene-nome';
export function savedServer() { try { return localStorage.getItem(KEY_SERVER) || DEFAULT_SERVER; } catch { return DEFAULT_SERVER; } }
export function savedName() { try { return localStorage.getItem(KEY_NAME) || ''; } catch { return ''; } }
function remember(server: string, name: string) { try { localStorage.setItem(KEY_SERVER, server); localStorage.setItem(KEY_NAME, name); } catch { /* niente */ } }

export interface NetEvents {
  room(n: Net): void;
  start(n: Net, seed: number, scenario: string, late: boolean): void;
  speed(v: number): void;
  chat(from: string, text: string): void;
  error(msg: string): void;
  closed(): void;
  needState(forId: number): void;
  state(n: number, data: string): void;
}

export class Net {
  ws: WebSocket | null = null;
  you = 0;
  code = '';
  seed = 0;
  scenario = 'punica';
  players: NetPlayer[] = [];
  host = 0;
  started = false;
  speed = 0;
  // flusso di gioco: messaggi in attesa di essere eseguiti, e gli ultimi eseguiti (per riallinearsi)
  queue: StreamMsg[] = [];
  lastN = 0;
  waitingState = false;
  private seq = 1;
  pending = new Map<number, string | undefined>();
  constructor(public server: string, public name: string, private ev: NetEvents) {}

  get me() { return this.players.find((p) => p.id === this.you); }
  get isHost() { return this.host === this.you; }
  get myNation() { return this.me?.nation ?? null; }

  connect(opts: { create?: { scenario: string }; room?: string }) {
    remember(this.server, this.name);
    return new Promise<void>((resolve, reject) => {
      let ok = false;
      let ws: WebSocket;
      try { ws = new WebSocket(this.server); } catch { reject(new Error('Indirizzo del server non valido')); return; }
      this.ws = ws;
      const timer = setTimeout(() => { if (!ok) { ws.close(); reject(new Error('Il server non risponde (se è appena stato avviato, riprova tra un minuto).')); } }, 70000);
      ws.onopen = () => ws.send(JSON.stringify({ t: 'hello', name: this.name, ...opts }));
      ws.onerror = () => { if (!ok) { clearTimeout(timer); reject(new Error('Impossibile collegarsi al server.')); } };
      ws.onclose = () => { if (ok) this.ev.closed(); };
      ws.onmessage = (e) => {
        let m: Record<string, unknown>;
        try { m = JSON.parse(String(e.data)); } catch { return; }
        if (m.t === 'welcome') { ok = true; clearTimeout(timer); this.you = m.you as number; this.code = m.code as string; this.seed = m.seed as number; resolve(); return; }
        if (m.t === 'error' && !ok) { clearTimeout(timer); reject(new Error(m.msg as string)); ws.close(); return; }
        this.handle(m);
      };
    });
  }
  private handle(m: Record<string, unknown>) {
    switch (m.t) {
      case 'room':
        this.players = m.players as NetPlayer[]; this.host = m.host as number; this.scenario = m.scenario as string; this.started = m.started as boolean; this.speed = (m.speed as number) ?? 0;
        this.ev.room(this); break;
      case 'start':
        this.started = true; this.seed = m.seed as number; this.scenario = m.scenario as string; this.players = m.players as NetPlayer[];
        if (m.late) this.waitingState = true;
        this.ev.start(this, this.seed, this.scenario, !!m.late); break;
      case 'tick': case 'cmd': this.queue.push(m as unknown as StreamMsg); break;
      case 'speed': this.speed = m.v as number; this.ev.speed(this.speed); break;
      case 'chat': this.ev.chat(m.from as string, m.text as string); break;
      case 'error': this.ev.error(m.msg as string); break;
      case 'needState': this.ev.needState(m.for as number); break;
      case 'state': this.ev.state(m.n as number, m.data as string); break;
    }
  }
  private out(m: object) { if (this.ws?.readyState === 1) this.ws.send(JSON.stringify(m)); }
  pick(nation: string | null) { this.out({ t: 'pick', nation }); }
  setScenario(id: string) { this.out({ t: 'scenario', id }); }
  start() { this.out({ t: 'start' }); }
  setSpeed(v: number) { this.out({ t: 'speed', v }); }
  chat(text: string) { this.out({ t: 'chat', text }); }
  hash(day: number, h: string) { this.out({ t: 'hash', day, h }); }
  sendState(forId: number, data: string) { this.out({ t: 'state', for: forId, n: this.lastN, data }); }
  send(c: Cmd, okMsg?: string) {
    const id = this.seq++;
    this.pending.set(id, okMsg);
    this.out({ t: 'cmd', id, c });
  }
  close() { this.ws?.close(); this.ws = null; }
}
