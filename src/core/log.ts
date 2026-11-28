import type { GameState, LogEntry } from './types';

export function log(s: GameState, testo: string, tipo: LogEntry['tipo'] = 'info', luogo?: string, nazioni?: string[]) {
  s.log.push({ giorno: s.giorno, testo, tipo, luogo, nazioni });
  if (s.log.length > 400) s.log.splice(0, s.log.length - 400);
}

// osservatori opzionali (UI)
type Listener = (e: { tipo: string; dati?: unknown }) => void;
const listeners: Listener[] = [];
export function onGameEvent(l: Listener) { listeners.push(l); }
export function emit(tipo: string, dati?: unknown) { for (const l of listeners) l({ tipo, dati }); }
