import { httpAuthSession } from "@/adapters/http/auth-session";
import { createHttpClient } from "@/adapters/http/client";
import { httpDevSignIn } from "@/adapters/http/dev-sign-in";
import { httpDispatchApi } from "@/adapters/http/dispatch-api";
import { httpIssueApi } from "@/adapters/http/issue-api";
import { httpNotificationApi } from "@/adapters/http/notification-api";
import { landingAuthSession } from "@/adapters/landing-auth-session";
import { createMockIdentity, mockAuthSession } from "@/adapters/mock/auth-session";
import { type IssueLookup, mockDispatchApi } from "@/adapters/mock/dispatch-api";
import { createMockEvents } from "@/adapters/mock/events";
import { mockIssueApi } from "@/adapters/mock/issue-api";
import { mockNotificationApi } from "@/adapters/mock/notification-api";
import { createMockRuntime } from "@/adapters/mock/runtime";
import { systemClock } from "@/adapters/system-clock";
import type { AdapterMode, AppConfig } from "@/app/config";
import type { Services } from "@/ports/services";
import { isApiError } from "@/shared/lib/errors";

type SwitchablePort = "auth" | "issues" | "dispatch" | "notifications";

/**
 * Per-port override of VITE_ADAPTERS. Uncomment a line to wire one port differently from the rest, e.g. the real
 * Issue service while sign-in stays mocked. This is the only place that knows which adapter implements which port.
 */
const PORT_ADAPTERS: Partial<Record<SwitchablePort, AdapterMode>> = {
  // issues: "http",
  // dispatch: "http",
  // notifications: "http",
};

/**
 * The composition root of the client (ADR-009): builds every adapter once and returns the ports. No DI library:
 * a function and a React context are enough. `overrides` replaces any port (tests pass fakes here).
 */
export function createContainer(
  config: AppConfig,
  overrides: Partial<Services> = {},
  portAdapters: Partial<Record<SwitchablePort, AdapterMode>> = PORT_ADAPTERS,
): Services {
  const landing = config.siteMode === "landing";
  // The landing-only site never calls a backend: every port is local, and nobody can sign in.
  const modeOf = (port: SwitchablePort): AdapterMode => (landing ? "mock" : (portAdapters[port] ?? config.adapters));
  const clock = overrides.clock ?? systemClock;

  const http = createHttpClient();
  const runtime = createMockRuntime({ latencyMs: config.mockLatencyMs, allowFailures: config.dev });
  const identity = createMockIdentity();
  const mockAuth = mockAuthSession(identity, runtime);
  const events = createMockEvents();

  const authIsMocked = modeOf("auth") === "mock";
  const edgeAuth = httpAuthSession(http, { loginUri: config.loginUri, logoutUri: config.logoutUri });
  // `npm run dev:stack`: the real API, with the seeded personas a click away instead of Keycloak's form.
  const devSignIn = !authIsMocked && config.devSignIn ? httpDevSignIn(http, edgeAuth, mockAuth.list()) : undefined;
  const auth = landing ? landingAuthSession : authIsMocked ? mockAuth : (devSignIn?.auth ?? edgeAuth);
  const devPersonas = landing ? undefined : authIsMocked ? mockAuth : devSignIn?.devPersonas;

  const issues =
    overrides.issues ??
    (modeOf("issues") === "mock" ? mockIssueApi(identity, runtime, clock, authIsMocked, events) : httpIssueApi(http));
  // The mock Dispatch learns issues from the Issue port, in place of Issue's events: one triaged on screen can then be
  // dispatched. A 404 is an issue it does not know.
  const lookupIssue: IssueLookup = async (issueId) => {
    try {
      const issue = await issues.getIssue(issueId);
      return {
        buildingId: issue.buildingId,
        state: issue.state,
        category: issue.triage?.category ?? null,
        urgency: issue.triage?.urgency ?? null,
        areaLabel: issue.areaLabel,
      };
    } catch (error) {
      if (isApiError(error, 404)) return null;
      throw error;
    }
  };

  const services: Services = {
    auth,
    issues,
    dispatch:
      modeOf("dispatch") === "mock"
        ? mockDispatchApi(identity, runtime, clock, authIsMocked, lookupIssue, events)
        : httpDispatchApi(http),
    notifications:
      modeOf("notifications") === "mock"
        ? mockNotificationApi(identity, runtime, clock, authIsMocked)
        : httpNotificationApi(http),
    clock,
    ...(devPersonas ? { devPersonas } : {}),
  };
  return { ...services, ...overrides };
}
