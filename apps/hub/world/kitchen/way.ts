import { smooth } from "@/world/engine/motion";
import { COUNTER, DEEP, LOTS, TABLE, TILL, WALL } from "@/world/kitchen/floor";
import type { House } from "@/world/kitchen/floor";
import { pathsOver } from "@/world/town/paths";
import type { Patch } from "@/world/town/plan";

const benchOf = ({ kind, x, z }: House["stoves"][number]) =>
  kind === "open" || kind === "free"
    ? { x, d: COUNTER.d, w: COUNTER.w + 0.3, z: z + COUNTER.z }
    : { x, d: 1.2, w: LOTS[kind].w - 0.4, z: z + 1 };

const thingsOf = ({
  site: { main, rests, table },
  stoves,
}: Pick<House, "site" | "stoves">) =>
  [
    { d: WALL.d * 2, w: main.w, x: main.w / 2, z: 0 },
    { d: TILL.d + 0.2, w: TILL.w, x: TILL.x, z: TILL.z },
    { d: table.d + 0.2, w: TABLE.w + 0.2, x: table.x, z: table.z },
    ...stoves.map(benchOf),
    ...rests.map(({ x, z }) => ({ x, z, d: 0.9, w: 0.9 })),
  ] satisfies readonly Patch[];

/** The ways through the restaurant and over the street before it, round all that stands there. */
export const waysIn = (house: Pick<House, "site" | "stoves">) => {
  const { main, street } = house.site;
  const all = main.d + street.d;

  return {
    ground: (_: number, z: number) => DEEP * smooth(-0.05, 0.3, z - main.d),
    way: pathsOver({
      floors: [{ d: all, w: main.w - 0.3, x: main.w / 2, z: all / 2 }],
      size: { d: all, w: main.w },
      things: thingsOf(house),
    }),
  };
};
