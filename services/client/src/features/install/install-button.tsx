import { Download, Share } from "lucide-react";
import { type ComponentProps, useSyncExternalStore } from "react";
import { useAppConfig } from "@/app/context";
import { installPlatform, promptInstall, subscribeInstall } from "@/features/install/install";
import { t } from "@/shared/i18n";
import { cn } from "@/shared/lib/utils";
import { Button } from "@/shared/ui/button";
import { Sheet, SheetContent, SheetDescription, SheetHeader, SheetTitle, SheetTrigger } from "@/shared/ui/sheet";

interface InstallButtonProps {
  variant?: ComponentProps<typeof Button>["variant"];
  size?: ComponentProps<typeof Button>["size"];
  className?: string;
  /** `responsive`: icon only on a phone, as in the app's top bar. `always`: the label on every width. */
  label?: "responsive" | "always";
}

/** One-click install on Chromium; guided steps on Safari; nothing when installed or unsupported (ADR-011). */
export function InstallButton({ variant = "ghost", size = "sm", className, label = "responsive" }: InstallButtonProps) {
  const platform = useSyncExternalStore(
    subscribeInstall,
    () => installPlatform(),
    () => "none" as const,
  );
  const landingOnly = useAppConfig().siteMode === "landing";

  const content = (
    <>
      <Download aria-hidden />
      {label === "always" ? (
        <span>{t.pwa.install}</span>
      ) : (
        <>
          <span className="hidden sm:inline">{t.pwa.install}</span>
          <span className="sr-only sm:hidden">{t.pwa.install}</span>
        </>
      )}
    </>
  );
  // At least 24×24 CSS px on every width (NFR-07): the small size is 32 px tall.
  const classes = cn("min-w-8", className);

  // An app installed from the landing-only site would hold only the front page: do not offer it there.
  if (landingOnly) return null;
  if (platform === "prompt") {
    return (
      <Button variant={variant} size={size} className={classes} onClick={() => void promptInstall()}>
        {content}
      </Button>
    );
  }
  if (platform !== "ios" && platform !== "macos-safari") return null;

  return (
    <Sheet>
      <SheetTrigger asChild>
        <Button variant={variant} size={size} className={classes}>
          {content}
        </Button>
      </SheetTrigger>
      <SheetContent side="bottom" className="pb-safe">
        <SheetHeader>
          <SheetTitle>{t.pwa.installTitle}</SheetTitle>
          <SheetDescription>{platform === "ios" ? null : t.pwa.macSafari}</SheetDescription>
        </SheetHeader>
        {platform === "ios" ? (
          <ol className="space-y-3 px-4 pb-6 text-sm">
            {t.pwa.iosSteps.map((step, index) => (
              <li key={step} className="flex items-center gap-3">
                <span className="bg-foreground text-background flex size-6 shrink-0 items-center justify-center rounded-full text-xs font-semibold">
                  {index + 1}
                </span>
                {step}
                {index === 0 ? <Share className="size-4" aria-hidden /> : null}
              </li>
            ))}
          </ol>
        ) : null}
      </SheetContent>
    </Sheet>
  );
}
