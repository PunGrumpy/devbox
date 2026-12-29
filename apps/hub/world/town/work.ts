import { clamp, mixed, smooth } from "@/world/engine/motion";
import type { Gone, Lying, Now, Vec3 } from "@/world/engine/types";
import type { Crowd } from "@/world/town/crowd";
import { letterOf } from "@/world/town/poses";
import type { Ride, Slips } from "@/world/town/trade";

const HOP = 0.45;
const WEIGHS = 1.75;

const thrown = (from: Vec3, to: Vec3, part: number) => {
  const at = smooth(0, 1, part);

  return [
    mixed(from[0], to[0], at),
    mixed(from[1], to[1], at) + Math.sin(at * Math.PI) * 0.4,
    mixed(from[2], to[2], at),
  ] satisfies Vec3;
};

/** How long ago the last pull request was put on the scale. */
export const weighedIn = ({ lying, time }: Now) => {
  let last = Number.NEGATIVE_INFINITY;

  for (const { changed, from, parcel } of lying) {
    if (from !== null && parcel.at === "pull-request") {
      last = Math.max(last, changed + HOP);
    }
  }

  return time - last;
};

/** How far the needle of the scale is over, `since` something was put on it. */
export const kickOf = (since: number) =>
  since < 0 || since > 4
    ? 0
    : 1.25 * Math.exp(-since * 1.6) * Math.cos(since * 9) +
      0.75 * smooth(0, 0.2, since) * (1 - smooth(1.3, 1.7, since));

const liesAt = (
  { changed, from, parcel, pose }: Lying,
  dish: Vec3,
  time: number
) => {
  const to = [pose.x, pose.y, pose.z] satisfies Vec3;
  const since = time - changed;

  if (from === null) {
    return to;
  }

  if (parcel.at === "board") {
    return thrown(from, to, since / HOP);
  }

  return since < HOP + WEIGHS
    ? thrown(from, dish, since / HOP)
    : thrown(dish, to, (since - HOP - WEIGHS) / HOP);
};

/** Draws the work that lies at the stations. A pull request is on the `dish` first, where it is weighed. */
export const drawLying = (crowd: Crowd, dish: Vec3, now: Now) => {
  for (const each of now.lying) {
    crowd.parcel(
      {
        at: liesAt(each, dish, now.time),
        size: 0.94,
        turn: [0, each.pose.yaw + Math.sin(each.pose.x * 9) * 0.06, 0],
      },
      letterOf(each.parcel.project),
      each.here
    );
  }
};

/** When the ride began that merged work is on now, by the clock of the world. */
export const rideFrom = (gone: readonly Gone[], boards: number) => {
  let from = Number.NEGATIVE_INFINITY;

  for (const { at } of gone) {
    if (at !== null && at - from > boards) {
      from = at;
    }
  }

  return from;
};

/** The merged work: what is on its way with the `ride`, as that is now, and the slips of the rest. */
export const drawGone = (
  crowd: Crowd,
  now: Now,
  {
    from,
    inRide,
    isLoaded,
    print,
    ride: { away, boards, loadAt },
    slipAt,
    slips: { most, size },
  }: {
    readonly from: number;
    readonly inRide: (at: Vec3) => Vec3;
    readonly isLoaded: boolean;
    readonly print: Parameters<Crowd["slip"]>[2];
    readonly ride: Pick<Ride, "away" | "boards" | "loadAt">;
    readonly slipAt: (index: number) => Vec3;
    readonly slips: Pick<Slips, "most" | "size">;
  }
) => {
  const since = now.time - from;
  const isUnderWay = since < boards + away;
  const hung: { readonly grown: number }[] = [];
  let loaded = 0;

  for (const { at, from: start, parcel } of now.gone) {
    const isRiding = isUnderWay && at !== null && at >= from;

    if (isRiding && isLoaded) {
      const lies = inRide(loadAt(loaded));
      const part = clamp((now.time - at) / HOP, 0, 1);

      crowd.parcel(
        {
          at: start === null ? lies : thrown(start, lies, part),
          size: 0.95,
          turn: [0, 0, 0],
        },
        letterOf(parcel.project)
      );
      loaded += 1;
    } else {
      hung.push({
        grown: isRiding ? smooth(0, 0.5, since - boards - 5) : 1,
      });
    }
  }

  for (const [index, { grown }] of hung.slice(-most).entries()) {
    const turn = (((index * 7) % 5) - 2) * 0.035;

    crowd.slip(
      { at: slipAt(index), turn: [0, 0, turn] },
      [size * grown, size * grown],
      print
    );
  }
};
