"use client";

import type { PropsWithChildren } from "react";

import { Latency } from "@/components/latency";
import {
  Badge,
  MachineHead,
  MachineNote,
  MachineNotice,
  useMachineControls,
} from "@/components/machine-card";
import type { MachineDetailProps } from "@/components/machine-card";
import { Strip } from "@/components/strip";
import { Meters } from "@/components/vitals";
import { osLabel, t3Sentence } from "@/lib/machines";
import { hrefOf } from "@/lib/route";

const Chevron = () => (
  <svg
    aria-hidden="true"
    className="ml-[0.1em] inline-block size-[0.85em] align-[-0.08em]"
    fill="none"
    stroke="currentColor"
    strokeLinecap="round"
    strokeLinejoin="round"
    strokeWidth="2"
    viewBox="0 0 24 24"
  >
    <path d="M9 5l7 7-7 7" />
  </svg>
);

interface PanelProps extends PropsWithChildren {
  className?: string;
  title: string;
}

const Panel = ({ children, className = "", title }: PanelProps) => (
  <section className={`edge squircle rounded-card @container p-4 ${className}`}>
    <h2 className="text-nav text-label">{title}</h2>
    {children}
  </section>
);

export const MachineView = ({
  bars,
  cloudflare = null,
  day,
  hubKey = null,
  latency,
  latest = null,
  machine,
  now,
}: MachineDetailProps) => {
  const controls = useMachineControls(machine, latest, cloudflare);

  return (
    <>
      <h1 className="text-title side:before:inline-block side:before:h-12 max-w-(--measure) pb-2 before:content-['']">
        <a
          className="text-muted hover:text-ink transition-[color] duration-100"
          href={hrefOf({ kind: "fleet" })}
        >
          Machines
          <Chevron />
        </a>{" "}
        {machine.name}
      </h1>
      <p className="text-soft mt-4 max-w-(--measure)">
        <MachineNote
          cloudflare={cloudflare}
          day={day}
          hubKey={hubKey}
          latest={latest}
          machine={machine}
          now={now}
        />
      </p>
      <div className="docs:grid-cols-2 mt-10 grid gap-4">
        <div className="edge squircle rounded-card docs:col-span-2 @container p-4">
          <MachineHead controls={controls} machine={machine}>
            <div className="flex min-w-0 items-center gap-2">
              <span className="truncate">{t3Sentence(machine, now)}</span>
              {machine.here ? <Badge>this machine</Badge> : null}
            </div>
            <div className="text-nav text-muted mt-0.5 truncate">
              {osLabel(machine)} {machine.kind}
            </div>
          </MachineHead>
          <MachineNotice
            cloudflare={cloudflare}
            controls={controls}
            name={machine.name}
          />
        </div>
        <Panel title="Last 24 hours">
          <Strip bars={bars} />
        </Panel>
        <Panel title="Latency">
          {latency.percentiles === null ? (
            <p className="text-nav text-muted mt-4">
              No answer from T3 Code in the last 24 hours.
            </p>
          ) : (
            <Latency {...latency} />
          )}
        </Panel>
        <Panel className="docs:col-span-2" title="Vitals">
          {machine.vitals === null ? (
            <p className="text-nav text-muted mt-4">
              This machine has not reported its load, memory or disk.
            </p>
          ) : (
            <Meters vitals={machine.vitals} />
          )}
        </Panel>
      </div>
    </>
  );
};
