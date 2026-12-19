import { SystemMark } from "@/components/brand";
import { PANEL } from "@/components/frame";
import { HubLogo } from "@/components/icons";
import { StateMark } from "@/components/mark";
import { PageLink } from "@/components/page-link";
import { Clipped } from "@/components/popover";
import { countText } from "@/lib/count";
import {
  isTailscaleOnly,
  latencyOf,
  STATE_LABEL,
  t3Answers,
} from "@/lib/machines";
import type { Machine } from "@/lib/machines";
import { hrefOf } from "@/lib/route";

const names = new Intl.Collator("en", { numeric: true });

const ANSWERING = {
  label: "Answering",
  color: "text-accent",
  dash: "none",
  branch: "after:border-solid",
};

const DISCOVERED = {
  label: "Tailscale only",
  color: "text-info",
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
    return { machine, line: ANSWERING, source: "devboxd" };
  }

  if (machine.state === "online" && machine.spoke !== null) {
    return { machine, line: ANSWERING, source: "Spoke" };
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
const HUB_TILE = `${PANEL} flex items-center gap-3 p-3 text-nav font-medium shadow-sm`;

const HubNode = ({ local }: { local: Machine | undefined }) =>
  local === undefined ? (
    <div className={HUB_TILE}>{LOGO}devbox Hub</div>
  ) : (
    <PageLink
      className={`${HUB_TILE} hover:border-muted`}
      href={machineLink(local)}
    >
      {LOGO}
      <span className="min-w-0">
        <Clipped>{local.name}</Clipped>
        <span className="text-soft mt-1 block text-xs font-normal">Hub</span>
      </span>
    </PageLink>
  );

const MachineNode = ({ peer: { machine, source, line } }: { peer: Peer }) => {
  const latency = latencyOf(machine);

  return (
    <li className={`topology-peer ${line.color} ${line.branch}`}>
      <PageLink
        className={`${PANEL} hover:border-muted text-ink flex items-center gap-2.5 p-3 shadow-xs`}
        href={machineLink(machine)}
      >
        <SystemMark className="size-5" machine={machine} />
        <span className="min-w-0 flex-1">
          <Clipped className="text-nav font-medium">{machine.name}</Clipped>
          <span className="text-soft mt-1 flex items-center gap-1.5 text-xs">
            <span
              className={`${line.color} size-1.5 rounded-full bg-current`}
            />
            {source}
          </span>
        </span>
        <span className="text-soft flex shrink-0 flex-col items-end gap-1 text-xs tabular-nums">
          <span className="flex items-center gap-1">
            <StateMark state={machine.state} />
            {STATE_LABEL[machine.state]}
          </span>
          {latency === null ? null : `${latency} ms`}
        </span>
      </PageLink>
    </li>
  );
};

const Connections = ({
  peers,
  spine,
}: {
  peers: readonly Peer[];
  spine: boolean;
}) => {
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
      {spine ? (
        <path
          className="text-muted"
          d={`M50 1 V${rows * 2 - 1}`}
          strokeWidth="1"
          vectorEffect="non-scaling-stroke"
        />
      ) : null}
      {peers.map(({ line, machine }, index) => {
        const y = Math.floor(index / 2) * 2 + 1;

        return (
          <path
            className={line.color}
            d={spine ? `M0 ${y} H50` : `M0 ${y} C20 ${y} 12 ${rows} 50 ${rows}`}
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

const MAX_FAN_ROWS = 6;

export const Topology = ({ machines }: { machines: readonly Machine[] }) => {
  const local = machines.find((machine) => machine.here);

  const peers = machines
    .flatMap((machine) => (machine === local ? [] : [peerOf(machine)]))
    .toSorted((a, b) => names.compare(a.machine.name, b.machine.name));

  const spine = peers.length > MAX_FAN_ROWS * 2;

  return (
    <figure className="@container">
      <figcaption className="mb-4 flex flex-wrap items-center justify-between gap-3">
        <h2 className="text-heading font-medium">
          Hub connections{" "}
          <span className="text-soft text-nav ml-1 font-normal tabular-nums">
            {`${countText(machines.length)} ${machines.length === 1 ? "machine" : "machines"}`}
          </span>
        </h2>
        <div className="text-soft flex flex-wrap gap-x-4 gap-y-2 text-xs">
          {LEGEND.map(({ color, dash, label }) => (
            <span className="flex items-center gap-1.5" key={label}>
              <svg aria-hidden="true" className={color} height="4" width="22">
                <path
                  d="M1 2H21"
                  stroke="currentColor"
                  strokeDasharray={dash}
                  strokeLinecap="round"
                  strokeWidth="2"
                />
              </svg>
              {label}
            </span>
          ))}
        </div>
      </figcaption>
      <div className="topology-map rounded-panel border-rule border">
        <div className="topology-hub" data-spine={spine}>
          <HubNode local={local} />
        </div>
        {peers.length === 0 ? null : (
          <>
            <ul className="topology-nodes">
              {peers.map((peer) => (
                <MachineNode key={peer.machine.name} peer={peer} />
              ))}
            </ul>
            <Connections peers={peers} spine={spine} />
          </>
        )}
      </div>
    </figure>
  );
};
