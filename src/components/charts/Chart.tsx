import ReactEChartsCore from 'echarts-for-react/lib/core';
import * as echarts from 'echarts/core';
import { BarChart, HeatmapChart, LineChart, RadarChart, ScatterChart } from 'echarts/charts';
import { DataZoomComponent, GridComponent, TitleComponent, LegendComponent, MarkAreaComponent, MarkLineComponent, MarkPointComponent, RadarComponent, TooltipComponent, VisualMapComponent } from 'echarts/components';
import { CanvasRenderer } from 'echarts/renderers';
import type { EChartsOption } from 'echarts';
import { memo } from 'react';

echarts.use([LineChart, BarChart, ScatterChart, RadarChart, HeatmapChart, GridComponent, TitleComponent, TooltipComponent, LegendComponent, MarkLineComponent, MarkAreaComponent, MarkPointComponent, DataZoomComponent, RadarComponent, VisualMapComponent, CanvasRenderer]);

export interface ChartProps {
  option: EChartsOption;
  height?: number | string;
  className?: string;
  onEvents?: Record<string, (params: unknown) => void>;
  ariaLabel?: string;
}

function ChartImpl({ option, height = 260, className, onEvents, ariaLabel }: ChartProps) {
  return (
    <div role="img" aria-label={ariaLabel ?? 'chart'} className={className} style={{ height }}>
      <ReactEChartsCore echarts={echarts} option={option} notMerge lazyUpdate style={{ height: '100%', width: '100%' }} onEvents={onEvents} opts={{ renderer: 'canvas' }} />
    </div>
  );
}

export const Chart = memo(ChartImpl);
