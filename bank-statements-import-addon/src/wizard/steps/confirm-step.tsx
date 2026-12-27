import { useQueryClient } from "@tanstack/react-query";
import { Button, Icons, ProgressIndicator, Spinner, type Icon } from "@wealthfolio/ui";
import { motion } from "motion/react";
import { useState } from "react";
import { toImport, typeLabel, willImport } from "../../lib/drafts.ts";
import { ImportAlert } from "../components/import-alert";
import { messageOf, useWizard } from "../state";

const TYPE_ICONS: Record<string, { icon: Icon; color: string }> = {
  DEPOSIT: { icon: Icons.ArrowDownLeft, color: "text-blue-600 dark:text-blue-400" },
  WITHDRAWAL: { icon: Icons.ArrowUpRight, color: "text-orange-600 dark:text-orange-400" },
  TRANSFER_IN: { icon: Icons.ArrowDownLeft, color: "text-blue-600 dark:text-blue-400" },
  TRANSFER_OUT: { icon: Icons.ArrowUpRight, color: "text-orange-600 dark:text-orange-400" },
  INTEREST: { icon: Icons.Coins, color: "text-amber-600 dark:text-amber-400" },
  FEE: { icon: Icons.Receipt, color: "text-muted-foreground" },
  TAX: { icon: Icons.FileText, color: "text-muted-foreground" },
  CREDIT: { icon: Icons.RefreshCw, color: "text-success" },
};
const OTHER_ICON = { icon: Icons.HelpCircle, color: "text-muted-foreground" };

const activities = (count: number) => `${count} ${count === 1 ? "activity" : "activities"}`;

function Chips({ title, items }: { title: string; items: Array<{ label: string; count: number; icon: Icon; color: string; muted?: boolean }> }) {
  if (items.length === 0) return null;
  return (
    <div className="space-y-3">
      <h4 className="text-muted-foreground text-xs font-medium tracking-wider uppercase">{title}</h4>
      <div className="flex flex-wrap gap-2">
        {items.map((item) => (
          <div key={item.label} className="bg-muted/50 flex items-center gap-2 rounded-full px-3 py-1.5">
            <item.icon className={`h-4 w-4 ${item.color}`} />
            <span className={item.muted ? "text-muted-foreground text-sm" : "text-sm"}>{item.label}</span>
            <span className="text-muted-foreground bg-background rounded-full px-2 py-0.5 text-xs font-medium">{item.count}</span>
          </div>
        ))}
      </div>
    </div>
  );
}

export function ConfirmStep() {
  const { ctx, drafts, setDrafts, counts, setStep, setOutcome, outdateCheck } = useWizard();
  const queryClient = useQueryClient();
  const [error, setError] = useState<string | null>(null);
  const [isImporting, setIsImporting] = useState(false);
  const leftOut = counts.duplicate - counts.forced;
  const notSent = counts.skipped + counts.error + leftOut;

  const runImport = async () => {
    setError(null);
    setIsImporting(true);
    try {
      const result = await ctx.api.activities.import(drafts.filter(willImport).map(toImport));
      if (!result.summary.success) {
        const failed = new Map(
          result.activities
            .filter((row) => !row.isValid || Object.keys(row.errors ?? {}).length > 0)
            .map((row) => [row.lineNumber, row]),
        );
        if (failed.size === 0) {
          const { errorMessage } = result.summary as { errorMessage?: string };
          throw new Error(errorMessage ?? "Wealthfolio did not import the transactions. Review your data and try again.");
        }
        // Nothing was written: show the refused rows where they can be fixed.
        setDrafts(
          drafts.map((draft) => {
            const row = failed.get(draft.rowIndex + 1);
            if (!row) return draft;
            const messages = Object.values(row.errors ?? {}).flat();
            return { ...draft, status: "error", errors: { _import: messages.length ? messages : ["Wealthfolio can't import this row."] } };
          }),
        );
        setStep("review");
        return;
      }
      setOutcome({
        imported: result.summary.imported,
        duplicates: result.summary.duplicates + leftOut,
        // Wealthfolio counts its duplicates as skipped too.
        skipped: result.summary.skipped - result.summary.duplicates + counts.skipped + counts.error,
        total: counts.all,
      });
      setStep("result");
      // The app's own screens reload by themselves; this covers lists the addon keeps.
      void queryClient.invalidateQueries();
    } catch (reason) {
      setError(messageOf(reason));
      ctx.api.logger.error("A bank statement import failed");
      // The rows may have been written before it failed: check again before a second try.
      outdateCheck();
    } finally {
      setIsImporting(false);
    }
  };

  if (error) {
    return (
      <ImportAlert variant="destructive" title="Import Error" description={error}>
        <p className="mt-2 text-sm">Go back to Review to check the rows again before you retry.</p>
        <div className="mt-4">
          <Button variant="destructive" size="sm" onClick={() => setStep("review")}>
            Back to Review
          </Button>
        </div>
      </ImportAlert>
    );
  }

  return (
    <div className="space-y-6">
      {counts.toImport === 0 ? (
        <ImportAlert
          variant="warning"
          title="No Activities to Import"
          description="Every row is skipped or already in the account. Go back to review to change that."
        />
      ) : counts.warning > 0 ? (
        <ImportAlert
          variant="warning"
          title={`${activities(counts.toImport)} ready to import`}
          description={`${activities(counts.warning)} ${counts.warning === 1 ? "has" : "have"} warnings but will still be imported.`}
        />
      ) : counts.forced > 0 ? (
        <ImportAlert
          variant="warning"
          title={`${activities(counts.toImport)} ready to import`}
          description={`Includes ${counts.forced} ${counts.forced === 1 ? "duplicate" : "duplicates"} marked "import anyway".`}
        />
      ) : (
        <p className="text-muted-foreground">Review the summary below, then click Import to proceed.</p>
      )}

      <div className="grid grid-cols-1 gap-4 sm:grid-cols-3">
        <div className="bg-muted/50 flex items-center gap-3 rounded-xl p-4">
          <div className="bg-background flex h-11 w-11 shrink-0 items-center justify-center rounded-lg">
            <Icons.FileText className="text-muted-foreground h-5 w-5" />
          </div>
          <div>
            <div className="text-muted-foreground text-sm">Total Rows</div>
            <div className="text-2xl font-semibold">{counts.all}</div>
          </div>
        </div>
        <div className="bg-muted/50 border-primary/30 flex items-center gap-3 rounded-xl border-2 p-4">
          <div className="bg-primary flex h-11 w-11 shrink-0 items-center justify-center rounded-lg">
            <Icons.Import className="text-primary-foreground h-5 w-5" />
          </div>
          <div>
            <div className="text-primary text-sm">To Import</div>
            <div className="text-primary text-2xl font-semibold">{counts.toImport}</div>
          </div>
        </div>
        <div className="bg-muted/50 flex items-center gap-3 rounded-xl p-4">
          <div className="bg-background flex h-11 w-11 shrink-0 items-center justify-center rounded-lg">
            <Icons.Minus className="text-muted-foreground h-5 w-5" />
          </div>
          <div>
            <div className="text-muted-foreground text-sm">Skipped</div>
            <div className="text-muted-foreground text-2xl font-semibold">{notSent}</div>
          </div>
        </div>
      </div>

      <Chips
        title="By Activity Type"
        items={counts.byType.map(([type, count]) => ({ label: typeLabel(type), count, ...(TYPE_ICONS[type] ?? OTHER_ICON) }))}
      />
      <Chips
        title="Skipped Breakdown"
        items={[
          { label: "Duplicates", count: leftOut },
          { label: "Manual", count: counts.skipped },
          { label: "Validation Error", count: counts.error },
        ]
          .filter((item) => item.count > 0)
          .map((item) => ({ ...item, icon: Icons.XCircle, color: "text-muted-foreground", muted: true }))}
      />

      <ProgressIndicator
        title="Import Progress"
        description="Please wait while the application processes your data."
        message="Importing activities..."
        isLoading={isImporting}
        open={isImporting}
      />

      <div className="flex justify-between gap-3 border-t pt-6">
        <Button variant="outline" onClick={() => setStep("review")} disabled={isImporting}>
          <Icons.ArrowLeft className="me-2 h-4 w-4 rtl:rotate-180" />
          Back
        </Button>
        <motion.div whileHover={{ scale: 1.01 }} whileTap={{ scale: 0.99 }}>
          <Button size="lg" onClick={() => void runImport()} disabled={counts.toImport === 0 || isImporting}>
            {isImporting ? (
              <>
                <Spinner className="me-2 h-4 w-4" />
                Importing...
              </>
            ) : (
              <>
                <Icons.Import className="me-2 h-4 w-4" />
                Import {counts.toImport} {counts.toImport === 1 ? "Activity" : "Activities"}
              </>
            )}
          </Button>
        </motion.div>
      </div>
    </div>
  );
}
