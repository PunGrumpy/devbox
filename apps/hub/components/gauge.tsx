import { Meter, MeterLabel, MeterValue } from "@ui-sdk/react/meter";

import { RING_SIZES, ringOf, SEGMENTS, TRAIL } from "@/lib/gauge";
import type { Gauge, RingSize } from "@/lib/gauge";
import { LEVEL_WORD } from "@/lib/machines";
import type { Level } from "@/lib/machines";

const LIT = {
  high: "bg-destructive",
  ok: "bg-soft",
  warning: "bg-accent",
} satisfies Record<Level, string>;

interface GaugeBarProps {
  /** Segments that share the width they are given, where the gauge fills a row; else four pixels each. */
  stretch?: boolean;
  level: Level;
  lit: number;
  segments?: number;
}

/**
 * A share as a row of upright segments, as ServerOS draws CPU: the lit ones in the colour of their
 * level, the last few at full strength and the ones before them dimmer, the rest the colour of a
 * rule. The figure beside it says the share, so the segments are hidden from screen readers.
 */
export const GaugeBar = ({
  level,
  lit,
  segments = SEGMENTS,
  stretch = false,
}: GaugeBarProps) => (
  <span aria-hidden="true" className="flex min-w-0 items-center gap-[1.5px]">
    {Array.from({ length: segments }, (_, index) => {
      const tone =
        index >= lit
          ? "bg-rule"
          : `${LIT[level]} ${index >= lit - TRAIL ? "" : "opacity-55"}`;

      return (
        <span
          className={`h-3 shrink-0 rounded-[1px] ${stretch ? "min-w-0.5 flex-1" : "w-1"} ${tone}`}
          // oxlint-disable-next-line react/no-array-index-key -- a segment is its place in the row, and the row never reorders
          key={index}
        />
      );
    })}
  </span>
);

/** A gauge and its figure, as a CPU cell shows it: the segments, then the percent at their right. */
export const GaugeCell = ({ gauge }: { gauge: Gauge }) => (
  <span className="inline-flex items-center gap-2.5">
    <GaugeBar level={gauge.level} lit={gauge.lit} />
    <span
      className={`w-10 shrink-0 text-right text-xs tabular-nums ${gauge.level === "high" ? "text-destructive" : "text-soft"}`}
    >
      <span aria-hidden="true">{gauge.text}</span>
      <span className="sr-only">{gauge.said}</span>
    </span>
  </span>
);

const RING_STROKE = {
  high: "stroke-destructive",
  ok: "stroke-ink",
  warning: "stroke-severity-warning",
} satisfies Record<Level, string>;

const RING_BOX = {
  large: "size-31",
  small: "size-4.5",
} satisfies Record<RingSize, string>;

interface RingCircleProps {
  level: Level;
  percent: number | null;
  size: RingSize;
}

const RingCircle = ({ level, percent, size }: RingCircleProps) => {
  const box = RING_SIZES[size].size;

  const { arc, center, circumference, radius, stroke } = ringOf(
    percent ?? 0,
    size
  );

  return (
    <svg
      aria-hidden="true"
      className="absolute inset-0 -rotate-90"
      viewBox={`0 0 ${box} ${box}`}
    >
      <circle
        className="stroke-wash"
        cx={center}
        cy={center}
        fill="none"
        r={radius}
        strokeWidth={stroke}
      />
      {arc === 0 ? null : (
        <circle
          className={RING_STROKE[level]}
          cx={center}
          cy={center}
          fill="none"
          r={radius}
          strokeDasharray={`${arc} ${circumference}`}
          strokeLinecap="round"
          strokeWidth={stroke}
        />
      )}
    </svg>
  );
};

interface RingGaugeProps {
  /** What the ring measures, such as CPU, under the figure of a large ring and heard on a small one. */
  label: string;
  /** The reading's level from `levelOf`, which colours the arc: ink, then warning, then destructive. */
  level: Level;
  /** The share, 0 to 100, or null for a reading the machine did not send: the track alone, no meter. */
  percent: number | null;
  /** What a screen reader hears for the value, such as `4.6 of 8 GiB, 58%`. */
  said: string;
  size: RingSize;
  /** The figure inside a large ring, such as `86%` or `4.6 GB`. A small ring leaves it to the words beside it. */
  text?: string;
}

/**
 * ServerOS's ring meter: a share as an arc in ink on a washed track, warning and destructive past
 * the page's thresholds. `large` is 124 px with the figure and label inside, for a Live panel;
 * `small` is 18 px, for a row whose words say the figure, as an aside's Usage list does.
 */
export const RingGauge = ({
  label,
  level,
  percent,
  said,
  size,
  text = "",
}: RingGaugeProps) => {
  const box = `relative grid shrink-0 place-items-center ${RING_BOX[size]}`;
  const word = LEVEL_WORD[level];

  const face =
    size === "large" ? (
      <span className="flex flex-col items-center">
        <span className="text-2xl leading-[1.1] tracking-[-0.02em] tabular-nums">
          {text}
        </span>
        <span className="text-muted text-xs">{label}</span>
      </span>
    ) : null;

  if (percent === null) {
    return (
      <div className={box}>
        <RingCircle level={level} percent={null} size={size} />
        {face}
      </div>
    );
  }

  return (
    <Meter
      className={box}
      getValueLabel={() => said}
      value={Math.min(100, Math.max(0, percent))}
    >
      <RingCircle level={level} percent={percent} size={size} />
      {size === "large" ? (
        <span className="flex flex-col items-center">
          <MeterValue className="text-2xl leading-[1.1] tracking-[-0.02em] tabular-nums">
            {() => text}
          </MeterValue>
          <MeterLabel className="text-muted text-xs">
            {label}
            {word === null ? null : (
              <span className="sr-only">{`, ${word}`}</span>
            )}
          </MeterLabel>
        </span>
      ) : (
        <MeterLabel className="sr-only">
          {word === null ? label : `${label}, ${word}`}
        </MeterLabel>
      )}
    </Meter>
  );
};
