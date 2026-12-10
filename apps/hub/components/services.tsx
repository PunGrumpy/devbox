"use client";

import { useEffect, useId, useRef, useState } from "react";

import { Ask, useFocusBack } from "@/components/actions";
import { BusyLabel, CARD, Choice, Section } from "@/components/frame";
import { OpsNote, PanelNote } from "@/components/host";
import { CloseIcon } from "@/components/icons";
import { SeverityMark } from "@/components/mark";
import { PageLink } from "@/components/page-link";
import { Clipped } from "@/components/popover";
import {
  allowedOps,
  canReadJournal,
  canRestart,
  isFailed,
  restartQuestion,
  servicesShown,
  sinceText,
  subOf,
} from "@/lib/host";
import type { DaemonHub, Service, ServiceFilter } from "@/lib/host";
import type { Host, Machine } from "@/lib/machines";
import { requestRestart } from "@/lib/ops";
import { hrefOf } from "@/lib/route";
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

interface RowProps {
  journal: boolean;
  machine: string;
  now: number;
  onRestart: ((button: HTMLButtonElement) => void) | null;
  restart: Restart | null;
  service: Service;
}

const ServiceRow = ({
  journal,
  machine,
  now,
  onRestart,
  restart,
  service,
}: RowProps) => {
  const failed = isFailed(service);
  const since = sinceText(service, now);
  const sub = subOf(service);
  const mine = restart?.unit === service.unit;
  const sending = mine && restart.phase === "sending";
  const busy = restart !== null && restart.phase !== "done";

  return (
    <tr>
      <th
        className="max-side:max-w-44 max-w-80 text-left font-normal"
        scope="row"
      >
        <span className="block truncate font-mono text-[0.8125rem]">
          {service.unit}
        </span>
        {service.description === "" ? null : (
          <Clipped className="text-muted max-side:hidden text-[0.8125rem]">
            {service.description}
          </Clipped>
        )}
      </th>
      <td className={failed ? "text-destructive" : "text-soft"}>
        <span className="inline-flex items-center gap-2 whitespace-nowrap">
          {failed ? <SeverityMark severity="urgent" /> : null}
          {service.active}
          {sub === null ? null : (
            <span className="max-side:hidden">{`(${sub})`}</span>
          )}
        </span>
      </td>
      <td className="text-soft max-side:hidden text-right tabular-nums">
        {since ?? <span className="text-muted">–</span>}
      </td>
      <td className="text-soft max-side:hidden text-right tabular-nums">
        {service.restarts}
      </td>
      <td className="text-right">
        <span className="inline-flex items-center justify-end gap-1.5">
          {journal ? (
            <PageLink
              aria-label={`Logs of ${service.unit}`}
              className={ROW_ACTION}
              href={hrefOf({
                kind: "machine",
                name: machine,
                tab: "logs",
                unit: service.unit,
              })}
            >
              Logs
            </PageLink>
          ) : null}
          {onRestart === null ? null : (
            <button
              aria-busy={sending}
              aria-expanded={mine && restart.phase === "asking"}
              aria-label={`Restart ${service.unit}`}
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
        </span>
      </td>
    </tr>
  );
};

const SEARCH =
  "edge text-ink placeholder:text-muted caret-accent h-7.5 w-52 max-w-full min-w-0 rounded-full px-3 text-nav [--fill:var(--surface)]";

/**
 * Every system service a host reports, failed first, with how it stands, since when, and how many
 * times systemd restarted it. A search and a choice between all and failed narrow the list. Where
 * the machine allows it, a row offers its journal and, for a service devboxd would restart, a
 * restart behind a question that names the unit.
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
  const searchId = useId();
  const ops = allowedOps(machine);
  const { ask, cancel, confirm, element, restart } = useRestart(machine.name);
  const shown = servicesShown(host.services, filter, query);
  const failed = host.services.filter(isFailed).length;

  return (
    <Section
      controls={
        <>
          <label className="sr-only" htmlFor={searchId}>
            Find a service
          </label>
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
          <Choice
            className="text-[0.8125rem]"
            label="Show"
            onChoose={setFilter}
            options={[
              { key: "all", label: `All ${host.services.length}` },
              { key: "failed", label: `Failed ${failed}` },
            ]}
            value={filter}
          />
        </>
      }
      note={`${host.services.length} system services, failed first`}
      title="Services"
    >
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
      {shown.length === 0 ? (
        <PanelNote>
          {host.services.length === 0
            ? "devboxd reported no system services."
            : "No service matches."}
        </PanelNote>
      ) : (
        <div
          className={`${CARD} scroll-edge relative overflow-x-auto overscroll-x-contain`}
        >
          <table className="machine-table w-full border-collapse">
            <caption className="sr-only">
              {`System services on ${machine.name}, failed first, then by name.`}
            </caption>
            <thead>
              <tr>
                <th className="text-left font-normal" scope="col">
                  Service
                </th>
                <th className="text-left font-normal" scope="col">
                  State
                </th>
                <th
                  className="max-side:hidden text-right font-normal"
                  scope="col"
                >
                  Since
                </th>
                <th
                  className="max-side:hidden text-right font-normal"
                  scope="col"
                >
                  Restarts
                </th>
                <th className="text-right font-normal" scope="col">
                  <span className="sr-only">Actions</span>
                </th>
              </tr>
            </thead>
            <tbody>
              {shown.map((service) => (
                <ServiceRow
                  journal={ops.has("journal") && canReadJournal(service.unit)}
                  key={service.unit}
                  machine={machine.name}
                  now={now}
                  onRestart={
                    ops.has("restart-unit") && canRestart(service)
                      ? (button) => {
                          if (
                            restart?.phase === "asking" &&
                            restart.unit === service.unit
                          ) {
                            cancel();
                          } else {
                            ask(service.unit, button);
                          }
                        }
                      : null
                  }
                  restart={restart}
                  service={service}
                />
              ))}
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
