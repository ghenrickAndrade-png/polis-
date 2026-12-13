/**
 * Estado do portal: jornada de sete dias, notas e preferências.
 * Tudo aqui é lógica pura (sem DOM), coberta por testes; `storage.ts` cuida de salvar.
 */
export const DAY_COUNT = 7;
export const REGION_COUNT = 7;
export const STATE_VERSION = 1;
export const MAX_TEXT = 600;
export const MAX_NOTES = 200;

export type Theme = 'dark' | 'light';
export type SignalKind = 'answer' | 'move' | 'tonight' | 'note';

/** Um "sinal" é qualquer coisa que a pessoa enviou para o cérebro. */
export interface Signal {
  kind: SignalKind;
  /** dia 1..7 para answer/move/tonight; 0 para notas livres */
  day: number;
  region: number;
  text: string;
  at: number;
}

export interface PortalState {
  v: number;
  theme: Theme;
  introSeen: boolean;
  startedAt: number | null;
  signals: Signal[];
}

export function initialState(theme: Theme = 'dark'): PortalState {
  return { v: STATE_VERSION, theme, introSeen: false, startedAt: null, signals: [] };
}

const clampText = (s: string) => s.replace(/\s+/g, ' ').trim().slice(0, MAX_TEXT);

function isSignal(x: unknown): x is Signal {
  if (!x || typeof x !== 'object') return false;
  const s = x as Record<string, unknown>;
  return (
    (s.kind === 'answer' || s.kind === 'move' || s.kind === 'tonight' || s.kind === 'note') &&
    Number.isInteger(s.day) && (s.day as number) >= 0 && (s.day as number) <= DAY_COUNT &&
    Number.isInteger(s.region) && (s.region as number) >= 0 && (s.region as number) < REGION_COUNT &&
    typeof s.text === 'string' && typeof s.at === 'number' && Number.isFinite(s.at)
  );
}

/** Lê um estado salvo (possivelmente antigo ou corrompido) sem nunca lançar erro. */
export function reviveState(raw: unknown, fallbackTheme: Theme = 'dark'): PortalState {
  const base = initialState(fallbackTheme);
  if (!raw || typeof raw !== 'object') return base;
  const r = raw as Record<string, unknown>;
  const signals = Array.isArray(r.signals) ? r.signals.filter(isSignal).map((s) => ({ ...s, text: s.text.slice(0, MAX_TEXT) })) : [];
  signals.sort((a, b) => a.at - b.at);
  return {
    v: STATE_VERSION,
    theme: r.theme === 'light' || r.theme === 'dark' ? r.theme : fallbackTheme,
    introSeen: r.introSeen === true,
    startedAt: typeof r.startedAt === 'number' && Number.isFinite(r.startedAt) ? r.startedAt : signals.length ? signals[0].at : null,
    signals,
  };
}

export function startJourney(s: PortalState, now: number): PortalState {
  return s.startedAt === null ? { ...s, startedAt: now } : s;
}

export function setTheme(s: PortalState, theme: Theme): PortalState {
  return { ...s, theme };
}

export function markIntroSeen(s: PortalState): PortalState {
  return s.introSeen ? s : { ...s, introSeen: true };
}

/** Sinal de um passo do dia (resposta, gesto, à noite). Reenviar substitui o anterior do mesmo passo. */
export function sendStep(s: PortalState, kind: Exclude<SignalKind, 'note'>, day: number, region: number, text: string, now: number): PortalState {
  if (!Number.isInteger(day) || day < 1 || day > DAY_COUNT) return s;
  if (!canOpenDay(s, day)) return s;
  const clean = clampText(text);
  if (kind !== 'move' && clean.length === 0) return s;
  if (kind !== 'answer' && !stepDone(s, day, 'answer')) return s;
  const signals = s.signals.filter((x) => !(x.kind === kind && x.day === day));
  signals.push({ kind, day, region, text: clean, at: now });
  return { ...s, startedAt: s.startedAt ?? now, signals };
}

/** Nota livre enviada para uma região. */
export function sendNote(s: PortalState, region: number, text: string, now: number): PortalState {
  const clean = clampText(text);
  if (clean.length === 0 || !Number.isInteger(region) || region < 0 || region >= REGION_COUNT) return s;
  const signals = [...s.signals, { kind: 'note' as const, day: 0, region, text: clean, at: now }];
  // mantém no máximo MAX_NOTES notas (as mais novas); passos da jornada nunca são descartados
  let extra = signals.filter((x) => x.kind === 'note').length - MAX_NOTES;
  const trimmed = extra > 0 ? signals.filter((x) => !(x.kind === 'note' && extra-- > 0)) : signals;
  return { ...s, signals: trimmed };
}

export function stepSignal(s: PortalState, day: number, kind: SignalKind): Signal | undefined {
  return s.signals.find((x) => x.kind === kind && x.day === day);
}
export function stepDone(s: PortalState, day: number, kind: SignalKind): boolean {
  return stepSignal(s, day, kind) !== undefined;
}
/** Um dia conta como feito quando a pergunta foi respondida. */
export function dayAnswered(s: PortalState, day: number): boolean {
  return stepDone(s, day, 'answer');
}
/** Dia completo: pergunta + gesto + à noite. */
export function dayComplete(s: PortalState, day: number): boolean {
  return stepDone(s, day, 'answer') && stepDone(s, day, 'move') && stepDone(s, day, 'tonight');
}
export function daysAnswered(s: PortalState): number {
  let n = 0;
  for (let d = 1; d <= DAY_COUNT; d++) if (dayAnswered(s, d)) n++;
  return n;
}
/** Primeiro dia ainda sem resposta (1..7), ou 8 se todos foram respondidos. */
export function nextDay(s: PortalState): number {
  for (let d = 1; d <= DAY_COUNT; d++) if (!dayAnswered(s, d)) return d;
  return DAY_COUNT + 1;
}
/** Pode abrir os dias já respondidos e o próximo da fila. */
export function canOpenDay(s: PortalState, day: number): boolean {
  return Number.isInteger(day) && day >= 1 && day <= DAY_COUNT && day <= nextDay(s);
}
export type JourneyStatus = 'not-started' | 'running' | 'done';
export function journeyStatus(s: PortalState): JourneyStatus {
  if (daysAnswered(s) >= DAY_COUNT) return 'done';
  return s.startedAt === null ? 'not-started' : 'running';
}

export function resetAll(s: PortalState): PortalState {
  return { ...initialState(s.theme), introSeen: s.introSeen };
}
