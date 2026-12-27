import type { AddonContext } from "@wealthfolio/addon-sdk";
import { AlertFeedback, Button, Card, CardHeader, Icons, Page, PageContent, PageHeader, cn } from "@wealthfolio/ui";
import { AnimatePresence, motion } from "motion/react";
import { Component, useEffect, useRef, useState, type ReactNode } from "react";
import { CancelConfirmationDialog } from "../wizard/components/cancel-confirmation-dialog";
import { ImportHelp } from "../wizard/components/import-help";
import { StepNavigation } from "../wizard/components/step-navigation";
import { WizardStepIndicator, type WizardStep } from "../wizard/components/wizard-step-indicator";
import { WizardProvider, useWizard, type WizardStepId } from "../wizard/state";
import { ConfirmStep } from "../wizard/steps/confirm-step";
import { MappingStep } from "../wizard/steps/mapping-step";
import { ResultStep } from "../wizard/steps/result-step";
import { ReviewStep } from "../wizard/steps/review-step";
import { UploadStep } from "../wizard/steps/upload-step";

const STEPS: WizardStep[] = [
  { id: "upload", label: "Upload" },
  { id: "mapping", label: "Mapping" },
  { id: "review", label: "Review Transactions" },
  { id: "confirm", label: "Import" },
];

const STEP_COMPONENTS: Record<WizardStepId, () => ReactNode> = {
  upload: UploadStep,
  mapping: MappingStep,
  review: ReviewStep,
  confirm: ConfirmStep,
  result: ResultStep,
};

function Wizard() {
  const wizard = useWizard();
  const { ctx, step, setStep, account, source, statement, includedCount, isMapped, drafts, counts, isStale, isChecking } = wizard;
  const [isCancelling, setIsCancelling] = useState(false);
  const StepComponent = STEP_COMPONENTS[step];

  // Each step opens at its top, not where the last one was scrolled to.
  const scroller = useRef<HTMLDivElement>(null);
  useEffect(() => {
    if (scroller.current) scroller.current.scrollTop = 0;
  }, [step]);

  const leave = () => void ctx.api.navigation.navigate("/activities");
  const cancel = () => (step === "upload" || step === "result" ? leave() : setIsCancelling(true));

  const canGoNext =
    step === "upload"
      ? !!account && !!source
      : step === "mapping"
        ? !!account && isMapped && !!statement && includedCount > 0
        : drafts.length > 0 && !isChecking;

  const next = async () => {
    if (step === "upload") return setStep("mapping");
    if (step === "mapping") return wizard.openReview();
    let errors = counts.error;
    if (isStale) {
      const checked = await wizard.revalidate();
      if (!checked) return;
      errors = checked.filter((draft) => draft.status === "error").length;
    }
    if (errors > 0) {
      ctx.api.toast.error("Some rows can't be imported. Fix the errors, or skip those rows, to continue.");
      wizard.setStatusFilter(new Set(["error"]));
      return;
    }
    setStep("confirm");
  };

  const nextLabel =
    step === "upload"
      ? "Configure Mapping"
      : step === "mapping"
        ? "Review Transactions"
        : isStale
          ? "Revalidate & Continue"
          : "Continue to Import";

  return (
    <Page>
      <PageHeader
        heading="Import Bank Statement"
        actions={
          <div className="flex items-center gap-2">
            <ImportHelp />
            <Button variant="ghost" size="sm" onClick={cancel}>
              <Icons.X className="me-2 h-4 w-4" />
              Cancel
            </Button>
          </div>
        }
      />
      <PageContent withPadding={false}>
        <div className="px-2 pt-2 pb-6 sm:px-4 sm:pt-4 md:px-6 md:pt-6">
          <Card className="flex max-h-[calc(100dvh-9rem)] w-full flex-col overflow-hidden">
            {step !== "result" && (
              <CardHeader className="shrink-0 border-b px-3 py-3 sm:px-6 sm:py-4">
                <WizardStepIndicator steps={STEPS} currentStep={step} />
              </CardHeader>
            )}
            <div ref={scroller} className="flex min-h-0 flex-1 flex-col overflow-y-auto">
              <AnimatePresence mode="wait">
                <motion.div
                  key={step}
                  initial={{ opacity: 0, x: 20 }}
                  animate={{ opacity: 1, x: 0 }}
                  exit={{ opacity: 0, x: -20 }}
                  transition={{ duration: 0.3 }}
                  className={cn("p-3 sm:p-6", step === "mapping" && "flex min-h-0 flex-1 flex-col")}
                >
                  <StepComponent />
                </motion.div>
              </AnimatePresence>
            </div>
            {step !== "confirm" && step !== "result" && (
              <div className="shrink-0 px-3 pb-3 sm:px-6 sm:pb-6">
                <StepNavigation
                  onNext={() => void next()}
                  onBack={() => setStep(step === "review" ? "mapping" : "upload")}
                  canGoBack={step !== "upload"}
                  canGoNext={canGoNext}
                  nextLabel={nextLabel}
                  isNextLoading={step === "review" && isChecking}
                />
              </div>
            )}
          </Card>
        </div>
      </PageContent>
      <CancelConfirmationDialog open={isCancelling} onOpenChange={setIsCancelling} onConfirm={leave} />
    </Page>
  );
}

/** Shows a message in place of a blank page when a step fails to render. */
class ErrorBoundary extends Component<{ children: ReactNode; onError: () => void }, { failed: boolean }> {
  override state = { failed: false };

  static getDerivedStateFromError() {
    return { failed: true };
  }

  override componentDidCatch() {
    this.props.onError();
  }

  override render() {
    return this.state.failed ? <AlertFeedback variant="error" title="Something went wrong." /> : this.props.children;
  }
}

export function ImportPage({ ctx }: { ctx: AddonContext }) {
  return (
    <ErrorBoundary onError={() => ctx.api.logger.error("The bank statement import page failed to render")}>
      <WizardProvider ctx={ctx}>
        <Wizard />
      </WizardProvider>
    </ErrorBoundary>
  );
}
