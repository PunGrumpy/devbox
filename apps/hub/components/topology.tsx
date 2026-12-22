import { useLayoutEffect, useRef, useState } from "react";

import { SystemMark } from "@/components/brand";
import { PANEL } from "@/components/frame";
import { HubLogo } from "@/components/icons";
import { NoneShown, ToolSearch } from "@/components/list";
import { StateMark } from "@/components/mark";
import { PageLink } from "@/components/page-link";
import { Clipped } from "@/components/popover";
import { countText, msText } from "@/lib/count";
import {
  isTailscaleOnly,
  latencyOf,
  STATE_LABEL,
  t3Answers,
} from "@/lib/machines";
import type { Machine, MachineKind } from "@/lib/machines";
import { hrefOf } from "@/lib/route";

const names = new Intl.Collator("en", { numeric: true });

const ANSWERING = {
  label: "Answering",
  color: "text-fg",
  dash: "none",
  branch: "after:border-solid",
};

const DISCOVERED = {
  label: "Tailscale only",
  color: "text-muted",
  dash: "1 5",
  branch: "after:border-dotted",
};

const SILENT = {
  label: "Not reporting",
  color: "text-muted",
  dash: "5 5",
  branch: "after:border-dashed",
};

const LEGEND = [ANSWERING, DISCOVERED, SILENT];

const peerOf = (machine: Machine) => {
  if (isTailscaleOnly(machine)) {
    return { machine, line: DISCOVERED, source: DISCOVERED.label };
  }

  if (machine.state === "online" && machine.daemon !== undefined) {
    return { machine, line: ANSWERING, source: "Daemon" };
  }

  if (machine.state === "online" && machine.spoke !== null) {
    return { machine, line: ANSWERING, source: "Daemon" };
  }

  if (t3Answers(machine)) {
    return { machine, line: ANSWERING, source: "T3 Code" };
  }

  return { machine, line: SILENT, source: SILENT.label };
};

type Peer = ReturnType<typeof peerOf>;

const machineLink = ({ host, name }: Machine) =>
  hrefOf({
    name,
    kind: "machine",
    tab: host === undefined ? "overview" : "network",
  });

const LOGO = <HubLogo className="size-9" />;
const HUB_TILE = `${PANEL} topology-center flex items-center justify-center text-sm font-heading`;

const HubNode = ({ local }: { local: Machine | undefined }) =>
  local === undefined ? (
    <div className={HUB_TILE}>{LOGO}devbox hub</div>
  ) : (
    <PageLink
      className={`${HUB_TILE} hover:border-muted`}
      href={machineLink(local)}
    >
      {LOGO}
      <span className="max-w-full min-w-0">
        <Clipped>{local.name}</Clipped>
        <span className="text-muted mt-1 block text-xs font-normal">
          <span className="@max-xl:hidden">devbox </span>hub
        </span>
      </span>
    </PageLink>
  );

const MachineNode = ({ peer: { machine, source, line } }: { peer: Peer }) => {
  const latency = latencyOf(machine);

  return (
    <li className={`topology-peer ${line.color} ${line.branch}`}>
      <PageLink
        className={`${PANEL} hover:border-line text-fg flex items-center gap-3 p-3 transition-colors duration-(--speed-quick)`}
        href={machineLink(machine)}
      >
        <SystemMark className="size-5" machine={machine} />
        <span className="min-w-0 flex-1">
          <Clipped className="text-sm font-medium">{machine.name}</Clipped>
          <span className="text-muted mt-1 flex items-center gap-2 text-xs">
            <span
              className={`${line.color} size-1.5 rounded-full bg-current`}
            />
            {source}
          </span>
        </span>
        <span className="text-muted flex shrink-0 flex-col items-end gap-1 text-xs tabular-nums">
          <span className="flex items-center gap-1">
            <StateMark state={machine.state} />
            {STATE_LABEL[machine.state]}
          </span>
          {latency === null ? null : msText(latency)}
        </span>
      </PageLink>
    </li>
  );
};

const DEVICES = {
  computer: "M-10-15h20v30h-20zM-5-10H5M-5-6H5M-5 8h.1M0 8h5",
  mac: "M-15-7Q-15-10-11-10H11Q15-10 15-7V6Q15 10 11 10H-11Q-15 10-15 6zM-15 2h30M-10 6h6m13 0h1",
  remote:
    "M-13-14h26v9h-26zM-13-2h26v9h-26zM-8-10h1m4 0h1M-8 2h1m4 0h1M0 7v6m-7 0H7",
  vm: "M0-15 14-7 0 1-14-7zM-14-7V7L0 15 14 7V-7M0 1v14M-7-11 7-3",
  windows: "M-15-12h30v20h-30zM0 8v5m-6 0H6M-15 3h30",
  wsl: "M-15-12h30v24h-30zM-15-6h30M-9-1l4 4-4 4M0 7h7",
} satisfies Record<MachineKind, string>;

const Device = ({ machine, line }: Peer) => (
  <span className="topology-device">
    <svg
      aria-hidden="true"
      fill="none"
      stroke="currentColor"
      strokeLinecap="round"
      strokeLinejoin="round"
      strokeWidth="1.75"
      viewBox="-80 -44 160 88"
    >
      <path
        d="M-80-13H-55Q-49-13-45-7L-43-4Q-40 0-34 0H-23M23 0H34Q40 0 43 4L45 7Q49 13 55 13H80"
        opacity=".3"
        strokeDasharray={line.dash}
      />
      <circle cx="-23" r="2" />
      <circle cx="23" r="2" />
      <path d={DEVICES[machine.kind]} />
    </svg>
  </span>
);

const SwitchTile = ({ peer, port }: { peer: Peer; port: number }) => {
  const { machine, line, source } = peer;
  const latency = latencyOf(machine);
  const outer = Math.abs(port) > 1;

  return (
    <li className={`topology-tile ${line.color}`} data-port={port}>
      <PageLink
        className={`${PANEL} text-fg block h-full p-2`}
        href={machineLink(machine)}
      >
        <Device {...peer} />
        <span className="topology-caption">
          <SystemMark className="h-lh w-4" machine={machine} />
          <span className="min-w-0">
            <Clipped className="text-sm font-medium">{machine.name}</Clipped>
            <span className="text-muted mt-1 flex flex-wrap items-center gap-x-2 text-xs tabular-nums">
              <span
                className={
                  machine.state === "offline" && line === SILENT
                    ? "@max-xl:sr-only"
                    : ""
                }
              >
                {source}
              </span>
              {latency === null ? null : <span>{msText(latency)}</span>}
              <span
                className={
                  machine.state === "online" && line === ANSWERING
                    ? "sr-only"
                    : ""
                }
              >
                {STATE_LABEL[machine.state]}
              </span>
            </span>
          </span>
        </span>
      </PageLink>
      <span className="topology-wire">
        <svg
          aria-hidden="true"
          fill="none"
          preserveAspectRatio="none"
          stroke="currentColor"
          strokeDasharray={line.dash}
          strokeLinecap="round"
          strokeWidth="1.6"
          viewBox="0 0 100 100"
        >
          <path
            d={
              outer
                ? "M0 0V45Q0 64 6 64H94Q100 64 100 83V100"
                : "M0 0V17Q0 36 18 36H82Q100 36 100 55V100"
            }
            vectorEffect="non-scaling-stroke"
          />
        </svg>
      </span>
    </li>
  );
};

const Bank = ({ peers }: { peers: readonly Peer[] }) => (
  <ul className="topology-bank">
    {peers.map((peer, index) => (
      <SwitchTile
        key={peer.machine.name}
        peer={peer}
        port={index - (peers.length - 1) / 2}
      />
    ))}
  </ul>
);

const Spine = ({ peers }: { peers: readonly Peer[] }) => {
  const rows = Math.ceil(peers.length / 2);

  return (
    <svg
      aria-hidden="true"
      className="topology-lines"
      fill="none"
      preserveAspectRatio="none"
      stroke="currentColor"
      strokeLinecap="round"
      strokeWidth="2"
      viewBox={`0 0 100 ${rows * 2}`}
    >
      <path
        className="text-muted"
        d={`M50 1 V${rows * 2 - 1}`}
        strokeWidth="1"
        vectorEffect="non-scaling-stroke"
      />
      {peers.map(({ line, machine }, index) => {
        const y = Math.floor(index / 2) * 2 + 1;

        return (
          <path
            className={line.color}
            d={`M0 ${y} H50`}
            key={machine.name}
            strokeDasharray={line.dash}
            transform={
              index % 2 === 0 ? undefined : "translate(100 0) scale(-1 1)"
            }
            vectorEffect="non-scaling-stroke"
          />
        );
      })}
    </svg>
  );
};

const MAX_SWITCH_PEERS = 8;

const ConnectionMap = ({
  local,
  peers,
}: {
  local: Machine | undefined;
  peers: readonly Peer[];
}) => {
  const hub = (
    <div className="topology-hub">
      <HubNode local={local} />
    </div>
  );

  if (peers.length > MAX_SWITCH_PEERS) {
    return (
      <div className="topology-map rounded-panel border-line border">
        {hub}
        <ul className="topology-nodes">
          {peers.map((peer) => (
            <MachineNode key={peer.machine.name} peer={peer} />
          ))}
        </ul>
        <Spine peers={peers} />
      </div>
    );
  }

  const split = Math.ceil(peers.length / 2);

  return (
    <div className="topology-switch">
      {hub}
      {split > 0 ? <Bank peers={peers.slice(0, split)} /> : null}
      {peers.length > split ? <Bank peers={peers.slice(split)} /> : null}
    </div>
  );
};

export const Topology = ({ machines }: { machines: readonly Machine[] }) => {
  const [query, setQuery] = useState("");
  const figure = useRef<HTMLElement>(null);
  const focused = useRef<HTMLAnchorElement | null>(null);

  useLayoutEffect(() => {
    const link = focused.current;

    if (link !== null && !link.isConnected) {
      focused.current = null;

      if (document.activeElement === document.body) {
        const links = figure.current?.querySelectorAll("a") ?? [];
        [...links].find((next) => next.hash === link.hash)?.focus();
      }
    }
  });

  const wanted = query.trim().toLocaleLowerCase("en");
  const local = machines.find((machine) => machine.here);

  const matches = (machine: Machine) =>
    machine.name.toLocaleLowerCase("en").includes(wanted);

  const peers = machines
    .flatMap((machine) =>
      machine === local || !matches(machine) ? [] : [peerOf(machine)]
    )
    .toSorted(
      (a, b) =>
        names.compare(a.machine.name, b.machine.name) ||
        a.machine.name.localeCompare(b.machine.name, "en")
    );

  const empty = peers.length === 0 && !(local && matches(local));

  return (
    <figure
      className="@container"
      onBlurCapture={() => {
        focused.current = null;
      }}
      onFocusCapture={({ target }) => {
        focused.current = target instanceof HTMLAnchorElement ? target : null;
      }}
      ref={figure}
    >
      <figcaption className="mb-6 flex flex-wrap items-center justify-between gap-3">
        <h2 className="font-heading text-lg">Hub connections</h2>
        <div className="text-muted flex flex-wrap gap-x-4 gap-y-2 text-xs tabular-nums @max-xl:order-last @max-xl:w-full @max-xl:gap-x-2">
          {LEGEND.map((line) => (
            <span className="flex items-center gap-2" key={line.label}>
              <svg
                aria-hidden="true"
                className={`${line.color} @max-xl:w-3`}
                height="4"
                width="22"
              >
                <path
                  d="M1 2H21"
                  stroke="currentColor"
                  strokeDasharray={line.dash}
                  strokeLinecap="round"
                  strokeWidth="2"
                />
              </svg>
              {`${countText(peers.filter((peer) => peer.line === line).length)} ${line.label}`}
            </span>
          ))}
        </div>
        <ToolSearch label="Search machines" onChange={setQuery} value={query} />
      </figcaption>
      {empty ? (
        <NoneShown
          onClear={() => {
            setQuery("");
          }}
          query={query}
          searched="machine’s name"
        />
      ) : (
        <ConnectionMap local={local} peers={peers} />
      )}
    </figure>
  );
};
