import type { ContractorRanking, EligibleContractor } from "@/contracts/dispatch";

/**
 * Dispatch's `ContractorRanking` (US-12) for the mock: the same weights, scales, rounding and fallback, so the mock
 * shows the order and the scores the service would give for the same synthetic data.
 */

export const RANKING = {
  weights: { price: 50, distance: 30, availability: 20 },
  priceScaleEur: "150",
  distanceScaleKm: "30",
  availabilityMaxDays: 7,
} as const;

const LEVEL_SHARE: Record<string, number> = { available: 1, limited: 0.5, unavailable: 0 };

/** `weight × (1 − value / scale)` in tenths of a point, not below zero, rounded half up. */
const tenths = (weight: number, value: number, scale: number) =>
  Math.round((weight * 10 * Math.max(scale - value, 0)) / scale);

const points = (value: number) => (value / 10).toFixed(1);

const isComparable = (c: EligibleContractor) => c.unknown.length === 0 && c.stale.length === 0;

/** What is unknown or stale, from the facts themselves. */
export function gaps(facts: Pick<EligibleContractor, "price" | "distance" | "availability">, now: Date) {
  const age = facts.availability ? now.getTime() - Date.parse(facts.availability.updatedAt) : 0;
  return {
    unknown: (["price", "distance", "availability"] as const).filter((criterion) => facts[criterion] === null),
    stale: age < 0 || age > RANKING.availabilityMaxDays * 24 * 3_600_000 ? ["availability"] : [],
  };
}

/** `contractors` in US-06's order: the same ones, ranked when at least two can be compared. */
export function rankContractors(contractors: readonly EligibleContractor[]): {
  ranking: ContractorRanking;
  order: string[];
  items: EligibleContractor[];
} {
  const applied = contractors.filter(isComparable).length >= 2;
  const ranking = {
    applied,
    fallbackReason: applied ? null : "fewer_than_two_comparable",
    ...RANKING,
  };
  if (!applied) return { ranking, order: ["displayName", "contractorId"], items: [...contractors] };

  const { weights } = RANKING;
  const scored = contractors.filter(isComparable).map((contractor) => {
    const price = tenths(weights.price, Number(contractor.price?.amount), Number(RANKING.priceScaleEur));
    const distance = tenths(weights.distance, Number(contractor.distance?.km), Number(RANKING.distanceScaleKm));
    const availability = weights.availability * 10 * (LEVEL_SHARE[contractor.availability?.level ?? ""] ?? 0);
    const total = price + distance + availability;
    return {
      total,
      item: {
        ...contractor,
        score: {
          total: points(total),
          price: points(price),
          distance: points(distance),
          availability: points(availability),
        },
      },
    };
  });
  // The sort is stable, so a tie keeps US-06's order.
  scored.sort((a, b) => b.total - a.total);
  return {
    ranking,
    order: ["score", "displayName", "contractorId"],
    items: [...scored.map(({ item }) => item), ...contractors.filter((c) => !isComparable(c))],
  };
}
