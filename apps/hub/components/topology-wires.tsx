import { memo } from "react";

import type { Layout } from "@/lib/topology-layout";
import { drawnLine } from "@/lib/topology-line";
import type { Bright, Drawn } from "@/lib/topology-lit";

const STEP_MS = 60;
const HEAD_MS = 170;

interface LineProps extends Drawn {
  step: number | null;
}

const LineView = ({ look, route: { points }, step }: LineProps) => {
  const drawn = drawnLine(points);
  const wait = step === null ? null : Math.max(0, step - 1) * STEP_MS;

  return drawn === null ? null : (
    <g data-look={look}>
      <path
        className="topology-line"
        d={drawn.line}
        pathLength={look === "may" ? undefined : 1}
        style={wait === null ? undefined : { transitionDelay: `${wait}ms` }}
      />
      <path
        className="topology-head"
        d={drawn.head}
        style={
          wait === null ? undefined : { transitionDelay: `${wait + HEAD_MS}ms` }
        }
      />
    </g>
  );
};

const Line = memo(LineView);

const LinesView = ({ lines }: { lines: readonly Drawn[] }) =>
  lines.map(({ look, route }) => (
    <Line key={route.id} look={look} route={route} step={null} />
  ));

const Lines = memo(LinesView);

interface WiresProps extends Pick<Layout, "height" | "width"> {
  /** What stands out, or null while nothing does. */
  bright: Pick<Bright, "isAlone" | "lines" | "steps"> | null;
  /** What it stands out for. Another one draws its lines anew. */
  id: string | null;
  lines: readonly Drawn[];
}

/**
 * The lines of the map, and over them those of what is picked. A poll that only moves a number
 * draws none again. A screen reader has them in words at each icon and in the panel.
 */
export const Wires = ({ bright, height, id, lines, width }: WiresProps) => (
  <svg
    aria-hidden="true"
    className="topology-wires"
    viewBox={`0 0 ${width} ${height}`}
  >
    <g
      className="topology-rest"
      data-away={bright?.isAlone === true ? "" : undefined}
    >
      <Lines lines={lines} />
    </g>
    {bright === null ? null : (
      <g className="topology-way" key={id}>
        {bright.lines.map(({ look, route }) => (
          <Line
            key={route.id}
            look={look}
            route={route}
            step={bright.steps.get(route.to)?.number ?? 1}
          />
        ))}
      </g>
    )}
  </svg>
);
