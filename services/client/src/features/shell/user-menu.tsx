import { useAppConfig } from "@/app/context";
import { PersonaSwitcher, SignOutButton } from "@/features/auth";
import type { Session } from "@/ports/auth-session";
import { t } from "@/shared/i18n";
import { Avatar, AvatarFallback } from "@/shared/ui/avatar";
import { Button } from "@/shared/ui/button";
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuLabel,
  DropdownMenuSeparator,
  DropdownMenuTrigger,
} from "@/shared/ui/dropdown-menu";

const initials = (name: string) =>
  name
    .split(/\s+/)
    .filter(Boolean)
    .slice(0, 2)
    .map((part) => part[0]?.toUpperCase())
    .join("");

export function UserMenu({ session }: { session: Session }) {
  // Sign-in disabled (design mode): signing out would land straight back on the first persona, so offer switching only.
  const { authDisabled } = useAppConfig();
  return (
    <DropdownMenu>
      <DropdownMenuTrigger asChild>
        <Button variant="ghost" size="icon" className="rounded-full" aria-label={t.auth.accountMenu}>
          <Avatar className="size-8">
            <AvatarFallback className="bg-foreground text-background text-xs font-semibold">
              {initials(session.name)}
            </AvatarFallback>
          </Avatar>
        </Button>
      </DropdownMenuTrigger>
      <DropdownMenuContent align="end" className="w-60">
        <DropdownMenuLabel className="font-normal">
          <span className="block truncate text-sm font-medium">{session.name}</span>
          {session.email ? <span className="text-muted-foreground block truncate text-xs">{session.email}</span> : null}
        </DropdownMenuLabel>
        <DropdownMenuSeparator />
        <PersonaSwitcher />
        {authDisabled ? null : <SignOutButton />}
      </DropdownMenuContent>
    </DropdownMenu>
  );
}
