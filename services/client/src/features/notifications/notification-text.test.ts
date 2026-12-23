import { describe, expect, it } from "vitest";
import { notificationText } from "@/features/notifications/notification-text";
import { notification } from "@/test/notification-fixtures";

const ISSUE = "0199f2a1-0000-7000-8000-000000002001";

describe("notificationText", () => {
  it("tells an administrator of a new issue, naming its area when there is one", () => {
    const reported = notification({
      templateKey: "issue.reported",
      title: "A new issue was reported in a building you administer.",
      link: `/issues/${ISSUE}`,
      params: { issueId: ISSUE, areaLabel: "Garage" },
    });

    expect(notificationText(reported)).toBe("A new issue was reported in Garage.");
    expect(notificationText({ ...reported, params: { issueId: ISSUE } })).toBe(
      "A new issue was reported in a building you administer.",
    );
  });
});
