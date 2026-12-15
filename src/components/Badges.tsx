import type { ReactNode } from 'react';
import { cx } from './cx';

export type Tone = 'ok' | 'warn' | 'bad' | 'accent' | 'muted' | 'violet';
const toneCls: Record<Tone, string> = {
  ok: 'bg-ok/10 text-ok ring-ok/25',
  warn: 'bg-warn/10 text-warn ring-warn/25',
  bad: 'bg-bad/10 text-bad ring-bad/25',
  accent: 'bg-accent/10 text-accent ring-accent/25',
  muted: 'bg-panel2 text-muted ring-line',
  violet: 'bg-violet/10 text-violet ring-violet/25',
};

export function Badge({ tone = 'muted', children, className, dot }: { tone?: Tone; children: ReactNode; className?: string; dot?: boolean }) {
  return (
    <span className={cx('chip ring-1 ring-inset whitespace-nowrap', toneCls[tone], className)}>
      {dot && <span className="h-1.5 w-1.5 rounded-full bg-current" />}
      {children}
    </span>
  );
}

export const statusTone = (s: string): Tone => (s === 'on-time' ? 'ok' : s === 'at-risk' ? 'warn' : s === 'delayed' ? 'bad' : 'muted');
export const severityTone = (s: string): Tone => (s === 'critical' ? 'bad' : s === 'high' ? 'warn' : s === 'medium' ? 'accent' : 'muted');
export const statusColor = (s: string) => (s === 'on-time' ? 'rgb(var(--ok))' : s === 'at-risk' ? 'rgb(var(--warn))' : 'rgb(var(--bad))');
