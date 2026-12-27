import type { AddonContext } from "@wealthfolio/addon-sdk";
import {
  Card,
  CardContent,
  CardHeader,
  CardTitle,
  Page,
  PageContent,
  PageHeader,
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
  useDateFormatting,
} from "@wealthfolio/ui";
import type { ReactNode } from "react";
import { recentMonths } from "../lib/periods";
import { type Category, findReport, LEFT, RIGHT } from "../reports/catalog";
import type { Environment } from "../reports/loaders";
import { reportHref, viewHref } from "./app";
import { useMonthLabel, yearStartMonth } from "./format";
import type { Preferences } from "./preferences";

function Box({ title, children }: { title: string; children: ReactNode }) {
  return (
    <Card>
      <CardHeader className="mr-card-header">
        <CardTitle>{title}</CardTitle>
      </CardHeader>
      <CardContent className="mr-card-content">{children}</CardContent>
    </Card>
  );
}

const Item = ({ href, children }: { href: string; children: ReactNode }) => (
  <li>
    <a href={href}>{children}</a>
  </li>
);

function CategoryBox({ category }: { category: Category }) {
  return (
    <Box title={category.title}>
      <ul>
        {category.reports.map((r) => (
          <Item key={r.id} href={reportHref(r.id)}>
            {r.title}
          </Item>
        ))}
      </ul>
    </Box>
  );
}

function Setting({
  label,
  value,
  items,
  onChange,
}: {
  label: string;
  value: number;
  items: { value: number; label: string }[];
  onChange: (value: number) => void;
}) {
  return (
    <div className="mr-field">
      <span>{label}</span>
      <Select items={items} value={value} onValueChange={(v) => onChange(Number(v))}>
        <SelectTrigger aria-label={label}>
          <SelectValue />
        </SelectTrigger>
        <SelectContent>
          {items.map((item) => (
            <SelectItem key={item.value} value={item.value}>
              {item.label}
            </SelectItem>
          ))}
        </SelectContent>
      </Select>
    </div>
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
    <Page className="mr-page">
      <PageHeader heading="Reports" text={formatCalendarDate(env.today, { dateStyle: "long" })} />
      <PageContent>
        <div className="mr-columns">
          <div>
            <Box title="My reports">
              {preferences.views.length ? (
                <ul>
                  {preferences.views.map((v) => (
                    <Item key={v.id} href={viewHref(v)}>
                      {v.name}
                    </Item>
                  ))}
                </ul>
              ) : (
                <p className="mr-hint">Set up a report and choose Save view to keep it here.</p>
              )}
            </Box>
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
            <CategoryBox category={LEFT[0]} />
            <CategoryBox category={LEFT[1]} />
          </div>
          <div>
            <CategoryBox category={RIGHT[0]} />
            <CategoryBox category={RIGHT[1]} />
            <CategoryBox category={RIGHT[2]} />
          </div>
          <div>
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
            <Box title="Data quality">
              <ul>
                <Item href="/health">Data health</Item>
              </ul>
              <p className="mr-hint">Opens Wealthfolio's Health page.</p>
            </Box>
            <Box title="Report settings">
              <Setting
                label="Financial year starts in"
                value={yearStartMonth(preferences, env.base)}
                items={Array.from({ length: 12 }, (_, i) => ({
                  value: i + 1,
                  label: new Date(2000, i, 1).toLocaleString("en", { month: "long" }),
                }))}
                onChange={(value) => update({ yearStartMonth: value })}
              />
              <Setting
                label="Long-term means held over"
                value={preferences.longTermMonths}
                items={[12, 24, 36].map((m) => ({ value: m, label: `${m} months` }))}
                onChange={(value) => update({ longTermMonths: value })}
              />
            </Box>
          </div>
        </div>
      </PageContent>
    </Page>
  );
}
