import { clamp, mixed } from "@/world/engine/motion";
import type { Vec3 } from "@/world/engine/types";
import { BACK } from "@/world/hq/house";
import type { House } from "@/world/hq/house";

/** The way of the glass tube: from the hatch at the street, up beside the house, to over its roof. */
export const tubeOf = ({
  bay: { x, z },
  tall,
}: Pick<House, "bay" | "tall">) => {
  const top = tall + 1.15;
  const back = BACK + 2.1;
  const low = tall * 0.42;

  return [
    [x, 0.86, z - 0.1],
    [x, 1.5, z - 0.32],
    [x, low, z - 1.1],
    [x, tall - 0.9, back + 0.5],
    [x, tall - 0.2, back + 0.05],
    [x, top - 0.35, back - 0.05],
    [x - 0.12, top, back + 0.25],
  ] satisfies readonly Vec3[];
};

const apart = ([x, y, z]: Vec3, [toX, toY, toZ]: Vec3) =>
  Math.hypot(toX - x, toY - y, toZ - z);

export const longOf = (way: readonly Vec3[]) => {
  let long = 0;

  for (const [index, to] of way.entries()) {
    long += apart(way[index - 1] ?? to, to);
  }

  return long;
};

/** The point at `part` of the whole length of `way`. */
export const alongOf = (way: readonly Vec3[], part: number) => {
  let left = clamp(part, 0, 1) * longOf(way);

  for (const [index, to] of way.entries()) {
    const from = way[index - 1] ?? to;
    const long = apart(from, to);

    if (left <= long && long > 0) {
      const at = left / long;

      return [
        mixed(from[0], to[0], at),
        mixed(from[1], to[1], at),
        mixed(from[2], to[2], at),
      ] satisfies Vec3;
    }

    left -= long;
  }

  const end: Vec3 = way.at(-1) ?? [0, 0, 0];

  return end;
};
