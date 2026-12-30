import type { AgentStatus } from "@/lib/agents";
import type { Folk } from "@/world/engine/types";

const MOST = { asks: 2, failed: 1, rests: 2, works: 4 };

const PART = {
  blocked: "asks",
  done: "works",
  failed: "failed",
  idle: "rests",
  unknown: "works",
  working: "works",
} as const satisfies Record<AgentStatus, keyof typeof MOST>;

const partsOf = (folks: readonly Folk[]) =>
  Map.groupBy(
    folks,
    ({ machine, status }) => `${machine} ${PART[status]}` as const
  );

/**
 * What is wrong with who is `drawn` of all `folks`: a stranger, somebody in another state than on the
 * page, or another number on a machine than there is room for.
 */
export const wrongAmong = (folks: readonly Folk[], drawn: readonly Folk[]) => {
  const known = new Map(folks.map((folk) => [folk.key, folk]));
  const shown = partsOf(drawn);

  const strangers = drawn.flatMap(({ key, machine, status }) => {
    const folk = known.get(key);

    return folk?.machine === machine && folk.status === status
      ? []
      : [`${key} is ${status} on ${machine}`];
  });

  const numbers = partsOf(folks)
    .entries()
    .flatMap(([name, all]) => {
      const [first] = all;
      const most = first === undefined ? 0 : MOST[PART[first.status]];
      const count = shown.get(name)?.length ?? 0;

      return count === Math.min(all.length, most)
        ? []
        : [`${name}: ${count} of ${all.length}`];
    });

  return [...strangers, ...numbers];
};
