import { DAY_COUNT, REGION_COUNT, daysAnswered, type PortalState, type Signal } from './state';

const DAY_MS = 86_400_000;

/** Meia-noite local do dia de `t`. */
export function startOfDay(t: number): number {
  const d = new Date(t);
  d.setHours(0, 0, 0, 0);
  return d.getTime();
}

const WEIGHT: Record<Signal['kind'], number> = { answer: 0.55, move: 0.2, tonight: 0.25, note: 0.08 };

/** Quanto cada região está acesa (0..1). Responder a pergunta já acende bem; gesto, noite e notas completam. */
export function regionLevels(s: PortalState): number[] {
  const lv = new Array<number>(REGION_COUNT).fill(0);
  for (const sig of s.signals) lv[sig.region] += WEIGHT[sig.kind];
  return lv.map((x) => Math.min(1, Math.round(x * 100) / 100));
}

export function regionSignalCounts(s: PortalState): number[] {
  const c = new Array<number>(REGION_COUNT).fill(0);
  for (const sig of s.signals) c[sig.region]++;
  return c;
}

export interface Stats {
  firedToday: number;
  firedWeek: number;
  regionsLit: number;
  daysDone: number;
  perDay: number;
  lastPulseAt: number | null;
  signals: number;
  topRegion: number | null;
}

export function computeStats(s: PortalState, now: number): Stats {
  const today = startOfDay(now);
  const weekAgo = today - 6 * DAY_MS;
  let firedToday = 0;
  let firedWeek = 0;
  let last: number | null = null;
  let first = s.startedAt === null ? Infinity : Math.min(s.startedAt, now);
  for (const sig of s.signals) {
    // um instante à frente do relógio (salvo com o relógio adiantado) conta como agora
    const at = Math.min(sig.at, now);
    if (at >= today) firedToday++;
    if (at >= weekAgo) firedWeek++;
    if (last === null || at > last) last = at;
    if (at < first) first = at;
  }
  const counts = regionSignalCounts(s);
  let top: number | null = null;
  for (let i = 0; i < REGION_COUNT; i++) if (counts[i] > 0 && (top === null || counts[i] > counts[top])) top = i;
  // um instante fora do alcance de Date dá NaN aqui: nesse caso conta como um dia só
  const span = first === Infinity ? 1 : Math.floor((today - startOfDay(first)) / DAY_MS) + 1;
  const spanDays = Number.isFinite(span) ? Math.max(1, span) : 1;
  return {
    firedToday,
    firedWeek,
    regionsLit: regionLevels(s).filter((x) => x > 0).length,
    daysDone: Math.min(DAY_COUNT, daysAnswered(s)),
    perDay: s.signals.length / spanDays,
    lastPulseAt: last,
    signals: s.signals.length,
    topRegion: top,
  };
}

/** "agora", "3 min", "2 h", "4 d" — quanto tempo desde o último pulso. */
export function formatAgo(at: number | null, now: number, none = 'nenhum ainda'): string {
  if (at === null) return none;
  const sec = Math.max(0, Math.floor((now - at) / 1000));
  if (sec < 45) return 'agora';
  const min = Math.round(sec / 60);
  if (min < 60) return `${min} min`;
  const h = Math.round(min / 60);
  if (h < 24) return `${h} h`;
  return `${Math.round(h / 24)} d`;
}

/** Quantos sinais caíram em cada um dos últimos `n` dias (o mais recente por último). */
export function dailyHistogram(s: PortalState, now: number, n: number): number[] {
  const out = new Array<number>(n).fill(0);
  const today = startOfDay(now);
  for (const sig of s.signals) {
    const idx = n - 1 - Math.floor((today - startOfDay(Math.min(sig.at, now))) / DAY_MS);
    if (idx >= 0 && idx < n) out[idx]++;
  }
  return out;
}

export const pad3 = (n: number) => String(Math.max(0, Math.min(999, Math.round(n)))).padStart(3, '0');
export const fmtDeg = (n: number, signed = false) => `${signed && n >= 0 ? '+' : ''}${n.toFixed(1).replace('.', ',')}°`;
export const fmtNum = (n: number, digits = 1) => n.toFixed(digits).replace('.', ',');
