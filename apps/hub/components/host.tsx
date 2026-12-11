"use client";

import { Meter, MeterIndicator, MeterTrack } from "@ui-sdk/react/meter";
import { useId, useState } from "react";

import {
  ActionButton,
  ActionNotice,
  useMachineAction,
} from "@/components/actions";
import { BrandTile } from "@/components/brand";
import { Command } from "@/components/command";
import { CARD, EmptyCard, PANEL, Panel, Section } from "@/components/frame";
import { GaugeCell } from "@/components/gauge";
import { ChevronIcon } from "@/components/icons";
import { SeverityMark } from "@/components/mark";
import { PageLink } from "@/components/page-link";
import { Clipped } from "@/components/popover";
import { Stats } from "@/components/stats";
import { FrameTable, Notice, TabSection } from "@/components/tab-parts";
import { serviceBrand } from "@/lib/brands";
import { cpuGauge, cpuText } from "@/lib/gauge";
import {
  allowedOps,
  BUSIEST,
  countWords,
  DAEMON_README,
  disksOf,
  ENROLL_CAVEAT,
  enrollAgain,
  enrollCommand,
  formatMemory,
  glanceOf,
  nextProcessSort,
  opsWith,
  PROCESS_COLUMNS,
  sortPorts,
  sortProcesses,
  staleNote,
  swapOf,
  updatesOf,
  updatesQuestion,
  UPDATES_UNIT,
  withheldOf,
  withheldSentence,
} from "@/lib/host";
import type {
  DaemonHub,
  DiskRow,
  ProcessSort,
  RootOp,
  UpdatesView,
} from "@/lib/host";
import type { Host, Level, Machine } from "@/lib/machines";
import { hrefOf } from "@/lib/route";
import { listedSockets } from "@/lib/services";
import type { Stat } from "@/lib/uptime";

const FILL = {
  high: "bg-destructive",
  ok: "bg-soft",
  warning: "bg-accent",
} satisfies Record<Level, string>;

const README_LINK =
  "text-ink decoration-rule underline underline-offset-4 hover:decoration-current";

/**
 * What a host tab says for a machine whose devboxd has sent nothing: that it does not run devboxd
 * yet, and where the README says how to install it.
 */
export const NoDaemon = ({ name }: { name: string }) => (
  <EmptyCard>
    {`${name} does not run devboxd yet, so the hub has no services, processes, ports or updates for it. `}
    <a
      className={README_LINK}
      href={DAEMON_README}
      rel="noreferrer"
      target="_blank"
    >
      Install devboxd as root
    </a>
    {" to see them here."}
  </EmptyCard>
);

/** Over a host on an offline machine or one devboxd has stopped sending: when the hub received it, since every number in it is that old. */
export const StaleNote = ({
  machine,
  now,
}: {
  machine: Machine;
  now: number;
}) => {
  const note = staleNote(machine, now);

  return note === null ? null : (
    <p className="text-nav text-soft flex items-center gap-2 leading-normal">
      <SeverityMark severity="warning" />
      {note}
    </p>
  );
};

const FLAG = /(?<flag>--ops [a-z,-]+|--[a-z]+)/u;

const Flagged = ({ text }: { text: string }) =>
  text.split(FLAG).map((part, index) =>
    index % 2 === 1 ? (
      <span className="font-mono text-[0.8125rem] whitespace-nowrap" key={part}>
        {part}
      </span>
    ) : (
      part
    )
  );

/**
 * What a host tab says where the hub would refuse every one of `ops` on the machine, in place of
 * the controls it would offer: why, as {@link withheldOf} finds it, and what root on the machine
 * does about it where it can. That is the whole `devboxd enroll` when the page knows `hub`, and
 * otherwise which flag to add, since `enroll` keeps only the flags it is given. Nothing where the
 * hub would take one of them.
 */
export const OpsNote = ({
  hub,
  machine,
  ops,
}: {
  hub: DaemonHub | null;
  machine: Machine;
  ops: readonly RootOp[];
}) => {
  const withheld = withheldOf(machine, ops);

  if (withheld === null || withheld.why === "no-daemon") {
    return null;
  }

  const wanted = opsWith(machine, ops);
  const again = enrollAgain(machine.name, withheld, wanted);

  const command =
    again === null ? null : enrollCommand(hub, machine.name, wanted);

  if (command !== null) {
    return (
      <div className="text-nav text-muted flex flex-col gap-2 leading-normal">
        <p>{`${withheldSentence(machine.name, withheld)} Root on ${machine.name} runs:`}</p>
        <Command selected={0} texts={[command]} />
        <p>
          <Flagged text={ENROLL_CAVEAT} />
        </p>
      </div>
    );
  }

  return (
    <p className="text-nav text-muted leading-normal">
      {withheldSentence(machine.name, withheld)}
      {again === null ? null : (
        <>
          {" "}
          <Flagged text={again} />{" "}
          <a
            className={README_LINK}
            href={DAEMON_README}
            rel="noreferrer"
            target="_blank"
          >
            How to run devboxd enroll
          </a>
        </>
      )}
    </p>
  );
};

const Bar = ({
  fill,
  label,
  level,
}: {
  fill: number;
  label: string;
  level: Level;
}) => (
  <Meter aria-label={label} getValueLabel={() => label} value={fill}>
    <MeterTrack className="ticks bg-rule relative h-4">
      <MeterIndicator className={`absolute inset-y-0 ${FILL[level]}`} />
    </MeterTrack>
  </Meter>
);

const DiskLine = ({ detail, meter, mount }: DiskRow) => (
  <li className="border-rule-half grid gap-2 border-t py-3 first:border-t-0 first:pt-1">
    <div className="text-nav flex min-w-0 items-baseline gap-3">
      <span className="min-w-0 font-mono text-[0.8125rem]">
        <Clipped>{mount}</Clipped>
      </span>
      <span className="text-muted max-side:hidden min-w-0 truncate text-[0.8125rem]">
        {detail}
      </span>
      <span className="text-soft ml-auto shrink-0 tabular-nums">
        {meter.value}
      </span>
      <span
        className={`w-10 shrink-0 text-right tabular-nums ${meter.level === "high" ? "text-destructive" : ""}`}
      >
        {meter.percent}
      </span>
    </div>
    <Bar
      fill={meter.fill}
      label={`${mount}, ${meter.value}, ${meter.percent}`}
      level={meter.level}
    />
  </li>
);

/** Every disk a host has, each with how full it is, and its swap below them. */
export const Disks = ({ host }: { host: Host }) => {
  const disks = disksOf(host);
  const swap = swapOf(host);

  return (
    <Section note={countWords(disks.length, "disk")} title="Disks">
      <div className={`${PANEL} px-4 pt-3 pb-1`}>
        {disks.length === 0 ? (
          <p className="text-nav text-soft pb-3">devboxd reported no disks.</p>
        ) : (
          <ul>
            {disks.map((disk) => (
              <DiskLine key={disk.mount} {...disk} />
            ))}
          </ul>
        )}
        <div className="border-rule-half text-nav flex items-baseline gap-3 border-t py-3">
          <span>Swap</span>
          {swap === null ? (
            <span className="text-soft ml-auto">None</span>
          ) : (
            <>
              <span className="text-soft ml-auto tabular-nums">
                {swap.value}
              </span>
              <span className="w-10 shrink-0 text-right tabular-nums">
                {swap.percent}
              </span>
            </>
          )}
        </div>
      </div>
    </Section>
  );
};

const tabHref = (name: string, tab: "services" | "updates" | "network") =>
  hrefOf({ kind: "machine", name, tab });

/**
 * What a host says at a glance on a machine's Overview: its services, its updates, its listening
 * ports and its processes, each leading to its tab.
 */
export const HostStats = ({
  host,
  machine,
  now,
}: {
  host: Host;
  machine: Machine;
  now: number;
}) => {
  const glance = glanceOf(host);
  const updates = updatesOf(host, now);
  const listed = listedSockets(host);

  const stats = [
    {
      href: tabHref(machine.name, "services"),
      key: "services",
      label: "Services",
      note:
        glance.failed.length === 0
          ? "None failed"
          : `${glance.failed.length} failed`,
      of: `of ${glance.services} active`,
      value: String(glance.running),
    },
    {
      href: tabHref(machine.name, "updates"),
      key: "updates",
      label: "Updates",
      note:
        updates === null
          ? "devboxd could not tell"
          : updates.sentence || updates.checked,
      of: updates === null ? null : "waiting",
      value: updates === null ? null : String(host.updates?.pending ?? 0),
    },
    {
      href: tabHref(machine.name, "network"),
      key: "ports",
      label: "Listening",
      note: listed ? "ports" : "devboxd could not tell",
      of: null,
      value: listed ? String(host.ports.length) : null,
    },
    {
      href: hrefOf({ kind: "machine", name: machine.name, tab: "processes" }),
      key: "processes",
      label: "Busiest",
      note: host.processes[0]?.name ?? "No process reported",
      of: null,
      value:
        host.processes.length === 0
          ? null
          : cpuText(Math.max(...host.processes.map(({ cpu }) => cpu))),
    },
  ] satisfies Stat[];

  return (
    <Stats label={`What ${machine.name}'s devboxd reports`} stats={stats} />
  );
};

/**
 * What needs the person first on a host: each service that failed and a reboot the machine waits
 * for, each linked to the tab that deals with it. Nothing when neither is so.
 */
export const HostAlerts = ({ host, name }: { host: Host; name: string }) => {
  const { failed, reboot } = glanceOf(host);

  if (failed.length === 0 && !reboot) {
    return null;
  }

  return (
    <section
      aria-label={`What needs you on ${name}`}
      className={`${CARD} divide-rule-half divide-y`}
    >
      {failed.length === 0 ? null : (
        <PageLink
          className="hover:bg-hover text-nav flex items-center gap-3 px-4 py-3 transition-[background-color] duration-(--speed-quick) focus-visible:-outline-offset-2"
          href={tabHref(name, "services")}
        >
          <SeverityMark severity="urgent" />
          <span className="min-w-0 flex-1">
            <span className="sr-only">Urgent: </span>
            {`${countWords(failed.length, "service")} failed: `}
            <span className="font-mono text-[0.8125rem]">
              {failed.join(", ")}
            </span>
          </span>
          <ChevronIcon className="text-muted size-3 shrink-0 rotate-90" />
        </PageLink>
      )}
      {reboot ? (
        <PageLink
          className="hover:bg-hover text-nav flex items-center gap-3 px-4 py-3 transition-[background-color] duration-(--speed-quick) focus-visible:-outline-offset-2"
          href={tabHref(name, "updates")}
        >
          <SeverityMark severity="warning" />
          <span className="min-w-0 flex-1">
            <span className="sr-only">Warning: </span>
            {`${name} waits for a reboot to finish its updates.`}
          </span>
          <ChevronIcon className="text-muted size-3 shrink-0 rotate-90" />
        </PageLink>
      ) : null}
    </section>
  );
};

const SortArrow = ({ direction }: { direction: ProcessSort["direction"] }) => (
  <ChevronIcon
    className={`size-3 shrink-0 transition-transform duration-(--speed-quick) motion-reduce:transition-none ${direction === "ascending" ? "" : "rotate-180"}`}
  />
);

const NARROW = {
  cpu: "",
  memory: "",
  name: "",
  pid: "max-side:hidden",
  user: "max-side:hidden",
} satisfies Record<ProcessSort["key"], string>;

const ProcessTile = ({ name }: { name: string }) => (
  <BrandTile brand={serviceBrand(name)} />
);

const ProcessHead = ({
  sort,
  onSort,
}: {
  onSort: (key: ProcessSort["key"]) => void;
  sort: ProcessSort;
}) => (
  <tr>
    {PROCESS_COLUMNS.map(({ end, key, label }) => {
      const active = key === sort.key;

      return (
        <th
          aria-label={label}
          aria-sort={active ? sort.direction : undefined}
          className={`${end ? "text-right" : "text-left"} ${NARROW[key]}`}
          key={key}
          scope="col"
        >
          <button
            className={`hover:text-ink inline-flex cursor-pointer items-center gap-1 transition-[color] duration-(--speed-quick) ${end ? "flex-row-reverse" : ""} ${active ? "text-ink" : ""}`}
            onClick={() => {
              onSort(key);
            }}
            type="button"
          >
            <span>{label}</span>
            <span className={active ? "" : "opacity-0"}>
              <SortArrow direction={active ? sort.direction : "descending"} />
            </span>
          </button>
        </th>
      );
    })}
  </tr>
);

/**
 * The busiest processes a host reports in a framed table, sortable by each column, busiest by CPU
 * first, each with its logo where the page knows the program. `cores` is how many the machine
 * has, which each process's CPU is coloured against where known.
 */
export const Processes = ({
  cores,
  host,
  name,
}: {
  cores: number | null;
  host: Host;
  name: string;
}) => {
  const [sort, setSort] = useState<ProcessSort>(BUSIEST);
  const sorted = sortProcesses(host.processes, sort);
  const by = PROCESS_COLUMNS.find(({ key }) => key === sort.key)?.label ?? "";

  return (
    <TabSection
      meta={`The ${countWords(host.processes.length, "busiest process", "busiest processes")} devboxd sent`}
      title="Processes"
    >
      {host.processes.length === 0 ? (
        <EmptyCard>devboxd reported no processes.</EmptyCard>
      ) : (
        <FrameTable>
          <caption className="sr-only">
            {`Processes on ${name}, sorted by ${by}, ${sort.direction}. Choose a column to sort by it.`}
          </caption>
          <thead>
            <ProcessHead
              onSort={(key) => {
                setSort(nextProcessSort(sort, key));
              }}
              sort={sort}
            />
          </thead>
          <tbody>
            {sorted.map((process) => (
              <tr
                className="hover:bg-wash transition-[background-color] duration-(--speed-quick)"
                key={process.pid}
              >
                <th className="max-w-64 text-left font-normal" scope="row">
                  <span className="flex min-w-0 items-center gap-3">
                    <ProcessTile name={process.name} />
                    <Clipped className="text-ink font-mono text-[0.8125rem]">
                      {process.name}
                    </Clipped>
                  </span>
                </th>
                <td className="text-soft max-side:hidden text-right tabular-nums">
                  {process.pid}
                </td>
                <td className="text-soft max-side:hidden">{process.user}</td>
                <td className="text-right">
                  <GaugeCell gauge={cpuGauge(process.cpu, cores)} />
                </td>
                <td className="text-right tabular-nums">
                  {formatMemory(process.memory)}
                </td>
              </tr>
            ))}
          </tbody>
        </FrameTable>
      )}
    </TabSection>
  );
};

const PortChip = ({ port }: { port: number }) => (
  <span className="edge text-soft inline-flex h-5 items-center rounded-full px-1.5 font-mono text-xs [--fill:var(--surface)]">
    {`:${port}`}
  </span>
);

/** The sockets a host listens on in a framed table, by port, each with the process that holds it. */
export const Ports = ({ host, name }: { host: Host; name: string }) => {
  const ports = sortPorts(host.ports);
  const listed = listedSockets(host);

  return (
    <TabSection
      meta={listed ? countWords(ports.length, "listening port") : undefined}
      title="Listening ports"
    >
      {ports.length === 0 ? (
        <EmptyCard>
          {listed
            ? `Nothing listens on ${name}.`
            : `devboxd on ${name} could not list its sockets, so the hub does not know which ports it listens on.`}
        </EmptyCard>
      ) : (
        <FrameTable>
          <caption className="sr-only">{`Ports ${name} listens on, by port`}</caption>
          <thead>
            <tr>
              <th className="text-left" scope="col">
                Port
              </th>
              <th className="text-left" scope="col">
                Protocol
              </th>
              <th className="text-left" scope="col">
                Address
              </th>
              <th className="text-left" scope="col">
                Process
              </th>
            </tr>
          </thead>
          <tbody>
            {ports.map((port) => (
              <tr
                className="hover:bg-wash transition-[background-color] duration-(--speed-quick)"
                key={port.key}
              >
                <th className="w-24 text-left font-normal" scope="row">
                  <PortChip port={port.port} />
                </th>
                <td className="text-soft uppercase">{port.protocol}</td>
                <td className="font-mono text-[0.8125rem]">{port.address}</td>
                <td>
                  {port.process === null ? (
                    <span className="text-muted">Not seen</span>
                  ) : (
                    <span className="flex min-w-0 items-center gap-3">
                      <ProcessTile name={port.process} />
                      <span className="text-ink font-mono text-[0.8125rem]">
                        {port.process}
                      </span>
                    </span>
                  )}
                </td>
              </tr>
            ))}
          </tbody>
        </FrameTable>
      )}
    </TabSection>
  );
};

const updateFacts = (updates: UpdatesView, host: Host) => [
  { term: "Waiting", value: String(host.updates?.pending ?? 0) },
  {
    term: "For security",
    value: updates.security === 0 ? "None" : String(updates.security),
  },
  {
    term: "Reboot",
    value: updates.reboot ? "Required to finish" : "Not needed",
  },
  { term: "Last checked", value: updates.checkedOn },
];

const UpdateFacts = ({
  host,
  updates,
}: {
  host: Host;
  updates: UpdatesView;
}) => (
  <Panel icon="updates" title="What waits">
    <dl className="side:grid-cols-4 grid grid-cols-2 gap-x-6 gap-y-4">
      {updateFacts(updates, host).map(({ term, value }) => (
        <div className="flex min-w-0 flex-col gap-1" key={term}>
          <dt className="text-muted text-xs">{term}</dt>
          <dd className="text-nav text-ink tabular-nums">{value}</dd>
        </div>
      ))}
    </dl>
  </Panel>
);

/**
 * What waits to be installed on a host, as ServerOS's Updates tab says it: a status card with how
 * many updates wait, how many fix security and whether a reboot is required, and Install security
 * updates at its right where the machine allows it, behind a question. Under it, a panel with each
 * of those and when devboxd last looked.
 */
export const Updates = ({
  host,
  hub = null,
  machine,
  now,
}: {
  host: Host;
  hub?: DaemonHub | null;
  machine: Machine;
  now: number;
}) => {
  const control = useMachineAction(machine.name);
  const updates = updatesOf(host, now);
  const allowed = allowedOps(machine).has("updates");
  const heading = useId();

  const started =
    control.state?.phase === "done" &&
    control.state.action === "updates" &&
    control.state.ok;

  return (
    <section aria-labelledby={heading} className="flex min-w-0 flex-col gap-4">
      <div
        className={`${PANEL} flex min-h-16.5 flex-wrap items-center gap-x-4 gap-y-3 px-4 py-3`}
      >
        <div className="flex min-w-0 flex-1 flex-col gap-0.5">
          <h2 className="text-nav text-ink" id={heading}>
            <span className="sr-only">Updates: </span>
            {updates === null ? "Not known" : updates.headline}
          </h2>
          <p className="text-nav text-soft leading-normal">
            {updates === null
              ? `devboxd on ${machine.name} could not tell what its package manager has to install.`
              : [updates.sentence, updates.checked]
                  .filter((part) => part !== "")
                  .join(" · ")}
          </p>
        </div>
        {allowed ? (
          <ActionButton
            action="updates"
            control={control}
            question={updatesQuestion(machine.name, host.updates)}
          />
        ) : null}
      </div>
      <ActionNotice control={control} eligible={["updates"]} showLog={false} />
      {started && allowedOps(machine).has("journal") ? (
        <PageLink
          className={`${README_LINK} text-nav self-start`}
          href={hrefOf({
            kind: "machine",
            name: machine.name,
            tab: "logs",
            unit: UPDATES_UNIT,
          })}
        >
          {`Read the journal of ${UPDATES_UNIT}`}
        </PageLink>
      ) : null}
      <Notice>
        <OpsNote hub={hub} machine={machine} ops={["updates"]} />
      </Notice>
      {updates === null ? null : <UpdateFacts host={host} updates={updates} />}
    </section>
  );
};
