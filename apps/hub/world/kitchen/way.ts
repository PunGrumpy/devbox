import { COUNTER, LOTS, TABLE, TILL, WALL } from "@/world/kitchen/floor";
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
    ...rests.map(({ x, z }) => ({ d: 0.9, w: 0.9, x, z })),
  ] satisfies readonly Patch[];

/** The ways through the restaurant, round all that stands in it. */
export const waysIn = (house: Pick<House, "site" | "stoves">) => {
  const { d, w } = house.site.main;

  return pathsOver({
    floors: [{ d, w: w - 0.3, x: w / 2, z: d / 2 }],
    size: { d, w },
    things: thingsOf(house),
  });
};
