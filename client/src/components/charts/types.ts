import type { ChartConfig, ChartPoint } from '../../api/types';

/** Props shared by every chart view: a validated configuration and its points. */
export interface ChartViewProps {
  config: ChartConfig;
  data: ChartPoint[];
  height?: number;
}
