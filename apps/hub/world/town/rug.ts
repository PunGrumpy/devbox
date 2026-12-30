import type { Vec2, Vec3 } from "@/world/engine/types";
import { shade } from "@/world/town/ink";
import type { Kit } from "@/world/town/kit";
import type { Patch } from "@/world/town/plan";

const { PI } = Math;
const STEPS = 5;

/** How high a rug is. Whoever has a place on one stands that much higher. */
export const RUG = 0.06;

interface Look {
  /** The colour of the machine, all round. */
  readonly rim: number;
  /** A quiet colour near that of the floor, for all that is within. */
  readonly top: number;
  readonly round?: number;
  readonly wide?: number;
}

const outline = ({ d, w }: Pick<Patch, "d" | "w">, round: number) =>
  Array.from({ length: 4 * (STEPS + 1) }, (_, index) => {
    const corner = Math.floor(index / (STEPS + 1));
    const angle = ((corner + (index % (STEPS + 1)) / STEPS) * PI) / 2;

    const [right, front] = [
      corner === 0 || corner === 3 ? 1 : -1,
      corner < 2 ? 1 : -1,
    ];

    return [
      right * (w / 2 - round) + Math.cos(angle) * round,
      front * (d / 2 - round) + Math.sin(angle) * round,
    ] satisfies Vec2;
  });

/**
 * Lays a rug under the corner of one machine: a low plate with a rim in the colour of that machine, out to
 * where its people wait. So one sees who belongs to whom without reading a name.
 */
export const layRug = (
  { m }: Pick<Kit, "m">,
  patch: Patch,
  { rim, round = 0.7, top, wide = 0.16 }: Look
) => {
  const { d, w, x, z } = patch;
  const outer = outline(patch, round);
  const inner = outline({ d: d - wide * 2, w: w - wide * 2 }, round - wide);

  const at = ([right, front]: Vec2, y: number) =>
    [x + right, y, z + front] satisfies Vec3;

  m.face(inner.map((point) => at(point, RUG)).toReversed(), top);

  for (const [index, from] of outer.entries()) {
    const next = (index + 1) % outer.length;
    const to = outer[next] ?? from;
    const [within, beyond] = [inner[index] ?? from, inner[next] ?? to];

    m.face([at(from, RUG), at(within, RUG), at(beyond, RUG), at(to, RUG)], rim);
    m.face(
      [at(from, 0), at(from, RUG), at(to, RUG), at(to, 0)],
      shade(rim, 0.7)
    );
  }
};
