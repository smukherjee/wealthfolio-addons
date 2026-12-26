import { useQuery } from "@tanstack/react-query";
import type { AddonContext } from "@wealthfolio/addon-sdk";
import { findReport } from "../reports/catalog";
import { loadEnvironment } from "../reports/loaders";
import { HomePage } from "./home-page";
import { usePreferences } from "./preferences";
import { ReportPage } from "./report-page";

export interface RouteLocation {
  search?: string;
}

export const HOME = "/addons/ui-reports";
export const reportHref = (id: string, month?: string) =>
  `${HOME}?report=${id}${month ? `&month=${month}` : ""}`;

export function ReportsApp({ ctx, location }: { ctx: AddonContext; location?: RouteLocation }) {
  const environment = useQuery({
    queryKey: ["ui-reports", "environment"],
    queryFn: () => loadEnvironment(ctx),
    staleTime: 60_000,
  });
  const { preferences, update } = usePreferences(ctx);

  if (environment.error) {
    return (
      <div className="mr-page">
        <p className="mr-message" role="alert">
          Could not read your settings: {String(environment.error)}
        </p>
      </div>
    );
  }
  if (!environment.data || !preferences) return <div className="mr-page mr-message">Loading…</div>;

  const env = environment.data;
  const query = new URLSearchParams(location?.search ?? "");
  const report = findReport(query.get("report"));
  const requested = query.get("month") ?? "";
  const month = /^\d{4}-(0[1-9]|1[0-2])$/.test(requested) ? requested : env.today.slice(0, 7);
  const shared = { ctx, env, preferences, update };

  return report ? (
    // A new key per report, so one report's filters do not carry to the next.
    <ReportPage key={`${report.id}-${month}`} {...shared} report={report} month={month} />
  ) : (
    <HomePage {...shared} />
  );
}
