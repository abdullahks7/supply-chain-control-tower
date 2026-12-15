import { Check, ChevronDown } from 'lucide-react';
import { useEffect, useId, useRef, useState, type ReactNode } from 'react';
import { AnimatePresence, motion } from 'framer-motion';
import { cx } from './cx';

export function Slider({ label, value, min, max, step, onChange, format, hint, testId }: { label: string; value: number; min: number; max: number; step: number; onChange: (v: number) => void; format?: (v: number) => string; hint?: string; testId?: string }) {
  const id = useId();
  const pct = ((value - min) / (max - min)) * 100;
  return (
    <div className="space-y-1">
      <div className="flex items-baseline justify-between gap-2">
        <label htmlFor={id} className="text-xs text-muted">
          {label}
        </label>
        <span className="font-mono text-xs font-medium text-fg tabular">{format ? format(value) : value}</span>
      </div>
      <input
        id={id}
        data-testid={testId}
        type="range"
        className="range"
        min={min}
        max={max}
        step={step}
        value={value}
        style={{ ['--pct' as string]: `${pct}%` }}
        onChange={(e) => onChange(Number(e.target.value))}
      />
      {hint && <p className="text-2xs text-faint">{hint}</p>}
    </div>
  );
}

export function Segmented<T extends string | number>({ options, value, onChange, size = 'sm', ariaLabel }: { options: { value: T; label: ReactNode; title?: string }[]; value: T; onChange: (v: T) => void; size?: 'sm' | 'xs'; ariaLabel?: string }) {
  return (
    <div role="radiogroup" aria-label={ariaLabel} className="inline-flex items-center rounded-lg border border-line bg-panel2/60 p-0.5">
      {options.map((o) => (
        <button
          key={String(o.value)}
          role="radio"
          aria-checked={o.value === value}
          title={o.title}
          onClick={() => onChange(o.value)}
          className={cx(
            'relative rounded-md font-medium transition-colors',
            size === 'sm' ? 'h-7 px-2.5 text-xs' : 'h-6 px-2 text-2xs',
            o.value === value ? 'text-fg' : 'text-faint hover:text-muted',
          )}
        >
          {o.value === value && <motion.span layoutId={undefined} className="absolute inset-0 rounded-md bg-panel border border-line shadow-sm" />}
          <span className="relative">{o.label}</span>
        </button>
      ))}
    </div>
  );
}

export interface SelectOption {
  value: string;
  label: string;
  hint?: string;
  group?: string;
}

export function Select({ value, options, onChange, label, icon, className, testId, align = 'left' }: { value: string; options: SelectOption[]; onChange: (v: string) => void; label: string; icon?: ReactNode; className?: string; testId?: string; align?: 'left' | 'right' }) {
  const [open, setOpen] = useState(false);
  const [q, setQ] = useState('');
  const [hi, setHi] = useState(0);
  const ref = useRef<HTMLDivElement>(null);
  const current = options.find((o) => o.value === value);
  const filtered = q ? options.filter((o) => `${o.label} ${o.hint ?? ''}`.toLowerCase().includes(q.toLowerCase())) : options;

  useEffect(() => {
    if (!open) return;
    const onDoc = (e: MouseEvent) => {
      if (ref.current && !ref.current.contains(e.target as Node)) setOpen(false);
    };
    document.addEventListener('mousedown', onDoc);
    return () => document.removeEventListener('mousedown', onDoc);
  }, [open]);
  useEffect(() => {
    if (open) {
      setQ('');
      setHi(Math.max(0, options.findIndex((o) => o.value === value)));
    }
  }, [open, options, value]);

  const choose = (v: string) => {
    onChange(v);
    setOpen(false);
  };
  const active = value !== 'all' && value !== '';
  return (
    <div ref={ref} className={cx('relative', className)}>
      <button
        data-testid={testId}
        aria-haspopup="listbox"
        aria-expanded={open}
        aria-label={label}
        onClick={() => setOpen((o) => !o)}
        className={cx(
          'flex h-8 w-full items-center gap-1.5 rounded-lg border px-2.5 text-xs transition-colors',
          active ? 'border-accent/50 bg-accent/10 text-fg' : 'border-line bg-panel2/60 text-muted hover:text-fg hover:border-faint/40',
        )}
      >
        {icon && <span className={active ? 'text-accent' : 'text-faint'}>{icon}</span>}
        <span className="text-faint hidden xl:inline">{label}:</span>
        <span className="truncate font-medium">{current?.label ?? 'All'}</span>
        <ChevronDown size={13} className="ml-auto shrink-0 text-faint" />
      </button>
      <AnimatePresence>
        {open && (
          <motion.div
            initial={{ opacity: 0, y: -4, scale: 0.98 }}
            animate={{ opacity: 1, y: 0, scale: 1 }}
            exit={{ opacity: 0, y: -4, scale: 0.98 }}
            transition={{ duration: 0.12 }}
            className={cx('absolute z-50 mt-1 w-64 overflow-hidden rounded-xl border border-line bg-panel shadow-2xl', align === 'right' ? 'right-0' : 'left-0')}
          >
            {options.length > 8 && (
              <div className="border-b border-line p-1.5">
                <input
                  autoFocus
                  value={q}
                  onChange={(e) => {
                    setQ(e.target.value);
                    setHi(0);
                  }}
                  onKeyDown={(e) => {
                    if (e.key === 'ArrowDown') { e.preventDefault(); setHi((h) => Math.min(filtered.length - 1, h + 1)); }
                    if (e.key === 'ArrowUp') { e.preventDefault(); setHi((h) => Math.max(0, h - 1)); }
                    if (e.key === 'Enter' && filtered[hi]) choose(filtered[hi].value);
                    if (e.key === 'Escape') setOpen(false);
                  }}
                  placeholder={`Search ${label.toLowerCase()}…`}
                  className="h-7 w-full rounded-md bg-panel2 px-2 text-xs text-fg placeholder:text-faint outline-none"
                />
              </div>
            )}
            <ul role="listbox" className="max-h-72 overflow-auto p-1 scroll-thin">
              {filtered.map((o, i) => (
                <li key={o.value}>
                  {o.group && (i === 0 || filtered[i - 1].group !== o.group) && <div className="px-2 pb-1 pt-2 label">{o.group}</div>}
                  <button
                    role="option"
                    aria-selected={o.value === value}
                    onMouseEnter={() => setHi(i)}
                    onClick={() => choose(o.value)}
                    className={cx('flex w-full items-center gap-2 rounded-md px-2 py-1.5 text-left text-xs', i === hi ? 'bg-panel2 text-fg' : 'text-muted')}
                  >
                    <span className="w-3.5 shrink-0">{o.value === value && <Check size={13} className="text-accent" />}</span>
                    <span className="truncate">{o.label}</span>
                    {o.hint && <span className="ml-auto shrink-0 text-2xs text-faint">{o.hint}</span>}
                  </button>
                </li>
              ))}
              {!filtered.length && <li className="px-2 py-3 text-center text-xs text-faint">No matches</li>}
            </ul>
          </motion.div>
        )}
      </AnimatePresence>
    </div>
  );
}
