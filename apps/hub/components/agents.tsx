import { useState } from "react";

import { SystemMark } from "@/components/brand";
import { EmptyCard } from "@/components/frame";
import type { SolidName } from "@/components/icons";
import {
  ColumnHead,
  FlushTable,
  TabRow,
  TEXT_LINK,
  Toolbar,
  ToolSearch,
} from "@/components/list";
import { Logo } from "@/components/logo";
import { AgentMark } from "@/components/mark";
import { PageLink } from "@/components/page-link";
import { Clipped } from "@/components/popover";
import {
  agentsFound,
  agentTabs,
  fleetAgentsView,
  noAgentsFrom,
  REX_TERMINALS,
  silentSentences,
} from "@/lib/agents";
import type { AgentStatus, FleetAgent } from "@/lib/agents";
import type { Machine } from "@/lib/machines";
import { hrefOf } from "@/lib/route";

const STATUS_LABEL = {
  blocked: "Waiting for you",
  done: "Done",
  failed: "Failed",
  idle: "Idle",
  unknown: "Status unknown",
  working: "Working",
} satisfies Record<AgentStatus, string>;

const TABS = {
  all: { icon: "agents", label: "All" },
  blocked: { icon: "bell", label: "Waiting" },
  done: { icon: "online", label: "Done" },
  failed: { icon: "warning", label: "Failed" },
  idle: { icon: "clock", label: "Idle" },
  unknown: { icon: "info", label: "Status unknown" },
  working: { icon: "run", label: "Working" },
} satisfies Record<AgentStatus | "all", { icon: SolidName; label: string }>;

const NONE = {
  blocked: "No agent is waiting for you.",
  done: "No agent is done.",
  failed: "No agent failed.",
  idle: "No agent is idle.",
  unknown: "Every agent’s status is known.",
  working: "No agent is working.",
} satisfies Record<AgentStatus, string>;

const HEADS = [
  { icon: "agents", label: "Agent" },
  { icon: "folder", label: "Project" },
  { icon: "machines", label: "Machine" },
  { icon: "terminal", label: "Where" },
  { icon: "live", label: "Status" },
] as const satisfies readonly { icon: SolidName; label: string }[];

const tabHref = (machine: string | null, key: AgentStatus | "all") =>
  key === "all"
    ? hrefOf({ kind: "agents", machine })
    : hrefOf({ kind: "agents", status: key, machine });

interface AgentRowProps {
  agent: FleetAgent;
  machine: Machine | undefined;
}

const AgentRow = ({ agent, machine }: AgentRowProps) => {
  const { app, name, session, status } = agent;

  return (
    <tr className="hover:bg-hover transition-[background-color] duration-(--speed-quick)">
      <td>
        <span className="text-ink flex items-center gap-2">
          <Logo
            className="text-soft"
            id={app ?? ""}
            name={name}
            size={16}
            slot
          />
          <Clipped className="max-w-48">{name}</Clipped>
        </span>
      </td>
      <td className={session.label === null ? "text-muted" : "text-soft"}>
        <Clipped className="max-w-80">
          {session.label ?? "A session with no name"}
        </Clipped>
      </td>
      <td>
        <span className="flex items-center gap-2">
          {machine === undefined ? null : <SystemMark machine={machine} />}
          <PageLink
            className="text-ink hover:text-soft transition-[color] duration-(--speed-quick) ease-out"
            href={hrefOf({
              kind: "machine",
              name: agent.machine,
              tab: "overview",
            })}
          >
            {agent.machine}
          </PageLink>
        </span>
      </td>
      <td className="text-soft">Rex</td>
      <td className="w-full">
        <span
          className={`inline-flex items-center gap-1.5 ${status === "blocked" || status === "failed" ? "text-ink" : "text-soft"}`}
        >
          <AgentMark status={status} />
          {STATUS_LABEL[status]}
        </span>
      </td>
    </tr>
  );
};

interface NoneShownProps {
  machine: string | null;
  onClear: () => void;
  query: string;
  status: AgentStatus | null;
}

const NoneShown = ({ machine, onClear, query, status }: NoneShownProps) => {
  if (query.trim() !== "") {
    return (
      <EmptyCard>
        {`No agent’s name, session or machine holds “${query.trim()}”.`}
        <button className={TEXT_LINK} onClick={onClear} type="button">
          Clear the search
        </button>
      </EmptyCard>
    );
  }

  return (
    <EmptyCard>
      {status === null ? "No agents." : NONE[status]}
      <a className={TEXT_LINK} href={hrefOf({ kind: "agents", machine })}>
        See every agent
      </a>
    </EmptyCard>
  );
};

interface FleetAgentsProps {
  machine: string | null;
  machines: readonly Machine[];
  /** The one status the address shows, or null for every agent. */
  status: AgentStatus | null;
}

/**
 * Every coding agent Rex reports across the fleet as ServerOS lists a resource: tabs for every
 * agent and each status with their counts, at their own address, a search by name, session or
 * machine, then one table flush to the page, waiting for you first. The address can name one
 * machine. Below them, one line names the machines that show none, and opens to say why, and a
 * footnote says where the agents come from.
 */
export const FleetAgents = ({
  machine,
  machines,
  status,
}: FleetAgentsProps) => {
  const [query, setQuery] = useState("");
  const view = fleetAgentsView({ machines }, machine);
  const all = view.groups.flatMap(({ agents }) => agents);

  const inTab =
    status === null ? all : all.filter((each) => each.status === status);

  const shown = agentsFound(inTab, query);
  const byName = new Map(machines.map((each) => [each.name, each]));

  return (
    <>
      {view.empty === null ? (
        <TabRow
          current={status ?? "all"}
          label="Status"
          tabs={agentTabs(all, status).map(({ count, key }) => ({
            ...TABS[key],
            href: tabHref(view.machine, key),
            count,
            key,
          }))}
        />
      ) : null}
      {view.unknown === null ? null : (
        <p className="text-nav text-ink max-w-(--measure) leading-normal">{`The hub knows no machine called “${view.unknown}”, so this shows every machine.`}</p>
      )}
      {view.empty === null ? (
        <>
          <Toolbar>
            <ToolSearch
              label="Search agents"
              onChange={setQuery}
              value={query}
            />
          </Toolbar>
          {shown.length === 0 ? (
            <NoneShown
              machine={view.machine}
              onClear={() => {
                setQuery("");
              }}
              query={query}
              status={status}
            />
          ) : (
            <FlushTable label="Agents">
              <thead>
                <tr>
                  {HEADS.map(({ icon, label }) => (
                    <th key={label} scope="col">
                      <ColumnHead icon={icon}>{label}</ColumnHead>
                    </th>
                  ))}
                </tr>
              </thead>
              <tbody>
                {shown.map((agent) => (
                  <AgentRow
                    agent={agent}
                    key={agent.key}
                    machine={byName.get(agent.machine)}
                  />
                ))}
              </tbody>
            </FlushTable>
          )}
        </>
      ) : (
        <EmptyCard>
          {view.empty}
          {view.machine === null ? null : (
            <a
              className={TEXT_LINK}
              href={hrefOf({ kind: "agents", machine: null })}
            >
              Show every machine’s agents
            </a>
          )}
        </EmptyCard>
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
      <p className="text-nav text-muted max-w-(--measure) leading-normal">{`The coding agents Rex reports, from up to ${REX_TERMINALS} terminals on each machine. An agent started outside Rex does not show.`}</p>
    </>
  );
};
