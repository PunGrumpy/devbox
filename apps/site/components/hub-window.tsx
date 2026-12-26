"use client";

import { useEffect, useState } from "react";

import { Dot } from "@/components/mock";
import type { State } from "@/components/mock";
import { APPLY, LINES, MADE } from "@/lib/blueprint";
import { useReducedMotion } from "@/lib/motion";
import { RESTING, phaseAt, reached } from "@/lib/sequence";
import type { Phase } from "@/lib/sequence";

interface Listed {
  readonly about: string;
  readonly cpu: string;
  readonly disk: string;
  readonly held: string;
  readonly memory: string;
  readonly name: string;
  readonly state: State;
}

const MADE_HERE: Listed = {
  about: "Ubuntu 24.04 · VM · 2 cores · 4 GiB",
  cpu: "3%",
  disk: "5%",
  held: "1m",
  memory: "11%",
  name: "edge-7",
  state: "ok",
};

const MACHINES: readonly Listed[] = [
  {
    about: "Debian 13 · VM · 4 cores · 8 GiB",
    cpu: "14%",
    disk: "51%",
    held: "12d",
    memory: "39%",
    name: "edge-8",
    state: "ok",
  },
  {
    about: "Fedora 43 · Computer · 16 cores · 64 GiB",
    cpu: "22%",
    disk: "86%",
    held: "4d",
    memory: "48%",
    name: "lab-3",
    state: "warn",
  },
  {
    about: "Ubuntu 24.04 · VM · 8 cores · 16 GiB",
    cpu: "31%",
    disk: "44%",
    held: "21d",
    memory: "57%",
    name: "core-4",
    state: "ok",
  },
  {
    about: "Debian 12 · Box · 2 cores · 4 GiB",
    cpu: "6%",
    disk: "18%",
    held: "9h",
    memory: "27%",
    name: "upstash-a1",
    state: "ok",
  },
  {
    about: "Arch Linux · Computer · 8 cores · 32 GiB",
    cpu: "9%",
    disk: "63%",
    held: "2d",
    memory: "35%",
    name: "desk-2",
    state: "ok",
  },
  {
    about: "Debian 13 · VM · 2 cores · 4 GiB",
    cpu: "4%",
    disk: "29%",
    held: "33d",
    memory: "24%",
    name: "node-8",
    state: "ok",
  },
];

const VITALS = [
  { key: "cpu", label: "CPU" },
  { key: "memory", label: "Memory" },
  { key: "disk", label: "Disk" },
  { key: "held", label: "Online" },
] as const;

const SEEN = {
  cpu: "",
  disk: "hidden min-[30rem]:block",
  held: "",
  memory: "hidden min-[30rem]:block",
} as const;

const TICK_MS = 100;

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

const TONE = {
  key: "text-muted",
  mark: "text-muted",
  value: "text-fg",
} as const;

const DEPTH = { 0: "", 1: "pl-4", 2: "pl-8" } as const;

const Blueprint = () => (
  <div className="p-4 max-[22rem]:px-3">
    {LINES.map(({ depth, pieces }) => (
      <p
        className={`whitespace-pre ${DEPTH[depth]}`}
        key={`${depth} ${pieces.map(([text]) => text).join("")}`}
      >
        {pieces.map(([text, tone]) => (
          <span className={TONE[tone]} key={text}>
            {text}
          </span>
        ))}
      </p>
    ))}
  </div>
);

const SAID = "transition-opacity duration-200";

const Terminal = ({ phase }: { phase: Phase }) => {
  const typed = reached(phase, "typing");
  const making = reached(phase, "making");
  const made = reached(phase, "made");

  return (
    <div className="border-line border-t p-4 max-[22rem]:px-3">
      <p className="flex items-center">
        <span className="text-muted">$&nbsp;</span>
        <span
          className={`overflow-hidden whitespace-pre ${typed ? "" : "max-w-0"} ${phase === "typing" ? "animate-[typed_1500ms_steps(34)_both]" : ""}`}
        >
          {APPLY}
        </span>
        <span className={`bg-fg ml-px h-4 w-2 ${made ? "hidden" : ""}`} />
      </p>
      <p className={`text-muted ${SAID} ${making ? "" : "opacity-0"}`}>
        hcloud_server.machine: Creating...
      </p>
      <p className={`text-fg ${SAID} ${made ? "" : "opacity-0"}`}>
        {`> Success! ${MADE}`}
      </p>
    </div>
  );
};

const Making = ({ phase }: { phase: Phase }) => (
  <div className="bg-page rounded-panel border-line wide:absolute wide:top-12 wide:left-0 wide:w-[408px] wide:shadow-2xl relative z-10 overflow-hidden border">
    <p className="border-line text-fg flex h-10 items-center border-b px-4 text-sm font-medium max-[22rem]:px-3">
      edge-7.json
    </p>
    <div className="font-mono text-xs leading-5">
      <Blueprint />
      <Terminal phase={phase} />
    </div>
  </div>
);

const Heads = () => (
  <div className="text-muted flex items-center gap-4 pb-2 text-xs md:gap-6">
    <span className="min-w-0 flex-1" />
    {VITALS.map(({ key, label }) => (
      <span className={`w-12 shrink-0 ${SEEN[key]}`} key={key}>
        {label}
      </span>
    ))}
  </div>
);

interface RowProps {
  known: boolean;
  lead?: boolean;
  machine: Listed;
}

const Row = ({ known, lead = false, machine }: RowProps) => (
  <div className="flex items-center gap-4 py-3 md:gap-6">
    <div className="min-w-0 flex-1">
      <p className="text-fg flex items-center gap-2 text-sm font-medium">
        <Dot state={machine.state} />
        {machine.name}
      </p>
      <p className="text-muted mt-1 truncate pl-4 text-xs">{machine.about}</p>
    </div>
    {VITALS.map(({ key }) => (
      <span
        className={`w-12 shrink-0 text-xs tabular-nums transition-opacity duration-500 ${lead ? "text-fg font-medium" : "text-muted"} ${known ? "" : "opacity-0"} ${SEEN[key]}`}
        key={key}
      >
        {machine[key]}
      </span>
    ))}
  </div>
);

const Hub = ({ phase }: { phase: Phase }) => {
  const joined = reached(phase, "joined");

  return (
    <div className="bg-surface rounded-panel border-line wide:ml-auto wide:flex wide:h-[540px] wide:w-[calc(100%-200px)] wide:mask-b-from-60% -mt-3 h-[472px] overflow-hidden border mask-b-from-50%">
      <div className="border-line wide:block hidden w-52 shrink-0 border-r p-4">
        <p className="text-fg text-sm font-medium">hub</p>
      </div>
      <div className="wide:p-6 wide:pt-4 min-w-0 flex-1 p-4 pt-8">
        <div className="flex items-baseline justify-between">
          <p className="text-fg text-lg font-medium">Machines</p>
          <p className="text-muted text-xs tabular-nums">
            {`${MACHINES.length + (joined ? 1 : 0)} online`}
          </p>
        </div>
        <div className="mt-4">
          <Heads />
          <div
            className={`grid transition-[grid-template-rows,opacity] duration-500 ease-(--ease-rise) ${joined ? "grid-rows-[1fr]" : "grid-rows-[0fr] opacity-0"}`}
          >
            <div className="-mx-3 flex min-h-0 flex-col justify-end overflow-hidden px-3">
              <div className="bg-fg/5 rounded-chip -mx-3 px-3">
                <Row
                  known={reached(phase, "finished")}
                  lead
                  machine={MADE_HERE}
                />
              </div>
            </div>
          </div>
          <div className="divide-line divide-y">
            {MACHINES.map((machine) => (
              <Row key={machine.name} known machine={machine} />
            ))}
          </div>
        </div>
      </div>
    </div>
  );
};

/**
 * A machine made from a file, drawn in code: the blueprint and the command that makes it, in front
 * of the hub that lists it once it has joined. It is decoration for sight, so the hero says in
 * words what it shows.
 */
export const HubWindow = () => {
  const phase = usePhase();

  return (
    <div
      aria-hidden="true"
      className="relative max-[22rem]:-mx-3"
      data-mock
      data-phase={phase}
    >
      <Making phase={phase} />
      <Hub phase={phase} />
    </div>
  );
};
