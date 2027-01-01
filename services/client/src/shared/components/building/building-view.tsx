import { Component, lazy, type ReactNode, Suspense } from "react";
import { FloorList, type FloorListProps } from "@/shared/components/building/floor-list";
import { useReducedMotion } from "@/shared/hooks/use-reduced-motion";
import { t } from "@/shared/i18n";
import { cn } from "@/shared/lib/utils";

/** three.js and React Three Fiber load only when a building is actually drawn (DEC-12): their own chunk. */
const BuildingScene = lazy(() => import("@/shared/components/building/building-scene"));

let webgl: boolean | undefined;
/** Asked once per page. jsdom and old or locked-down browsers have no WebGL: they get the floor list alone. */
export function supportsWebGL(): boolean {
  if (webgl !== undefined) return webgl;
  try {
    webgl =
      typeof window !== "undefined" &&
      typeof WebGLRenderingContext !== "undefined" &&
      !!document.createElement("canvas").getContext("webgl2");
  } catch {
    webgl = false;
  }
  return webgl;
}

/** A model that fails (lost context, driver bug) must not take the page with it: the floor list stays. */
class SceneBoundary extends Component<{ children: ReactNode }, { failed: boolean }> {
  override state = { failed: false };
  static getDerivedStateFromError() {
    return { failed: true };
  }
  override render() {
    return this.state.failed ? null : this.props.children;
  }
}

export interface BuildingViewProps extends FloorListProps {
  /** The building's name, for the list's accessible label. */
  readonly name: string;
  /** Hero: a larger model turning on its own (unless reduced motion), and no list beside it. */
  readonly variant?: "card" | "hero";
}

/**
 * A building as stacked floors, the area's floor highlighted (US-01 context, dashboard heat). The 3D model is
 * decoration with pointer extras; the floor list next to it carries the same information for everyone.
 */
export function BuildingView({ name, variant = "card", className, ...floors }: BuildingViewProps) {
  const reducedMotion = useReducedMotion();
  const hero = variant === "hero";
  const unplaced = floors.counts?.get(null) ?? 0;
  const model = supportsWebGL() ? (
    <div
      aria-hidden
      className={cn(
        "relative overflow-hidden rounded-xl",
        hero
          ? "aspect-square w-full"
          : "from-muted/50 aspect-[4/3] w-full bg-linear-to-b to-transparent @lg:aspect-square",
      )}
    >
      <SceneBoundary>
        <Suspense fallback={<div className="bg-muted/40 absolute inset-0 animate-pulse" />}>
          <BuildingScene {...floors} autoRotate={hero && !reducedMotion} />
        </Suspense>
      </SceneBoundary>
    </div>
  ) : null;

  // Hero without WebGL: the floors as text, so the first screen never shows an empty frame.
  if (hero)
    return <div className={className}>{model ?? <FloorList {...floors} className="rounded-xl border p-4" />}</div>;
  return (
    // Two columns only when the container (not the window) is wide enough for the model and the named floors.
    <div className={cn("@container", className)}>
      <div className={cn("grid items-center gap-4", model && "@lg:grid-cols-[minmax(0,1fr)_minmax(0,1fr)]")}>
        {model ? (
          <div>
            {model}
            <p className="text-muted-foreground mt-1 text-center text-xs">{t.building.modelHint}</p>
          </div>
        ) : null}
        <div>
          <h3 className="text-muted-foreground mb-2 text-xs font-medium tracking-wide uppercase">
            {t.building.floorsOf(name)}
          </h3>
          <FloorList {...floors} />
          {unplaced > 0 ? (
            <p className="text-muted-foreground mt-1 flex items-center justify-between gap-3 border-t px-2 pt-2 text-sm">
              <span className="pl-5.5">{t.building.floorNotKnown}</span>
              <span className="tabular text-xs whitespace-nowrap">{t.building.openIssues(unplaced)}</span>
            </p>
          ) : null}
          {floors.highlight === null ? (
            <p className="text-muted-foreground mt-2 text-xs">{t.building.unknownFloor}</p>
          ) : null}
        </div>
      </div>
    </div>
  );
}
