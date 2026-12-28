import { Card, CardContent, useNumberFormatting } from "@wealthfolio/ui";
import type { ReactNode } from "react";
import { type Range, RANGES } from "../lib/bars";
import type { Slice } from "../lib/portfolio";

export const RANGE_ITEMS = (Object.keys(RANGES) as Range[]).map((value) => ({ value, label: value }));

export const Message = ({ children, error }: { children: ReactNode; error?: boolean }) => (
  <p className="sr-message" role={error ? "alert" : "status"}>
    {children}
  </p>
);

export function Panel({ title, note, wide, children }: { title: string; note?: ReactNode; wide?: boolean; children: ReactNode }) {
  return (
    <Card className={wide ? "sr-wide" : undefined}>
      <CardContent className="sr-card">
        <h2 className="sr-title">{title}</h2>
        {children}
        {note && <p className="sr-hint">{note}</p>}
      </CardContent>
    </Card>
  );
}

export type Figure = { label: string; value: ReactNode; note?: ReactNode; tone?: number | null };

const tone = (value: number | null | undefined) => (!value ? undefined : value < 0 ? "sr-down" : "sr-up");

/** Labelled figures. One with nothing to show says so, rather than looking like zero. */
export function Figures({ items }: { items: Figure[] }) {
  return (
    <dl className="sr-figures">
      {items.map((item) => (
        <div key={item.label}>
          <dt>{item.label}</dt>
          <dd className={tone(item.tone)}>{item.value ?? <span className="sr-none">Not available</span>}</dd>
          {item.note && <dd className="sr-note">{item.note}</dd>}
        </div>
      ))}
    </dl>
  );
}

/** A signed percentage, or null for a missing one. */
export function useSigned() {
  const { formatPercent } = useNumberFormatting();
  return (value: number | null | undefined) =>
    value === null || value === undefined ? null : `${value > 0 ? "+" : ""}${formatPercent(value)}`;
}

export const Signed = ({ value }: { value: number | null | undefined }) => {
  const signed = useSigned();
  return value === null || value === undefined ? <span className="sr-none">–</span> : <span className={tone(value)}>{signed(value)}</span>;
};

const MOST = 12;

/** Shares as bars; a long tail is added up as Other. */
export function Shares({ slices }: { slices: Slice[] }) {
  const { formatPercent } = useNumberFormatting();
  if (!slices.length) return <Message>Nothing to show.</Message>;
  const tail = slices.slice(MOST - 1);
  const shown =
    slices.length > MOST
      ? [...slices.slice(0, MOST - 1), { name: `Other (${tail.length})`, share: tail.reduce((sum, s) => sum + s.share, 0) }]
      : slices;
  const most = Math.max(...shown.map((s) => s.share));
  return (
    <ul className="sr-shares">
      {shown.map((s) => (
        <li key={s.name}>
          <span>{s.name}</span>
          <b>{formatPercent(s.share)}</b>
          <i style={{ width: `${(Math.max(s.share, 0) / most) * 100}%` }} />
        </li>
      ))}
    </ul>
  );
}
