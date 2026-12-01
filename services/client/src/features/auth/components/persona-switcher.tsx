import { useMutation } from "@tanstack/react-query";
import { useRouter } from "@tanstack/react-router";
import { Users } from "lucide-react";
import { useAppContext } from "@/app/context";
import { startSession } from "@/features/auth/session";
import { t } from "@/shared/i18n";
import {
  DropdownMenuRadioGroup,
  DropdownMenuRadioItem,
  DropdownMenuSub,
  DropdownMenuSubContent,
  DropdownMenuSubTrigger,
} from "@/shared/ui/dropdown-menu";

/**
 * Mock adapters, or dev sign-in over the local stack: switch to another synthetic persona from the account menu,
 * without the login page. Lands on the dashboard, because the page open now may not exist for the next persona.
 */
export function PersonaSwitcher({ currentSub }: { currentSub: string }) {
  const context = useAppContext();
  const router = useRouter();
  const personas = context.services.devPersonas;
  const mutation = useMutation({
    mutationFn: async (personaId: string) => {
      await personas?.signInAs(personaId);
      await startSession(context);
      await router.navigate({ to: "/", replace: true });
      await router.invalidate();
    },
  });
  if (!personas) return null;
  const list = personas.list();
  const current = list.find((p) => p.sub === currentSub)?.id ?? "";
  return (
    <DropdownMenuSub>
      <DropdownMenuSubTrigger disabled={mutation.isPending}>
        <Users aria-hidden />
        {t.auth.switchPersona}
      </DropdownMenuSubTrigger>
      <DropdownMenuSubContent className="w-64">
        <DropdownMenuRadioGroup value={current} onValueChange={(id) => mutation.mutate(id)}>
          {list.map((persona) => (
            <DropdownMenuRadioItem key={persona.id} value={persona.id}>
              <span className="min-w-0">
                <span className="block truncate text-sm">{persona.label}</span>
                <span className="text-muted-foreground block truncate text-xs">{persona.description}</span>
              </span>
            </DropdownMenuRadioItem>
          ))}
        </DropdownMenuRadioGroup>
      </DropdownMenuSubContent>
    </DropdownMenuSub>
  );
}
