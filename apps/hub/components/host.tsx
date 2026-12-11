"use client";

import { useState } from "react";

import {
  ActionButton,
  ActionNotice,
  useMachineAction,
} from "@/components/actions";
import { BrandMark } from "@/components/brand";
import { Command } from "@/components/command";
import { CARD, EmptyCard, Panel, Section } from "@/components/frame";
import { GaugeCell } from "@/components/gauge";
import { ChevronIcon } from "@/components/icons";
import { SeverityMark } from "@/components/mark";
import { PageLink } from "@/components/page-link";
import { Clipped } from "@/components/popover";
import { Stats } from "@/components/stats";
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
import type { Stat } from "@/lib/uptime";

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

const ProcessMark = ({ name }: { name: string }) => {
  const brand = serviceBrand(name);

  return (
    <span
      aria-hidden="true"
      className="grid size-3.5 shrink-0 place-items-center"
    >
      <BrandMark brand={brand} className="size-3.5" />
    </span>
  );
};

/**
 * The busiest processes a host reports, sortable by each column, busiest by CPU first. `cores` is
 * how many the machine has, which each process's CPU is coloured against where known.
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
    <Section
      note={`The ${countWords(host.processes.length, "busiest process", "busiest processes")} devboxd sent`}
      title="Processes"
    >
      {host.processes.length === 0 ? (
        <EmptyCard>devboxd reported no processes.</EmptyCard>
      ) : (
        <div
          className={`${CARD} scroll-edge relative overflow-x-auto overscroll-x-contain`}
        >
          <table className="machine-table w-full border-collapse">
            <caption className="sr-only">
              {`Processes on ${name}, sorted by ${by}, ${sort.direction}. Choose a column to sort by it.`}
            </caption>
            <thead>
              <tr>
                {PROCESS_COLUMNS.map(({ end, key, label }) => {
                  const active = key === sort.key;

                  return (
                    <th
                      aria-label={label}
                      aria-sort={active ? sort.direction : undefined}
                      className={`font-normal ${end ? "text-right" : "text-left"} ${NARROW[key]}`}
                      key={key}
                      scope="col"
                    >
                      <button
                        className={`hover:text-ink inline-flex cursor-pointer items-center gap-1 transition-[color] duration-(--speed-quick) ${end ? "flex-row-reverse" : ""} ${active ? "text-ink" : ""}`}
                        onClick={() => {
                          setSort(nextProcessSort(sort, key));
                        }}
                        type="button"
                      >
                        <span>{label}</span>
                        <span className={active ? "" : "opacity-0"}>
                          <SortArrow
                            direction={active ? sort.direction : "descending"}
                          />
                        </span>
                      </button>
                    </th>
                  );
                })}
              </tr>
            </thead>
            <tbody>
              {sorted.map((process) => (
                <tr key={process.pid}>
                  <th className="max-w-64 text-left font-normal" scope="row">
                    <span className="flex min-w-0 items-center gap-2">
                      <ProcessMark name={process.name} />
                      <Clipped className="font-mono text-[0.8125rem]">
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
          </table>
        </div>
      )}
    </Section>
  );
};

/** The sockets a host listens on, by port, each with the process that holds it. */
export const Ports = ({ host, name }: { host: Host; name: string }) => {
  const ports = sortPorts(host.ports);
  const listed = listedSockets(host);

  return (
    <Section
      note={listed ? countWords(ports.length, "listening port") : undefined}
      title="Listening ports"
    >
      {ports.length === 0 ? (
        <EmptyCard>
          {listed
            ? `Nothing listens on ${name}.`
            : `devboxd on ${name} could not list its sockets, so the hub does not know which ports it listens on.`}
        </EmptyCard>
      ) : (
        <div
          className={`${CARD} scroll-edge relative overflow-x-auto overscroll-x-contain`}
        >
          <table className="machine-table w-full border-collapse">
            <caption className="sr-only">{`Ports ${name} listens on, by port`}</caption>
            <thead>
              <tr>
                <th className="text-right font-normal" scope="col">
                  Port
                </th>
                <th className="text-left font-normal" scope="col">
                  Protocol
                </th>
                <th className="text-left font-normal" scope="col">
                  Address
                </th>
                <th className="text-left font-normal" scope="col">
                  Process
                </th>
              </tr>
            </thead>
            <tbody>
              {ports.map((port) => (
                <tr key={port.key}>
                  <th className="text-right font-normal" scope="row">
                    <span className="text-soft font-mono text-xs">{`:${port.port}`}</span>
                  </th>
                  <td className="text-soft uppercase">{port.protocol}</td>
                  <td className="font-mono text-[0.8125rem]">{port.address}</td>
                  <td>
                    {port.process === null ? (
                      <span className="text-muted">Not seen</span>
                    ) : (
                      <span className="flex min-w-0 items-center gap-2">
                        <ProcessMark name={port.process} />
                        <span className="font-mono text-[0.8125rem]">
                          {port.process}
                        </span>
                      </span>
                    )}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
    </Section>
  );
};

const updateStats = (updates: UpdatesView, host: Host) =>
  [
    {
      href: null,
      key: "pending",
      label: "Waiting",
      note: updates.headline,
      of: null,
      value: String(host.updates?.pending ?? 0),
    },
    {
      href: null,
      key: "security",
      label: "Security",
      note: updates.security === 0 ? "None" : "Fix known flaws",
      of: null,
      value: String(updates.security),
    },
    {
      href: null,
      key: "reboot",
      label: "Reboot",
      note: updates.reboot ? "To finish installed updates" : "Not needed",
      of: null,
      value: updates.reboot ? "Required" : "No",
    },
    {
      href: null,
      key: "checked",
      label: "Last checked",
      note: updates.checkedOn,
      of: null,
      value: updates.checked.replace(/^Checked /u, ""),
    },
  ] satisfies Stat[];

/**
 * What waits to be installed on a host: how many updates, how many of them fix security, whether
 * a reboot is required, and when devboxd last looked. Install security updates is offered where the
 * machine allows it, behind a question.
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

  const started =
    control.state?.phase === "done" &&
    control.state.action === "updates" &&
    control.state.ok;

  return (
    <Section
      controls={
        allowed ? (
          <ActionButton
            action="updates"
            control={control}
            question={updatesQuestion(machine.name, host.updates)}
          />
        ) : undefined
      }
      note={
        updates === null
          ? undefined
          : [updates.headline, updates.sentence]
              .filter((part) => part !== "")
              .join(", ")
      }
      title="Updates"
    >
      {updates === null ? (
        <EmptyCard>
          {`devboxd on ${machine.name} could not tell what its package manager has to install.`}
        </EmptyCard>
      ) : (
        <Stats
          label={`Updates on ${machine.name}`}
          stats={updateStats(updates, host)}
        />
      )}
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
      <OpsNote hub={hub} machine={machine} ops={["updates"]} />
    </Section>
  );
};
