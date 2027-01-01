import { screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { describe, expect, it, vi } from "vitest";
import { ApiError } from "@/shared/lib/errors";
import { rememberReturnTo, takeReturnTo } from "@/shared/lib/return-to";
import { renderApp } from "@/test/render-app";
import { stubIssueApi } from "@/test/fakes";

/** The whole client over mock adapters: routing, guards, session, shell and a data page together. */
describe("app (mock adapters)", () => {
  it("sends an anonymous visitor to the login page, then back where they were going", async () => {
    const user = userEvent.setup();
    const { router } = renderApp("/issues");

    await screen.findByRole("heading", { name: "Sign in to BMC" });
    expect(router.state.location.search).toMatchObject({ redirect: "/issues" });

    await user.click(screen.getByRole("button", { name: /Resident A1/ }));

    await screen.findByRole("heading", { level: 1, name: "Issues" });
    expect(router.state.location.pathname).toBe("/issues");
    expect(await screen.findByRole("link", { name: "Entrance hall" })).toBeInTheDocument();
    // Scope filtering: Resident A1 sees their own reports' issues and the one shared with Building A, never Building B's.
    expect(screen.getByRole("link", { name: "Garage level -1" })).toBeInTheDocument();
    expect(screen.queryByRole("link", { name: "Roof terrace" })).not.toBeInTheDocument();
    expect(screen.queryByRole("link", { name: "Garage" })).not.toBeInTheDocument();
  });

  it("returns to a target with a query and a hash after sign-in", async () => {
    const user = userEvent.setup();
    const { router } = renderApp("/issues?building=a#results");

    await screen.findByRole("heading", { name: "Sign in to BMC" });
    await user.click(screen.getByRole("button", { name: /Resident A1/ }));

    const heading = await screen.findByRole("heading", { level: 1, name: "Issues" });
    await waitFor(() => expect(heading).toHaveFocus()); // focus follows the sign-in navigation too
    expect(router.state.location.pathname).toBe("/issues");
    expect(router.state.location.search).toEqual({ building: "a" });
    expect(router.state.location.hash).toBe("results");
  });

  it("lands on the page the edge sign-in started from, once (the edge always returns to /)", async () => {
    localStorage.setItem("bmc-mock-persona", "resident-a1");
    rememberReturnTo("/issues?building=a#results");
    const { router } = renderApp("/");

    await screen.findByRole("heading", { level: 1, name: "Issues" });
    expect(router.state.location.search).toEqual({ building: "a" });
    expect(router.state.location.hash).toBe("results");
    expect(takeReturnTo()).toBeNull();
  });

  it("ignores a remembered return path that leaves the site", async () => {
    localStorage.setItem("bmc-mock-persona", "resident-a1");
    rememberReturnTo("//evil.test");
    const { router } = renderApp("/");

    await screen.findByRole("heading", { level: 1, name: "Hello, Synthetic" });
    expect(router.state.location.pathname).toBe("/dashboard");
  });

  it("shows the landing page without a session, keeping the remembered return path", async () => {
    rememberReturnTo("/issues");
    renderApp("/");

    await screen.findByRole("heading", { level: 1, name: "Fault coordination for condominium buildings" });
    expect(screen.getAllByRole("link", { name: /Sign in/ })[0]).toHaveAttribute("href", "/login");
    expect(takeReturnTo()).toBe("/issues");
  });

  it("introduces the team on the landing page, each card linking to the member's GitHub profile", async () => {
    renderApp("/");

    await screen.findByRole("heading", { level: 2, name: "About us" });
    expect(screen.getAllByRole("link", { name: "About us" })[0]).toHaveAttribute("href", "#about");
    expect(screen.getByRole("link", { name: /Instituto Superior de Engenharia do Porto/ })).toHaveAttribute(
      "href",
      "https://www.isep.ipp.pt/",
    );
    expect(screen.getByRole("link", { name: "The master's at ISEP" })).toHaveAttribute(
      "href",
      "https://www.isep.ipp.pt/Course/Course/87",
    );
    const team = screen.getByRole("list", { name: "The team" });
    for (const [name, handle] of [
      ["Pedro Rafael", "Phenriquerafael"],
      ["Ricardo Freitas", "rmotafreitas"],
      ["Afonso Oliveira", "Af-Oliveira"],
      ["Sandro Dias", "1201244"],
      ["Martim Oliveira", "IsepMartimOliveira"],
    ] as const) {
      const card = within(team).getByRole("link", { name: new RegExp(name) });
      expect(card).toHaveAttribute("href", `https://github.com/${handle}`);
      expect(card.querySelector("img")).not.toBeNull();
    }
  });

  it("titles each page and moves focus to its heading after navigating", async () => {
    const user = userEvent.setup();
    localStorage.setItem("bmc-mock-persona", "resident-a1");
    renderApp("/dashboard");

    await screen.findByRole("heading", { level: 1, name: "Hello, Synthetic" });
    await waitFor(() => expect(document.title).toBe("Hello, Synthetic · BMC"));

    const nav = screen.getAllByRole("navigation", { name: "Main" })[0]!;
    await user.click(within(nav).getByRole("link", { name: "Settings" }));

    const heading = await screen.findByRole("heading", { level: 1, name: "Settings" });
    await waitFor(() => expect(heading).toHaveFocus());
    expect(document.title).toBe("Settings · BMC");
  });

  it("hides the admin area from non-staff as not found", async () => {
    localStorage.setItem("bmc-mock-persona", "resident-a1");
    renderApp("/admin");
    await screen.findByText("Page not found");
  });

  it("shows the admin area to platform staff", async () => {
    localStorage.setItem("bmc-mock-persona", "platform-staff");
    renderApp("/admin");
    await screen.findByRole("heading", { level: 1, name: "Admin" });
  });

  it("signs out to the login page", async () => {
    const user = userEvent.setup();
    localStorage.setItem("bmc-mock-persona", "administrator-a");
    const { router } = renderApp("/dashboard");

    await screen.findByRole("heading", { level: 1, name: "Hello, Synthetic" });
    await user.click(screen.getByRole("button", { name: "Account menu" }));
    await user.click(await screen.findByRole("menuitem", { name: "Sign out" }));

    await screen.findByRole("heading", { name: "Sign in to BMC" });
    expect(router.state.location.pathname).toBe("/login");
    expect(localStorage.getItem("bmc-mock-persona")).toBeNull();
  });

  it("ends the session globally when any request answers 401", async () => {
    localStorage.setItem("bmc-mock-persona", "resident-a1");
    const issues = stubIssueApi({
      list: async () => {
        throw new ApiError(401, "UNAUTHENTICATED", "Session expired.");
      },
    });
    const { router } = renderApp("/issues", { services: { issues } });

    await screen.findByRole("heading", { name: "Sign in to BMC" });
    await waitFor(() => expect(router.state.location.search).toMatchObject({ redirect: "/issues" }));
  });

  it("shows a failed request in place, with its reference and a retry", async () => {
    localStorage.setItem("bmc-mock-persona", "resident-a1");
    const issues = stubIssueApi({
      list: async () => {
        throw new ApiError(409, "INVALID_TRANSITION", "That change is no longer possible.", "corr-42");
      },
    });
    renderApp("/issues", { services: { issues } });

    const message = await screen.findByText("That change is no longer possible.");
    const box = message.closest<HTMLElement>("[role=status]");
    expect(box).not.toBeNull();
    expect(within(box!).getByText("Reference: corr-42")).toBeInTheDocument();
    expect(within(box!).getByRole("button", { name: "Try again" })).toBeInTheDocument();
  });
});

/** The landing-only site (VITE_SITE_MODE=landing): the front page, and no way to sign in. */
describe("app (landing-only site)", () => {
  const landing = { config: { siteMode: "landing" as const } };

  it("shows the front page", async () => {
    renderApp("/", landing);
    await screen.findByRole("heading", { level: 1, name: "Fault coordination for condominium buildings" });
    expect(screen.getAllByRole("link", { name: /Sign in/ })[0]).toHaveAttribute("href", "/login");
  });

  it("links /login to the live site and the local steps, with no sign-in and no personas", async () => {
    renderApp("/login", landing);
    const notice = await screen.findByRole("status");
    expect(notice).toHaveTextContent("This site shows BMC's front page only.");
    expect(within(notice).getByRole("link", { name: "Open the live site" })).toHaveAttribute(
      "href",
      "https://bmc-g9.duckdns.org/login",
    );
    expect(within(notice).getByRole("link", { name: /See how to run BMC locally/ })).toHaveAttribute(
      "href",
      "https://github.com/LABSOFT-G9/LABDSOF_G9A#locally-with-docker",
    );
    expect(screen.queryByRole("button", { name: "Sign in" })).not.toBeInTheDocument();
    expect(screen.queryByRole("button", { name: /Resident A1/ })).not.toBeInTheDocument();
    expect(document.querySelector('a[href^="/oidc"]')).toBeNull();
  });

  it("sends a protected page to /login", async () => {
    const { router } = renderApp("/dashboard", landing);
    await screen.findByText("This site shows BMC's front page only.");
    expect(router.state.location.pathname).toBe("/login");
  });

  it("calls no backend", async () => {
    const fetchSpy = vi.spyOn(globalThis, "fetch");
    renderApp("/issues", landing);
    await screen.findByText("This site shows BMC's front page only.");
    expect(fetchSpy).not.toHaveBeenCalled();
    fetchSpy.mockRestore();
  });
});
