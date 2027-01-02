import { render, screen, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { describe, expect, it, vi } from "vitest";
import { BuildingView, supportsWebGL } from "@/shared/components/building/building-view";
import { FloorList } from "@/shared/components/building/floor-list";

const floors = [-1, 0, 1, 2, "roof"] as const;

describe("FloorList", () => {
  it("lists floors top to bottom and marks the highlighted one in words", () => {
    render(<FloorList floors={floors} highlight={2} />);
    const rows = screen.getAllByRole("listitem");
    expect(rows.map((row) => row.textContent)).toEqual([
      "Roof",
      "Floor 2Here",
      "Floor 1",
      "Ground floor",
      "Basement -1",
    ]);
    expect(rows[1]).toHaveAttribute("aria-current", "location");
  });

  it("shows open issues per floor and lets a floor be picked", async () => {
    const onSelectFloor = vi.fn();
    render(<FloorList floors={floors} counts={new Map([[-1, 3]])} onSelectFloor={onSelectFloor} />);
    await userEvent.click(screen.getByRole("button", { name: /Basement -1/ }));
    expect(onSelectFloor).toHaveBeenCalledWith(-1);
    expect(screen.getByRole("button", { name: /Basement -1/ })).toHaveTextContent("3 open issues");
    expect(screen.getByRole("button", { name: /Roof/ })).toHaveTextContent("0 open issues");
  });
});

describe("BuildingView", () => {
  it("without WebGL (jsdom), shows the floor list alone and never loads the 3D chunk", () => {
    expect(supportsWebGL()).toBe(false);
    const { container } = render(<BuildingView name="Synthetic Building A" floors={floors} highlight={-1} />);
    expect(container.querySelector("canvas")).toBeNull();
    const list = screen.getByRole("list");
    expect(within(list).getByText("Basement -1").closest("li")).toHaveAttribute("aria-current", "location");
    expect(screen.getByRole("heading", { name: "Floors of Synthetic Building A" })).toBeInTheDocument();
  });

  it("says so when the area's floor is not known", () => {
    render(<BuildingView name="B" floors={floors} highlight={null} />);
    expect(screen.getByText(/floor of this area is not known/)).toBeInTheDocument();
  });
});
