import type { Now } from "@/world/engine/types";
import { AT, RIDE } from "@/world/launch/rocket";
import { WORDS } from "@/world/launch/words";

const COUNTED = Math.ceil(RIDE.boards + AT.lifts);
const FLIES = Math.ceil(AT.down - AT.lifts);

const minus = (count: number) => `T-${count}`;
const plus = (count: number) => `T+${count}`;

/** All that the clock can say, so that it is written once. */
export const SAYS = [
  WORDS.hold,
  WORDS.lands,
  WORDS.lifts,
  WORDS.ready,
  ...Array.from({ length: COUNTED }, (_, index) => minus(index + 1)),
  ...Array.from({ length: FLIES }, (_, index) => plus(index + 1)),
] as const;

/** What the clock says: the count while merged work is on its way, and else whether anybody waits. */
export const saidAt = (
  { rideFrom, time }: Pick<Now, "rideFrom" | "time">,
  waits: boolean
) => {
  const gone = time - rideFrom - RIDE.boards;

  if (gone < AT.lifts) {
    return minus(Math.max(1, Math.ceil(AT.lifts - gone)));
  }

  if (gone < AT.gone) {
    return WORDS.lifts;
  }

  if (gone < AT.down) {
    return plus(Math.max(1, Math.floor(gone - AT.lifts)));
  }

  if (gone < RIDE.away) {
    return WORDS.lands;
  }

  return waits ? WORDS.hold : WORDS.ready;
};
