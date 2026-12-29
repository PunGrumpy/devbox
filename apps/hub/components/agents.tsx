import { memo, useId, useState } from "react";
import type { ReactNode } from "react";

import { Accounts } from "@/components/accounts";
import { IconTile } from "@/components/brand";
import { CARD, EmptyCard, WHOLE_LINK } from "@/components/frame";
import { ChevronIcon, PullRequestIcon, TerminalIcon } from "@/components/icons";
import { useIsPhone } from "@/components/is-phone";
import {
  NoneShown,
  TabRow,
  TEXT_LINK,
  Toolbar,
  ToolSearch,
} from "@/components/list";
import { Logo } from "@/components/logo";
import { AgentMark } from "@/components/mark";
import { PageLink } from "@/components/page-link";
import { Clipped } from "@/components/popover";
import { useRowFocus } from "@/components/row-focus";
import { fleetAccounts } from "@/lib/accounts";
import {
  AGENT_TABS,
  agentsLeftOut,
  agentTabs,
  fleetAgentsView,
  hostName,
  noAgentsFrom,
  silentSentences,
  TERMINAL,
} from "@/lib/agents";
import type { AgentStatus, FleetAgent } from "@/lib/agents";
import { useKeptWords } from "@/lib/kept";
import type { Machine } from "@/lib/machines";
import { hrefOf } from "@/lib/route";
import {
  changedAt,
  groupsOf,
  isAgentUnsaid,
  NO_PLACES,
  placesOf,
  pullRequestText,
  rowLink,
  sinceText,
  stoppedBy,
  titleOf,
  whereOf,
  workFound,
} from "@/lib/work";
import type { Work, WorkGroup } from "@/lib/work";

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

const RESTING: ReadonlySet<AgentStatus> = new Set(["done", "idle", "unknown"]);

const FIRST_RESTING = 6;

const statusHref = (machine: string | null, key: AgentStatus | "all") =>
  key === "all"
    ? hrefOf({ kind: "agents", machine })
    : hrefOf({ kind: "agents", status: key, machine });

/** A row's box and what is in it, which a phone folds into two lines. */
export const WORK_ROW =
  "relative flex min-h-13 items-center gap-3 px-3 py-2 @2xl:px-4";

export const WORK_WORDS =
  "min-w-0 flex-1 @2xl:grid @2xl:grid-cols-[minmax(0,1fr)_auto_auto_auto] @2xl:items-center @2xl:gap-x-3";

export const WORK_LINE = "flex items-center gap-2 @2xl:contents";

export const WORK_ABOUT =
  "text-muted flex min-h-5 flex-wrap items-center gap-x-2 gap-y-1 text-xs @2xl:contents";

export const WORK_SINCE =
  "flex w-12 shrink-0 items-center justify-between @2xl:col-start-4 @2xl:row-span-2 @2xl:row-start-1";

const ROW_LINK = `${WHOLE_LINK} scroll-my-8`;

const TAG = "inline-flex h-5 items-center gap-1 rounded-chip px-2";

const RowLink = ({ agent }: { agent: FleetAgent }) => {
  const { href, isAway } = rowLink(agent);
  const title = <Clipped>{titleOf(agent)}</Clipped>;

  return isAway ? (
    <a
      className={ROW_LINK}
      data-row={agent.key}
      href={href}
      rel="noreferrer"
      target="_blank"
    >
      {title}
    </a>
  ) : (
    <PageLink className={ROW_LINK} data-row={agent.key} href={href}>
      {title}
    </PageLink>
  );
};

const Since = ({
  agent,
  now,
  status,
}: {
  agent: FleetAgent;
  now: number;
  status: AgentStatus;
}) => {
  const at = changedAt(agent);
  const since = at === null ? "" : sinceText(at, now);

  return (
    <span className={`text-muted text-xs ${WORK_SINCE}`}>
      <AgentMark status={status} />
      {at === null ? null : (
        <time className="tabular-nums" dateTime={new Date(at).toISOString()}>
          {since}
          {since === "now" ? null : <span className="sr-only"> ago</span>}
        </time>
      )}
    </span>
  );
};

interface HelpersProps {
  controls: string;
  count: number;
  isOpen: boolean;
  onToggle: () => void;
  row: string;
}

const Helpers = ({ controls, count, isOpen, onToggle, row }: HelpersProps) => (
  <button
    aria-controls={isOpen ? controls : undefined}
    aria-expanded={isOpen}
    className={`edge hover:text-fg hover:bg-fg/4 relative cursor-pointer transition-[color,background-color] duration-(--speed-quick) after:absolute after:-inset-2 ${TAG}`}
    data-row={row}
    onClick={onToggle}
    type="button"
  >
    {count === 1 ? "1 helper" : `${count} helpers`}
    <ChevronIcon
      className={`size-2.5 shrink-0 transition-[rotate] duration-(--speed-turn) motion-reduce:transition-none ${isOpen ? "rotate-180" : "rotate-90"}`}
    />
  </button>
);

const HostMark = ({ host }: Pick<FleetAgent, "host">) => {
  if (host === null) {
    return null;
  }

  return (
    <span className="mr-1 inline-flex -translate-y-px align-middle">
      {host === TERMINAL ? (
        <TerminalIcon className="size-3" />
      ) : (
        <Logo fit id={host} name={hostName(host)} size={12} />
      )}
    </span>
  );
};

interface AgentPlaceProps {
  agent: FleetAgent;
  /** What `whereOf` or `whereHere` says of it. */
  where: string;
}

/** Where an agent is, after the mark of the app it runs in, and which agent it is for a screen reader. */
export const AgentPlace = ({ agent, where }: AgentPlaceProps) => (
  <>
    {isAgentUnsaid(agent) ? (
      <span className="sr-only">{`${agent.name}, `}</span>
    ) : null}
    <HostMark host={agent.host} />
    {where}
  </>
);

interface AgentLineProps {
  agent: FleetAgent;
  helpers?: ReactNode;
  isHelper?: boolean;
  now: number;
  status: AgentStatus;
}

const AgentLine = ({
  agent,
  helpers,
  isHelper = false,
  now,
  status,
}: AgentLineProps) => {
  const { account, app, name } = agent;
  const pullRequest = pullRequestText(agent);
  const stopped = stoppedBy(agent, now);
  const mark = <Logo fit id={app ?? ""} name={name} size={16} />;

  return (
    <div
      className={`hover:bg-fg/4 transition-[background-color] duration-(--speed-quick) hover:duration-0 ${WORK_ROW}`}
    >
      {isHelper ? (
        <span className="text-muted grid size-9 shrink-0 place-items-center">
          {mark}
        </span>
      ) : (
        <IconTile>{mark}</IconTile>
      )}
      <div className={WORK_WORDS}>
        <div className={WORK_LINE}>
          <span className="min-w-0 flex-1 text-sm">
            <RowLink agent={agent} />
          </span>
          <Since agent={agent} now={now} status={status} />
        </div>
        <div className={WORK_ABOUT}>
          <span className="wrap-anywhere @2xl:col-start-1 @2xl:row-start-2">
            {stopped === null ? null : (
              <span className="text-destructive">{`${stopped}. `}</span>
            )}
            {isHelper ? (
              <>
                <span className="sr-only">{`${name}, `}</span>
                {STATUS_LABEL[status]}
              </>
            ) : (
              <AgentPlace agent={agent} where={whereOf(agent)} />
            )}
          </span>
          {account === null ? null : (
            <span className="wrap-anywhere @2xl:col-start-3 @2xl:row-span-2 @2xl:row-start-1 @2xl:max-w-40">
              {account}
            </span>
          )}
          {helpers === undefined && pullRequest === null ? null : (
            <span className="flex shrink-0 items-center gap-2 @max-2xl:ml-auto @2xl:col-start-2 @2xl:row-span-2 @2xl:row-start-1">
              {helpers}
              {pullRequest === null ? null : (
                <span className={`edge ${TAG}`}>
                  <PullRequestIcon className="size-3 shrink-0" />
                  <span className="sr-only">Pull request </span>
                  <span className="tabular-nums">{pullRequest}</span>
                </span>
              )}
            </span>
          )}
        </div>
      </div>
    </div>
  );
};

interface WorkRowProps {
  isOpen: boolean;
  now: number;
  onToggle: () => void;
  work: Work;
}

const WorkRow = ({
  isOpen,
  now,
  onToggle,
  work: { agent, helpers, status },
}: WorkRowProps) => {
  const list = useId();

  return (
    <li>
      <AgentLine
        agent={agent}
        helpers={
          helpers.length === 0 ? undefined : (
            <Helpers
              controls={list}
              count={helpers.length}
              isOpen={isOpen}
              onToggle={onToggle}
              row={agent.key}
            />
          )
        }
        now={now}
        status={status}
      />
      {isOpen && helpers.length > 0 ? (
        <ul id={list}>
          {helpers.map((helper) => (
            <li key={helper.key}>
              <AgentLine
                agent={helper}
                isHelper
                now={now}
                status={helper.status}
              />
            </li>
          ))}
        </ul>
      ) : null}
    </li>
  );
};

interface GroupProps {
  group: WorkGroup;
  more: { readonly count: number; readonly href: string } | null;
  now: number;
  onToggle: (key: string) => void;
  opened: ReadonlySet<string>;
}

const Group = ({
  group: { status, work },
  more,
  now,
  onToggle,
  opened,
}: GroupProps) => {
  const heading = useId();

  return (
    <section aria-labelledby={heading}>
      <h2 className="text-muted mb-2 text-xs" id={heading}>
        {STATUS_LABEL[status]}
      </h2>
      <ul className={`divide-line @container divide-y ${CARD}`}>
        {(more === null ? work : work.slice(0, FIRST_RESTING)).map((each) => (
          <WorkRow
            isOpen={opened.has(each.agent.key)}
            key={each.agent.key}
            now={now}
            onToggle={() => {
              onToggle(each.agent.key);
            }}
            work={each}
          />
        ))}
        {more === null ? null : (
          <li>
            <PageLink
              className="text-muted hover:text-fg hover:bg-fg/4 flex min-h-11 items-center px-4 text-sm -outline-offset-2 transition-[color,background-color] duration-(--speed-quick)"
              data-row={status}
              href={more.href}
            >
              {`Show all ${more.count}`}
            </PageLink>
          </li>
        )}
      </ul>
    </section>
  );
};

const toggled = (keys: ReadonlySet<string>, key: string) =>
  keys.has(key)
    ? new Set([...keys].filter((each) => each !== key))
    : new Set([...keys, key]);

interface FleetAgentsProps {
  machine: string | null;
  machines: readonly Machine[];
  now: number;
  /** The one status the address shows, or null for every agent. */
  status: AgentStatus | null;
}

/**
 * What every coding agent is at, whatever app it runs in, waiting for you first: a row for each piece of
 * work that opens it, with the helpers it started folded into it. Tabs show one status at its own
 * address, and the address can name one machine. The accounts they run on come first, and on a phone
 * after the work. Under the rows is how many a machine left out, and the last line names the machines
 * that show no agents, and opens to say why.
 */
export const FleetAgents = memo(
  ({ machine, machines, now, status }: FleetAgentsProps) => {
    const [query, setQuery] = useKeptWords("search", "");
    const [opened, setOpened] = useState<ReadonlySet<string>>(new Set());
    const [before, setBefore] = useState(NO_PLACES);

    const isPhone = useIsPhone();
    const holder = useRowFocus<HTMLDivElement>();
    const view = fleetAgentsView({ machines }, machine);
    const places = placesOf(view.agents, before);

    if (places !== before) {
      setBefore(places);
    }

    const tabs = agentTabs(view.agents, status);

    const inTab = view.agents.filter(
      (agent) => status === null || agent.status === status
    );

    const groups = groupsOf(workFound(inTab, query), places);

    const isWhole = status === null && query.trim() === "";

    const moreOf = ({ status: at, work }: WorkGroup) =>
      isWhole && RESTING.has(at) && work.length > FIRST_RESTING
        ? {
            count: tabs.find(({ key }) => key === at)?.count ?? work.length,
            href: statusHref(view.machine, at),
          }
        : null;

    const accounts = fleetAccounts(view.machines, now);
    const leftOut = agentsLeftOut(view.machines);

    const cards =
      accounts.length === 0 ? null : (
        <Accounts accounts={accounts} key="accounts" machines={view.machines} />
      );

    return (
      <div className="contents" ref={holder}>
        {isPhone ? null : cards}
        {view.empty === null ? (
          <TabRow
            current={status ?? "all"}
            label="Status"
            tabs={tabs.map(({ count, key }) => ({
              key,
              href: statusHref(view.machine, key),
              label: (
                <>
                  {AGENT_TABS[key]}{" "}
                  <span className="text-muted min-w-[2ch] tabular-nums">
                    {count}
                  </span>
                </>
              ),
            }))}
          />
        ) : null}
        {view.unknown === null ? null : (
          <p className="text-fg max-w-(--measure) text-sm leading-normal">{`The hub knows no machine called “${view.unknown}”, so this shows every machine.`}</p>
        )}
        {view.empty === null ? (
          <Toolbar>
            <ToolSearch
              label="Search agents"
              onChange={setQuery}
              value={query}
            />
          </Toolbar>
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
        {view.empty === null && groups.length === 0 ? (
          <NoneShown
            onClear={() => {
              setQuery("");
            }}
            query={query}
            searched="title, project, app, account, machine or pull request"
          >
            {status === null ? "No agents." : NONE[status]}
            <a
              className={TEXT_LINK}
              href={hrefOf({ kind: "agents", machine: view.machine })}
            >
              See every agent
            </a>
          </NoneShown>
        ) : null}
        {groups.map((group) => (
          <Group
            group={group}
            key={group.status}
            more={moreOf(group)}
            now={now}
            onToggle={(key) => {
              setOpened(toggled(opened, key));
            }}
            opened={opened}
          />
        ))}
        {leftOut === null ? null : (
          <p className="text-muted max-w-(--measure) text-sm leading-normal">
            {leftOut}
          </p>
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
        {isPhone ? cards : null}
      </div>
    );
  }
);

FleetAgents.displayName = "FleetAgents";
