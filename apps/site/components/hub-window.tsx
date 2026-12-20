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
  const [phase, setPhase] = useState<Phase>("before");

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
  <aside className="border-edge flex w-12 shrink-0 flex-col border-r py-4 md:w-[212px] md:px-3">
    <p className="text-mock text-fg hidden px-2 font-medium md:block">hub</p>
    <ul className="mt-1 hidden flex-col gap-0.5 px-0 md:mt-4 md:flex">
      {["Home", "Machines", "Activity"].map((item) => (
        <li
          className={`text-mock rounded-lg px-2 py-1.5 ${item === "Machines" ? "text-fg" : "text-fg-2"}`}
          key={item}
        >
          {item}
        </li>
      ))}
    </ul>
    <p className="text-tiny text-fg-2 mt-6 hidden px-2 font-medium md:block">
      Machines
    </p>
    <ul className="mt-2 flex flex-col items-center gap-1 md:items-stretch">
      {MACHINES.map(({ name, state }) => (
        <li
          className={`flex items-center gap-2.5 rounded-lg p-2 md:px-2 md:py-1.5 ${name === "edge-7" ? "bg-edge-strong" : ""}`}
          key={name}
        >
          <Dot state={state} />
          <span
            className={`text-mock hidden md:inline ${name === "edge-7" ? "text-fg" : "text-fg-2"}`}
          >
            {name}
          </span>
        </li>
      ))}
    </ul>
  </aside>
);

const Row = ({ children, label }: { children: ReactNode; label: string }) => (
  <div className="border-edge flex flex-col gap-2 border-t py-3 md:flex-row md:items-start md:gap-4">
    <span className="text-tiny text-fg-2 w-16 shrink-0 font-medium md:pt-1.5">
      {label}
    </span>
    <div className="flex flex-wrap gap-1.5">{children}</div>
  </div>
);

const Setup = ({ phase }: { phase: Phase }) => {
  const ticked = reached(phase, "ticked");
  const applied = reached(phase, "running");
  const installed = reached(phase, "finished");

  return (
    <section className="min-w-0">
      <div className="flex items-center justify-between">
        <p className="text-mock text-fg font-medium">Setup</p>
        <span
          className={`text-tiny rounded-full px-3 py-1.5 font-medium transition-colors duration-200 ${ticked && !applied ? "bg-fg text-page" : "text-fg-2 shadow-[inset_0_0_0_1px_var(--color-ring)]"}`}
        >
          Apply
        </span>
      </div>
      <div className="mt-3">
        <Row label="Agents">
          <Chip>Claude Code</Chip>
          <Chip>Codex</Chip>
        </Row>
        <Row label="Apps">
          <Chip>T3 Code</Chip>
          <Chip>herdr</Chip>
          <Chip
            className={`transition-colors duration-200 ${ticked ? "" : "text-fg-2"} ${installed ? "" : "border-dashed"}`}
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
  <div className="flex items-start gap-3 py-2.5">
    <span className="mt-1.5">
      {state === "running" ? (
        <span className="bg-accent block size-2 animate-[working_1.2s_ease-in-out_infinite] rounded-full" />
      ) : (
        <Dot state="ok" />
      )}
    </span>
    <div className="min-w-0 flex-1">
      <p className="text-mock text-fg md:truncate">{title}</p>
      <p className="text-tiny text-fg-2 mt-0.5">{detail}</p>
    </div>
    <span
      className={`text-tiny shrink-0 ${state === "running" ? "text-accent" : "text-fg-2"}`}
    >
      {state === "running" ? "Running" : when}
    </span>
  </div>
);

const Activity = ({ phase }: { phase: Phase }) => (
  <section className="min-w-0">
    <p className="text-mock text-fg font-medium">Activity</p>
    <div className="divide-edge mt-3 divide-y">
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
      <Run
        detail="Added Go and Rust"
        state="finished"
        title="Changed agents, apps, tools and skills"
        when="Yesterday"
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
      className="bg-card rounded-card p-2 md:p-3"
      data-phase={phase}
    >
      <div className="bg-page rounded-shell border-edge flex overflow-hidden border md:h-[536px]">
        <Sidebar />
        <div className="min-w-0 flex-1 overflow-hidden p-4 md:p-7">
          <div className="flex flex-wrap items-center gap-x-3 gap-y-1">
            <p className="text-[17px] font-medium tracking-[-0.01em] md:text-[20px]">
              edge-7
            </p>
            <span className="text-tiny text-fg-2 inline-flex items-center gap-1.5">
              <Dot state="ok" /> Online
            </span>
          </div>
          <p className="text-tiny text-fg-2 mt-1.5 flex flex-wrap gap-x-1">
            {IDENTITY.map((part, index) => (
              <span className="whitespace-nowrap" key={part}>
                {index === 0 ? part : `· ${part}`}
              </span>
            ))}
          </p>
          <dl className="mt-5 grid grid-cols-3 gap-3 md:max-w-[520px]">
            {VITALS.map(({ label, value }) => (
              <div
                className="md:bg-raised md:rounded-panel md:border-edge md:border md:px-4 md:py-3"
                key={label}
              >
                <dt className="text-tiny text-fg-2">{label}</dt>
                <dd className="text-mock text-fg mt-1 font-medium">{value}</dd>
              </div>
            ))}
          </dl>
          <div className="mt-6 grid gap-6 lg:grid-cols-[minmax(0,1.15fr)_minmax(0,1fr)] lg:gap-8">
            <Setup phase={phase} />
            <Activity phase={phase} />
          </div>
        </div>
      </div>
    </div>
  );
};
