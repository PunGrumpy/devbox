import { trackOf } from "@/world/engine/motion";
import type { Track } from "@/world/engine/motion";
import type { Layout, Parcel, Pose, Stop } from "@/world/engine/types";

const WALK = 3.1;
const CARRY = 2.6;
const LONGEST = 6.5;
const REACHES = 0.2;
const LIFTS = 0.25;
const NOTHING = 0.05;

const WATCHES = {
  board: 0.3,
  merged: 1.4,
  "pull-request": 1.5,
} satisfies Record<Stop, number>;

/** What somebody is out to do. It is worked out again from where it is when the places change. */
export type Goal =
  | { readonly do: "bring"; readonly parcel: Parcel }
  | { readonly do: "fetch"; readonly key: string; readonly stop: Stop }
  | { readonly do: "home" }
  | { readonly do: "vanish" };

/** One thing somebody does before the next. */
export type Task =
  | { readonly do: "face"; readonly lasts: number; readonly yaw: number }
  | { readonly do: "hide" }
  | { readonly do: "put"; readonly parcel: Parcel }
  | { readonly do: "sit" }
  | { readonly do: "take"; readonly key: string }
  | { readonly do: "wait"; readonly lasts: number }
  | { readonly do: "walk"; readonly lasts: number; readonly track: Track };

const walk = (layout: Layout, from: Pose, to: Pose, isLoaded: boolean) => {
  const track = trackOf(layout.way(from, to));
  const pace = Math.max(isLoaded ? CARRY : WALK, track.long / LONGEST);
  const task = { do: "walk", lasts: track.long / pace, track } satisfies Task;

  return track.long < NOTHING ? [] : [task];
};

/** The steps to `goal` for somebody who stands at `from` and belongs at `home`. */
export const tasksFor = (
  layout: Layout,
  goal: Goal,
  from: Pose,
  { home, isLoaded }: { readonly home: Pose; readonly isLoaded: boolean }
) => {
  switch (goal.do) {
    case "bring": {
      const { parcel } = goal;
      const stand = layout.stands[parcel.at];

      return [
        ...(stand === null
          ? []
          : [
              ...walk(layout, from, stand.bring, true),
              { do: "face", lasts: REACHES, yaw: stand.bring.yaw } as const,
            ]),
        { do: "put", parcel },
        { do: "wait", lasts: WATCHES[parcel.at] },
      ] satisfies readonly Task[];
    }

    case "fetch": {
      const stand = layout.stands[goal.stop];

      return [
        ...(stand === null
          ? []
          : [
              ...walk(layout, from, stand.fetch, isLoaded),
              { do: "face", lasts: REACHES, yaw: stand.fetch.yaw } as const,
            ]),
        { do: "take", key: goal.key },
        { do: "wait", lasts: LIFTS },
      ] satisfies readonly Task[];
    }

    case "home": {
      return [
        ...walk(layout, from, home, isLoaded),
        { do: "sit" },
      ] satisfies readonly Task[];
    }

    case "vanish": {
      return [{ do: "hide" }, { do: "sit" }] satisfies readonly Task[];
    }

    default: {
      return goal satisfies never;
    }
  }
};

const HOME: Goal = { do: "home" };

/** What moved: the work of one agent, from where it `was` to where it is `now`. Null is with the agent. */
export interface Moved {
  /** The task of the Board that the agent took up, or null. */
  readonly claim: string | null;
  /** Whether the work is in the hands of the agent at this moment. */
  readonly isInHand: boolean;
  readonly key: string;
  readonly now: Parcel | null;
  readonly was: Stop | null;
}

/** What an agent does about it, one goal after the other. */
export const goalsFor = ({ claim, isInHand, key, now, was }: Moved) => {
  if (claim !== null) {
    return [
      { do: "fetch", key: claim, stop: "board" },
      HOME,
    ] satisfies readonly Goal[];
  }

  const fetch =
    was === null || isInHand || was === now?.at
      ? []
      : [{ key, do: "fetch", stop: was } as const];

  const bring =
    now === null || (was === now.at && !isInHand)
      ? []
      : [{ do: "bring", parcel: now } as const];

  return [...fetch, ...bring, HOME] satisfies readonly Goal[];
};
