"use client";

import { useEffect, useId, useRef, useState } from "react";

import { Ask, useFocusNext } from "@/components/actions";
import { BrandTile } from "@/components/brand";
import {
  BusyLabel,
  Choice,
  EmptyCard,
  TAP,
  UNDERLINED_LINK,
} from "@/components/frame";
import { GaugeCell } from "@/components/gauge";
import { OpsNote, PortChip } from "@/components/host";
import {
  ChevronIcon,
  CloseIcon,
  RefreshIcon,
  UpDownIcon,
} from "@/components/icons";
import { ToolSearch } from "@/components/list";
import { SeverityMark, StatusMark } from "@/components/mark";
import { PageLink } from "@/components/page-link";
import { Clipped } from "@/components/popover";
import { Select } from "@/components/select";
import {
  FilterRow,
  FrameTable,
  Notice,
  SEGMENT,
  TabSection,
  TOOL_SELECT,
} from "@/components/tab-parts";
import { countText } from "@/lib/count";
import {
  allowedOps,
  canRestart,
  isUnread,
  mayReadJournal,
  restartQuestion,
  staleNote,
  unreadText,
} from "@/lib/host";
import type { DaemonHub, Service } from "@/lib/host";
import { createKept, useKeptWords } from "@/lib/kept";
import { ago } from "@/lib/machines";
import type { Host, Machine } from "@/lib/machines";
import { requestRestart } from "@/lib/ops";
import { may } from "@/lib/roles";
import { hrefOf } from "@/lib/route";
import {
  countsOf,
  listedSockets,
  reportsUsage,
  SERVICE_FILTERS,
  SERVICE_HIDES,
  SERVICE_SORTS,
  serviceRows,
  servicesNote,
} from "@/lib/services";
import type { ServiceFilter, ServiceRow, ServiceSort } from "@/lib/services";
import { markSignedOut } from "@/lib/store";

type Restart =
  | { readonly phase: "asking"; readonly unit: string }
  | { readonly phase: "sending"; readonly unit: string }
  | {
      readonly message: string;
      readonly ok: boolean;
      readonly phase: "done";
      readonly unit: string;
    };

const useRestart = (name: string) => {
  const [restart, setRestart] = useState<Restart | null>(null);
  const anchor = useRef<HTMLButtonElement | null>(null);
  const [element, setElement] = useState<HTMLButtonElement | null>(null);
  const turn = useRef(0);
  const sending = useRef<number | null>(null);
  const live = useRef(true);

  useEffect(() => {
    live.current = true;

    return () => {
      live.current = false;
    };
  }, []);

  useFocusNext(
    anchor,
    restart?.phase === "asking" || restart?.phase === "sending"
  );

  const send = async (unit: string) => {
    if (sending.current !== null) {
      return;
    }

    turn.current += 1;
    const mine = turn.current;
    sending.current = mine;
    setRestart({ phase: "sending", unit });

    const outcome = await requestRestart(name, unit);

    if (sending.current === mine) {
      sending.current = null;
    }

    if (!live.current || mine !== turn.current) {
      return;
    }

    if (!outcome.ok && outcome.signedOut) {
      setRestart(null);
      markSignedOut();

      return;
    }

    setRestart({
      message: outcome.ok ? outcome.value : outcome.message,
      ok: outcome.ok,
      phase: "done",
      unit,
    });
  };

  return {
    ask: (unit: string, button: HTMLButtonElement) => {
      anchor.current = button;
      setElement(button);
      setRestart({ phase: "asking", unit });
    },
    cancel: () => {
      turn.current += 1;
      sending.current = null;
      setRestart(null);
    },
    confirm: () => {
      if (restart?.phase === "asking") {
        void send(restart.unit);
      }
    },
    element,
    restart,
  };
};

const ROW_ACTION = `edge text-sm text-muted hover:text-fg cursor-pointer rounded-full px-3 py-1 whitespace-nowrap [--fill:var(--page)] disabled:cursor-default disabled:opacity-50 aria-busy:disabled:cursor-progress aria-busy:disabled:opacity-100 transition-[color,background-color,opacity] duration-(--speed-quick) ${TAP}`;

const Blank = ({ said }: { said: string }) => (
  <>
    <span aria-hidden="true" className="text-muted">
      –
    </span>
    <span className="sr-only">{said}</span>
  </>
);

const PortList = ({ ports }: { ports: readonly string[] | null }) =>
  ports === null || ports.length === 0 ? (
    <Blank said={ports === null ? "No reading" : "None"} />
  ) : (
    <span className="flex flex-wrap gap-1">
      {ports.map((port) => (
        <PortChip key={port}>{port}</PortChip>
      ))}
    </span>
  );

const Restarts = ({ count }: { count: number }) => (
  <span className="bg-severity-warning/12 text-severity-warning inline-flex h-4.5 items-center gap-1 rounded-full px-2 text-xs tabular-nums">
    <RefreshIcon className="size-3 shrink-0" />
    <span aria-hidden="true">{countText(count)}</span>
    <span className="sr-only">{`, restarted ${countText(count)} ${count === 1 ? "time" : "times"}`}</span>
  </span>
);

const Uptime = ({ row }: { row: ServiceRow }) => (
  <span className="flex items-center gap-2">
    {row.since?.running === true ? (
      <span className="text-muted">{row.since.text}</span>
    ) : (
      <Blank
        said={row.state.group === "running" ? "Not known" : "Not running"}
      />
    )}
    {row.restarts > 0 ? <Restarts count={row.restarts} /> : null}
  </span>
);

interface DetailProps {
  journal: boolean;
  machine: string;
  onRestart: ((button: HTMLButtonElement) => void) | null;
  restart: Restart | null;
  row: ServiceRow;
}

const Detail = ({ journal, machine, onRestart, restart, row }: DetailProps) => {
  const mine = restart?.unit === row.unit;
  const sending = mine && restart.phase === "sending";
  const busy = restart !== null && restart.phase !== "done";

  const facts = [
    { term: "Unit", value: row.unit },
    ...(row.description === ""
      ? []
      : [{ term: "Description", value: row.description }]),
    ...(row.since === null
      ? []
      : [
          {
            term: row.since.running ? "Running for" : `${row.state.word} for`,
            value: row.since.text,
          },
        ]),
    ...(row.cpu === null ? [] : [{ term: "CPU", value: row.cpu.said }]),
    ...(row.memory === null
      ? []
      : [
          {
            term: "Memory",
            value:
              row.memory.of === null
                ? row.memory.value
                : `${row.memory.value} ${row.memory.of}`,
          },
        ]),
    ...(row.pid === null ? [] : [{ term: "PID", value: String(row.pid) }]),
    { term: "Restarts", value: countText(row.restarts) },
    ...(row.ports === null
      ? []
      : [
          {
            term: "Listens on",
            value:
              row.sockets.length === 0 ? "Nothing" : row.sockets.join(", "),
          },
        ]),
  ];

  return (
    <div className="flex flex-wrap items-end gap-x-6 gap-y-3 py-1 pl-12">
      <dl className="grid min-w-0 flex-[1_1_20rem] grid-cols-[auto_minmax(0,1fr)] items-baseline gap-x-4 gap-y-1 text-sm">
        {facts.map(({ term, value }) => (
          <div className="contents" key={term}>
            <dt className="text-muted">{term}</dt>
            <dd className="text-muted min-w-0 font-mono text-xs [overflow-wrap:anywhere] whitespace-normal">
              {value}
            </dd>
          </div>
        ))}
      </dl>
      {journal || onRestart !== null ? (
        <div className="ml-auto flex shrink-0 items-center gap-2">
          {journal ? (
            <PageLink
              aria-label={`Logs of ${row.unit}`}
              className={ROW_ACTION}
              href={hrefOf({
                kind: "machine",
                name: machine,
                tab: "logs",
                unit: row.unit,
              })}
            >
              Logs
            </PageLink>
          ) : null}
          {onRestart === null ? null : (
            <button
              aria-busy={sending}
              aria-expanded={mine && restart.phase === "asking"}
              aria-label={`Restart ${row.unit}`}
              className={`${ROW_ACTION} scroll-mb-24`}
              disabled={busy && !(mine && restart.phase === "asking")}
              onClick={(event) => {
                onRestart(event.currentTarget);
              }}
              type="button"
            >
              <BusyLabel busy={sending} idle="Restart" working="Restarting…" />
            </button>
          )}
        </div>
      ) : null}
    </div>
  );
};

interface RowProps extends DetailProps {
  onClose: () => void;
  onToggle: () => void;
  open: boolean;
  ports: boolean;
  usage: boolean;
}

const Row = ({
  onClose,
  onToggle,
  open,
  ports,
  usage,
  ...detail
}: RowProps) => {
  const { machine, restart, row } = detail;
  const id = useId();
  const answered = restart?.unit === row.unit && restart.phase !== "asking";

  return (
    <>
      <tr
        className="hover:bg-fg/4 cursor-pointer transition-[background-color] duration-(--speed-quick)"
        onClick={(event) => {
          if (
            event.target instanceof Element &&
            event.target.closest("button, a") === null
          ) {
            onToggle();
          }
        }}
      >
        <th
          className="w-full max-w-0 text-left font-normal @xl:w-[38%] @xl:min-w-48"
          scope="row"
        >
          <button
            aria-controls={open ? id : undefined}
            aria-expanded={open}
            className="flex w-full min-w-0 cursor-pointer items-center gap-3 text-left"
            onClick={onToggle}
            type="button"
          >
            <BrandTile brand={row.brand} />
            <span className="flex min-w-0 flex-col gap-1">
              <Clipped className="text-fg">{row.name}</Clipped>
              <Clipped className="text-muted text-xs">{row.line}</Clipped>
            </span>
          </button>
        </th>
        <td>
          <span
            className={`flex items-center gap-2 ${row.state.tone === "urgent" ? "text-destructive" : "text-muted"}`}
          >
            <StatusMark tone={row.state.tone} />
            {row.state.word}
          </span>
        </td>
        {usage ? (
          <>
            <td className={SERVICE_HIDES.cpu}>
              {row.cpu === null ? (
                <Blank said="No reading" />
              ) : (
                <GaugeCell gauge={row.cpu} />
              )}
            </td>
            <td className={`${SERVICE_HIDES.memory} tabular-nums`}>
              {row.memory === null ? (
                <Blank said="No reading" />
              ) : (
                <span className="text-fg">{row.memory.value}</span>
              )}
            </td>
          </>
        ) : null}
        <td className={`${SERVICE_HIDES.uptime} tabular-nums`}>
          <Uptime row={row} />
        </td>
        {ports ? (
          <td className={SERVICE_HIDES.ports}>
            <PortList ports={row.ports} />
          </td>
        ) : null}
        <td aria-hidden="true" className="w-10 text-right">
          <ChevronIcon
            className={`text-muted inline-block size-3.5 transition-[rotate] duration-(--speed-turn) motion-reduce:transition-none ${open ? "rotate-180" : "rotate-90"}`}
          />
        </td>
      </tr>
      {open || answered ? (
        <tr id={id}>
          <td
            className="bg-surface py-3"
            colSpan={4 + (usage ? 2 : 0) + (ports ? 1 : 0)}
          >
            {open ? <Detail {...detail} /> : null}
            {answered ? (
              <div className="pt-3 pb-1 pl-12 whitespace-normal contain-inline-size">
                <RestartNotice
                  machine={machine}
                  onClose={onClose}
                  restart={restart}
                />
              </div>
            ) : null}
          </td>
        </tr>
      ) : null}
    </>
  );
};

const HEAD = "text-left";

const useKeptFilter = createKept<ServiceFilter>();

const useKeptSort = createKept<ServiceSort>();

interface TableProps {
  machine: Machine;
  onClose: () => void;
  onRestart: (row: ServiceRow) => ((button: HTMLButtonElement) => void) | null;
  journal: (row: ServiceRow) => boolean;
  ports: boolean;
  restart: Restart | null;
  rows: readonly ServiceRow[];
  usage: boolean;
}

const ServiceTable = ({
  journal,
  machine,
  onClose,
  onRestart,
  ports,
  restart,
  rows,
  usage,
}: TableProps) => {
  const [open, setOpen] = useState<ReadonlySet<string>>(new Set());

  return (
    <FrameTable>
      <caption className="sr-only">
        {`System services on ${machine.name}. Open a row for its unit, its journal and a restart.`}
      </caption>
      <thead>
        <tr>
          <th className={HEAD} scope="col">
            Service
          </th>
          <th className={HEAD} scope="col">
            Status
          </th>
          {usage ? (
            <>
              <th className={`${HEAD} ${SERVICE_HIDES.cpu}`} scope="col">
                CPU
              </th>
              <th className={`${HEAD} ${SERVICE_HIDES.memory}`} scope="col">
                Memory
              </th>
            </>
          ) : null}
          <th className={`${HEAD} ${SERVICE_HIDES.uptime}`} scope="col">
            Uptime
          </th>
          {ports ? (
            <th className={`${HEAD} ${SERVICE_HIDES.ports}`} scope="col">
              Ports
            </th>
          ) : null}
          <th className="w-10" scope="col">
            <span className="sr-only">Details</span>
          </th>
        </tr>
      </thead>
      <tbody>
        {rows.map((row) => (
          <Row
            journal={journal(row)}
            key={row.unit}
            machine={machine.name}
            onClose={onClose}
            onRestart={onRestart(row)}
            onToggle={() => {
              setOpen((was) => {
                const next = new Set(was);

                if (!next.delete(row.unit)) {
                  next.add(row.unit);
                }

                return next;
              });
            }}
            open={open.has(row.unit)}
            ports={ports}
            restart={restart}
            row={row}
            usage={usage}
          />
        ))}
      </tbody>
    </FrameTable>
  );
};

const RestartNotice = ({
  machine,
  onClose,
  restart,
}: {
  machine: string;
  onClose: () => void;
  restart: Restart | null;
}) => {
  if (restart?.phase === "sending") {
    return (
      <p aria-live="polite" className="text-muted text-sm wrap-anywhere">
        {`Asking ${machine} to restart ${restart.unit}…`}
      </p>
    );
  }

  return restart?.phase === "done" ? (
    <div
      aria-live="polite"
      className="enter flex items-start gap-3 text-sm leading-normal wrap-anywhere"
    >
      {restart.ok ? null : <SeverityMark severity="urgent" />}
      <p className={`min-w-0 flex-1 ${restart.ok ? "text-muted" : "text-fg"}`}>
        {restart.message}
      </p>
      <button
        aria-label="Close"
        className="text-muted hover:text-fg -mt-1 grid size-7 shrink-0 cursor-pointer place-items-center rounded-full transition-[color,background-color,opacity] duration-(--speed-quick)"
        onClick={onClose}
        type="button"
      >
        <CloseIcon className="size-3.5" />
      </button>
    </div>
  ) : null;
};

const noneText = (host: Host, name: string) => {
  if (isUnread(host, "services")) {
    return unreadText(name, "services");
  }

  return host.services.length === 0
    ? "The daemon reported no system services."
    : "No service matches.";
};

const T3_UNIT = "t3code.service";

const NoT3 = ({ host, machine }: { host: Host; machine: Machine }) =>
  machine.t3 !== null ||
  isUnread(host, "services") ||
  host.services.some(({ unit }) => unit === T3_UNIT) ? null : (
    <TabSection title="T3 Code">
      <EmptyCard>
        {`T3 Code is not on ${machine.name}.`}
        <PageLink
          className={UNDERLINED_LINK}
          href={hrefOf({
            kind: "machine",
            name: machine.name,
            tab: "workspace",
          })}
        >
          {may(machine.role, "apply")
            ? "Tick it under Workspace"
            : "An owner can tick it under Workspace"}
        </PageLink>
        to run it there.
      </EmptyCard>
    </TabSection>
  );

/**
 * Every system service a host reports, as ServerOS lists them: a title line with when devboxd
 * last reported, unless the note over the tab says it, a filter by how each stands with its counts,
 * then a search and a sort, over a framed table. A row shows the service's logo, name and kind, its
 * state, its CPU on a gauge and its memory against the machine's, how long it has run and the ports
 * it listens on. Its chevron opens what systemd says of it, with its journal and a restart behind a
 * question that names the unit, where the machine allows them, and its answer stands under that row,
 * or above the table once the filter leaves the row out. Under the table, a machine without T3 Code
 * says so.
 */
export const Services = ({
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
  const [filter, setFilter] = useKeptFilter("services", "all");
  const [query, setQuery] = useKeptWords("search", "");
  const [sort, setSort] = useKeptSort("services", "need");
  const ops = allowedOps(machine);
  const { ask, cancel, confirm, element, restart } = useRestart(machine.name);
  const usage = reportsUsage(host);
  const ports = usage && listedSockets(host);
  const unread = isUnread(host, "services");
  const counts = countsOf(host.services);

  const rows = serviceRows(
    host.services,
    { filter, query, sort },
    {
      cores: machine.vitals?.cores ?? null,
      memory: machine.vitals?.memory.total ?? null,
    },
    now
  );

  const sorts = SERVICE_SORTS.filter((each) => usage || !each.usage);

  const byUnit = new Map<string, Service>(
    host.services.map((service) => [service.unit, service])
  );

  const restartOf = (row: ServiceRow) => {
    const service = byUnit.get(row.unit);

    if (
      service === undefined ||
      !ops.has("restart-unit") ||
      !canRestart(service)
    ) {
      return null;
    }

    return (button: HTMLButtonElement) => {
      if (restart?.phase === "asking" && restart.unit === row.unit) {
        cancel();
      } else {
        ask(row.unit, button);
      }
    };
  };

  return (
    <>
      <TabSection
        action={
          staleNote(machine, now) === null
            ? `Last report ${ago(host.receivedAt, now)}`
            : undefined
        }
        meta={unread ? undefined : servicesNote(usage, ports)}
        title="Services"
      >
        <FilterRow
          end={
            <>
              <ToolSearch
                label="Find a service"
                onChange={setQuery}
                value={query}
              />
              <Select
                className={TOOL_SELECT}
                icon={<UpDownIcon className="text-muted size-3.5 shrink-0" />}
                label="Sort by"
                labelShown={false}
                onChoose={(next) => {
                  const chosen = sorts.find(({ key }) => key === next);

                  if (chosen !== undefined) {
                    setSort(chosen.key);
                  }
                }}
                options={sorts.map(({ key, label }) => ({
                  label,
                  value: key,
                }))}
                value={sort}
              />
            </>
          }
        >
          <Choice
            className={SEGMENT}
            label="Show"
            onChoose={setFilter}
            options={SERVICE_FILTERS.map(({ key, label }) => ({
              count: unread ? undefined : counts[key],
              key,
              label,
            }))}
            value={filter}
          />
        </FilterRow>
        {rows.some(({ unit }) => unit === restart?.unit) ? null : (
          <RestartNotice
            machine={machine.name}
            onClose={cancel}
            restart={restart}
          />
        )}
        <Notice>
          <OpsNote
            hub={hub}
            machine={machine}
            ops={["restart-unit", "journal"]}
          />
        </Notice>
        {rows.length === 0 ? (
          <EmptyCard>{noneText(host, machine.name)}</EmptyCard>
        ) : (
          <ServiceTable
            journal={(row) =>
              ops.has("journal") && mayReadJournal(machine, row.unit)
            }
            machine={machine}
            onClose={cancel}
            onRestart={restartOf}
            ports={ports}
            restart={restart}
            rows={rows}
            usage={usage}
          />
        )}
        <Ask
          anchor={element}
          confirmLabel="Restart"
          message={
            restart === null ? "" : restartQuestion(machine.name, restart.unit)
          }
          onCancel={cancel}
          onConfirm={confirm}
          open={restart?.phase === "asking"}
          sending={restart?.phase === "sending"}
        />
      </TabSection>
      <NoT3 host={host} machine={machine} />
    </>
  );
};
