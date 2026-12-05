/**
 * Stands in for RabbitMQ between the mock Issue and the mock Dispatch, for the events the US-09 screens need. Delivery
 * is immediate and once; the real services deliver them a little later (technical design §4.4). The events before a
 * booking (approval, the contractor's answer) are not linked: the mock Issue keeps its seeded state for them.
 */
export type MockEvent =
  | {
      readonly type:
        | "InterventionStarted"
        | "CompletionReported"
        | "ReworkRequested"
        | "InterventionCancellationPending"
        | "InterventionCancelled";
      readonly issueId: string;
    }
  | { readonly type: "IssueResolved" | "IssueCancelled"; readonly issueId: string };

export interface MockEvents {
  publish(event: MockEvent): void;
  subscribe(listener: (event: MockEvent) => void): void;
}

export function createMockEvents(): MockEvents {
  const listeners: ((event: MockEvent) => void)[] = [];
  return {
    publish: (event) => listeners.forEach((listener) => listener(event)),
    subscribe: (listener) => void listeners.push(listener),
  };
}
