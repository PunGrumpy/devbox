import { memo } from "react";

import { hub } from "@/components/factory-hub";
import { TERMINAL } from "@/lib/agents";
import { markOf, monogramOf } from "@/lib/marks";

const symbolOf = (id: string) => `factory-${id.replaceAll(/[^\w-]/gu, "-")}`;

const boxFor = (id: string) => {
  const mark = id === TERMINAL ? null : markOf(id);

  const [w = 1, h = 1] = (mark?.viewBox ?? "0 0 1 1")
    .split(" ")
    .slice(2)
    .map(Number);

  const ratio = Math.min(2, w / h);

  return { h: 1 / Math.sqrt(ratio), w: Math.sqrt(ratio) };
};

interface DrawnMarkProps {
  className: string;
  id: string;
  size: number;
  x: number;
  y: number;
}

/** An agent's or an app's mark with its foot at `x` and `y`, `size` pixels of the floor whatever its shape. */
export const DrawnMark = ({ className, id, size, x, y }: DrawnMarkProps) => {
  const { h, w } = boxFor(id);

  return (
    <use
      className={className}
      height={h * size}
      href={`#${symbolOf(id)}`}
      width={w * size}
      x={x - (w * size) / 2}
      y={y - h * size}
    />
  );
};

const MarkSymbol = ({ id }: { id: string }) => {
  const { TerminalIcon } = hub();
  const mark = markOf(id);

  if (id === TERMINAL) {
    return (
      <symbol id={symbolOf(id)} viewBox="0 0 16 16">
        <TerminalIcon />
      </symbol>
    );
  }

  return mark === null ? (
    <symbol id={symbolOf(id)} viewBox="0 0 16 16">
      <rect
        fill="none"
        height="14"
        rx="3"
        stroke="currentColor"
        width="14"
        x="1"
        y="1"
      />
      <text
        dominantBaseline="central"
        fill="currentColor"
        fontSize="9"
        textAnchor="middle"
        x="8"
        y="8.5"
      >
        {monogramOf(id)}
      </text>
    </symbol>
  ) : (
    <symbol
      id={symbolOf(id)}
      preserveAspectRatio="xMidYMax"
      viewBox={mark.viewBox}
    >
      <path
        d={mark.path}
        fill="currentColor"
        fillRule={mark.fillRule}
        transform={mark.transform}
      />
    </symbol>
  );
};

/** The marks the floor draws many times over, once each, by the ids in `ids`, a line each. */
export const Symbols = memo(({ ids }: { ids: string }) => (
  <svg aria-hidden="true" className="factory-symbols">
    {ids.split("\n").map((id) => (
      <MarkSymbol id={id} key={id} />
    ))}
  </svg>
));

Symbols.displayName = "Symbols";
