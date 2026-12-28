import {
  CandlestickSeries,
  createChart,
  createSeriesMarkers,
  HistogramSeries,
  type IChartApi,
  LineSeries,
} from "lightweight-charts";
import { useEffect, useRef } from "react";
import { type Bar, movingAverage } from "../lib/bars";
import type { TradeMark } from "../lib/trades";
import { baseOptions, readTheme, useThemeVersion } from "./chart-theme";

export const AVERAGE_COLOURS: Record<number, string> = { 50: "#e0922f", 200: "#5b7fd6" };

export interface PriceChartProps {
  bars: Bar[];
  candles: boolean;
  volume: boolean;
  averages: number[];
  marks: TradeMark[];
  /** Index of the first bar to show; earlier ones are a scroll away. */
  from: number;
  label: string;
  locale: string;
  formatPrice: (value: number) => string;
  /** The day under the pointer, or null when it leaves the chart. */
  onHover: (time: string | null) => void;
}

export function PriceChart(props: PriceChartProps) {
  const { bars, candles, volume, averages, marks, from, label, locale } = props;
  const host = useRef<HTMLDivElement>(null);
  const chart = useRef<IChartApi | null>(null);
  const latest = useRef(props);
  latest.current = props;
  const theme = useThemeVersion();
  const averagesKey = averages.join();

  useEffect(() => {
    const element = host.current!;
    const colours = readTheme(element);
    const api = createChart(element, {
      ...baseOptions(colours),
      rightPriceScale: { borderVisible: false, scaleMargins: { top: 0.1, bottom: volume ? 0.25 : 0.08 } },
      localization: { locale, priceFormatter: (value: number) => latest.current.formatPrice(value) },
    });
    chart.current = api;

    if (volume) {
      const series = api.addSeries(HistogramSeries, {
        priceScaleId: "volume",
        priceFormat: { type: "volume" },
        lastValueVisible: false,
        priceLineVisible: false,
      });
      series.priceScale().applyOptions({ scaleMargins: { top: 0.82, bottom: 0 } });
      series.setData(
        bars.map((b) => ({ time: b.time, value: b.volume, color: b.close >= b.open ? colours.upSoft : colours.downSoft })),
      );
    }

    const price = candles
      ? api.addSeries(CandlestickSeries, {
          upColor: colours.up,
          downColor: colours.down,
          wickUpColor: colours.up,
          wickDownColor: colours.down,
          borderVisible: false,
        })
      : api.addSeries(LineSeries, { color: colours.up, lineWidth: 2 });
    price.setData(
      candles
        ? bars.map(({ time, open, high, low, close }) => ({ time, open, high, low, close }))
        : bars.map((b) => ({ time: b.time, value: b.close })),
    );

    for (const length of averages) {
      api
        .addSeries(LineSeries, {
          color: AVERAGE_COLOURS[length],
          lineWidth: 1,
          lastValueVisible: false,
          priceLineVisible: false,
          crosshairMarkerVisible: false,
        })
        .setData(movingAverage(bars, length));
    }

    createSeriesMarkers(
      price,
      marks.map((m) => ({
        time: m.time,
        position: m.side === "BUY" ? ("belowBar" as const) : ("aboveBar" as const),
        shape: m.side === "BUY" ? ("arrowUp" as const) : ("arrowDown" as const),
        color: colours.mark,
        text: m.side === "BUY" ? "B" : "S",
      })),
    );

    api.subscribeCrosshairMove((event) =>
      latest.current.onHover(typeof event.time === "string" ? event.time : null),
    );
    api.timeScale().setVisibleLogicalRange({ from: latest.current.from - 0.5, to: bars.length + 1 });

    return () => {
      chart.current = null;
      api.remove();
    };
    // averagesKey stands for averages, which is a new array on each render.
  }, [bars, candles, volume, averagesKey, marks, locale, theme]);

  useEffect(() => {
    chart.current?.timeScale().setVisibleLogicalRange({ from: from - 0.5, to: bars.length + 1 });
  }, [from, bars.length]);

  return <div ref={host} className="sr-chart" role="img" aria-label={label} />;
}
