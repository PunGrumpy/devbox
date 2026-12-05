import { useId } from "react";

import { PageHead, PANEL } from "@/components/frame";
import { Logo } from "@/components/logo";
import { AgentMark } from "@/components/mark";
import { PageLink } from "@/components/page-link";
import { Clipped } from "@/components/popover";
import {
  fleetAgentsView,
  noAgentsFrom,
  REX_TERMINALS,
  silentSentences,
} from "@/lib/agents";
import type { AgentStatus, FleetAgent } from "@/lib/agents";
import type { Machine } from "@/lib/machines";
import { hrefOf, router } from "@/lib/route";

const GROUP_LABEL = {
  blocked: "Waiting for you",
  done: "Done",
  failed: "Failed",
  idle: "Idle",
  unknown: "Status unknown",
  working: "Working",
} satisfies Record<AgentStatus, string>;

const EVERY_AGENT = hrefOf({ kind: "agents", machine: null });

interface MachineFilterProps {
  machine: string | null;
  machines: readonly Machine[];
}

const MachineFilter = ({ machine, machines }: MachineFilterProps) => {
  const id = useId();

  if (machines.length === 0) {
    return null;
  }

  return (
    <div className="flex flex-wrap items-center gap-2">
      <label className="sr-only" htmlFor={id}>
        Machine
      </label>
      <select
        className="edge text-nav text-ink h-7.5 max-w-full cursor-pointer rounded-full px-3 [--fill:var(--surface)]"
        id={id}
        onChange={(event) => {
          router.navigate({
            kind: "agents",
            machine: event.target.value === "" ? null : event.target.value,
          });
        }}
        value={machine ?? ""}
      >
        <option value="">All machines</option>
        {machines.map(({ name }) => (
          <option key={name} value={name}>
            {name}
          </option>
        ))}
      </select>
    </div>
  );
};

const Row = ({ agent }: { agent: FleetAgent }) => {
  const { app, machine, name, session, status } = agent;

  return (
    <li className="side:grid-cols-[0.5rem_minmax(0,14rem)_minmax(0,1fr)_auto] grid grid-cols-[0.5rem_minmax(0,1fr)] items-center gap-x-3 gap-y-0.5 px-4 py-2">
      <span className="col-start-1 row-start-1 flex">
        <AgentMark status={status} />
      </span>
      <span className="col-start-2 row-start-1 flex min-w-0 items-center gap-2">
        <Logo className="text-soft" id={app ?? ""} name={name} size={14} slot />
        <Clipped>{name}</Clipped>
      </span>{" "}
      <span className="text-nav text-soft side:contents col-start-2 row-start-2 flex min-w-0 flex-wrap gap-x-1.5">
        <Clipped
          className={`side:col-start-3 side:row-start-1 ${session.label === null ? "text-muted" : ""}`}
        >
          {session.label ?? "A session with no name"}
        </Clipped>{" "}
        <span className="side:col-start-4 side:row-start-1 side:text-right whitespace-nowrap">
          <span className="text-muted">in Rex on </span>
          <PageLink
            className="hover:text-ink motion-safe:transition-[color] motion-safe:duration-(--speed-quick) motion-safe:ease-out"
            href={hrefOf({ kind: "machine", name: machine, tab: "overview" })}
          >
            {machine}
          </PageLink>
        </span>
      </span>
    </li>
  );
};

interface GroupProps {
  agents: readonly FleetAgent[];
  status: AgentStatus;
}

const Group = ({ agents, status }: GroupProps) => {
  const heading = useId();

  return (
    <section
      aria-labelledby={heading}
      className="border-rule-half border-t first:border-t-0"
    >
      <h2
        className="text-label flex items-center gap-2 px-4 pt-3 pb-0.5 text-[0.8125rem]"
        id={heading}
      >
        {GROUP_LABEL[status]}
        <span className="text-muted tabular-nums">
          <span className="sr-only">, </span>
          {agents.length}
        </span>
      </h2>
      {agents.length === 0 ? (
        <p className="text-nav text-muted px-4 pt-1 pb-3">
          No agent is waiting for you.
        </p>
      ) : (
        <ul className="pb-1.5">
          {agents.map((agent) => (
            <Row agent={agent} key={agent.key} />
          ))}
        </ul>
      )}
    </section>
  );
};

interface FleetAgentsProps {
  machine: string | null;
  machines: readonly Machine[];
}

/**
 * Every coding agent Rex reports across the fleet, by status, waiting for you first, with a filter
 * for one machine that lives in the address. Below them, one line names the machines that show
 * none, and opens to say why.
 */
export const FleetAgents = ({ machine, machines }: FleetAgentsProps) => {
  const view = fleetAgentsView({ machines }, machine);

  return (
    <>
      <PageHead title="Agents" />
      <div className="text-nav text-soft flex max-w-(--measure) flex-col gap-1.5 leading-normal">
        <p>{`The coding agents Rex reports, from up to ${REX_TERMINALS} terminals on each machine. An agent started outside Rex does not show.`}</p>
        {view.unknown === null ? null : (
          <p className="text-ink">{`The hub knows no machine called “${view.unknown}”, so this shows every machine.`}</p>
        )}
      </div>
      <MachineFilter machine={view.machine} machines={machines} />
      {view.empty === null ? (
        <div className={`${PANEL} overflow-hidden`}>
          {view.groups.map(({ agents, status }) =>
            agents.length === 0 && status !== "blocked" ? null : (
              <Group agents={agents} key={status} status={status} />
            )
          )}
        </div>
      ) : (
        <div
          className={`${PANEL} text-nav text-soft flex flex-wrap items-center gap-x-3 gap-y-2 p-4`}
        >
          <p className="max-w-(--measure)">{view.empty}</p>
          {view.machine === null ? null : (
            <a
              className="text-ink hover:text-soft underline underline-offset-3 motion-safe:transition-[color] motion-safe:duration-(--speed-quick) motion-safe:ease-out"
              href={EVERY_AGENT}
            >
              Show every machine’s agents
            </a>
          )}
        </div>
      )}
      {view.machine !== null || view.silent.length === 0 ? null : (
        <details className="text-nav text-soft max-w-(--measure) leading-normal">
          <summary className="hover:text-ink w-fit cursor-pointer transition-[color] duration-(--speed-quick) ease-out">
            {noAgentsFrom(view.silent)}
          </summary>
          <div className="mt-1.5 flex flex-col gap-1.5">
            {silentSentences(view.silent).map((sentence) => (
              <p key={sentence}>{sentence}</p>
            ))}
          </div>
        </details>
      )}
    </>
  );
};
