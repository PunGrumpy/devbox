import { clamp, mixed, smooth } from "@/world/engine/motion";
import type { Gone, Lying, Now, Vec3 } from "@/world/engine/types";
import { SLIP } from "@/world/market/commons";
import type { Crowd } from "@/world/market/crowd";
import type { Market } from "@/world/market/plan";
import { letterOf } from "@/world/market/poses";
import { loadAt, RIDE, tripAt } from "@/world/market/tuktuk";
import type { Trip } from "@/world/market/tuktuk";

const HOP = 0.45;
const WEIGHS = 1.75;
const DISH = 1.24;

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
  { scale }: Market,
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

  const dish = [scale.x, 0.42 + DISH, scale.z] satisfies Vec3;

  return since < HOP + WEIGHS
    ? thrown(from, dish, since / HOP)
    : thrown(dish, to, (since - HOP - WEIGHS) / HOP);
};

/** Draws the work that lies at the stations. */
export const drawLying = (crowd: Crowd, market: Market, now: Now) => {
  for (const each of now.lying) {
    crowd.parcel(
      {
        at: liesAt(each, market, now.time),
        size: 0.94,
        turn: [0, each.pose.yaw + Math.sin(each.pose.x * 9) * 0.06, 0],
      },
      letterOf(each.parcel.project),
      each.here
    );
  }
};

const startOf = (gone: readonly Gone[]) => {
  let from = Number.NEGATIVE_INFINITY;

  for (const { at } of gone) {
    if (at !== null && at - from > RIDE.boards) {
      from = at;
    }
  }

  return from;
};

/** The ride of the tuk-tuk at this moment, and how long it is since it began. */
export const rideNow = ({ gone, time }: Now, { bay, w }: Market) => {
  const from = startOf(gone);
  const since = time - from;
  const trip = tripAt(since, [-bay.x - 11, w + 13 - bay.x]);

  return { from, since, trip };
};

const slipAt = ({ slips }: Market, index: number) =>
  [
    slips.x + (((index % SLIP.columns) + 0.5) / SLIP.columns - 0.5) * 1.32,
    SLIP.top - Math.floor(index / SLIP.columns) * SLIP.high,
    slips.z + 0.012 + (index % 3) * 0.002,
  ] satisfies Vec3;

/** What draws the merged work: the pieces in the tuk-tuk as it stands now, and the slips of the rest. */
export const drawGone = (
  crowd: Crowd,
  market: Market,
  now: Now,
  {
    from,
    inRide,
    print,
    since,
    trip,
  }: ReturnType<typeof rideNow> & {
    readonly inRide: (at: Vec3) => Vec3;
    readonly print: Parameters<Crowd["slip"]>[2];
    readonly trip: Trip;
  }
) => {
  const isUnderWay = since < RIDE.boards + RIDE.away;
  const hung: { readonly grown: number }[] = [];
  let loaded = 0;

  for (const { at, from: start, parcel } of now.gone) {
    const isRiding = isUnderWay && at !== null && at >= from;

    if (isRiding && trip.isLoaded) {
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
        grown: isRiding ? smooth(0, 0.5, since - RIDE.boards - 5) : 1,
      });
    }
  }

  const most = SLIP.columns * SLIP.rows;

  for (const [index, { grown }] of hung.slice(-most).entries()) {
    const turn = (((index * 7) % 5) - 2) * 0.035;

    crowd.slip(
      { at: slipAt(market, index), turn: [0, 0, turn] },
      [SLIP.wide * grown, SLIP.wide * grown],
      print
    );
  }
};
