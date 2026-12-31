import { smooth } from "@/world/engine/motion";
import {
  HALL,
  LIFT,
  LOTS,
  PAD,
  RACK,
  ROCKET,
  ROOM,
  SAND,
  THINGS,
  TOWER,
} from "@/world/launch/yard";
import type { Bay, Site, Yard } from "@/world/launch/yard";
import { pathsOver } from "@/world/town/paths";
import type { Patch } from "@/world/town/plan";

const floorsOf = ({ beach, main, pad }: Site) =>
  [
    { d: main.d, w: main.w - 0.4, x: main.w / 2, z: main.d / 2 },
    {
      d: beach.d,
      w: beach.w - 0.4,
      x: beach.x + beach.w / 2,
      z: main.d + beach.d / 2 - 0.2,
    },
    { d: PAD.half * 2, w: PAD.half * 2 - 0.4, x: pad.x, z: pad.z - 0.2 },
  ] satisfies readonly Patch[];

const DEPTHS = { free: 3.5, off: 1.6, open: 3.5, quiet: 2.4 } as const;

const benchOf = ({ kind, x, z }: Bay) => ({
  x,
  d: DEPTHS[kind],
  w: LOTS[kind].w - 0.5,
  z: z + DEPTHS[kind] / 2,
});

const thingsOf = ({ bays, site }: Pick<Yard, "bays" | "site">) => {
  const { pad, room } = site;

  return [
    {
      d: HALL.d + HALL.z,
      w: HALL.w,
      x: HALL.x + HALL.w / 2,
      z: (HALL.d + HALL.z) / 2,
    },
    { d: RACK.d, w: RACK.w, x: RACK.x, z: RACK.z },
    {
      d: ROOM.d,
      w: room.w,
      x: room.x + room.w / 2,
      z: room.z + ROOM.d / 2,
    },
    ...bays.map(benchOf),
    ...site.things.map(({ id, x, z }) => ({ x, z, ...THINGS[id] })),
    { d: 1.2, w: 1.2, x: pad.x + TOWER.x, z: pad.z + TOWER.z },
    { d: 0.8, w: 0.8, x: pad.x + LIFT[0], z: pad.z + LIFT[1] },
    { d: 2.2, w: 2.2, x: pad.x + ROCKET[0], z: pad.z + ROCKET[1] },
  ] satisfies readonly Patch[];
};

/** The ways over the ground, the sand and the pad, round all that stands there, and how high they lie. */
export const waysOver = (yard: Pick<Yard, "bays" | "site">) => {
  const { beach, main, pad } = yard.site;

  return {
    ground: (x: number, z: number) =>
      x > pad.x - PAD.half - 0.2
        ? PAD.y * smooth(-0.1, 0.25, z - pad.z + PAD.half)
        : SAND.y * smooth(-0.1, 0.4, z - main.d),
    way: pathsOver({
      floors: floorsOf(yard.site),
      size: {
        d: Math.max(main.d + beach.d, pad.z + PAD.half),
        w: Math.max(main.w, pad.x + PAD.half),
      },
      things: thingsOf(yard),
    }),
  };
};
