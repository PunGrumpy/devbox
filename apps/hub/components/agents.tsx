import { SystemMark } from "@/components/brand";
import { EmptyCard } from "@/components/frame";
import {
  FlushHead,
  FlushTable,
  TabRow,
  NoneShown,
  TEXT_LINK,
  Toolbar,
  ToolSearch,
  ListRows,
  WidestRows,
} from "@/components/list";
import { Logo } from "@/components/logo";
import { AgentMark } from "@/components/mark";
import { PageLink } from "@/components/page-link";
import { Clipped } from "@/components/popover";
import {
  AGENT_HEADS,
  AGENT_TABS,
  agentsFound,
  agentTabs,
  fleetAgentsView,
  noAgentsFrom,
  silentSentences,
  agentWords,
} from "@/lib/agents";
import type { AgentStatus, FleetAgent } from "@/lib/agents";
import { useFilled } from "@/lib/filled";
import { useKeptWords } from "@/lib/kept";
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

const NONE = {
  blocked: "No agent is waiting for you.",
  done: "No agent is done.",
  failed: "No agent failed.",
  idle: "No agent is idle.",
  unknown: "Every agent’s status is known.",
  working: "No agent is working.",
} satisfies Record<AgentStatus, string>;

const statusHref = (machine: string | null, key: AgentStatus | "all") =>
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
    <tr className="hover:bg-fg/6 transition-[background-color] duration-(--speed-quick)">
      <td>
        <span className="text-fg flex items-center gap-2">
          <Logo
            className="text-muted"
            id={app ?? ""}
            name={name}
            size={16}
            slot
          />
          <Clipped className="max-w-48">{name}</Clipped>
        </span>
      </td>
      <td>
        <span
          className={`flex items-center gap-2 ${status === "blocked" || status === "failed" ? "text-fg" : "text-muted"}`}
        >
          <AgentMark status={status} />
          {STATUS_LABEL[status]}
        </span>
      </td>
      <td className="text-muted">
        <Clipped className="max-w-[min(20rem,22cqw)]">
          {session.label ?? "A session with no name"}
        </Clipped>
      </td>
      <td className="w-full">
        <span className="flex items-center gap-2">
          {machine === undefined ? null : <SystemMark machine={machine} />}
          <PageLink
            className="text-fg hover:text-muted relative transition-[color] duration-(--speed-quick) ease-out pointer-coarse:after:absolute pointer-coarse:after:inset-x-0 pointer-coarse:after:-inset-y-3"
            href={hrefOf({
              kind: "machine",
              name: agent.machine,
              tab: "overview",
            })}
          >
            <Clipped className="max-w-[max(7rem,min(12rem,14cqw))]">
              {agent.machine}
            </Clipped>
          </PageLink>
        </span>
      </td>
    </tr>
  );
};

const widthWords = (agent: FleetAgent) => [
  STATUS_LABEL[agent.status],
  ...agentWords(agent),
];

interface FleetAgentsProps {
  machine: string | null;
  machines: readonly Machine[];
  /** The one status the address shows, or null for every agent. */
  status: AgentStatus | null;
}

/**
 * Every coding agent Rex and T3 Code report across the fleet as ServerOS lists a resource: tabs for
 * every agent and each status with their counts, at their own address, a search by name, session or
 * machine, then one table flush to the page, waiting for you first. The address can name one
 * machine. Below them, one line names the machines that show none, and opens to say why, and a
 * footnote says where the agents come from.
 */
export const FleetAgents = ({
  machine,
  machines,
  status,
}: FleetAgentsProps) => {
  const [query, setQuery] = useKeptWords("search", "");
  const view = fleetAgentsView({ machines }, machine);
  const all = view.groups.flatMap(({ agents }) => agents);

  const inTab =
    status === null ? all : all.filter((each) => each.status === status);

  const found = agentsFound(inTab, query);

  const fill = useFilled(found, {
    words: widthWords,
  });

  const draw = (agent: FleetAgent) => (
    <AgentRow
      agent={agent}
      key={agent.key}
      machine={byName.get(agent.machine)}
    />
  );

  const byName = new Map(machines.map((each) => [each.name, each]));

  return (
    <>
      {view.empty === null ? (
        <TabRow
          current={status ?? "all"}
          label="Status"
          tabs={agentTabs(all, status).map(({ count, key }) => ({
            count,
            key,
            href: statusHref(view.machine, key),
            label: AGENT_TABS[key],
          }))}
        />
      ) : null}
      {view.unknown === null ? null : (
        <p className="text-fg max-w-(--measure) text-sm leading-normal">{`The hub knows no machine called “${view.unknown}”, so this shows every machine.`}</p>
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
          {found.length === 0 ? (
            <NoneShown
              onClear={() => {
                setQuery("");
              }}
              query={query}
              searched="agent’s name, session or machine"
            >
              {status === null ? "No agents." : NONE[status]}
              <a
                className={TEXT_LINK}
                href={hrefOf({ kind: "agents", machine: view.machine })}
              >
                See every agent
              </a>
            </NoneShown>
          ) : (
            <FlushTable label="Agents">
              <FlushHead heads={AGENT_HEADS} />
              <ListRows fill={fill}>{draw}</ListRows>
              <WidestRows of={fill.widest}>{draw}</WidestRows>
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
        <details className="text-muted max-w-(--measure) text-sm leading-normal">
          <summary className="hover:text-fg relative w-fit cursor-pointer transition-[color] duration-(--speed-quick) ease-out after:absolute after:-inset-x-1 after:-inset-y-2 pointer-coarse:after:-inset-y-3">
            {noAgentsFrom(view.silent)}
          </summary>
          <div className="mt-2 flex flex-col gap-2">
            {silentSentences(view.silent).map((sentence) => (
              <p key={sentence}>{sentence}</p>
            ))}
          </div>
        </details>
      )}
      <p className="text-muted max-w-(--measure) text-sm">
        An agent started outside Rex and T3 Code does not show.
      </p>
    </>
  );
};
