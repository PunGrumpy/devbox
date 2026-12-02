import { MetricPeek } from "@/components/popover";
import { vitalsMeters } from "@/lib/machines";
import type { Level, Vitals } from "@/lib/machines";
import { vitalReadout } from "@/lib/readout";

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
      {vitalsMeters(vitals).map((meter) => {
        const { fill, label, level, value } = meter;
        const readout = vitalReadout(meter, vitals);

        return (
          <div key={label}>
            <meter
              aria-label={readout.head}
              aria-valuetext={readout.lines.join(", ")}
              className="sr-only"
              max={100}
              min={0}
              value={fill}
            />
            <MetricPeek
              className="block w-full"
              focusable={false}
              readout={readout}
            >
              <span
                aria-hidden="true"
                className="flex items-baseline justify-between gap-2 text-xs"
              >
                <span className="text-muted">{label}</span>
                <span className="text-soft decoration-rule tabular-nums underline decoration-dotted underline-offset-4">
                  {value}
                </span>
              </span>
              <span
                aria-hidden="true"
                className="bg-wash mt-1.5 block h-1 overflow-hidden rounded-full"
              >
                <Fill className="rounded-full" fill={fill} level={level} />
              </span>
            </MetricPeek>
          </div>
        );
      })}
    </div>
  );
};
