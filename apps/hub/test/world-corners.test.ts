import { describe, expect, test } from "bun:test";

import { FRONT, LIFT, petIn, ROOM } from "@/world/hq/floor";
import type { Floor } from "@/world/hq/floor";
import { sizeOf } from "@/world/hq/pack";
import { planFloor } from "@/world/hq/plan";
import { THINGS } from "@/world/hq/things";
import { sceneOf } from "@/world/scene";

import { crowdOn, factsOf } from "./support/facts";

const RATIOS = [0.6, 1, 1.5, 2.2];
const EMPTY = [0, 1, 3];
const TALL = [0, 0.3, 0.6, 0.9, 1.2];
const WIDE = 0.5;

const FLEETS = Array.from({ length: 12 }, (_, at) => at + 1).flatMap((busy) =>
  EMPTY.flatMap((empty) => RATIOS.map((ratio) => [busy, empty, ratio] as const))
);

const floorOf = (busy: number, empty: number, ratio: number) => {
  const count = busy + empty;
  const scene = sceneOf(factsOf(crowdOn(count, count * 12)));

  const names = new Set(
    Array.from({ length: busy }, (_, at) => `edge-${at + 1}`)
  );

  return planFloor(
    {
      ...scene,
      folks: scene.folks.filter(({ machine }) => names.has(machine)),
    },
    ratio,
    null
  );
};

const groundsOf = ({ site, suites }: Floor) => [
  ...suites.map(({ kind, name, x, z }) => {
    const { d, w } = sizeOf(kind);

    return { d, name, w, z, x: x - w / 2 };
  }),
  ...site.things.map(({ id, x, z }) => {
    const { d, w } = THINGS[id];

    return { d, w, name: id, x: x - w / 2, z: z - d / 2 };
  }),
  { d: LIFT.d + LIFT.belt, name: "the lift", w: LIFT.w, x: LIFT.x, z: 0 },
  { ...ROOM, name: "the glass room", w: site.room.w, x: site.room.x },
];

const clashesOf = (floor: Floor) => {
  const all = groundsOf(floor);

  return all.flatMap((one, at) =>
    all
      .slice(at + 1)
      .filter(
        ({ d, w, x, z }) =>
          one.x < x + w &&
          x < one.x + one.w &&
          one.z < z + d &&
          z < one.z + one.d
      )
      .map(({ name }) => `${one.name} and ${name}`)
  );
};

const waitingOn = ({ suites }: Floor) =>
  suites.flatMap(({ kind, name, x, z }) =>
    kind === "open"
      ? FRONT.map((spot) => ({ name, x: x + spot.x, z: z + spot.z }))
      : []
  );

const before = (floor: Floor) => {
  const [petX, petZ] = petIn(floor.site);

  const others = [
    { name: "the pet", x: petX, y: 0, z: petZ },
    ...floor.seats
      .entries()
      .flatMap(([name, { rest }]) =>
        rest.map(({ x, y, z }) => ({ name: `who rests of ${name}`, x, y, z }))
      ),
  ];

  return waitingOn(floor).flatMap((waits) =>
    others.flatMap(({ name, x, y, z }) =>
      TALL.some(
        (tall) =>
          Math.hypot(
            x + 0.6 * (tall + y) - waits.x,
            z - 1.33 * (tall + y) - waits.z
          ) < WIDE
      )
        ? [`${name} before ${waits.name}`]
        : []
    )
  );
};

const FLOORS = FLEETS.map(
  (fleet) => [fleet.join(" "), floorOf(...fleet)] as const
);

const stepsIn = (busy: number, empty: number) =>
  new Set(
    floorOf(busy, empty, 1.5)
      .seats.values()
      .flatMap(({ rest }) => rest.map(({ y }) => y))
  ).size;

describe("a floor of the headquarters", () => {
  test("has room of its own for each corner, whatever the fleet and the page", () => {
    const wrong = FLOORS.flatMap(([fleet, floor]) =>
      clashesOf(floor).map((clash) => `${fleet}: ${clash}`)
    );

    expect(wrong).toEqual([]);
  });

  test("has all of a corner on it", () => {
    const wrong = FLOORS.flatMap(([fleet, { site, suites }]) =>
      suites.flatMap(({ kind, name, x, z }) => {
        const { d, w } = sizeOf(kind);

        const isOver =
          x < w / 2 || x + w / 2 > site.main.w || z + d > site.main.d;

        return isOver ? [`${fleet}: ${name}`] : [];
      })
    );

    expect(wrong).toEqual([]);
  });

  test("has neither the pet nor who rests before anybody who waits", () => {
    const wrong = FLOORS.flatMap(([fleet, floor]) =>
      before(floor).map((own) => `${fleet}: ${own}`)
    );

    expect(wrong).toEqual([]);
  });

  test("has the people who rest on the first step for as long as there is room", () => {
    expect(stepsIn(2, 2)).toBe(1);
    expect(stepsIn(4, 2)).toBe(1);
  });
});
