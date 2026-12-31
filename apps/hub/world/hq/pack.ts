import { HALL, LIFT, NOOK, ROOM, SUITE } from "@/world/hq/floor";
import type { Suite, Thing, Vec2At } from "@/world/hq/floor";
import { THINGS } from "@/world/hq/things";

const CELL = 0.2;
const SIDE = 0.3;
const LEANS = 1.2;
const APART = 0.25;
const OUTWARD = 0.03;

const CLEAR = { nook: 0.95, room: 1.35, suite: 2.8, wall: 0.9 } as const;

type Kind = Suite["kind"];

/** How large the corner of a machine is: only one with somebody in it needs the room for that. */
export const sizeOf = (kind: Kind) => (kind === "open" ? SUITE : NOOK);

/** Those with somebody in them first, since they take the most room. */
export const byRoom = (one: Kind, other: Kind) =>
  Number(other === "open") - Number(one === "open");

/** How much of the wall at the back goes to what people have at work anyhow. */
export const BESIDE = THINGS.coffee.w + THINGS.copies.w + APART * 5;

const heightsFor = (w: number) => {
  const ready = Array.from({ length: Math.ceil(w / CELL) }, () => 0);

  return {
    over: (from: number, to: number) =>
      Math.max(
        ...ready.slice(
          Math.max(0, Math.floor(from / CELL)),
          Math.ceil(Math.min(w, to) / CELL)
        )
      ),
    raise: (from: number, to: number, z: number) => {
      for (
        let at = Math.max(0, Math.floor(from / CELL));
        at < Math.min(ready.length, Math.ceil(to / CELL));
        at += 1
      ) {
        ready[at] = Math.max(ready[at] ?? 0, z);
      }
    },
  };
};

const placesFor = (wide: number, w: number) => {
  const last = w - SIDE - wide;

  return [
    ...Array.from(
      { length: Math.max(1, Math.ceil((last - SIDE) / CELL)) },
      (_, index) => SIDE + index * CELL
    ),
    Math.max(SIDE, last),
  ];
};

/**
 * Puts the corners of `kinds` on a floor that is `w` wide: along the wall at the back for as long as there is
 * room, and then each as far back and as far out as it can be, so that nothing hides who waits and the
 * middle stays empty. `room` is where the glass room begins. What people have at work anyhow stands
 * along the wall as far as there is room for it.
 */
export const packed = (
  kinds: readonly Kind[],
  { room, w }: { room: number; w: number }
) => {
  const lift = LIFT.x + LIFT.w;
  const heights = heightsFor(w);
  const things: Thing[] = [];
  const spots: { x: number; z: number }[] = [];
  let from = lift + APART;
  let until = room - APART;

  const { coffee, copies } = THINGS;

  const z = HALL.back + coffee.d / 2;

  if (from + coffee.w <= until) {
    things.push({ id: "coffee", x: from + coffee.w / 2, z });
    from += coffee.w + APART;
  }

  if (from + copies.w <= until) {
    things.push({ id: "copies", x: until - copies.w / 2, z });
    until -= copies.w + APART;
  }

  const belt = LIFT.d + LIFT.belt + CLEAR.wall;
  const wall = HALL.back + coffee.d + CLEAR.wall;

  heights.raise(0, lift, belt);
  heights.raise(lift, room, wall);
  heights.raise(room - 0.1, w, ROOM.z + ROOM.d + CLEAR.room);

  const order = kinds
    .map((kind, at) => ({ at, kind }))
    .toSorted((one, other) => byRoom(one.kind, other.kind));

  for (const { at, kind } of order) {
    const size = sizeOf(kind);
    let spot: Vec2At = { x: from, z: HALL.back };

    if (
      from + size.w <= until + 0.01 &&
      heights.over(Math.max(lift, from - LEANS), from + size.w) <= wall
    ) {
      from += size.w + APART;
    } else {
      let least = Number.POSITIVE_INFINITY;

      for (const x of placesFor(size.w, w)) {
        const back = heights.over(x, x + size.w + LEANS);
        const off = Math.min(x, w - x - size.w);

        if (back + off * OUTWARD < least) {
          least = back + off * OUTWARD;
          spot = { x, z: back };
        }
      }
    }

    spots[at] = { x: spot.x + size.w / 2, z: spot.z };
    heights.raise(
      spot.x,
      spot.x + size.w,
      spot.z + size.d + (kind === "open" ? CLEAR.suite : CLEAR.nook)
    );
  }

  const d = Math.max(
    ROOM.z + ROOM.d + HALL.least,
    ...spots.map((spot, at) => {
      const { d: deep } = sizeOf(kinds[at] ?? "free");

      return spot.z + deep + HALL.front;
    })
  );

  return { d, spots, things };
};
