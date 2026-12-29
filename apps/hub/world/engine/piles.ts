import { clamp, mixed } from "@/world/engine/motion";
import type {
  Gone,
  Layout,
  Lying,
  Parcel,
  Pose,
  Stop,
  Vec3,
} from "@/world/engine/types";

const COMES = 0.4;
const GOES = 0.3;
const SETTLES = 3;

interface Laid extends Lying {
  goes: boolean;
  held: Pose;
  readonly slot: number;
}

const slotAt = ({ door, stands }: Layout, at: Stop, slot: number) => {
  const slots = stands[at]?.slots ?? [];

  return (slots[slot] ?? slots.at(-1) ?? door) satisfies Pose;
};

/** What the crew has to do yet, by the key of the piece, so that nothing is moved by two. */
export interface Awaited {
  readonly brought: ReadonlySet<string>;
  readonly fetched: ReadonlySet<string>;
}

/**
 * The work that is in nobody's hands: what lies at a station, and what is merged. `match` has it be
 * what `now` says, but for what somebody is still to bring or to fetch. `hold` keeps where each piece
 * is, to go on from there to its new place.
 */
export const createPiles = () => {
  const laid = new Map<string, Laid>();
  let gone: readonly Gone[] = [];
  let lying: readonly Laid[] = [];

  const list = () => {
    lying = [...laid.values()];
  };

  const freeSlot = (stop: Stop) => {
    const taken = new Set<number>();

    for (const { parcel, slot } of laid.values()) {
      if (parcel.at === stop) {
        taken.add(slot);
      }
    }

    let free = 0;

    while (taken.has(free)) {
      free += 1;
    }

    return free;
  };

  const lay = (
    layout: Layout,
    parcel: Parcel,
    { from, here, time }: { from: Vec3 | null; here: number; time: number }
  ) => {
    const slot = freeSlot(parcel.at);
    const pose = slotAt(layout, parcel.at, slot);

    laid.set(parcel.key, {
      changed: time,
      goes: false,
      held: pose,
      from,
      here,
      parcel,
      pose,
      slot,
    });

    list();
  };

  const send = (parcel: Parcel, from: Vec3 | null, time: number) => {
    gone = [
      ...gone.filter((each) => each.parcel.key !== parcel.key),
      { at: from === null ? null : time, from, parcel },
    ];
  };

  const keepLying = (
    now: ReadonlyMap<string, Parcel>,
    fetched: ReadonlySet<string>
  ) => {
    for (const [key, each] of laid) {
      const parcel = now.get(key);

      if (parcel?.at === each.parcel.at) {
        each.parcel = parcel;
        each.goes = false;
      } else if (!fetched.has(key)) {
        each.goes = true;
      }
    }
  };

  const keepGone = (now: ReadonlyMap<string, Parcel>) => {
    gone = gone.flatMap((each) => {
      const parcel = now.get(each.parcel.key);

      return parcel?.at === "merged" ? [{ ...each, parcel }] : [];
    });

    return new Set(gone.map(({ parcel }) => parcel.key));
  };

  return {
    lay,
    send,
    clear: () => {
      gone = gone.map(({ parcel }) => ({ at: null, from: null, parcel }));
      laid.clear();
      list();
    },
    gone: () => gone,
    hasSent: (since: number) =>
      gone.some(({ at }) => at !== null && at >= since),
    hold: () => {
      for (const each of laid.values()) {
        each.held = each.pose;
      }
    },
    isBusy: (time: number) =>
      lying.some(
        ({ changed, goes, here }) =>
          goes || here < 1 || time - changed < SETTLES
      ),
    lying: () => lying,
    match: (
      layout: Layout,
      now: ReadonlyMap<string, Parcel>,
      { brought, fetched }: Awaited,
      { here, time }: { here: number; time: number }
    ) => {
      keepLying(now, fetched);

      const sent = keepGone(now);

      for (const parcel of now.values()) {
        const { at, key } = parcel;

        if (brought.has(key)) {
          continue;
        }

        if (at === "merged" && !sent.has(key)) {
          send(parcel, null, time);
        }

        if (at !== "merged" && laid.get(key)?.parcel.at !== at) {
          lay(layout, parcel, { from: null, here, time });
        }
      }
    },
    step: (layout: Layout, dt: number, settled: number) => {
      for (const [key, each] of laid) {
        const { held, parcel, slot } = each;
        const by = each.goes ? -dt / GOES : dt / COMES;

        each.here = clamp(each.here + by, 0, 1);

        if (settled < 1 || held !== each.pose) {
          const to = slotAt(layout, parcel.at, slot);

          each.pose =
            settled === 1
              ? to
              : {
                  x: mixed(held.x, to.x, settled),
                  y: mixed(held.y, to.y, settled),
                  yaw: to.yaw,
                  z: mixed(held.z, to.z, settled),
                };

          each.held = settled === 1 ? to : held;
        }

        if (each.goes && each.here === 0) {
          laid.delete(key);
          list();
        }
      }
    },
    take: (key: string) => {
      const parcel = laid.get(key)?.parcel ?? null;

      laid.delete(key);
      list();

      return parcel;
    },
  };
};
