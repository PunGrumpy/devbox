import { LEVEL_WORD, vitalsMeters } from "@/lib/machines";
import type { Level, Vitals } from "@/lib/machines";

const FILL = {
  high: "bg-destructive",
  ok: "bg-soft",
  warning: "bg-accent",
} satisfies Record<Level, string>;

interface FillProps {
  className: string;
  fill: number;
  level: Level;
}

/** The filled part of a reading's track, in the colour of its level. */
export const Fill = ({ className, fill, level }: FillProps) => (
  <span
    className={`block h-full ${className} ${FILL[level]}`}
    style={{ width: `${fill}%` }}
  />
);

interface MetersProps {
  vitals: Vitals | null;
}

export const Meters = ({ vitals }: MetersProps) => {
  if (vitals === null) {
    return null;
  }

  return (
    <div className="mt-4 grid gap-3 @md:grid-cols-3 @md:gap-6">
      {vitalsMeters(vitals).map(({ fill, label, level, value }) => (
        <div key={label}>
          <meter
            aria-label={label}
            aria-valuetext={
              LEVEL_WORD[level] === null
                ? value
                : `${value}, ${LEVEL_WORD[level]}`
            }
            className="sr-only"
            max={100}
            min={0}
            value={fill}
          />
          <div
            aria-hidden="true"
            className="flex items-baseline justify-between gap-2 text-xs"
          >
            <span className="text-muted">{label}</span>
            <span className="text-soft tabular-nums">{value}</span>
          </div>
          <div
            aria-hidden="true"
            className="bg-wash mt-1.5 h-1 overflow-hidden rounded-full"
          >
            <Fill className="rounded-full" fill={fill} level={level} />
          </div>
        </div>
      ))}
    </div>
  );
};
