import { AnimatePresence, motion } from 'framer-motion';
import { CheckCircle2, Info, SearchX, TriangleAlert, X } from 'lucide-react';
import type { ReactNode } from 'react';
import { useStore } from '../lib/state/store';
import { cx } from './cx';

export function Skeleton({ className }: { className?: string }) {
  return (
    <div className={cx('relative overflow-hidden rounded-lg bg-panel2', className)}>
      <div className="absolute inset-0 -translate-x-full animate-shimmer bg-gradient-to-r from-transparent via-fg/[0.04] to-transparent" />
    </div>
  );
}

export function EmptyState({ title, body, action, icon }: { title: string; body?: string; action?: ReactNode; icon?: ReactNode }) {
  return (
    <div className="flex h-full min-h-[160px] flex-col items-center justify-center gap-2 px-6 py-8 text-center">
      <div className="grid h-10 w-10 place-items-center rounded-full border border-line bg-panel2 text-faint">{icon ?? <SearchX size={18} />}</div>
      <div className="text-sm font-medium text-fg">{title}</div>
      {body && <p className="max-w-xs text-xs text-faint">{body}</p>}
      {action}
    </div>
  );
}

export function Toasts() {
  const { toasts, dismissToast } = useStore();
  return (
    <div className="pointer-events-none fixed bottom-4 right-4 z-[80] flex w-80 flex-col gap-2" aria-live="polite">
      <AnimatePresence>
        {toasts.map((t) => (
          <motion.div
            key={t.id}
            layout
            initial={{ opacity: 0, y: 12, scale: 0.97 }}
            animate={{ opacity: 1, y: 0, scale: 1 }}
            exit={{ opacity: 0, x: 24 }}
            className="pointer-events-auto flex items-start gap-2.5 rounded-xl border border-line bg-panel/95 p-3 shadow-2xl backdrop-blur"
          >
            <span className={cx('mt-0.5', t.tone === 'ok' ? 'text-ok' : t.tone === 'warn' ? 'text-warn' : 'text-accent')}>
              {t.tone === 'ok' ? <CheckCircle2 size={16} /> : t.tone === 'warn' ? <TriangleAlert size={16} /> : <Info size={16} />}
            </span>
            <div className="min-w-0 flex-1">
              <div className="text-xs font-semibold text-fg">{t.title}</div>
              {t.body && <div className="mt-0.5 text-2xs text-muted">{t.body}</div>}
            </div>
            <button aria-label="Dismiss" onClick={() => dismissToast(t.id)} className="text-faint hover:text-fg">
              <X size={14} />
            </button>
          </motion.div>
        ))}
      </AnimatePresence>
    </div>
  );
}
