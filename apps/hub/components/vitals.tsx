import type { PropsWithChildren } from "react";

import { MetricPeek } from "@/components/popover";
import { networkOf, vitalsMeters } from "@/lib/machines";
import type { Level, Vitals } from "@/lib/machines";
import { networkReadout, readoutText, vitalReadout } from "@/lib/readout";
import type { Readout } from "@/lib/readout";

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

interface ReadingProps extends PropsWithChildren {
  label: string;
  readout: Readout;
  value: string;
}

const Reading = ({ children, label, readout, value }: ReadingProps) => (
  <MetricPeek className="block w-full" focusable={false} readout={readout}>
    <span
      aria-hidden="true"
      className="flex items-baseline justify-between gap-2 text-xs"
    >
      <span className="text-muted">{label}</span>
      <span className="text-soft decoration-rule tabular-nums underline decoration-dotted underline-offset-4">
        {value}
      </span>
    </span>
    {children}
  </MetricPeek>
);

/**
 * Each reading a machine reports, as a track filled to its percent. Network is a rate, with no
 * percent to fill, so it shows its value alone.
 */
export const Meters = ({ vitals }: MetersProps) => {
  if (vitals === null) {
    return null;
  }

  const network = networkOf(vitals);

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
            <Reading label={label} readout={readout} value={value}>
              <span
                aria-hidden="true"
                className="bg-wash mt-1.5 block h-1 overflow-hidden rounded-full"
              >
                <Fill className="rounded-full" fill={fill} level={level} />
              </span>
            </Reading>
          </div>
        );
      })}
      {network === null ? null : (
        <div>
          <p className="sr-only">{readoutText(networkReadout(network))}</p>
          <Reading
            label={network.label}
            readout={networkReadout(network)}
            value={network.value}
          />
        </div>
      )}
    </div>
  );
};
