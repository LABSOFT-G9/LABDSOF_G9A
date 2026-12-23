import { Link } from "@tanstack/react-router";
import {
  ArrowRight,
  Bell,
  Building2,
  Contrast,
  GraduationCap,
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
// The team's GitHub pictures, copied here because the CSP allows images from 'self' only. To refresh one:
// curl -L "https://github.com/<handle>.png?size=192" -o x && sips -s format png -Z 192 x --out team/<handle>.png
import avatar1201244 from "@/features/landing/team/1201244.png";
import avatarAfOliveira from "@/features/landing/team/Af-Oliveira.png";
import avatarIsepMartimOliveira from "@/features/landing/team/IsepMartimOliveira.png";
import avatarPhenriquerafael from "@/features/landing/team/Phenriquerafael.png";
import avatarRmotafreitas from "@/features/landing/team/rmotafreitas.png";
// ISEP's current logo (www.isep.ipp.pt/img/logo_20261007.png), scaled to 930 px wide.
import isepLogo from "@/features/landing/isep-logo.png";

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
        <About />
        <Close />
      </main>
      <footer className="border-t py-8">
        <div className={cn(WRAP, "text-muted-foreground flex flex-wrap items-center justify-between gap-3 text-sm")}>
          {/* The mark keeps its size and sits on the first line when the text wraps on a phone. */}
          <p className="flex items-start gap-2">
            <Logo className="mt-px size-5 shrink-0" />
            <span>{L.footer}</span>
          </p>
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
          <a href="#about" className="hover:text-foreground underline-offset-4 hover:underline">
            {L.nav.about}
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

const REPOSITORY = "https://github.com/LABSOFT-G9/LABDSOF_G9A";
const ISEP = "https://www.isep.ipp.pt/";
/** ISEP's page for the Master's in Informatics Engineering, whose curriculum lists LABDSOF. */
const MASTER = "https://www.isep.ipp.pt/Course/Course/87";

type Member = (typeof L.about.members)[number];

const AVATARS: Record<Member["github"], string> = {
  Phenriquerafael: avatarPhenriquerafael,
  rmotafreitas: avatarRmotafreitas,
  "Af-Oliveira": avatarAfOliveira,
  "1201244": avatar1201244,
  IsepMartimOliveira: avatarIsepMartimOliveira,
};

/** Who builds BMC and why: the course it is made for, then one card per member, each a link to their GitHub profile. */
function About() {
  return (
    <section id="about" aria-labelledby="about-title" className={SECTION}>
      <div className={cn(WRAP, "space-y-10")}>
        {/* Desktop: the ISEP logo at the right of the eyebrow and title. Phones: above them. */}
        <div className="flex flex-col gap-4 lg:flex-row lg:items-end lg:justify-between">
          <div className="space-y-4">
            <p className="text-muted-foreground text-sm font-medium">{L.about.eyebrow}</p>
            <h2 id="about-title" className="text-3xl font-semibold tracking-tight sm:text-4xl">
              {L.about.title}
            </h2>
          </div>
          <a
            href={ISEP}
            className={cn(
              "focus-visible:ring-ring/50 order-first self-start rounded-md outline-none focus-visible:ring-[3px] lg:order-none lg:self-auto",
              LIFT,
            )}
          >
            {/* Black on transparent: inverted to white on the dark theme. */}
            <img src={isepLogo} alt={L.about.isep} width={930} height={100} className="h-10 w-auto dark:invert" />
          </a>
        </div>
        <div className="-mt-6 max-w-3xl space-y-4">
          <p className="text-lg text-pretty">{L.about.lead}</p>
          <p className="text-muted-foreground text-pretty">{L.about.purpose}</p>
          <p className="text-muted-foreground text-pretty">{L.about.context}</p>
          <p className="text-muted-foreground text-pretty">{L.about.choice}</p>
          <div className="flex flex-wrap gap-3 pt-2">
            <Button asChild variant="outline" className={LIFT}>
              <a href={REPOSITORY}>
                <GitHubMark />
                {L.about.repository}
              </a>
            </Button>
            <Button asChild variant="outline" className={LIFT}>
              <a href={MASTER}>
                <GraduationCap aria-hidden />
                {L.about.master}
              </a>
            </Button>
          </div>
        </div>
        <ul aria-label={L.about.team} className="grid gap-4 sm:grid-cols-2 lg:grid-cols-5">
          {L.about.members.map((member) => (
            <li key={member.github} className="min-w-0">
              <a
                href={`https://github.com/${member.github}`}
                className={cn(
                  "bg-card hover:border-primary focus-visible:ring-ring/50 flex h-full min-w-0 flex-col items-center gap-3 rounded-2xl border p-5 text-center outline-none focus-visible:ring-[3px]",
                  LIFT,
                )}
              >
                <img
                  src={AVATARS[member.github]}
                  alt=""
                  width={96}
                  height={96}
                  loading="lazy"
                  decoding="async"
                  className="bg-muted size-20 rounded-full border object-cover"
                />
                <div className="space-y-1">
                  <h3 className="font-semibold">{member.name}</h3>
                  <p className="text-sm font-medium">{member.role}</p>
                  <p className="text-muted-foreground text-xs">{member.area}</p>
                </div>
                <span className="text-primary mt-auto flex items-center gap-1.5 text-xs font-medium">
                  <GitHubMark className="size-3.5 shrink-0" />
                  {/* Wraps after the slash first; inside the handle only when even that does not fit. */}
                  <span className="min-w-0 wrap-anywhere">
                    github.com/
                    <wbr />
                    {member.github}
                  </span>
                </span>
              </a>
            </li>
          ))}
        </ul>
      </div>
    </section>
  );
}

/** GitHub's mark, drawn inline: lucide has no brand icons and the CSP allows no remote ones. */
function GitHubMark({ className }: { className?: string }) {
  return (
    <svg viewBox="0 0 16 16" fill="currentColor" aria-hidden className={cn("size-4", className)}>
      <path d="M8 0C3.58 0 0 3.58 0 8c0 3.54 2.29 6.53 5.47 7.59.4.07.55-.17.55-.38 0-.19-.01-.82-.01-1.49-2.01.37-2.53-.49-2.69-.94-.09-.23-.48-.94-.82-1.13-.28-.15-.68-.52-.01-.53.63-.01 1.08.58 1.23.82.72 1.21 1.87.87 2.33.66.07-.52.28-.87.51-1.07-1.78-.2-3.64-.89-3.64-3.95 0-.87.31-1.59.82-2.15-.08-.2-.36-1.02.08-2.12 0 0 .67-.21 2.2.82.64-.18 1.32-.27 2-.27.68 0 1.36.09 2 .27 1.53-1.04 2.2-.82 2.2-.82.44 1.1.16 1.92.08 2.12.51.56.82 1.27.82 2.15 0 3.07-1.87 3.75-3.65 3.95.29.25.54.73.54 1.48 0 1.07-.01 1.93-.01 2.2 0 .21.15.46.55.38A8.013 8.013 0 0016 8c0-4.42-3.58-8-8-8z" />
    </svg>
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
