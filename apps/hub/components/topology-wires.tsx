import { memo } from "react";

import type { Look } from "@/lib/topology-links";
import type { Drawing } from "@/lib/topology-map";
import { dOf } from "@/lib/topology-wires";
import type { Dot } from "@/lib/topology-wires";

const LOOKS = ["known", "may", "broken"] as const satisfies readonly Look[];

const RADIUS = 3;

const dotsOf = (dots: readonly Dot[], look: Look) =>
  dots
    .flatMap((dot) =>
      dot.look === look
        ? [
            `M${dot.x - RADIUS} ${dot.y}a${RADIUS} ${RADIUS} 0 1 0 ${RADIUS * 2} 0a${RADIUS} ${RADIUS} 0 1 0 ${-RADIUS * 2} 0`,
          ]
        : []
    )
    .join("");

const PathsView = ({ dots, wires }: Pick<Drawing, "dots" | "wires">) =>
  LOOKS.map((look) => {
    const [d, ends] = [dOf(wires, look), dotsOf(dots, look)];

    return ends === "" && d === "" ? null : (
      <g data-look={look} key={look}>
        <path d={d} />
        <path className="topology-dots" d={ends} />
      </g>
    );
  });

const Paths = memo(PathsView);

interface WiresProps extends Omit<Drawing, "cards" | "form"> {
  /** The keys of the links that stay bright, or null while nothing is picked. */
  lit: ReadonlySet<string> | null;
}

/**
 * The lines of the map: one path for each way a line can look, however many there are, and over
 * them the lines of what is picked. So a pick draws only its own, and a poll that moves none
 * touches none. A screen reader hears them at each row, in words.
 */
export const Wires = ({ dots, height, lit, width, wires }: WiresProps) => {
  const isLit = ({ keys }: { keys: readonly string[] }) =>
    lit !== null && keys.some((key) => lit.has(key));

  return (
    <svg
      aria-hidden="true"
      className="topology-wires"
      viewBox={`0 0 ${width} ${height}`}
    >
      <g>
        <Paths dots={dots} wires={wires} />
      </g>
      {lit === null ? null : (
        <g data-lit="">
          <Paths dots={dots.filter(isLit)} wires={wires.filter(isLit)} />
        </g>
      )}
    </svg>
  );
};
