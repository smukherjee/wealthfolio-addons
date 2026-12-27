import { Card, CardContent } from "@wealthfolio/ui";
import type { Chart as ChartData } from "../lib/model";

/** Plain HTML bars. The table under the chart carries every exact value. */
export function Chart({
  chart,
  format,
  compact,
}: {
  chart: ChartData;
  format: (value: number) => string;
  compact: (value: number) => string;
}) {
  const max = Math.max(...chart.items.flatMap((i) => i.values));
  if (!(max > 0)) return null;
  const tip = (item: ChartData["items"][number]) =>
    item.values
      .map((v, i) => (chart.series.length > 1 ? `${chart.series[i]}: ${format(v)}` : format(v)))
      .join("\n");
  const size = (v: number) => `${(v / max) * 100}%`;

  return (
    <Card>
      <CardContent className="mr-chart-card">
    <figure className={`mr-chart mr-chart-${chart.layout}`}>
      <figcaption>
        <span>{chart.title}</span>
        {chart.series.length > 1 && (
          <span className="mr-legend">
            {chart.series.map((name, i) => (
              <span key={name}>
                <i className={`mr-series-${i + 1}`} />
                {name}
              </span>
            ))}
          </span>
        )}
      </figcaption>
      <div className="mr-plot">
        {chart.items.map((item) => (
          <div className="mr-mark" key={item.label} tabIndex={0} aria-label={`${item.label}. ${tip(item)}`}>
            <span className="mr-mark-label">{item.label}</span>
            <span className="mr-bars">
              {item.values.map((v, i) => (
                <span className="mr-track" key={chart.series[i]}>
                  <i
                    className={`mr-bar mr-series-${i + 1}`}
                    style={chart.layout === "bars" ? { width: size(v) } : { height: size(v) }}
                  />
                  {(chart.layout === "bars" || v === max) && <b>{compact(v)}</b>}
                </span>
              ))}
            </span>
            <span className="mr-tip" role="presentation">
              <strong>{item.label}</strong>
              {tip(item)}
            </span>
          </div>
        ))}
      </div>
    </figure>
      </CardContent>
    </Card>
  );
}
