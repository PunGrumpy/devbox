import { smooth } from "@/world/engine/motion";
import { LIFT, PAD, ROOM, STEPS, SUITE, WALL } from "@/world/hq/floor";
import type { Floor, Site, Suite } from "@/world/hq/floor";
import { THINGS } from "@/world/hq/things";
import { pathsOver } from "@/world/town/paths";
import type { Patch } from "@/world/town/plan";

const floorsOf = ({ main, pad, steps }: Site) =>
  [
    {
      d: main.d - 0.3,
      w: main.w - 0.4,
      x: main.w / 2,
      z: 0.1 + main.d / 2,
    },
    {
      d: steps.count * STEPS.d,
      w: steps.w - 0.4,
      x: steps.w / 2,
      z: main.d + (steps.count * STEPS.d) / 2 - 0.1,
    },
    { d: PAD.r * 1.5, w: PAD.r * 1.3, x: pad.x, z: pad.z - 0.4 },
  ] satisfies readonly Patch[];

const deskOf = ({ kind, x, z }: Suite) => ({
  x,
  d: kind === "open" ? 2.5 : 1.7,
  w: kind === "open" ? SUITE.w - 0.2 : 2.4,
  z: z + 1.25,
});

const thingsOf = ({ site, suites }: Pick<Floor, "site" | "suites">) => {
  const { main, pad, room, things } = site;

  return [
    { d: WALL.d * 2, w: main.w * 2, x: 0, z: 0 },
    { d: LIFT.d * 2, w: LIFT.w, x: LIFT.x + LIFT.w / 2, z: 0 },
    {
      d: LIFT.belt,
      w: 1.2,
      x: LIFT.x + LIFT.middle,
      z: LIFT.d + LIFT.belt / 2,
    },
    {
      d: ROOM.d + 0.3,
      w: room.w + 0.2,
      x: room.x + room.w / 2,
      z: ROOM.z + ROOM.d / 2,
    },
    ...suites.map(deskOf),
    ...things.map(({ id, x, z }) => ({ x, z, ...THINGS[id] })),
    { d: 2.2, w: 2, x: pad.x + 0.1, z: pad.z + 0.3 },
  ] satisfies readonly Patch[];
};

/** The ways over the floor and its decks, round all that stands there, and how high they lie. */
export const waysOver = (floor: Pick<Floor, "site" | "suites">) => {
  const { deep, main, steps } = floor.site;

  const ground = (x: number, z: number) =>
    x > steps.w
      ? 0
      : Array.from({ length: steps.count }, (_, step) => step).reduce(
          (y, step) =>
            y - STEPS.drop * smooth(-0.12, 0.12, z - main.d - step * STEPS.d),
          0
        );

  return {
    ground,
    way: pathsOver({
      floors: floorsOf(floor.site),
      size: { d: deep, w: main.w },
      things: thingsOf(floor),
    }),
  };
};
