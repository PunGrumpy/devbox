"use client";

import { useSyncExternalStore } from "react";

import { UsageChart } from "@/components/chart";
import { Choice, Panel } from "@/components/frame";
import { ChartNote } from "@/components/pages";
import { usageText } from "@/lib/machines";
import type { VitalKey } from "@/lib/machines";
import { usageMark } from "@/lib/readout";
import { NO_USAGE, USAGES } from "@/lib/usage";
import type { MachineUsage } from "@/lib/usage";
import { usagePreference } from "@/lib/view";

interface StatProps {
  label: string;
  reading: VitalKey;
  value: number;
}

const Stat = ({ label, reading, value }: StatProps) => (
  <span>
    <span className="text-muted">{label}</span>{" "}
    <span className="text-ink">{usageText(reading, value)}</span>
  </span>
);

interface UsagePanelProps {
  name: string;
  /** What the panel says when the machine has no usage, as other charts say it. */
  note: string;
  usage: MachineUsage;
}

/**
 * A machine's load, CPU, memory, disk or network over the last day, whichever the person chose,
 * with the day's mean and peak beside its title. This browser remembers the choice.
 */
export const UsagePanel = ({ name, note, usage }: UsagePanelProps) => {
  const key = useSyncExternalStore(
    usagePreference.subscribe,
    usagePreference.get,
    usagePreference.getServer
  );

  const { buckets, readouts, summary } = usage[key];
  const label = USAGES.find((each) => each.key === key)?.label ?? key;
  const reported = USAGES.some((each) => usage[each.key].summary !== null);

  return (
    <Panel
      aside={
        reported ? (
          <>
            <Choice
              label="Reading"
              onChoose={(chosen) => {
                usagePreference.choose(chosen);
              }}
              options={USAGES}
              value={key}
            />
            {summary === null ? null : (
              <span className="ml-auto flex gap-3 tabular-nums">
                <Stat label="avg" reading={key} value={summary.average} />
                <Stat label="peak" reading={key} value={summary.peak} />
              </span>
            )}
          </>
        ) : null
      }
      title="Usage"
    >
      {summary === null ? (
        <ChartNote>{reported ? NO_USAGE : note}</ChartNote>
      ) : (
        <UsageChart
          buckets={buckets.map(
            (bucket) =>
              bucket && {
                average: bucket.average / summary.per,
                peak: bucket.peak / summary.per,
              }
          )}
          label={`${label} on ${name} over the last 24 hours`}
          level={summary.level}
          mark={(shown) => usageMark(key, summary, buckets, shown)}
          max={summary.max}
          peak={summary.peakBucket}
          readouts={readouts}
        />
      )}
    </Panel>
  );
};
