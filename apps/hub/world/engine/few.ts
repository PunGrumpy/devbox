import type { AgentStatus } from "@/lib/agents";
import type { Folk, SeatKind } from "@/world/engine/types";

/** What somebody counts as, among those of its machine. */
type Part = "asks" | "failed" | "rests" | "works";

/**
 * How many of one machine are drawn at the most, whatever it has. The label has the number of all. More
 * than this nobody can tell apart, and the floor stays calm.
 */
export const MOST = {
  asks: 2,
  failed: 1,
  rests: 2,
  works: 4,
} as const satisfies Record<Part, number>;

/** How many places of each kind the lot of a machine has to have. Whoever failed has the last at the front. */
export const PLACES = {
  bench: MOST.works,
  front: MOST.asks + MOST.failed,
  rest: MOST.rests,
} as const satisfies Record<SeatKind, number>;

const PART = {
  blocked: "asks",
  done: "works",
  failed: "failed",
  idle: "rests",
  unknown: "works",
  working: "works",
} as const satisfies Record<AgentStatus, Part>;

const KIND = {
  asks: "front",
  failed: "front",
  rests: "rest",
  works: "bench",
} as const satisfies Record<Part, SeatKind>;

/** The kind of place that somebody in `status` belongs at. */
export const kindOf = (status: AgentStatus) => KIND[PART[status]];

/** The numbers of the places that somebody in `status` may have, among those of its kind. */
export const placesFor = (status: AgentStatus) => {
  const part = PART[status];
  const from = part === "failed" ? MOST.asks : 0;

  return Array.from({ length: MOST[part] }, (_, index) => from + index);
};

/**
 * Who of `folks` is drawn, with the first of each to be seated first: whoever has a `rank`, from the
 * lowest, and then as they come.
 */
export const fewOf = (folks: readonly Folk[], rank: (folk: Folk) => number) => {
  const groups = Map.groupBy(
    folks,
    ({ machine, status }) => `${PART[status]}\n${machine}`
  );

  return [...groups.values()].flatMap((group) => {
    const [first] = group;

    return first === undefined
      ? []
      : group
          .toSorted((one, other) => rank(one) - rank(other))
          .slice(0, MOST[PART[first.status]]);
  });
};
