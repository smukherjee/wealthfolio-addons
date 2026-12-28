import { createChart, LineSeries } from "lightweight-charts";
import { useEffect, useRef } from "react";
import { baseOptions, readTheme, useThemeVersion } from "./chart-theme";

/** One for each comparison, in order. */
export const COMPARE_COLOURS = ["#5b7fd6", "#c98a2e", "#8e6bbf"];

export function GrowthChart({
  points,
  others,
  label,
  locale,
  format,
}: {
  points: { time: string; value: number }[];
  /** The comparisons; one with nothing to draw is empty. */
  others: { time: string; value: number }[][];
  label: string;
  locale: string;
  format: (value: number) => string;
}) {
  const host = useRef<HTMLDivElement>(null);
  const latest = useRef(format);
  latest.current = format;
  const theme = useThemeVersion();

  useEffect(() => {
    const colours = readTheme(host.current!);
    const chart = createChart(host.current!, {
      ...baseOptions(colours),
      rightPriceScale: { borderVisible: false },
      localization: { locale, priceFormatter: (value: number) => latest.current(value) },
    });
    others.forEach((other, i) => {
      if (other.length) chart.addSeries(LineSeries, { color: COMPARE_COLOURS[i], lineWidth: 2 }).setData(other);
    });
    chart.addSeries(LineSeries, { color: colours.up, lineWidth: 2 }).setData(points);
    chart.timeScale().fitContent();
    return () => chart.remove();
  }, [points, others, locale, theme]);

  return <div ref={host} className="sr-chart sr-growth" role="img" aria-label={label} />;
}
