import { useMutation } from "@tanstack/react-query";
import { Link, useRouter } from "@tanstack/react-router";
import { ArrowRight, ChevronRight, CloudOff, Info, LockKeyhole, LogIn, LogOut } from "lucide-react";
import { useAppConfig, useAppContext } from "@/app/context";
import type { AuthState } from "@/features/auth/session";
import { signOut, startSession } from "@/features/auth/session";
import { InstallButton } from "@/features/install";
import { DocumentTitle } from "@/shared/components/document-title";
import { ErrorState } from "@/shared/components/error-state";
import { Logo } from "@/shared/components/logo";
import { ThemeToggle } from "@/shared/components/theme-toggle";
import { t } from "@/shared/i18n";
import { isApiError } from "@/shared/lib/errors";
import { Alert, AlertDescription, AlertTitle } from "@/shared/ui/alert";
import { Button } from "@/shared/ui/button";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/shared/ui/card";
import { Spinner } from "@/shared/ui/spinner";

/**
 * Mock wiring: pick a synthetic persona. HTTP wiring: one button that leaves for the edge's OIDC login (ADR-005);
 * Keycloak owns the credentials, so there is never a password field here.
 */
export function LoginPage({ auth, redirectTo }: { auth: AuthState; redirectTo: string }) {
  const context = useAppContext();
  const { services } = context;
  const router = useRouter();

  const signIn = useMutation({
    mutationFn: async (personaId: string | null) => {
      if (personaId && services.devPersonas) {
        await services.devPersonas.signInAs(personaId);
        await startSession(context);
        // `href`, not `to`: the return target may carry ?query and #hash.
        await router.navigate({ href: redirectTo, replace: true });
      } else {
        // The HTTP adapter leaves the page and never settles, so the button stays "Signing in…" until it unloads.
        await services.auth.login(redirectTo);
      }
    },
  });
  const leave = useMutation({
    mutationFn: async () => {
      await signOut(context);
      await router.invalidate(); // mock adapter only: the HTTP one has left the page
    },
  });

  const personas = services.devPersonas?.list() ?? [];
  const landingOnly = useAppConfig().siteMode === "landing";

  return (
    <main id="main" className="bg-background min-h-dvh lg:grid lg:grid-cols-[minmax(0,1fr)_minmax(0,1fr)]">
      <DocumentTitle title={t.auth.signIn} />
      <BrandPanel />

      <div className="flex min-h-dvh flex-col pt-safe pb-safe">
        <div className="flex h-16 items-center justify-between gap-2 px-4 sm:px-6">
          {/* The brand panel carries the name on a wide screen; a phone gets it here. */}
          <Link
            to="/"
            aria-label={`${t.app.name}, ${t.landing.home}`}
            className="flex items-center gap-2 rounded-md font-semibold lg:invisible"
          >
            <Logo />
            <span>{t.app.name}</span>
          </Link>
          <div className="flex items-center gap-1">
            <InstallButton />
            <ThemeToggle />
          </div>
        </div>

        <div className="flex flex-1 items-center justify-center px-4 py-10 sm:px-6">
          <div className="animate-in fade-in slide-in-from-bottom-3 fill-mode-both w-full max-w-sm space-y-6 duration-500">
            <div className="space-y-2">
              <p className="text-primary text-sm font-medium">{t.auth.welcome}</p>
              <h1 tabIndex={-1} className="text-3xl font-semibold tracking-tight text-balance outline-none">
                {t.auth.title}
              </h1>
              <p className="text-muted-foreground text-pretty">{t.auth.subtitle}</p>
            </div>

            {landingOnly ? <LandingOnlyNotice /> : null}

            {!landingOnly && auth.kind === "unreachable" ? (
              <Alert role="status">
                <CloudOff aria-hidden />
                <AlertDescription className="flex flex-wrap items-center justify-between gap-2">
                  {isApiError(auth.error, 429) ? t.auth.busy : t.auth.unreachable}
                  <Button size="sm" variant="outline" onClick={() => void router.invalidate()}>
                    {t.common.retry}
                  </Button>
                </AlertDescription>
              </Alert>
            ) : null}

            {auth.kind === "failed" ? (
              // The session could not be read (e.g. /me broke its contract): let the user retry, or sign out and switch.
              <div className="space-y-3">
                <ErrorState error={auth.error} onRetry={() => void router.invalidate()} />
                <Button variant="outline" className="w-full" disabled={leave.isPending} onClick={() => leave.mutate()}>
                  <LogOut aria-hidden />
                  {t.auth.signOut}
                </Button>
              </div>
            ) : null}

            {signIn.isError ? <ErrorState error={signIn.error} /> : null}

            {landingOnly || auth.kind === "failed" ? null : personas.length > 0 ? (
              <Card className="gap-4 py-5 shadow-sm">
                <CardHeader className="px-5">
                  <CardTitle className="text-base">{t.auth.personasTitle}</CardTitle>
                  <CardDescription>{t.auth.personasHint}</CardDescription>
                </CardHeader>
                <CardContent className="px-3">
                  <ul className="space-y-1">
                    {personas.map((persona) => (
                      <li key={persona.id}>
                        <button
                          type="button"
                          disabled={signIn.isPending}
                          onClick={() => signIn.mutate(persona.id)}
                          className="hover:bg-accent focus-visible:ring-ring/50 group flex min-h-14 w-full items-center gap-3 rounded-lg px-2 py-2.5 text-left transition-colors duration-(--duration-fast) outline-none focus-visible:ring-[3px] disabled:opacity-50"
                        >
                          <span
                            aria-hidden
                            className="bg-primary/10 text-primary flex size-9 shrink-0 items-center justify-center rounded-full text-xs font-semibold"
                          >
                            {initials(persona.label)}
                          </span>
                          <span className="min-w-0 flex-1">
                            <span className="block text-sm font-medium">{persona.label}</span>
                            <span className="text-muted-foreground block text-xs">{persona.description}</span>
                          </span>
                          {signIn.isPending && signIn.variables === persona.id ? (
                            <Spinner aria-label={t.auth.signingIn} />
                          ) : (
                            <ChevronRight
                              className="text-muted-foreground size-4 transition-transform duration-(--duration-fast) group-hover:translate-x-0.5"
                              aria-hidden
                            />
                          )}
                        </button>
                      </li>
                    ))}
                  </ul>
                </CardContent>
              </Card>
            ) : (
              <div className="space-y-4">
                <Button
                  size="lg"
                  className="h-12 w-full transition-transform duration-(--duration-fast) ease-(--ease-out) hover:-translate-y-0.5 active:translate-y-0"
                  disabled={signIn.isPending}
                  onClick={() => signIn.mutate(null)}
                >
                  {signIn.isPending ? <Spinner aria-hidden /> : <LogIn aria-hidden />}
                  {signIn.isPending ? t.auth.signingIn : t.auth.signIn}
                </Button>
                <p className="text-muted-foreground flex gap-2 text-xs">
                  <LockKeyhole className="mt-0.5 size-3.5 shrink-0" aria-hidden />
                  {t.auth.privacy}
                </p>
              </div>
            )}

            <p className="text-sm">
              <Link to="/" className="text-muted-foreground hover:text-foreground underline-offset-4 hover:underline">
                {t.landing.backHome}
              </Link>
            </p>
          </div>
        </div>
      </div>
    </main>
  );
}

/**
 * The landing-only site has no sign-in behind it (VITE_SITE_MODE=landing): say what the site is and where the full
 * platform is, instead of a button that cannot work. `role="status"` announces it to screen readers.
 */
function LandingOnlyNotice() {
  const copy = t.auth.landingOnly;
  return (
    <Alert role="status">
      <Info aria-hidden />
      <AlertTitle className="line-clamp-none">{copy.title}</AlertTitle>
      <AlertDescription className="space-y-2">
        <p>{copy.body}</p>
        <ul className="flex flex-wrap gap-x-4 gap-y-2">
          {copy.links.map((link) => (
            <li key={link.href}>
              <a
                href={link.href}
                className="text-foreground inline-flex items-center gap-1 font-medium underline underline-offset-4"
              >
                {link.label}
                <ArrowRight className="size-3.5" aria-hidden />
              </a>
            </li>
          ))}
        </ul>
      </AlertDescription>
    </Alert>
  );
}

const initials = (label: string) =>
  label
    .split(/\s+/)
    .filter((word) => /^[A-Za-z0-9]/.test(word))
    .slice(0, 2)
    .map((word) => word[0]!.toUpperCase())
    .join("");

/** The landing page's story in brief, beside the form on a wide screen: what BMC is and its six steps. */
function BrandPanel() {
  const steps = t.landing.workflow.steps;
  return (
    <aside
      aria-label={t.landing.title}
      className="bg-muted/40 hidden flex-col justify-between gap-10 border-r p-10 lg:flex xl:p-14"
    >
      <Link
        to="/"
        aria-label={`${t.app.name}, ${t.landing.home}`}
        className="flex w-fit items-center gap-2 rounded-md font-semibold"
      >
        <Logo />
        <span>{t.app.name}</span>
      </Link>

      <div className="max-w-lg space-y-8">
        <div className="space-y-4">
          <p className="text-muted-foreground text-sm font-medium">{t.landing.eyebrow}</p>
          <p className="text-4xl leading-[1.05] font-semibold tracking-tight text-balance xl:text-5xl">
            {t.landing.heading}
          </p>
        </div>
        <div className="space-y-3">
          <p className="text-sm font-semibold">{t.auth.panelSteps}</p>
          <ol className="grid gap-2 sm:grid-cols-2">
            {steps.map((step, index) => (
              <li
                key={step.id}
                className="bg-background animate-in fade-in slide-in-from-bottom-2 fill-mode-both flex items-center gap-3 rounded-xl border px-3 py-2.5 duration-500"
                style={{ animationDelay: `${index * 60}ms` }}
              >
                <span className="bg-primary text-primary-foreground flex size-6 shrink-0 items-center justify-center rounded-full text-xs font-semibold">
                  {index + 1}
                </span>
                <span className="min-w-0">
                  <span className="block text-sm font-medium">{step.title}</span>
                  <span className="text-muted-foreground block truncate text-xs">{step.actor}</span>
                </span>
              </li>
            ))}
          </ol>
        </div>
      </div>

      <p className="text-muted-foreground flex max-w-md gap-2 text-sm">
        <LockKeyhole className="mt-0.5 size-4 shrink-0" aria-hidden />
        {t.landing.trust.items.privacy.body}
      </p>
    </aside>
  );
}
