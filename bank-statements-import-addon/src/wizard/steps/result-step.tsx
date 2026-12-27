import { Button, Icons } from "@wealthfolio/ui";
import { motion } from "motion/react";
import { Fragment } from "react";
import { useWizard } from "../state";

const containerVariants = {
  hidden: { opacity: 0 },
  visible: { opacity: 1, transition: { when: "beforeChildren", staggerChildren: 0.15 } },
} as const;

const itemVariants = {
  hidden: { opacity: 0, y: 20 },
  visible: { opacity: 1, y: 0, transition: { duration: 0.5, ease: [0.22, 1, 0.36, 1] } },
} as const;

const checkmarkVariants = {
  hidden: { scale: 0, opacity: 0 },
  visible: { scale: 1, opacity: 1, transition: { type: "spring", stiffness: 200, damping: 15, delay: 0.2 } },
} as const;

const checkIconVariants = {
  hidden: { pathLength: 0, opacity: 0 },
  visible: { pathLength: 1, opacity: 1, transition: { delay: 0.4, duration: 0.4, ease: "easeOut" } },
} as const;

export function ResultStep() {
  const { ctx, outcome, accountId, reset } = useWizard();
  if (!outcome) return null;
  const stats = [
    { label: "Imported", value: outcome.imported, color: "text-success" },
    ...(outcome.duplicates > 0 ? [{ label: "Duplicates", value: outcome.duplicates, color: "text-muted-foreground" }] : []),
    { label: "Skipped", value: outcome.skipped, color: "text-muted-foreground" },
    { label: "Total", value: outcome.total, color: "text-foreground" },
  ];

  return (
    <motion.div className="flex flex-col items-center py-8" variants={containerVariants} initial="hidden" animate="visible">
      <motion.div className="relative mb-8" variants={checkmarkVariants}>
        <div className="bg-success-subtle absolute inset-0 rounded-full blur-xl" />
        <div className="from-success/80 to-success shadow-success/25 relative flex h-24 w-24 items-center justify-center rounded-full bg-gradient-to-br shadow-lg">
          <motion.svg
            className="h-12 w-12 text-white"
            viewBox="0 0 24 24"
            fill="none"
            stroke="currentColor"
            strokeWidth="3"
            strokeLinecap="round"
            strokeLinejoin="round"
            aria-hidden="true"
          >
            <motion.path d="M5 13l4 4L19 7" variants={checkIconVariants} />
          </motion.svg>
        </div>
      </motion.div>

      <motion.div className="mb-10 text-center" variants={itemVariants}>
        <h2 className="text-2xl font-semibold tracking-tight">Import Complete</h2>
        <p className="text-muted-foreground mt-2 max-w-sm">
          Your activities have been successfully added to your portfolio.
        </p>
      </motion.div>

      <motion.div className="mb-10 flex flex-wrap items-center justify-center gap-6" variants={itemVariants}>
        {stats.map((stat, i) => (
          <Fragment key={stat.label}>
            {i > 0 && <div className="bg-border h-12 w-px" />}
            <div className="text-center">
              <div className={`text-3xl font-semibold tabular-nums ${stat.color}`}>{stat.value}</div>
              <div className="text-muted-foreground mt-1 text-sm">{stat.label}</div>
            </div>
          </Fragment>
        ))}
      </motion.div>

      <motion.div className="flex flex-wrap justify-center gap-3" variants={itemVariants}>
        <Button variant="outline" size="lg" onClick={reset}>
          <Icons.Import className="me-2 h-4 w-4" />
          Import Another
        </Button>
        <Button
          size="lg"
          onClick={() => void ctx.api.navigation.navigate(`/activities?account=${encodeURIComponent(accountId)}`)}
        >
          View Activities
          <Icons.ArrowRight className="ms-2 h-4 w-4 rtl:rotate-180" />
        </Button>
      </motion.div>
    </motion.div>
  );
}
