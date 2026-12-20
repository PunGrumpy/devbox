"use client";

import { useEffect, useState } from "react";
import type { ReactNode } from "react";

import { Chip, Dot, Tick } from "@/components/mock";
import type { State } from "@/components/mock";
import { useReducedMotion } from "@/lib/motion";
import { RESTING, phaseAt, reached } from "@/lib/sequence";
import type { Phase } from "@/lib/sequence";

const MACHINES: readonly { kind: string; name: string; state: State }[] = [
  { kind: "vm", name: "edge-7", state: "ok" },
  { kind: "vm", name: "edge-8", state: "ok" },
  { kind: "computer", name: "lab-3", state: "warn" },
  { kind: "vm", name: "upstash-a1", state: "ok" },
  { kind: "vm", name: "desk-2", state: "bad" },
];

const IDENTITY = [
  "vm",
  "Ubuntu 24.04",
  "4 cores",
  "edge-7.tail1234.ts.net",
] as const;

const VITALS = [
  { label: "CPU", value: "14%" },
  { label: "Memory", value: "3.1 of 8 GB" },
  { label: "Disk", value: "41 of 80 GB" },
] as const;

const RISE = "animate-[rise_360ms_var(--ease-rise)_both]";

const TICK_MS = 200;

const leaveAsIs = () => null;

const usePhase = () => {
  const still = useReducedMotion();
  const [phase, setPhase] = useState<Phase>(RESTING);

  useEffect(() => {
    if (still) {
      return leaveAsIs;
    }

    const start = performance.now();

    const tick = setInterval(() => {
      setPhase(phaseAt(performance.now() - start));
    }, TICK_MS);

    return () => {
      clearInterval(tick);
    };
  }, [still]);

  return still ? RESTING : phase;
};

const Sidebar = () => (
  <aside className="border-line flex w-12 shrink-0 flex-col border-r py-4 md:w-52 md:px-3">
    <p className="text-fg hidden px-2 text-sm font-medium md:block">hub</p>
    <ul className="flex flex-col items-center gap-1 md:mt-4 md:items-stretch">
      {MACHINES.map(({ name, state }) => (
        <li
          className={`rounded-chip flex items-center gap-3 p-2 ${name === "edge-7" ? "bg-surface" : ""}`}
          key={name}
        >
          <Dot state={state} />
          <span
            className={`hidden text-sm md:inline ${name === "edge-7" ? "text-fg" : "text-muted"}`}
          >
            {name}
          </span>
        </li>
      ))}
    </ul>
  </aside>
);

const Row = ({ children, label }: { children: ReactNode; label: string }) => (
  <div className="border-line flex items-start gap-4 border-t py-3">
    <span className="text-muted w-12 shrink-0 pt-1 text-xs font-medium md:w-16">
      {label}
    </span>
    <div className="flex flex-wrap gap-2">{children}</div>
  </div>
);

const Setup = ({ phase }: { phase: Phase }) => {
  const ticked = reached(phase, "ticked");
  const applied = reached(phase, "running");
  const installed = reached(phase, "finished");

  return (
    <section className="min-w-0">
      <div className="flex h-8 items-center justify-between">
        <p className="text-fg text-sm font-medium">Setup</p>
        <span
          className={`flex h-7 w-16 items-center justify-center rounded-full text-xs font-medium transition-colors duration-200 ${ticked && !applied ? "bg-fg text-page" : "text-muted ring-line ring-1 ring-inset"}`}
        >
          Apply
        </span>
      </div>
      <div className="mt-2">
        <Row label="Agents">
          <Chip>Claude Code</Chip>
          <Chip>Codex</Chip>
        </Row>
        <Row label="Apps">
          <Chip>T3 Code</Chip>
          <Chip>herdr</Chip>
          <Chip
            className={`transition-colors duration-200 ${ticked ? "" : "text-muted"} ${installed ? "" : "border-dashed"}`}
          >
            <Tick on={ticked} />
            Board
          </Chip>
        </Row>
        <Row label="Tools">
          <Chip>Go</Chip>
          <Chip>Rust</Chip>
          <Chip>Node.js</Chip>
        </Row>
        <Row label="Skills">
          <Chip>vercel/turborepo</Chip>
        </Row>
      </div>
    </section>
  );
};

const Run = ({
  detail,
  state,
  title,
  when,
}: {
  detail: string;
  state: "running" | "finished";
  title: string;
  when: string;
}) => (
  <div className="flex items-start gap-3 py-3">
    <span className="flex h-5 items-center">
      {state === "running" ? (
        <span className="bg-fg block size-2 animate-[working_1.2s_ease-in-out_infinite] rounded-full" />
      ) : (
        <Dot state="ok" />
      )}
    </span>
    <div className="min-w-0 flex-1">
      <p className="text-fg truncate text-sm">{title}</p>
      <p className="text-muted mt-1 text-xs">{detail}</p>
    </div>
    <span
      className={`w-16 shrink-0 text-right text-xs leading-5 ${state === "running" ? "text-fg" : "text-muted"}`}
    >
      {state === "running" ? "Running" : when}
    </span>
  </div>
);

const Activity = ({ phase }: { phase: Phase }) => (
  <section className="min-w-0">
    <p className="text-fg flex h-8 items-center text-sm font-medium">
      Activity
    </p>
    <div className="divide-line mt-2 divide-y">
      <div
        className={reached(phase, "running") ? RISE : "invisible"}
        key={reached(phase, "running") ? "shown" : "waiting"}
      >
        <Run
          detail="Added Board"
          state={reached(phase, "finished") ? "finished" : "running"}
          title="Changed agents, apps, tools and skills"
          when="Finished"
        />
      </div>
      <Run
        detail="devbox, mise, tools and T3 Code"
        state="finished"
        title="Updated T3 Code"
        when="2 h ago"
      />
    </div>
  </section>
);

/**
 * The hub, drawn in code: the machines down the side and one machine's page beside them. It is
 * decoration for sight, so the hero says in words what it shows.
 */
export const HubWindow = () => {
  const phase = usePhase();

  return (
    <div
      aria-hidden="true"
      className="bg-surface rounded-card p-2 md:p-3"
      data-mock
      data-phase={phase}
    >
      <div className="bg-page rounded-panel border-line flex overflow-hidden border">
        <Sidebar />
        <div className="min-w-0 flex-1 p-4 md:p-8">
          <div className="flex flex-wrap items-center gap-x-3 gap-y-1">
            <p className="text-lg font-medium">edge-7</p>
            <span className="text-muted inline-flex items-center gap-2 text-xs">
              <Dot state="ok" /> Online
            </span>
          </div>
          <p className="text-muted mt-2 flex flex-wrap gap-x-1 text-xs">
            {IDENTITY.map((part, index) => (
              <span className="whitespace-nowrap" key={part}>
                {index === 0 ? part : `· ${part}`}
              </span>
            ))}
          </p>
          <dl className="mt-6 grid grid-cols-3 gap-3 md:max-w-lg">
            {VITALS.map(({ label, value }) => (
              <div
                className="md:rounded-panel md:border-line md:border md:px-4 md:py-3"
                key={label}
              >
                <dt className="text-muted text-xs">{label}</dt>
                <dd className="text-fg mt-1 text-xs font-medium whitespace-nowrap tabular-nums md:text-sm">
                  {value}
                </dd>
              </div>
            ))}
          </dl>
          <div className="mt-8 grid gap-6 lg:grid-cols-[minmax(0,1.15fr)_minmax(0,1fr)] lg:gap-8">
            <Setup phase={phase} />
            <Activity phase={phase} />
          </div>
        </div>
      </div>
    </div>
  );
};
