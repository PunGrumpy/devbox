"use client";

import { Activity } from "@/components/activity";
import { AppRows } from "@/components/apps";
import { StripChart } from "@/components/chart";
import { Badge, PageHead, Panel, PANEL, Tiles } from "@/components/frame";
import type { TileProps } from "@/components/frame";
import {
  MachineHead,
  MachineNote,
  MachineNotice,
  useMachineControls,
} from "@/components/machine-card";
import type { MachineDetailProps } from "@/components/machine-card";
import { LatencyPanel, Uptime } from "@/components/pages";
import { SetupSection } from "@/components/setup";
import type { latencyBands } from "@/lib/latency";
import { osLabel, t3Sentence, vitalsMeters } from "@/lib/machines";
import type { Vitals } from "@/lib/machines";

const UNKNOWN = "–";

const vitalTiles = (vitals: Vitals | null) => {
  if (vitals === null) {
    return ["Load", "Memory", "Disk"].map(
      (label) => ({ label, value: UNKNOWN }) satisfies TileProps
    );
  }

  return vitalsMeters(vitals).map(
    ({ label, level, percent, value }) =>
      ({
        label,
        level,
        of: value === percent ? undefined : value,
        value: percent,
      }) satisfies TileProps
  );
};

interface MachineViewProps extends MachineDetailProps {
  bands: ReturnType<typeof latencyBands>;
  uptime: number | null;
}

export const MachineView = ({
  bands,
  bars,
  cloudflare = null,
  day,
  hubKey = null,
  latency,
  latest = null,
  machine,
  now,
  uptime,
}: MachineViewProps) => {
  const controls = useMachineControls(machine, latest, cloudflare);
  const p50 = latency.percentiles?.p50 ?? null;

  return (
    <>
      <PageHead
        title={
          <span className="flex items-center gap-2.5">
            <span className="min-w-0 wrap-anywhere">{machine.name}</span>
            {machine.here ? <Badge>this machine</Badge> : null}
          </span>
        }
      />
      <p className="text-soft text-nav -mt-2 mb-2 max-w-(--measure) leading-normal">
        <MachineNote
          cloudflare={cloudflare}
          day={day}
          hubKey={hubKey}
          latest={latest}
          machine={machine}
          now={now}
        />
      </p>
      <Tiles
        tiles={[
          {
            label: "Latency, p50",
            value: p50 === null ? UNKNOWN : `${p50} ms`,
          },
          ...vitalTiles(machine.vitals),
        ]}
      />
      <div className="side:grid-cols-2 grid gap-4">
        <Panel aside={<Uptime uptime={uptime} />} title="State">
          <StripChart bars={bars} label="State over the last 24 hours" />
        </Panel>
        <LatencyPanel bands={bands} />
      </div>
      <h2 className="text-heading pt-4">Apps</h2>
      <section className={`${PANEL} @container p-4`}>
        <MachineHead controls={controls} machine={machine}>
          <div className="truncate">{t3Sentence(machine, now)}</div>
          <div className="text-nav text-muted mt-0.5 truncate">
            {osLabel(machine)} {machine.kind}
          </div>
        </MachineHead>
        <MachineNotice
          cloudflare={cloudflare}
          controls={controls}
          name={machine.name}
        />
      </section>
      <AppRows machine={machine} />
      <h2 className="text-heading pt-4">Setup</h2>
      <SetupSection hubKey={hubKey} key={machine.name} machine={machine} />
      {machine.runs === null ? null : (
        <>
          <h2 className="text-heading pt-4">Activity</h2>
          <Activity name={machine.name} now={now} runs={machine.runs} />
        </>
      )}
    </>
  );
};
