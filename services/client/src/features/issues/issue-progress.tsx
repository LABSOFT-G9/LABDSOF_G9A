import { Check, CircleSlash } from "lucide-react";
import type { IssueState } from "@/contracts/issue";
import { t } from "@/shared/i18n";
import { LIFECYCLE, stepOf } from "@/features/issues/issue-lifecycle";
import { cn } from "@/shared/lib/utils";

/**
 * How far an issue has come. `bar`: one compact segmented bar (lists, cards). `steps`: the whole path as a vertical
 * timeline (detail pages). Done, current and upcoming are told by icon and words, never colour alone (NFR-07).
 */
export function IssueProgress({
  state,
  variant = "bar",
  className,
}: {
  state: IssueState;
  variant?: "bar" | "steps";
  className?: string;
}) {
  const current = stepOf(state);
  const total = LIFECYCLE.length;

  if (variant === "bar") {
    return (
      <div
        role="progressbar"
        aria-label={t.progress.label}
        aria-valuemin={1}
        aria-valuemax={total}
        aria-valuenow={current < 0 ? undefined : current + 1}
        aria-valuetext={
          current < 0 ? t.issues.states.cancelled : t.progress.step(t.issues.states[state], current + 1, total)
        }
        className={cn("flex h-1.5 w-full gap-0.5", className)}
      >
        {LIFECYCLE.map((step, index) => (
          <span
            key={step}
            className={cn(
              "h-full flex-1 rounded-full",
              current < 0 ? "bg-muted" : index <= current ? "bg-primary" : "bg-muted",
              index === current && state !== "resolved" && "animate-pulse",
            )}
          />
        ))}
      </div>
    );
  }

  return (
    <ol className={cn("relative space-y-0", className)} aria-label={t.progress.label}>
      {state === "cancelled" ? (
        <li className="text-muted-foreground mb-3 flex items-center gap-2 text-sm">
          <CircleSlash className="size-4" aria-hidden />
          {t.progress.cancelled}
        </li>
      ) : null}
      {LIFECYCLE.map((step, index) => {
        const status = current < 0 ? "upcoming" : index < current ? "done" : index === current ? "current" : "upcoming";
        return (
          <li key={step} aria-current={status === "current" ? "step" : undefined} className="flex gap-3">
            <span className="flex flex-col items-center">
              <span
                className={cn(
                  "flex size-6 shrink-0 items-center justify-center rounded-full border text-[11px] font-semibold",
                  status === "done" && "bg-primary border-primary text-primary-foreground",
                  status === "current" && "border-primary text-primary ring-primary/20 ring-4",
                  status === "upcoming" && "text-muted-foreground",
                )}
                aria-hidden
              >
                {status === "done" ? <Check className="size-3.5" /> : index + 1}
              </span>
              {index < total - 1 ? (
                <span className={cn("my-0.5 w-px flex-1", status === "done" ? "bg-primary" : "bg-border")} />
              ) : null}
            </span>
            <span className="pb-4 text-sm leading-6">
              <span
                className={cn(
                  status === "current" ? "font-semibold" : status === "upcoming" && "text-muted-foreground",
                )}
              >
                {t.issues.states[step]}
              </span>
              <span className="sr-only">, {t.progress.status[status]}</span>
              {status === "current" ? (
                <span className="text-primary ml-2 text-xs font-medium" aria-hidden>
                  {t.progress.status.current}
                </span>
              ) : null}
            </span>
          </li>
        );
      })}
    </ol>
  );
}
