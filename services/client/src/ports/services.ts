import type { AuthSession, DevPersonas } from "@/ports/auth-session";
import type { Clock } from "@/ports/clock";
import type { DispatchApi } from "@/ports/dispatch-api";
import type { IssueApi } from "@/ports/issue-api";
import type { NotificationApi } from "@/ports/notification-api";

/**
 * Everything the UI may depend on, as ports. The composition root (src/app/container.ts) decides which adapter
 * implements each one; features never import an adapter.
 */
export interface Services {
  readonly auth: AuthSession;
  readonly issues: IssueApi;
  readonly dispatch: DispatchApi;
  readonly notifications: NotificationApi;
  readonly clock: Clock;
  /** Mock wiring only. */
  readonly devPersonas?: DevPersonas;
}
