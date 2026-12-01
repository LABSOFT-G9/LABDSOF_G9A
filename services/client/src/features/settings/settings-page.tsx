import { Check, Monitor, Moon, Sun } from "lucide-react";
import { useAppConfig } from "@/app/context";
import { PageHeader } from "@/shared/components/page-header";
import { t } from "@/shared/i18n";
import { PALETTES, type Palette, type Theme, useTheme } from "@/shared/theme";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/shared/ui/card";
import { cn } from "@/shared/lib/utils";

const OPTIONS: { value: Theme; label: string; icon: typeof Sun }[] = [
  { value: "system", label: t.theme.system, icon: Monitor },
  { value: "light", label: t.theme.light, icon: Sun },
  { value: "dark", label: t.theme.dark, icon: Moon },
];

export function SettingsPage() {
  const { theme, setTheme, palette, setPalette } = useTheme();
  const { adapters } = useAppConfig();

  return (
    <>
      <PageHeader title={t.settings.title} subtitle={t.settings.subtitle} />
      <div className="space-y-4">
        <Card>
          <CardHeader>
            <CardTitle id="theme-label" className="text-base">
              {t.theme.label}
            </CardTitle>
          </CardHeader>
          <CardContent>
            {/* Native radios: arrow keys, focus and screen-reader semantics come for free. */}
            <fieldset aria-labelledby="theme-label" className="grid grid-cols-3 gap-2">
              {OPTIONS.map(({ value, label, icon: Icon }) => (
                <label
                  key={value}
                  className={cn(
                    "has-focus-visible:ring-ring/50 flex min-h-16 cursor-pointer flex-col items-center justify-center gap-1.5 rounded-md border text-sm has-focus-visible:ring-[3px]",
                    theme === value ? "border-foreground bg-accent font-medium" : "hover:bg-accent/60",
                  )}
                >
                  <input
                    type="radio"
                    name="theme"
                    value={value}
                    checked={theme === value}
                    onChange={() => setTheme(value)}
                    className="sr-only"
                  />
                  <Icon className="size-4" aria-hidden />
                  {label}
                </label>
              ))}
            </fieldset>
          </CardContent>
        </Card>
        <Card>
          <CardHeader>
            <CardTitle id="palette-label" className="text-base">
              {t.theme.paletteLabel}
            </CardTitle>
            <CardDescription id="palette-hint">{t.theme.paletteHint}</CardDescription>
          </CardHeader>
          <CardContent>
            <fieldset
              aria-labelledby="palette-label"
              aria-describedby="palette-hint"
              className="grid grid-cols-2 gap-3 sm:grid-cols-4"
            >
              {PALETTES.map((value) => (
                <PaletteOption key={value} value={value} checked={palette === value} onSelect={setPalette} />
              ))}
            </fieldset>
          </CardContent>
        </Card>
        <Card>
          <CardHeader>
            <CardTitle className="text-base">{t.settings.adapters}</CardTitle>
            <CardDescription>{t.settings.adaptersValue(adapters)}</CardDescription>
          </CardHeader>
        </Card>
      </div>
    </>
  );
}

/**
 * One palette, previewed in place: the option sets `data-palette` on itself, so its swatches resolve that palette's
 * tokens (styles.css) whatever the page's own palette is, in light and dark alike.
 */
function PaletteOption({
  value,
  checked,
  onSelect,
}: {
  value: Palette;
  checked: boolean;
  onSelect: (palette: Palette) => void;
}) {
  const { name, hint } = t.theme.palettes[value];
  return (
    <label
      data-palette={value}
      className={cn(
        "has-focus-visible:ring-ring/50 flex cursor-pointer flex-col gap-3 rounded-lg border p-3 text-sm transition-colors duration-(--duration-fast) has-focus-visible:ring-[3px]",
        checked ? "border-primary bg-accent" : "hover:bg-accent/60",
      )}
    >
      <input
        type="radio"
        name="palette"
        value={value}
        checked={checked}
        onChange={() => onSelect(value)}
        className="sr-only"
      />
      <span aria-hidden className="flex items-end gap-1">
        <span className="bg-primary text-primary-foreground rounded-md px-2 py-1 text-xs font-medium">
          {t.theme.previewAction}
        </span>
        <span className="bg-chart-1 h-6 w-2 rounded-sm" />
        <span className="bg-chart-2 h-5 w-2 rounded-sm" />
        <span className="bg-chart-3 h-4 w-2 rounded-sm" />
        <span className="bg-chart-4 h-3 w-2 rounded-sm" />
      </span>
      <span>
        <span className="flex items-center gap-1.5 font-medium">
          {name}
          {checked ? <Check className="text-primary size-3.5" aria-hidden /> : null}
        </span>
        <span className="text-muted-foreground block text-xs">{hint}</span>
      </span>
    </label>
  );
}
