import { describe, expect, it } from "vitest";
import { buildingLayout, compareFloors, countByFloor, floorOf } from "@/shared/lib/building";

describe("floorOf", () => {
  it.each([
    // Every area of the synthetic seed and the mock data.
    ["Garage level -1", -1],
    ["Entrance hall", 0],
    ["Unit 2B", 2],
    ["Garage", -1],
    ["Roof terrace", "roof"],
    ["Lift lobby", 0],
    // Other ways people write it.
    ["Floor 3 corridor", 3],
    ["4th floor landing", 4],
    ["Level 0 bike room", 0],
    ["Basement storage", -1],
    ["Unit 304", 3],
    ["Apartment 12", 1],
    ["Attic", "roof"],
    ["Ground floor", 0],
    ["Piso 2", 2],
    // The ground floor by name wins over what is on it.
    ["Ground floor terrace", 0],
    ["Ground floor garage", 0],
    // Portuguese.
    ["2.º andar", 2],
    ["3º andar", 3],
    ["1.o piso", 1],
    ["Garagem", -1],
    ["Cave", -1],
    ["Rés-do-chão", 0],
    ["R/C", 0],
    ["Entrada", 0],
    ["Terraço", "roof"],
    ["Sótão", "roof"],
    ["Apartamento 12", 1],
  ] as const)("%s → %s", (label, floor) => {
    expect(floorOf(label)).toBe(floor);
  });

  it.each(["Lift", "Stairwell", "Façade", "Boiler"])("cannot place %s", (label) => {
    expect(floorOf(label)).toBeNull();
  });

  it("an explicit level wins over the words around it", () => {
    expect(floorOf("Garage level -2")).toBe(-2);
    expect(floorOf("Roof access, floor 6")).toBe(6);
  });
});

describe("buildingLayout", () => {
  it("draws basements found, the ground floor, five storeys by default and the roof", () => {
    expect(buildingLayout([-1, 0, 2, null])).toEqual([-1, 0, 1, 2, 3, 4, "roof"]);
  });

  it("grows to the highest floor an area names", () => {
    expect(buildingLayout([7], 3)).toEqual([0, 1, 2, 3, 4, 5, 6, 7, "roof"]);
  });

  it("has no basement unless an area is below ground", () => {
    expect(buildingLayout(["roof"], 2)).toEqual([0, 1, "roof"]);
  });
});

describe("helpers", () => {
  it("sorts the roof above every floor", () => {
    expect(([2, "roof", -1, 0] as const).toSorted(compareFloors)).toEqual([-1, 0, 2, "roof"]);
  });

  it("counts labels per floor, the unplaceable under null", () => {
    const counts = countByFloor(["Garage", "Garage level -1", "Unit 2B", "Lift"]);
    expect(counts.get(-1)).toBe(2);
    expect(counts.get(2)).toBe(1);
    expect(counts.get(null)).toBe(1);
  });
});
