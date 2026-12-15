import { dayToDate } from '../data/generate';

const nf0 = new Intl.NumberFormat('en-US', { maximumFractionDigits: 0 });
const nf1 = new Intl.NumberFormat('en-US', { maximumFractionDigits: 1, minimumFractionDigits: 1 });

export const fmtInt = (n: number) => (Number.isFinite(n) ? nf0.format(n) : '—');
export const fmt1 = (n: number) => (Number.isFinite(n) ? nf1.format(n) : '—');
export const fmtPct = (n: number, d = 1) => (Number.isFinite(n) ? `${(n * 100).toFixed(d)}%` : '—');

export function fmtMoney(n: number, compact = true): string {
  if (!Number.isFinite(n)) return '—';
  const a = Math.abs(n);
  const sign = n < 0 ? '−' : '';
  if (compact && a >= 1e6) return `${sign}$${(a / 1e6).toFixed(a >= 1e7 ? 1 : 2)}M`;
  if (compact && a >= 1e4) return `${sign}$${(a / 1e3).toFixed(a >= 1e5 ? 0 : 1)}k`;
  if (a < 10) return `${sign}$${a.toFixed(2)}`;
  return `${sign}$${nf0.format(a)}`;
}

export function fmtCompact(n: number): string {
  const a = Math.abs(n);
  if (a >= 1e6) return `${(n / 1e6).toFixed(1)}M`;
  if (a >= 1e3) return `${(n / 1e3).toFixed(a >= 1e4 ? 0 : 1)}k`;
  return nf0.format(n);
}

const dShort = new Intl.DateTimeFormat('en-US', { month: 'short', day: 'numeric', timeZone: 'UTC' });
const dLong = new Intl.DateTimeFormat('en-US', { month: 'short', day: 'numeric', year: 'numeric', timeZone: 'UTC' });
const dTime = new Intl.DateTimeFormat('en-US', { month: 'short', day: 'numeric', hour: '2-digit', minute: '2-digit', hour12: false, timeZone: 'UTC' });
const tOnly = new Intl.DateTimeFormat('en-US', { hour: '2-digit', minute: '2-digit', hour12: false, timeZone: 'UTC' });

export const fmtDay = (day: number) => dShort.format(dayToDate(day));
export const fmtDayLong = (day: number) => dLong.format(dayToDate(day));
export const fmtDateTime = (t: number) => `${dTime.format(new Date(t))} UTC`;
export const fmtTime = (t: number) => tOnly.format(new Date(t));
export const isoDay = (day: number) => dayToDate(day).toISOString().slice(0, 10);
