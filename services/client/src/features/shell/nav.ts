import { FileText, HardHat, LayoutDashboard, type LucideIcon, Settings, ShieldCheck, Wrench } from "lucide-react";
import { hasPlatformRole, isBuildingMember } from "@/features/auth";
import type { Session } from "@/ports/auth-session";
import { t } from "@/shared/i18n";

export interface NavItem {
  readonly to: "/dashboard" | "/reports" | "/issues" | "/requests" | "/admin" | "/settings";
  readonly label: string;
  readonly icon: LucideIcon;
  /** Hides the entry for users who could not use it. UX only: the route and the API enforce access themselves. */
  readonly visible?: (session: Session) => boolean;
}

/**
 * Contractors' requests (US-07). ASSUMPTION: `/me` does not say who is a contractor (that link belongs to Dispatch,
 * #80), so the entry shows for a contractor link (mock personas) and for anyone with no building membership, which is
 * how a contractor account signs in over HTTP. Dispatch decides what each one sees; the list is empty for anyone else.
 */
const mayHaveRequests = (session: Session) => session.contractor !== null || session.memberships.length === 0;

export const NAV_ITEMS: readonly NavItem[] = [
  { to: "/dashboard", label: t.nav.dashboard, icon: LayoutDashboard },
  { to: "/reports", label: t.nav.reports, icon: FileText, visible: isBuildingMember },
  { to: "/issues", label: t.nav.issues, icon: Wrench, visible: isBuildingMember },
  { to: "/requests", label: t.nav.requests, icon: HardHat, visible: mayHaveRequests },
  { to: "/admin", label: t.nav.admin, icon: ShieldCheck, visible: (s) => hasPlatformRole(s, "platform_staff") },
  { to: "/settings", label: t.nav.settings, icon: Settings },
];

export const navFor = (session: Session) => NAV_ITEMS.filter((item) => item.visible?.(session) ?? true);
