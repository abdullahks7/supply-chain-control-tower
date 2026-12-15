import { useMemo } from 'react';
import { useStore } from '../../lib/state/store';

export interface ChartTheme {
  dark: boolean;
  fg: string;
  muted: string;
  faint: string;
  line: string;
  panel: string;
  panel2: string;
  accent: string;
  ok: string;
  warn: string;
  bad: string;
  violet: string;
  series: string[];
  tooltip: Record<string, unknown>;
  axis: (extra?: Record<string, unknown>) => Record<string, unknown>;
  grid: (extra?: Record<string, unknown>) => Record<string, unknown>;
}

const rgb = (v: string, a = 1) => `rgba(${v.trim().split(/\s+/).join(',')},${a})`;

export function useChartTheme(): ChartTheme {
  const { theme } = useStore();
  return useMemo(() => {
    const cs = getComputedStyle(document.documentElement);
    const v = (n: string, a = 1) => rgb(cs.getPropertyValue(`--${n}`) || '0 0 0', a);
    const t: ChartTheme = {
      dark: theme === 'dark',
      fg: v('fg'),
      muted: v('muted'),
      faint: v('faint'),
      line: v('line'),
      panel: v('panel'),
      panel2: v('panel2'),
      accent: v('accent'),
      ok: v('ok'),
      warn: v('warn'),
      bad: v('bad'),
      violet: v('violet'),
      series: [v('accent'), v('violet'), v('warn'), v('ok'), v('bad'), v('muted')],
      tooltip: {
        backgroundColor: v('panel', 0.96),
        borderColor: v('line'),
        borderWidth: 1,
        padding: [8, 10],
        textStyle: { color: v('fg'), fontSize: 12, fontFamily: 'Inter Variable, system-ui, sans-serif' },
        extraCssText: 'border-radius:10px;box-shadow:0 12px 32px -12px rgba(0,0,0,.45);backdrop-filter:blur(6px);',
      },
      axis: (extra = {}) => ({
        axisLine: { lineStyle: { color: v('line') } },
        axisTick: { show: false },
        axisLabel: { color: v('faint'), fontSize: 10.5, fontFamily: 'Inter Variable, system-ui, sans-serif' },
        splitLine: { lineStyle: { color: v('line', 0.6), type: [3, 4] } },
        nameTextStyle: { color: v('faint'), fontSize: 10.5 },
        ...extra,
      }),
      grid: (extra = {}) => ({ left: 8, right: 12, top: 24, bottom: 8, containLabel: true, ...extra }),
    };
    return t;
  }, [theme]);
}
