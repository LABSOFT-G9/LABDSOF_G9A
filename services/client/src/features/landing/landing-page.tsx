import { Link } from "@tanstack/react-router";
import {
  ArrowRight,
  Bell,
  Building2,
  Contrast,
  HardHat,
  House,
  LockKeyhole,
  type LucideIcon,
  Smartphone,
  Sparkles,
  UserRoundCog,
} from "lucide-react";
import { useState } from "react";
import { InstallButton } from "@/features/install";
import { IssueProgress, IssueStateBadge } from "@/features/issues";
import { BuildingView } from "@/shared/components/building/building-view";
import { DocumentTitle } from "@/shared/components/document-title";
import { Logo } from "@/shared/components/logo";
import { ThemeToggle } from "@/shared/components/theme-toggle";
import { t } from "@/shared/i18n";
import { buildingLayout, floorOf } from "@/shared/lib/building";
import { cn } from "@/shared/lib/utils";
import { Button } from "@/shared/ui/button";

const L = t.landing;
const DEMO_FLOOR = floorOf(L.workflow.demo.area);
const DEMO_FLOORS = buildingLayout([DEMO_FLOOR, 3]);

/** Every section is one screen tall on a desktop and grows with its content on a phone. */
const SECTION = "flex scroll-mt-16 items-center py-20 md:min-h-[calc(100svh-4rem)]";
const WRAP = "mx-auto w-full max-w-6xl px-4 sm:px-6 lg:px-8";
/** Hover lifts 2px, a press settles it: the pointer always gets an answer (reduced motion: no travel). */
const LIFT =
  "transition-transform duration-(--duration-fast) ease-(--ease-out) hover:-translate-y-0.5 active:translate-y-0";

/** The public front page (`/` without a session): what BMC does, its workflow, its roles, and the way in. */
export function LandingPage() {
  return (
    <div className="bg-background min-h-dvh">
      <DocumentTitle title={L.title} />
      <a
        href="#main"
        className="bg-primary text-primary-foreground sr-only z-50 rounded-md px-3 py-2 focus:not-sr-only focus:fixed focus:top-3 focus:left-3"
      >
        {t.app.skipToContent}
      </a>
      <Header />
      <main id="main">
        <Hero />
        <Workflow />
        <Roles />
        <Trust />
        <Close />
      </main>
      <footer className="border-t py-8">
        <div className={cn(WRAP, "text-muted-foreground flex flex-wrap items-center justify-between gap-3 text-sm")}>
          <span className="flex items-center gap-2">
            <Logo className="size-5" />
            {L.footer}
          </span>
        </div>
      </footer>
    </div>
  );
}

function Header() {
  return (
    <header className="bg-background/80 supports-backdrop-filter:bg-background/60 sticky top-0 z-40 border-b pt-safe backdrop-blur">
      <div className={cn(WRAP, "flex h-16 items-center justify-between gap-4")}>
        <Link to="/" className="flex items-center gap-2 font-semibold" aria-label={`${t.app.name}, ${L.home}`}>
          <Logo />
          <span>{t.app.name}</span>
        </Link>
        <nav aria-label={t.nav.main} className="text-muted-foreground hidden items-center gap-6 text-sm md:flex">
          <a href="#workflow" className="hover:text-foreground underline-offset-4 hover:underline">
            {L.nav.workflow}
          </a>
          <a href="#roles" className="hover:text-foreground underline-offset-4 hover:underline">
            {L.nav.roles}
          </a>
          <a href="#trust" className="hover:text-foreground underline-offset-4 hover:underline">
            {L.nav.trust}
          </a>
        </nav>
        <div className="flex items-center gap-1">
          <InstallButton />
          <ThemeToggle />
          <Button asChild className={LIFT}>
            <Link to="/login" search={{ redirect: undefined }}>
              {L.signIn}
            </Link>
          </Button>
        </div>
      </div>
    </header>
  );
}

function Hero() {
  return (
    <section aria-labelledby="landing-title" className={SECTION}>
      <div className={cn(WRAP, "grid items-center gap-12 md:grid-cols-[minmax(0,1.1fr)_minmax(0,0.9fr)]")}>
        <div className="animate-in fade-in slide-in-from-bottom-3 fill-mode-both space-y-6 duration-700">
          <p className="text-muted-foreground text-sm font-medium">{L.eyebrow}</p>
          <h1
            id="landing-title"
            tabIndex={-1}
            className="text-4xl leading-[1.05] font-semibold tracking-tight text-balance outline-none sm:text-5xl lg:text-6xl"
          >
            {L.heading}
          </h1>
          <p className="text-muted-foreground max-w-xl text-lg text-pretty">{L.lead}</p>
          <p className="border-primary max-w-xl border-l-2 pl-3 text-sm font-medium">{L.fact}</p>
          <div className="flex flex-col gap-3 sm:flex-row">
            <Button asChild size="lg" className={cn("h-12 px-6", LIFT)}>
              <Link to="/login" search={{ redirect: undefined }}>
                {L.primary}
                <ArrowRight aria-hidden />
              </Link>
            </Button>
            <Button asChild size="lg" variant="outline" className={cn("h-12 px-6", LIFT)}>
              <a href="#workflow">{L.secondary}</a>
            </Button>
          </div>
        </div>
        <BuildingView
          name={L.workflow.demo.building}
          variant="hero"
          floors={DEMO_FLOORS}
          highlight={DEMO_FLOOR}
          className="animate-in fade-in zoom-in-95 fill-mode-both mx-auto w-full max-w-md delay-150 duration-1000 md:max-w-none"
        />
      </div>
    </section>
  );
}

type Step = (typeof L.workflow.steps)[number];

/** The moment of the page: choosing a step moves the live issue frame to it. Chosen by the visitor, never timed. */
function Workflow() {
  const [active, setActive] = useState<Step["id"]>("triage");
  const step = L.workflow.steps.find((s) => s.id === active) ?? L.workflow.steps[0];
  const index = L.workflow.steps.indexOf(step);
  const next = L.workflow.steps[index + 1];
  const demo = L.workflow.demo;

  return (
    <section id="workflow" aria-labelledby="workflow-title" className={cn(SECTION, "bg-muted/40 border-y")}>
      <div className={cn(WRAP, "grid items-center gap-10 lg:grid-cols-2")}>
        <div className="min-w-0 space-y-6">
          <div className="space-y-2">
            <h2 id="workflow-title" className="text-3xl font-semibold tracking-tight sm:text-4xl">
              {L.workflow.title}
            </h2>
            <p className="text-muted-foreground">{L.workflow.lead}</p>
          </div>
          {/* Phones: a row of step chips over the frame, which then carries the chosen step's words. */}
          <ol className="-mx-4 flex gap-2 overflow-x-auto px-4 pb-1 lg:mx-0 lg:grid lg:grid-cols-2 lg:overflow-visible lg:px-0 lg:pb-0">
            {L.workflow.steps.map((s, i) => (
              <li key={s.id} className="shrink-0 lg:shrink">
                <button
                  type="button"
                  aria-pressed={s.id === active}
                  onClick={() => setActive(s.id)}
                  className={cn(
                    "focus-visible:ring-ring/50 flex h-full min-h-11 w-full gap-3 rounded-lg border p-3 text-left outline-none focus-visible:ring-[3px]",
                    LIFT,
                    s.id === active ? "border-primary bg-background shadow-sm" : "bg-background/60 hover:bg-background",
                  )}
                >
                  <span
                    className={cn(
                      "tabular flex size-6 shrink-0 items-center justify-center rounded-full border text-xs font-semibold",
                      s.id === active && "bg-primary border-primary text-primary-foreground",
                    )}
                    aria-hidden
                  >
                    {i + 1}
                  </span>
                  <span className="space-y-0.5">
                    <span className="block text-sm font-semibold">{s.title}</span>
                    <span className="text-muted-foreground hidden text-xs leading-5 lg:block">{s.body}</span>
                  </span>
                </button>
              </li>
            ))}
          </ol>
        </div>

        {/* The product itself, as live HTML: the issue at the chosen step. */}
        <figure aria-label={demo.frame} className="bg-background min-w-0 overflow-hidden rounded-2xl border shadow-xl">
          <div className="bg-muted/60 flex items-center gap-1.5 border-b px-4 py-2.5" aria-hidden>
            <span className="bg-border size-2.5 rounded-full" />
            <span className="bg-border size-2.5 rounded-full" />
            <span className="bg-border size-2.5 rounded-full" />
            <span className="text-muted-foreground ml-3 text-xs">{demo.frame}</span>
          </div>
          <div key={step.id} className="animate-in fade-in space-y-5 p-5 duration-300 sm:p-6">
            <div className="flex flex-wrap items-start justify-between gap-3">
              <div>
                <p className="text-lg font-semibold">{demo.area}</p>
                <p className="text-muted-foreground text-sm">{demo.building}</p>
              </div>
              <IssueStateBadge state={step.state} />
            </div>
            <IssueProgress state={step.state} />
            <p className="text-sm lg:hidden">
              <span className="font-semibold">{step.title}. </span>
              {step.body}
            </p>
            <blockquote className="bg-muted/50 rounded-lg p-3 text-sm">{demo.report}</blockquote>
            {index >= 1 ? (
              <div className="flex items-start gap-3 rounded-lg border p-3">
                <Sparkles className="text-primary mt-0.5 size-4 shrink-0" aria-hidden />
                <div className="text-sm">
                  <p className="font-medium">{demo.suggestion}</p>
                  <p className="text-muted-foreground text-xs">{demo.suggestionBy}</p>
                </div>
              </div>
            ) : null}
            <dl className="grid grid-cols-2 gap-3 text-sm">
              <div className="rounded-lg border p-3">
                <dt className="text-muted-foreground text-xs">{demo.actor}</dt>
                <dd className="font-medium">{step.actor}</dd>
              </div>
              <div className="rounded-lg border p-3">
                <dt className="text-muted-foreground text-xs">{demo.next}</dt>
                <dd className="font-medium">{next ? next.title : t.issues.states.resolved}</dd>
              </div>
            </dl>
          </div>
        </figure>
      </div>
    </section>
  );
}

const ROLE_ICONS: Record<keyof typeof L.roles.items, LucideIcon> = {
  resident: House,
  administrator: UserRoundCog,
  contractor: HardHat,
};

function Roles() {
  return (
    <section id="roles" aria-labelledby="roles-title" className={SECTION}>
      <div className={cn(WRAP, "space-y-10")}>
        <h2 id="roles-title" className="text-3xl font-semibold tracking-tight sm:text-4xl">
          {L.roles.title}
        </h2>
        <ul className="grid gap-4 md:grid-cols-3">
          {(Object.keys(L.roles.items) as (keyof typeof L.roles.items)[]).map((role) => {
            const Icon = ROLE_ICONS[role];
            const item = L.roles.items[role];
            return (
              <li key={role} className="bg-card space-y-4 rounded-2xl border p-6">
                <span className="bg-primary text-primary-foreground flex size-10 items-center justify-center rounded-xl">
                  <Icon className="size-5" aria-hidden />
                </span>
                <h3 className="text-lg font-semibold">{item.title}</h3>
                <ul className="text-muted-foreground space-y-2 text-sm">
                  {item.points.map((point) => (
                    <li key={point} className="flex gap-2">
                      <ArrowRight className="text-primary mt-0.5 size-3.5 shrink-0" aria-hidden />
                      {point}
                    </li>
                  ))}
                </ul>
              </li>
            );
          })}
        </ul>
      </div>
    </section>
  );
}

const TRUST_ICONS: Record<keyof typeof L.trust.items, LucideIcon> = {
  privacy: LockKeyhole,
  notifications: Bell,
  install: Smartphone,
  access: Contrast,
};

function Trust() {
  return (
    <section id="trust" aria-labelledby="trust-title" className={cn(SECTION, "bg-muted/40 border-y")}>
      <div className={cn(WRAP, "grid gap-10 lg:grid-cols-[minmax(0,0.8fr)_minmax(0,1.2fr)] lg:items-center")}>
        <div className="space-y-4">
          <Building2 className="text-primary size-8" aria-hidden />
          <h2 id="trust-title" className="text-3xl font-semibold tracking-tight sm:text-4xl">
            {L.trust.title}
          </h2>
        </div>
        <ul className="grid gap-4 sm:grid-cols-2">
          {(Object.keys(L.trust.items) as (keyof typeof L.trust.items)[]).map((key) => {
            const Icon = TRUST_ICONS[key];
            const item = L.trust.items[key];
            return (
              <li key={key} className="bg-background space-y-2 rounded-2xl border p-5">
                <Icon className="text-primary size-5" aria-hidden />
                <h3 className="font-semibold">{item.title}</h3>
                <p className="text-muted-foreground text-sm">{item.body}</p>
                {/* Shown only where this browser can install BMC: one click on Chromium, the steps on Safari. */}
                {key === "install" ? <InstallButton variant="outline" label="always" className="mt-1" /> : null}
              </li>
            );
          })}
        </ul>
      </div>
    </section>
  );
}

/** The type moment: the closing line set large, one action under it. */
function Close() {
  return (
    <section aria-labelledby="close-title" className={SECTION}>
      <div className={cn(WRAP, "space-y-8 text-center")}>
        <h2
          id="close-title"
          className="mx-auto max-w-4xl text-5xl leading-[1.02] font-semibold tracking-tight text-balance sm:text-6xl lg:text-7xl"
        >
          {L.close.title}
        </h2>
        <Button asChild size="lg" className={cn("h-12 px-6", LIFT)}>
          <Link to="/login" search={{ redirect: undefined }}>
            {L.close.action}
            <ArrowRight aria-hidden />
          </Link>
        </Button>
      </div>
    </section>
  );
}
