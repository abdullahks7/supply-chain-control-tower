import type { ReactNode } from 'react';
import { cx } from './cx';

export function Card({ title, subtitle, actions, children, className, bodyClassName, icon }: { title?: ReactNode; subtitle?: ReactNode; actions?: ReactNode; children: ReactNode; className?: string; bodyClassName?: string; icon?: ReactNode }) {
  return (
    <section className={cx('panel flex flex-col min-w-0', className)}>
      {(title || actions) && (
        <header className="flex items-start justify-between gap-3 px-4 pt-3.5 pb-2">
          <div className="min-w-0">
            <h2 className="flex items-center gap-2 text-[13px] font-semibold tracking-tight text-fg">
              {icon && <span className="text-accent">{icon}</span>}
              {title}
            </h2>
            {subtitle && <p className="mt-0.5 text-2xs text-faint truncate">{subtitle}</p>}
          </div>
          {actions && <div className="flex shrink-0 items-center gap-1.5">{actions}</div>}
        </header>
      )}
      <div className={cx('min-h-0 flex-1 px-4 pb-4', bodyClassName)}>{children}</div>
    </section>
  );
}

export function Stat({ label, value, sub, tone, mono = true }: { label: string; value: ReactNode; sub?: ReactNode; tone?: 'ok' | 'warn' | 'bad' | 'accent'; mono?: boolean }) {
  const toneCls = tone === 'ok' ? 'text-ok' : tone === 'warn' ? 'text-warn' : tone === 'bad' ? 'text-bad' : tone === 'accent' ? 'text-accent' : 'text-fg';
  return (
    <div className="rounded-lg border border-line bg-panel2/50 px-3 py-2.5 min-w-0">
      <div className="label truncate">{label}</div>
      <div className={cx('mt-1 text-lg font-semibold leading-tight tabular', mono && 'font-mono tracking-tight', toneCls)}>{value}</div>
      {sub && <div className="mt-0.5 text-2xs text-faint truncate">{sub}</div>}
    </div>
  );
}
