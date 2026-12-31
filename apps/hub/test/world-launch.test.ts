import { afterEach, describe, expect, test } from "bun:test";

import { InstancedMesh, Ray, Sphere, Vector3 } from "three";

import { createEye } from "@/world/engine/eye";
import type { Pose, Vec2 } from "@/world/engine/types";
import { saidAt } from "@/world/launch/clock";
import { AT, RIDE } from "@/world/launch/rocket";
import { PUFFS, smokeAt } from "@/world/launch/smoke";
import { PAD, ROCKET } from "@/world/launch/yard";
import { sceneOf, walksOf } from "@/world/scene";

import { crowdOn, factsOf } from "./support/facts";
import { graphicsCard } from "./support/graphics-card";
import { runOf } from "./support/runs";
import { atWork, thread } from "./support/work";
import { port } from "./support/worlds";

graphicsCard();

const HIGH = 30;
const OFTEN = 0.1;
const ROOM = { bottom: 18, left: 12, right: 22, top: 20 };

const VIEWS = [
  [1000, 720],
  [342, 300],
  [600, 900],
] as const;

const FLEETS = [1, 2, 3, 5, 8, 12];

const TIMES = Array.from(
  { length: Math.ceil(RIDE.away / OFTEN) + 1 },
  (_, index) => index * OFTEN
);

afterEach(() => {
  document.body.replaceChildren();
});

const saidWhile = (waits: boolean) => {
  const said = TIMES.map((time) =>
    saidAt({ rideFrom: 0, time: time + RIDE.boards }, waits)
  );

  return said.filter((each, index) => each !== said[index - 1]);
};

describe("the clock of the launch site", () => {
  test.each([
    [true, "HOLD"],
    [false, "READY"],
  ] as const)(
    "says while nothing is on its way whether anybody waits: %p is %s",
    (waits, word) => {
      const before = Number.NEGATIVE_INFINITY;

      expect(saidAt({ rideFrom: before, time: 4 }, waits)).toBe(word);
    }
  );

  test("counts down to the lift-off and up to the landing, once, and is then as before", () => {
    const said = saidWhile(true);
    const [from, landed] = [said.indexOf("LIFT-OFF"), said.indexOf("LANDED")];
    const down = said.slice(0, from).map((each) => Number(each.slice(1)));

    const up = said
      .slice(from + 1, landed)
      .map((each) => Number(each.slice(1)));

    expect(down).toEqual(down.map((_, index) => index - down.length));
    expect(down.length).toBeGreaterThan(2);
    expect(up).toEqual(up.map((_, index) => (up[0] ?? 0) + index));
    expect(said.slice(landed)).toEqual(["LANDED", "HOLD"]);
  });
});

const fleetOf = (count: number, busy: readonly number[], asleep = 0) =>
  sceneOf(
    factsOf(
      Array.from({ length: count }, (_, index) => index + 1).map((at) =>
        atWork(`edge-${at}`, busy.includes(at) ? [thread(`t${at}`)] : [], [], {
          state: at === asleep ? "offline" : "online",
        })
      )
    )
  );

const middlesIn = ({ lots }: ReturnType<typeof port.plan>) =>
  new Map(lots.map(({ room, w, x, z }) => [room.name, [x + w / 2, z]]));

const ACROSS = 13;

describe("a bay of the launch site with people in it", () => {
  test.each([
    ["wakes", 0.5, [fleetOf(3, [1, 2]), fleetOf(3, [1, 2, 3])]],
    [
      "wakes between two others",
      1.3,
      [fleetOf(4, [1, 3]), fleetOf(4, [1, 2, 3])],
    ],
    [
      "goes to sleep",
      1.3,
      [
        fleetOf(4, [3]),
        fleetOf(4, [1, 3]),
        fleetOf(4, [1, 2, 3]),
        fleetOf(4, [1, 2, 3], 3),
      ],
    ],
  ] as const)(
    "does not cross the yard when another machine %s",
    (_, ratio, scenes) => {
      let yard: ReturnType<typeof port.plan> | null = null;
      const moves: number[] = [];

      for (const scene of scenes) {
        const next = port.plan(scene, ratio, yard);
        const [had, has] = [yard && middlesIn(yard), middlesIn(next)];

        for (const name of yard?.seats.keys() ?? []) {
          const [[x = 0, z = 0] = [], [toX = 0, toZ = 0] = []] = [
            had?.get(name),
            has.get(name),
          ];

          moves.push(next.seats.has(name) ? Math.hypot(toX - x, toZ - z) : 0);
        }

        yard = next;
      }

      expect(moves.length).toBeGreaterThan(0);
      expect(Math.max(...moves)).toBeLessThan(ACROSS);
    }
  );
});

const TOPS = [0.2, 1, 1.8, 2.6];
const SIDES = [-0.45, 0, 0.45];

const bodyAt = ({ x, y, z }: Pose) =>
  TOPS.flatMap((high) => SIDES.map((off) => new Vector3(x + off, y + high, z)));

const seenOn = (count: number, [wide, high]: Vec2) => {
  const scene = sceneOf(factsOf(crowdOn(count, count * 12)));
  const { bay, hull, seats } = port.plan(scene, wide / high, null);
  const { camera, cut, frame, look, resize } = createEye(port.lens);

  resize(wide, high, ROOM);
  frame(hull);
  look(null);
  cut();
  camera.updateMatrixWorld();

  const foot = [bay.x + ROCKET[0], PAD.y, bay.z + ROCKET[1]] as const;

  return { camera, foot, seats };
};

const hiddenIn = (count: number, view: Vec2) => {
  const { camera, foot, seats } = seenOn(count, view);
  const from = camera.position;

  const people = [...seats.values()].flatMap(({ bench, front, rest }) =>
    [...bench, ...front, ...rest].flatMap(bodyAt)
  );

  const rays = people.map((point) => ({
    far: point.distanceTo(from),
    ray: new Ray(from, point.clone().sub(from).normalize()),
  }));

  const at = new Vector3();

  return TIMES.flatMap((time) =>
    smokeAt(time, foot, HIGH).filter((puff) => {
      const ball = new Sphere(new Vector3(...puff.at), puff.size);

      return rays.some(({ far, ray }) => {
        const met = ray.intersectSphere(ball, at);

        return met !== null && met.distanceTo(from) < far;
      });
    })
  );
};

const furthestRight = (count: number, view: Vec2) => {
  const { camera, foot } = seenOn(count, view);
  const right = new Vector3().setFromMatrixColumn(camera.matrixWorld, 0);

  const edges = TIMES.flatMap((time) =>
    smokeAt(time, foot, HIGH).map(({ at, size }) =>
      new Vector3(...at).addScaledVector(right, size).project(camera)
    )
  );

  return Math.max(...edges.map(({ x }) => x));
};

const factsWith = (state: "merged" | "open") =>
  factsOf([
    atWork("edge-1", [
      thread("a", { pullRequest: { number: 7, state }, status: "idle" }),
    ]),
  ]);

describe("the smoke of a launch", () => {
  test.each(FLEETS)("stands before nobody on %i machines", (count) => {
    expect(VIEWS.flatMap((view) => hiddenIn(count, view))).toEqual([]);
  });

  test.each(FLEETS)(
    "is not cut off by the right edge of the picture on %i machines",
    (count) => {
      const edges = VIEWS.map((view) => furthestRight(count, view));

      expect(Math.max(...edges)).toBeLessThan(1);
    }
  );

  test("comes with the fire, is never more than it has balls for, and is gone in the end", () => {
    const counts = TIMES.map(
      (time) => smokeAt(time, [0, PAD.y, 0], HIGH).length
    );

    expect(Math.max(...counts)).toBeGreaterThan(20);
    expect(Math.max(...counts)).toBeLessThanOrEqual(PUFFS);
    expect(counts.slice(0, Math.floor((AT.lifts - 0.6) / OFTEN))).not.toContain(
      1
    );
    expect(counts.at(-1)).toBe(0);
  });

  test("is not there for a person who asks for less motion", () => {
    const [had, has] = [factsWith("open"), factsWith("merged")];
    const run = runOf(port, had, { isStill: true });

    run.show(sceneOf(has), { walks: walksOf(had.pieces, has.pieces) });
    run.step(AT.lifts + 1);
    run.draw(AT.lifts + 1);

    const smoke = run.root.getObjectByName("smoke");

    run.close();

    expect(smoke instanceof InstancedMesh ? smoke.count : Number.NaN).toBe(0);
  });
});
