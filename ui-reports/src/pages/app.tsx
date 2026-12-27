import { useQuery } from "@tanstack/react-query";
import type { AddonContext } from "@wealthfolio/addon-sdk";
import { findReport } from "../reports/catalog";
import { loadEnvironment } from "../reports/loaders";
import type { SavedView } from "../lib/views";
import { HomePage } from "./home-page";
import { usePreferences } from "./preferences";
import { forgetViews, ReportPage } from "./report-page";

export interface RouteLocation {
  search?: string;
}

export const HOME = "/addons/ui-reports";
export const reportHref = (id: string, month?: string) =>
  `${HOME}?report=${id}${month ? `&month=${month}` : ""}`;

export const viewHref = (view: SavedView) => `${reportHref(view.report, view.month)}&view=${view.id}`;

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
  const view = preferences.views.find((v) => v.id === query.get("view") && v.report === report?.id);
  const shared = { ctx, env, preferences, update };
  // A view opened from the home page starts as it was saved.
  if (!report) forgetViews();

  return report ? (
    // A new key per report, so one report's filters do not carry to the next.
    <ReportPage key={`${report.id}-${month}-${view?.id}`} {...shared} report={report} month={month} view={view} />
  ) : (
    <HomePage {...shared} />
  );
}
