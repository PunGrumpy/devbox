"use client";

import { useEffect, useId, useRef, useState } from "react";

import { Ask, useFocusBack } from "@/components/actions";
import { BrandTile } from "@/components/brand";
import {
  BusyLabel,
  CARD,
  Choice,
  EmptyCard,
  Section,
} from "@/components/frame";
import { GaugeCell } from "@/components/gauge";
import { OpsNote } from "@/components/host";
import {
  ChevronIcon,
  CloseIcon,
  SearchIcon,
  UpDownIcon,
} from "@/components/icons";
import { SeverityMark, StatusDot } from "@/components/mark";
import { PageLink } from "@/components/page-link";
import { Clipped } from "@/components/popover";
import { Select } from "@/components/select";
import {
  allowedOps,
  canReadJournal,
  canRestart,
  restartQuestion,
} from "@/lib/host";
import type { DaemonHub, Service } from "@/lib/host";
import type { Host, Machine } from "@/lib/machines";
import { requestRestart } from "@/lib/ops";
import { hrefOf } from "@/lib/route";
import {
  countsOf,
  listedSockets,
  reportsUsage,
  SERVICE_FILTERS,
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

  useFocusBack(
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

const ROW_ACTION =
  "edge text-nav text-soft hover:text-ink press cursor-pointer rounded-full px-3 py-0.5 whitespace-nowrap [--fill:var(--paper)] disabled:cursor-default disabled:opacity-50 aria-busy:disabled:cursor-progress aria-busy:disabled:opacity-100";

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
    <span className="text-soft font-mono text-xs">{ports.join(" ")}</span>
  );

const Restarts = ({ count }: { count: number }) => (
  <span className="bg-severity-warning/12 text-severity-warning inline-flex h-4.5 items-center rounded-full px-1.5 text-xs font-medium tabular-nums">
    <span aria-hidden="true">{`↻ ${count}`}</span>
    <span className="sr-only">{`, restarted ${count} ${count === 1 ? "time" : "times"}`}</span>
  </span>
);

const Uptime = ({ row }: { row: ServiceRow }) => (
  <span className="inline-flex items-center gap-2">
    {row.since?.running === true ? (
      <span className="text-soft">{row.since.text}</span>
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
    { term: "Restarts", value: String(row.restarts) },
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
      <dl className="grid min-w-0 flex-[1_1_20rem] grid-cols-[auto_minmax(0,1fr)] gap-x-4 gap-y-1 text-[0.8125rem]">
        {facts.map(({ term, value }) => (
          <div className="contents" key={term}>
            <dt className="text-muted">{term}</dt>
            <dd className="text-soft min-w-0 font-mono text-xs/5 [overflow-wrap:anywhere] whitespace-normal">
              {value}
            </dd>
          </div>
        ))}
      </dl>
      {journal || onRestart !== null ? (
        <div className="ml-auto flex shrink-0 items-center gap-1.5">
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
              className={ROW_ACTION}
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

const WIDE = "max-side:hidden";

interface RowProps extends DetailProps {
  onToggle: () => void;
  open: boolean;
  ports: boolean;
  usage: boolean;
}

const Row = ({ onToggle, open, ports, usage, ...detail }: RowProps) => {
  const { row } = detail;
  const id = useId();

  return (
    <>
      <tr
        className="hover:bg-hover/60 cursor-pointer"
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
          className="max-side:w-full max-side:min-w-0 w-[38%] max-w-0 min-w-48 text-left font-normal"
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
            <span className="flex min-w-0 flex-col gap-0.5">
              <Clipped className="text-ink font-medium">{row.name}</Clipped>
              <Clipped className="text-muted text-xs">{row.line}</Clipped>
            </span>
          </button>
        </th>
        <td>
          <span
            className={`inline-flex items-center gap-[7px] ${row.state.tone === "urgent" ? "text-destructive" : "text-soft"}`}
          >
            <StatusDot tone={row.state.tone} />
            {row.state.word}
          </span>
        </td>
        {usage ? (
          <>
            <td className={WIDE}>
              {row.cpu === null ? (
                <Blank said="No reading" />
              ) : (
                <GaugeCell gauge={row.cpu} />
              )}
            </td>
            <td className={`${WIDE} tabular-nums`}>
              {row.memory === null ? (
                <Blank said="No reading" />
              ) : (
                <span className="flex flex-col">
                  <span className="text-ink">{row.memory.value}</span>
                  {row.memory.of === null ? null : (
                    <span className="text-muted text-xs">{row.memory.of}</span>
                  )}
                </span>
              )}
            </td>
          </>
        ) : null}
        <td className={`${WIDE} tabular-nums`}>
          <Uptime row={row} />
        </td>
        {ports ? (
          <td className={WIDE}>
            <PortList ports={row.ports} />
          </td>
        ) : null}
        <td aria-hidden="true" className="w-10 text-right">
          <ChevronIcon
            className={`text-muted inline-block size-3.5 transition-transform duration-(--speed-quick) ease-out ${open ? "rotate-180" : "rotate-90"}`}
          />
        </td>
      </tr>
      {open ? (
        <tr id={id}>
          <td
            className="bg-paper/50"
            colSpan={4 + (usage ? 2 : 0) + (ports ? 1 : 0)}
          >
            <Detail {...detail} />
          </td>
        </tr>
      ) : null}
    </>
  );
};

const SEARCH =
  "edge text-ink placeholder:text-muted caret-accent text-nav h-7.5 w-56 max-w-full min-w-0 rounded-full pr-3 pl-8 [--fill:var(--surface)]";

const SORT =
  "edge text-soft hover:text-ink press text-nav inline-flex h-7.5 cursor-pointer items-center gap-1.5 rounded-full pr-2.5 pl-3 whitespace-nowrap [--fill:var(--surface)]";

const HEAD = "text-left text-xs font-medium";

/**
 * Every system service a host reports, as ServerOS lists them: a filter by how each stands with
 * its counts, a search and a sort above one card that holds the table. A row shows the service's
 * logo, name and kind, its state, its CPU on a gauge and its memory against the machine's, how
 * long it has run and the ports it listens on. Its chevron opens what systemd says of it, with its
 * journal and a restart behind a question that names the unit, where the machine allows them.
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
  const [filter, setFilter] = useState<ServiceFilter>("all");
  const [query, setQuery] = useState("");
  const [sort, setSort] = useState<ServiceSort>("need");
  const [open, setOpen] = useState<ReadonlySet<string>>(new Set());
  const searchId = useId();
  const ops = allowedOps(machine);
  const { ask, cancel, confirm, element, restart } = useRestart(machine.name);
  const usage = reportsUsage(host);
  const ports = usage && listedSockets(host);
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

  return (
    <Section note={servicesNote(counts.all, usage, ports)} title="Services">
      <div className="flex flex-wrap items-center gap-2">
        <Choice
          className="text-nav max-w-full overflow-x-auto"
          label="Show"
          onChoose={setFilter}
          options={SERVICE_FILTERS.map(({ key, label }) => ({
            count: counts[key],
            key,
            label,
          }))}
          value={filter}
        />
        <div className="ml-auto flex min-w-0 items-center gap-2">
          <div className="relative min-w-0">
            <label className="sr-only" htmlFor={searchId}>
              Find a service
            </label>
            <SearchIcon className="text-muted pointer-events-none absolute top-1/2 left-3 size-3.5 -translate-y-1/2" />
            <input
              autoCapitalize="none"
              autoComplete="off"
              autoCorrect="off"
              className={SEARCH}
              id={searchId}
              onChange={(event) => {
                setQuery(event.target.value);
              }}
              placeholder="Find a service"
              spellCheck={false}
              type="search"
              value={query}
            />
          </div>
          <Select
            className={SORT}
            icon={<UpDownIcon className="text-label size-3.5 shrink-0" />}
            label="Sort by"
            labelShown={false}
            onChoose={(next) => {
              const chosen = sorts.find(({ key }) => key === next);

              if (chosen !== undefined) {
                setSort(chosen.key);
              }
            }}
            options={sorts.map(({ key, label }) => ({ label, value: key }))}
            value={sort}
          />
        </div>
      </div>
      {restart?.phase === "done" ? (
        <div
          aria-live="polite"
          className="enter text-nav flex items-start gap-3 leading-normal"
        >
          {restart.ok ? null : <SeverityMark severity="urgent" />}
          <p
            className={`min-w-0 flex-1 ${restart.ok ? "text-soft" : "text-ink"}`}
          >
            {restart.message}
          </p>
          <button
            aria-label="Close"
            className="text-muted hover:text-ink press grid size-7 shrink-0 cursor-pointer place-items-center rounded-full"
            onClick={cancel}
            type="button"
          >
            <CloseIcon className="size-3.5" />
          </button>
        </div>
      ) : null}
      {restart?.phase === "sending" ? (
        <p aria-live="polite" className="text-nav text-muted">
          {`Asking ${machine.name} to restart ${restart.unit}…`}
        </p>
      ) : null}
      <OpsNote hub={hub} machine={machine} ops={["restart-unit", "journal"]} />
      {rows.length === 0 ? (
        <EmptyCard>
          {host.services.length === 0
            ? "devboxd reported no system services."
            : "No service matches."}
        </EmptyCard>
      ) : (
        <div
          className={`${CARD} scroll-edge relative overflow-x-auto overscroll-x-contain`}
        >
          <table className="machine-table w-full border-collapse [&_tbody_:where(th,td)]:py-2.5">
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
                    <th className={`${HEAD} ${WIDE}`} scope="col">
                      CPU
                    </th>
                    <th className={`${HEAD} ${WIDE}`} scope="col">
                      Memory
                    </th>
                  </>
                ) : null}
                <th className={`${HEAD} ${WIDE}`} scope="col">
                  Uptime
                </th>
                {ports ? (
                  <th className={`${HEAD} ${WIDE}`} scope="col">
                    Ports
                  </th>
                ) : null}
                <th className="w-10" scope="col">
                  <span className="sr-only">Details</span>
                </th>
              </tr>
            </thead>
            <tbody>
              {rows.map((row) => {
                const service = byUnit.get(row.unit);

                const restartable =
                  service !== undefined &&
                  ops.has("restart-unit") &&
                  canRestart(service);

                return (
                  <Row
                    journal={ops.has("journal") && canReadJournal(row.unit)}
                    key={row.unit}
                    machine={machine.name}
                    onRestart={
                      restartable
                        ? (button) => {
                            if (
                              restart?.phase === "asking" &&
                              restart.unit === row.unit
                            ) {
                              cancel();
                            } else {
                              ask(row.unit, button);
                            }
                          }
                        : null
                    }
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
                );
              })}
            </tbody>
          </table>
        </div>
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
    </Section>
  );
};
