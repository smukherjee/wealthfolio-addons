import type { AddonContext } from "@wealthfolio/addon-sdk";
import { useDateFormatting } from "@wealthfolio/ui";
import type { ReactNode } from "react";
import { recentMonths } from "../lib/periods";
import { type Category, findReport, LEFT, RIGHT } from "../reports/catalog";
import type { Environment } from "../reports/loaders";
import { reportHref } from "./app";
import { useMonthLabel, yearStartMonth } from "./format";
import type { Preferences } from "./preferences";

function Box({ title, children, art }: { title: string; children: ReactNode; art?: "columns" | "pie" }) {
  return (
    <section className={`mr-box${art ? ` mr-art-${art}` : ""}`}>
      <h2>{title}</h2>
      <div className="mr-box-body">{children}</div>
    </section>
  );
}

const Item = ({ href, children }: { href: string; children: ReactNode }) => (
  <li>
    <a href={href}>{children}</a>
  </li>
);

function CategoryBox({ category, art }: { category: Category; art?: "columns" | "pie" }) {
  return (
    <Box title={category.title} art={art}>
      <ul>
        {category.reports.map((r) => (
          <Item key={r.id} href={reportHref(r.id)}>
            {r.title}
          </Item>
        ))}
      </ul>
      {category.planned.length > 0 && (
        <ul className="mr-planned" aria-label="Not available yet">
          {category.planned.map((title) => (
            <li key={title}>{title}</li>
          ))}
        </ul>
      )}
    </Box>
  );
}

export function HomePage({
  env,
  preferences,
  update,
}: {
  ctx: AddonContext;
  env: Environment;
  preferences: Preferences;
  update: (change: Partial<Preferences>) => void;
}) {
  const { formatCalendarDate } = useDateFormatting();
  const monthLabel = useMonthLabel("long");
  const favorites = preferences.favorites.flatMap((id) => findReport(id) ?? []);

  return (
    <div className="mr-page mr-home">
      <aside className="mr-rail">
        <p className="mr-date">{formatCalendarDate(env.today, { dateStyle: "long" })}</p>
        <h2>Report settings</h2>
        <label>
          Financial year starts in
          <select
            value={yearStartMonth(preferences, env.base)}
            onChange={(e) => update({ yearStartMonth: Number(e.target.value) })}
          >
            {Array.from({ length: 12 }, (_, i) => (
              <option key={i} value={i + 1}>
                {new Date(2000, i, 1).toLocaleString("en", { month: "long" })}
              </option>
            ))}
          </select>
        </label>
        <label>
          Long-term means held over
          <select
            value={preferences.longTermMonths}
            onChange={(e) => update({ longTermMonths: Number(e.target.value) })}
          >
            {[12, 24, 36].map((m) => (
              <option key={m} value={m}>
                {m} months
              </option>
            ))}
          </select>
        </label>
        <p className="mr-hint">Reports in grey are not available yet.</p>
      </aside>

      <main>
        <h1>View a report</h1>
        <div className="mr-columns">
          <div>
            <Box title="My favorites">
              {favorites.length ? (
                <ul>
                  {favorites.map((r) => (
                    <Item key={r.id} href={reportHref(r.id)}>
                      {r.title}
                    </Item>
                  ))}
                </ul>
              ) : (
                <p className="mr-hint">Open a report and choose the star to keep it here.</p>
              )}
            </Box>
            <CategoryBox category={LEFT[0]} art="columns" />
            <CategoryBox category={LEFT[1]} />
            <Box title="Monthly reports">
              <ul>
                {recentMonths(env.today, 12).map((month, i) => (
                  <Item key={month} href={reportHref("monthly", month)}>
                    Report for {monthLabel(month)}
                    {i === 0 && " (in progress)"}
                  </Item>
                ))}
              </ul>
            </Box>
          </div>
          <div>
            <CategoryBox category={RIGHT[0]} art="pie" />
            <CategoryBox category={RIGHT[1]} />
            <CategoryBox category={RIGHT[2]} />
          </div>
        </div>
      </main>
    </div>
  );
}
