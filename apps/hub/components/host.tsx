"use client";

import { useId, useState } from "react";

import {
  ActionButton,
  ActionNotice,
  useMachineAction,
} from "@/components/actions";
import { BrandTile } from "@/components/brand";
import { Command } from "@/components/command";
import { EmptyCard, PANEL, Panel } from "@/components/frame";
import { GaugeCell } from "@/components/gauge";
import { ChevronIcon } from "@/components/icons";
import { SeverityMark } from "@/components/mark";
import { PageLink } from "@/components/page-link";
import { Clipped } from "@/components/popover";
import { FrameTable, Notice, TabSection } from "@/components/tab-parts";
import { serviceBrand } from "@/lib/brands";
import { cpuGauge } from "@/lib/gauge";
import {
  allowedOps,
  BUSIEST,
  countWords,
  DAEMON_README,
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
  updatesOf,
  updatesQuestion,
  UPDATES_UNIT,
  withheldOf,
  withheldSentence,
} from "@/lib/host";
import type { DaemonHub, ProcessSort, RootOp, UpdatesView } from "@/lib/host";
import type { Host, Machine } from "@/lib/machines";
import { hrefOf } from "@/lib/route";
import { listedSockets } from "@/lib/services";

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

const tabHref = (name: string, tab: "services" | "updates" | "network") =>
  hrefOf({ kind: "machine", name, tab });

const ALERT_ROW =
  "hover:bg-hover text-nav flex items-center gap-3 px-4 py-3 transition-[background-color] duration-(--speed-quick) focus-visible:-outline-offset-2";

/**
 * What needs the person first on a host, in a framed panel titled Needs a look: each service that
 * failed and a reboot the machine waits for, each linked to the tab that deals with it. Nothing
 * when neither is so.
 */
export const HostAlerts = ({ host, name }: { host: Host; name: string }) => {
  const { failed, reboot } = glanceOf(host);
  const count = (failed.length === 0 ? 0 : 1) + (reboot ? 1 : 0);

  if (count === 0) {
    return null;
  }

  return (
    <Panel
      flush
      icon="warning"
      meta={<span className="tabular-nums">{count}</span>}
      title="Needs a look"
    >
      <div className="divide-rule-half divide-y">
        {failed.length === 0 ? null : (
          <PageLink className={ALERT_ROW} href={tabHref(name, "services")}>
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
          <PageLink className={ALERT_ROW} href={tabHref(name, "updates")}>
            <SeverityMark severity="warning" />
            <span className="min-w-0 flex-1">
              <span className="sr-only">Warning: </span>
              {`${name} waits for a reboot to finish its updates.`}
            </span>
            <ChevronIcon className="text-muted size-3 shrink-0 rotate-90" />
          </PageLink>
        ) : null}
      </div>
    </Panel>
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
