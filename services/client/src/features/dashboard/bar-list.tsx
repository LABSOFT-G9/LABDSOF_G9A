import type { LucideIcon } from "lucide-react";
import { cn } from "@/shared/lib/utils";

export interface BarRow {
  readonly key: string;
  readonly label: string;
  readonly value: number;
  readonly icon?: LucideIcon;
}

/**
 * One series as horizontal bars (dataviz: one hue, length carries the value). Each row says its label and number in
 * text, so the list reads the same to a screen reader and in print; the bar is decoration.
 */
export function BarList({ rows, className }: { rows: readonly BarRow[]; className?: string }) {
  const max = Math.max(1, ...rows.map((row) => row.value));
  return (
    <ul className={cn("space-y-2.5", className)}>
      {rows.map(({ key, label, value, icon: Icon }) => (
        <li key={key} className="grid grid-cols-[minmax(0,9rem)_minmax(0,1fr)_2.5rem] items-center gap-3 text-sm">
          <span className={cn("flex min-w-0 items-center gap-1.5", value === 0 && "text-muted-foreground")}>
            {Icon ? <Icon className="text-muted-foreground size-3.5 shrink-0" aria-hidden /> : null}
            <span className="truncate">{label}</span>
          </span>
          <span className="bg-muted h-2 overflow-hidden rounded-full" aria-hidden>
            <span
              className="bg-chart-2 block h-full rounded-full transition-[width] duration-(--duration-slow) ease-(--ease-out)"
              style={{ width: `${(value / max) * 100}%` }}
            />
          </span>
          <span className="tabular text-right font-medium">{value}</span>
        </li>
      ))}
    </ul>
  );
}
