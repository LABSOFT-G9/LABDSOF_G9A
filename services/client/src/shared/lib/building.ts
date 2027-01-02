/*
 * Where in a building an area is, worked out from its label.
 *
 * ASSUMPTION: the Issue service's areas carry only a label and a kind (`common_area` or `unit`), no floor. Until they
 * do, the client reads the floor from words people use in labels, in English or Portuguese ("Garage level -1",
 * "Unit 2B", "Roof terrace", "2.º andar", "Garagem"). A label it cannot place gives `null`, and the building view then highlights nothing rather than guessing.
 */

/** A storey: 0 is the ground floor, negatives are below ground, `"roof"` is the top. */
export type FloorLevel = number | "roof";

const EXPLICIT = /\b(?:level|floor|storey|piso|andar)\s*(-?\d{1,2})\b/i;
const ORDINAL = /\b(\d{1,2})(?:(?:st|nd|rd|th)\s+floor|\.?\s*[ºo°]\s*(?:andar|piso))\b/i;
/** The ground floor by name: it wins over what is on it ("Ground floor terrace" is not the roof). */
const GROUND_FLOOR = /\b(?:ground\s+(?:floor|level)|r\/c|r[eé]s[-\s]do[-\s]ch[aã]o)\b/i;
const ROOF = /\b(?:roof|rooftop|terrace|attic|loft|telhado|terra[cç]o|cobertura|s[oó]t[aã]o)\b/i;
const BELOW =
  /\b(?:basement|cellar|underground|garage|parking|car\s*park|storage\s+room|garagem|cave|estacionamento)\b/i;
const UNIT = /\b(?:unit|apt|apartment|apartamento|flat|fra[cç][aã]o)\s*(\d{1,4})/i;
const GROUND = /\b(?:ground|entrance|hall|lobby|reception|mailbox(?:es)?|concierge|entrada|rece[cç][aã]o)\b/i;

/** A unit number's floor: "2B" → 2, "12" → 1, "304" → 3 (the usual numbering of the floor first). */
const unitFloor = (digits: string) => {
  const n = Number(digits);
  return n < 10 ? n : n < 100 ? Math.floor(n / 10) : Math.floor(n / 100);
};

export function floorOf(label: string): FloorLevel | null {
  const explicit = label.match(EXPLICIT) ?? label.match(ORDINAL);
  if (explicit) return Number(explicit[1]);
  if (GROUND_FLOOR.test(label)) return 0;
  if (ROOF.test(label)) return "roof";
  if (BELOW.test(label)) return -1;
  const unit = label.match(UNIT);
  if (unit) return unitFloor(unit[1]!);
  if (GROUND.test(label)) return 0;
  return null;
}

/** Bottom to top. `"roof"` sorts above every number. */
export const compareFloors = (a: FloorLevel, b: FloorLevel) =>
  a === b ? 0 : a === "roof" ? 1 : b === "roof" ? -1 : a - b;

/**
 * The storeys to draw, bottom to top: every basement that appears, the ground floor, at least `storeys` floors above
 * ground (more if an area says so), and the roof.
 */
export function buildingLayout(levels: Iterable<FloorLevel | null>, storeys = 5): FloorLevel[] {
  let lowest = 0;
  let highest = Math.max(0, storeys - 1);
  for (const level of levels) {
    if (level === null || level === "roof") continue;
    lowest = Math.min(lowest, level);
    highest = Math.max(highest, level);
  }
  const floors: FloorLevel[] = [];
  for (let level = lowest; level <= highest; level++) floors.push(level);
  floors.push("roof");
  return floors;
}

/** How many of `labels` fall on each floor; labels it cannot place are counted under `null`. */
export function countByFloor(labels: Iterable<string>): Map<FloorLevel | null, number> {
  const counts = new Map<FloorLevel | null, number>();
  for (const label of labels) {
    const level = floorOf(label);
    counts.set(level, (counts.get(level) ?? 0) + 1);
  }
  return counts;
}
