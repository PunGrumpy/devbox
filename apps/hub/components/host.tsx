"use client";

import { Fragment, useId, useState } from "react";

import {
  ActionButton,
  ActionNotice,
  useMachineAction,
} from "@/components/actions";
import { BrandTile } from "@/components/brand";
import { Command } from "@/components/command";
import { DocsLink } from "@/components/docs-link";
import { EmptyCard, PANEL, UNDERLINED_LINK } from "@/components/frame";
import { GaugeCell } from "@/components/gauge";
import { SortArrow } from "@/components/icons";
import { SeverityMark } from "@/components/mark";
import { PageLink } from "@/components/page-link";
import { Clipped } from "@/components/popover";
import { FrameTable, Notice, TabSection } from "@/components/tab-parts";
import { exactTime } from "@/lib/activity";
import { serviceBrand } from "@/lib/brands";
import { ENROLL_CAVEAT, enrollCommand } from "@/lib/commands";
import type { DaemonHub } from "@/lib/commands";
import { countText } from "@/lib/count";
import { cpuGauge } from "@/lib/gauge";
import {
  allowedOps,
  BUSIEST,
  countWords,
  enrollAgain,
  isUnread,
  formatMemory,
  neverRead,
  nextProcessSort,
  opsWith,
  PROCESS_COLUMNS,
  PROCESS_HIDES,
  sortPorts,
  sortProcesses,
  staleNote,
  UPDATES_UNIT,
  unreadText,
  updatesOf,
  updatesQuestion,
  withheldOf,
  withheldSentence,
} from "@/lib/host";
import type { ProcessSort, RootOp } from "@/lib/host";
import type { Host, Machine } from "@/lib/machines";
import { hrefOf } from "@/lib/route";
import { listedSockets } from "@/lib/services";

export const NoDaemon = ({ machine }: { machine: Machine }) => {
  if (machine.hostPassedOver !== undefined) {
    return <EmptyCard>{neverRead(machine.name)}</EmptyCard>;
  }

  return machine.kind === "windows" || machine.kind === "mac" ? (
    <EmptyCard>
      Services, processes, network and updates need the daemon that runs as
      root, devboxd, on Linux with systemd.
      {machine.kind === "windows"
        ? " WSL reports only its Linux environment, not the Windows host."
        : null}
    </EmptyCard>
  ) : (
    <EmptyCard>
      {`No report from the daemon on ${machine.name}. `}
      <DocsLink to="daemon.md#install-the-daemon-as-root">
        Install devboxd as root
      </DocsLink>
      {" on Linux with systemd."}
    </EmptyCard>
  );
};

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
    <p className="text-muted flex items-start gap-2 text-sm leading-normal">
      <SeverityMark severity="warning" />
      {note}
    </p>
  );
};

const FLAG = /(?<flag>--ops [a-z,-]+|--[a-z]+)/u;

const AFTER_COMMA = /(?<=,)/u;

const Flagged = ({ text }: { text: string }) =>
  text.split(FLAG).map((part, index) =>
    index % 2 === 1 ? (
      <span className="font-mono text-sm" key={part}>
        {part.split(AFTER_COMMA).map((piece) => (
          <Fragment key={piece}>
            <wbr />
            <span className="whitespace-nowrap">{piece}</span>
          </Fragment>
        ))}
      </span>
    ) : (
      part
    )
  );

/**
 * What a host tab says where the hub would refuse every one of `ops` on the machine, in place of
 * the controls it would offer: why, as {@link withheldOf} finds it, and what root on the machine
 * does about it where it can. That is the whole `devboxd enroll` when the page knows `hub`, and
 * otherwise which flag to add to the ones it gave before, since a list `enroll` is given replaces
 * the whole one it had. Nothing where the hub would take one of them.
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

  const command = again === null ? null : enrollCommand(hub, machine, wanted);

  if (command !== null) {
    return (
      <div className="text-muted flex flex-col gap-2 text-sm leading-normal">
        <p>{`${withheldSentence(machine.name, withheld)} Root on ${machine.name} runs:`}</p>
        <Command text={command} />
        <p>
          <Flagged text={ENROLL_CAVEAT} />
        </p>
      </div>
    );
  }

  return (
    <p className="text-muted text-sm leading-normal">
      {withheldSentence(machine.name, withheld)}
      {again === null ? null : (
        <>
          {" "}
          <Flagged text={again} />{" "}
          <DocsLink to="daemon.md#install-the-daemon-as-root">
            How to run devboxd enroll
          </DocsLink>
        </>
      )}
    </p>
  );
};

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
          className={`${end ? "text-right" : "text-left"} ${PROCESS_HIDES[key]}`}
          key={key}
          scope="col"
        >
          <button
            className={`hover:text-fg relative flex cursor-pointer items-center gap-1 transition-[color] duration-(--speed-quick) after:absolute after:-inset-x-1 after:-inset-y-2 pointer-coarse:after:-inset-y-3 ${end ? "ml-auto flex-row-reverse" : ""} ${active ? "text-fg" : ""}`}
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
      meta={
        isUnread(host, "processes")
          ? undefined
          : `The ${countWords(host.processes.length, "busiest process", "busiest processes")} the daemon sent`
      }
      title="Processes"
    >
      {host.processes.length === 0 ? (
        <EmptyCard>
          {isUnread(host, "processes")
            ? unreadText(name, "processes")
            : "The daemon reported no processes."}
        </EmptyCard>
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
                className="hover:bg-fg/4 transition-[background-color] duration-(--speed-quick)"
                key={process.pid}
              >
                <th
                  className="w-full max-w-0 text-left font-normal @2xl:w-auto @2xl:max-w-64"
                  scope="row"
                >
                  <span className="flex min-w-0 items-center gap-3">
                    <ProcessTile name={process.name} />
                    <Clipped className="text-fg font-mono text-sm">
                      {process.name}
                    </Clipped>
                  </span>
                </th>
                <td
                  className={`text-muted text-right tabular-nums ${PROCESS_HIDES.pid}`}
                >
                  {process.pid}
                </td>
                <td className={`text-muted ${PROCESS_HIDES.user}`}>
                  {process.user}
                </td>
                <td className="[&>*]:ml-auto">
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

/** A port a socket listens on, such as `:8080`, in a small mono pill. */
export const PortChip = ({ children }: { children: string }) => (
  <span className="edge text-muted inline-flex h-5 items-center rounded-full px-2 font-mono text-xs [--fill:var(--surface)]">
    {children}
  </span>
);

/** The sockets a host listens on in a framed table, by port, each with the process that holds it. */
export const Ports = ({ host, name }: { host: Host; name: string }) => {
  const ports = sortPorts(host.ports);
  const listed = !isUnread(host, "ports") && listedSockets(host);

  return (
    <TabSection
      meta={ports.length === 0 ? undefined : countText(ports.length)}
      title="Listening ports"
    >
      {ports.length === 0 ? (
        <EmptyCard>
          {listed
            ? `Nothing listens on ${name}.`
            : `The daemon on ${name} could not list the ports in use there, so the hub does not know which ones it listens on.`}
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
              <th className="text-left @max-lg:hidden" scope="col">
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
                className="hover:bg-fg/4 transition-[background-color] duration-(--speed-quick)"
                key={port.key}
              >
                <th className="w-24 text-left font-normal" scope="row">
                  <PortChip>{`:${port.port}`}</PortChip>
                </th>
                <td className="text-muted uppercase">{port.protocol}</td>
                <td className="font-mono text-sm @max-lg:hidden">
                  {port.address}
                </td>
                <td className="@max-lg:w-full @max-lg:max-w-0">
                  {port.process === null ? (
                    <span className="flex min-w-0 flex-col">
                      <span className="text-muted">Not seen</span>
                      <Clipped className="text-muted font-mono text-xs @lg:hidden">
                        {port.address}
                      </Clipped>
                    </span>
                  ) : (
                    <span className="flex min-w-0 items-center gap-3">
                      <ProcessTile name={port.process} />
                      <span className="flex min-w-0 flex-col font-mono">
                        <Clipped className="text-fg text-sm">
                          {port.process}
                        </Clipped>
                        <Clipped className="text-muted text-xs @lg:hidden">
                          {port.address}
                        </Clipped>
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

/**
 * What waits to be installed on a host, as ServerOS's Updates tab says it: a status card with how
 * many updates wait, how many fix security, whether a reboot is required and when devboxd last
 * looked, and Install security updates at its right where the machine allows it, behind a question.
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
    <section aria-labelledby={heading} className="flex min-w-0 flex-col gap-6">
      <div
        className={`${PANEL} flex min-h-16.5 flex-wrap items-center gap-x-4 gap-y-3 px-4 py-3`}
      >
        <div className="flex min-w-0 flex-[1_1_14rem] flex-col gap-1">
          <h2 className="text-fg text-sm" id={heading}>
            <span className="sr-only">Updates: </span>
            {updates === null ? "Not known" : updates.headline}
          </h2>
          <p className="text-muted text-sm leading-normal">
            {updates === null ? (
              `The daemon on ${machine.name} could not tell what its package manager has to install.`
            ) : (
              <>
                {updates.sentence === null ? null : `${updates.sentence} · `}
                <time
                  dateTime={updates.checkedAt}
                  title={exactTime(updates.checkedAt)}
                >
                  {updates.checked}
                </time>
              </>
            )}
          </p>
        </div>
        {allowed ? (
          <ActionButton
            action="updates"
            control={control}
            question={{ words: updatesQuestion(machine.name, host.updates) }}
          />
        ) : null}
      </div>
      <ActionNotice control={control} eligible={["updates"]} showLog={false} />
      {started && allowedOps(machine).has("journal") ? (
        <PageLink
          className={`${UNDERLINED_LINK} self-start text-sm`}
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
    </section>
  );
};
