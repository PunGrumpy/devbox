import { memo, useId } from "react";
import type { ReactNode, RefObject } from "react";

import { hub } from "@/components/factory-hub";
import { hostName, needsYou } from "@/lib/agents";
import type { AgentStatus } from "@/lib/agents";
import {
  partOf,
  piecesIn,
  pieceState,
  pieceTitle,
  STATUS_LABEL,
} from "@/lib/factory";
import type { AgentPiece, Piece, WorkFilter, WorkLine } from "@/lib/factory";
import { STATION_LABEL, STATIONS } from "@/lib/stations";
import type { Station } from "@/lib/stations";
import {
  changedAt,
  pullRequestText,
  sinceText,
  stoppedBy,
  wayTo,
} from "@/lib/work-found";

/** How many rows show before `Show all`. */
export const FIRST_ROWS = 14;

const NONE_AT = {
  agent: "No agent has work in hand.",
  board: "Nothing is on a Board.",
  merged: "Nothing is merged.",
  "pull-request": "Nothing is in a pull request.",
} satisfies Record<Station, string>;

const NONE = {
  blocked: "No agent is waiting for you.",
  done: "No agent is done.",
  failed: "No agent failed.",
  idle: "No agent is idle.",
  unknown: "Every agent’s status is known.",
  working: "No agent is working.",
} satisfies Record<AgentStatus, string>;

const noneSaid = ({ at, machine, status }: WorkFilter) => {
  if (status !== null) {
    return NONE[status];
  }

  if (at !== null) {
    return NONE_AT[at];
  }

  return machine === null ? "No work." : `No work on ${machine}.`;
};

const hrefFor = ({ at, machine, status }: WorkFilter) =>
  hub().hrefOf({
    machine,
    at: at ?? undefined,
    kind: "agents",
    status: status ?? undefined,
  });

const placeOf = (piece: Piece) => {
  if (piece.kind === "task") {
    return `#${piece.task.channel} on ${piece.machine}`;
  }

  const { name, place, project, session } = piece.agent;
  const what = project ?? (session.label === null ? place : name);

  return what === null ? `on ${piece.machine}` : `${what} on ${piece.machine}`;
};

interface RowWords {
  readonly account: string | null;
  readonly app: string;
  readonly host: string | null;
  readonly id: string;
  readonly link: string | null;
  readonly name: string;
  readonly pullRequest: string | null;
  readonly since: string | null;
  readonly state: string;
  readonly status: AgentStatus | null;
  readonly title: string;
  readonly where: string;
}

const wordsOf = (piece: Piece, now: number) => {
  const shared = {
    id: piece.key,
    state: pieceState(piece),
    title: pieceTitle(piece),
    where: placeOf(piece),
  };

  if (piece.kind === "task") {
    return {
      ...shared,
      account: null,
      app: "board",
      host: "board",
      link: null,
      name: "Board",
      pullRequest: null,
      since: null,
      status: null,
    } satisfies RowWords;
  }

  const { agent, at, status } = piece;
  const changed = changedAt(agent);

  return {
    ...shared,
    account: agent.account,
    app: agent.app ?? "",
    host: agent.host,
    link: agent.link,
    name: agent.name,
    pullRequest: pullRequestText(agent),
    since: changed === null ? null : sinceText(changed, now),
    status: at === "agent" ? status : null,
  } satisfies RowWords;
};

const inApp = (name: string, host: string | null) =>
  host === null || name.endsWith(hostName(host))
    ? ", "
    : ` in ${hostName(host)}, `;

const requestSaid = (agent: AgentPiece["agent"]) => {
  const request = pullRequestText(agent);

  return request === null ? "" : `, pull request ${request}`;
};

interface RowProps extends RowWords {
  children?: ReactNode;
  helpers: number;
  isCurrent: boolean;
  isOpen: boolean;
  onPick: (key: string) => void;
}

const Row = memo(
  ({
    account,
    app,
    children,
    helpers,
    host,
    id,
    isCurrent,
    isOpen,
    link,
    name,
    onPick,
    pullRequest,
    since,
    state,
    status,
    title,
    where,
  }: RowProps) => {
    const {
      AgentMark,
      Clipped,
      HostMark,
      IconTile,
      LinkOutIcon,
      Logo,
      PullRequestIcon,
    } = hub();

    return (
      <li
        className="factory-row"
        data-current={isCurrent ? "" : undefined}
        data-row-of={id}
      >
        <div className="factory-line">
          <button
            aria-expanded={isOpen}
            className="factory-hit"
            data-row={id}
            onClick={() => {
              onPick(id);
            }}
            type="button"
          >
            <IconTile>
              <Logo fit id={app} name={name} size={16} />
            </IconTile>
            <Clipped className="factory-title">{title}</Clipped>
            <span className="sr-only">, </span>
            <span className="factory-state">
              {status === null ? null : <AgentMark status={status} />}
              {state}
            </span>
            <span className="sr-only">{`, ${name}`}</span>
            <span className="factory-about">
              <span className="factory-where">
                <HostMark host={host} />
                <span className="sr-only">{inApp(name, host)}</span>
                <span className="truncate">{where}</span>
              </span>
              <span className="factory-account">
                {account === null ? null : (
                  <>
                    <span className="sr-only">, account </span>
                    <span className="truncate">{account}</span>
                  </>
                )}
              </span>
            </span>
            <span className="factory-request">
              {helpers === 0 ? null : (
                <span className="factory-chip">
                  <span className="sr-only">, </span>
                  {helpers === 1 ? "1 helper" : `${helpers} helpers`}
                </span>
              )}
              {pullRequest === null ? null : (
                <span className="factory-chip tabular-nums">
                  <PullRequestIcon className="size-3 shrink-0" />
                  <span className="sr-only">, pull request </span>
                  {pullRequest}
                </span>
              )}
            </span>
            <span className="factory-since tabular-nums">
              {since === null ? null : (
                <>
                  <span className="sr-only">, changed </span>
                  {since}
                  {since === "now" ? null : (
                    <span className="sr-only"> ago</span>
                  )}
                </>
              )}
            </span>
          </button>
          {link === null || host === null ? null : (
            <a
              aria-label={`Open ${title} in ${hostName(host)}`}
              className="factory-open"
              href={link}
              rel="noreferrer"
              target="_blank"
            >
              <LinkOutIcon className="size-3.5" />
            </a>
          )}
        </div>
        {children}
      </li>
    );
  }
);

Row.displayName = "Row";

const detailOf = (piece: AgentPiece, now: number) => {
  const { agent } = piece;
  const stopped = stoppedBy(agent, now);

  if (stopped !== null) {
    return `${stopped}.`;
  }

  if (agent.link === null) {
    return `It is ${wayTo(agent)}.`;
  }

  return needsYou(agent)
    ? `What it says stays on ${agent.machine}, so you read it there.`
    : null;
};

/** What a row opens to: where the work is and what opens it, and the helpers it started. */
export const PieceDetail = ({
  helpers,
  now,
  piece,
}: {
  helpers: readonly AgentPiece[];
  now: number;
  piece: Piece;
}) => {
  const { Clipped, hrefOf, LinkOutIcon, Logo, PageLink, SMALL_ACTION_LINK } =
    hub();

  if (piece.kind === "task") {
    return (
      <div className="factory-detail">
        <p>{`On the Board of ${piece.machine}. ${pieceState(piece)}.`}</p>
        <PageLink
          className={SMALL_ACTION_LINK}
          href={hrefOf({
            kind: "machine",
            name: piece.machine,
            tab: "activity",
          })}
        >
          See the Board
        </PageLink>
      </div>
    );
  }

  const { agent } = piece;
  const words = detailOf(piece, now);

  return (
    <div className="factory-detail">
      <p className="factory-whole text-muted wrap-anywhere">
        {agent.account === null
          ? placeOf(piece)
          : `${placeOf(piece)} · ${agent.account}`}
      </p>
      {words === null ? null : <p className="wrap-anywhere">{words}</p>}
      {agent.link === null ? (
        <PageLink
          className={SMALL_ACTION_LINK}
          href={hrefOf({
            kind: "machine",
            name: agent.machine,
            tab: "overview",
          })}
        >
          See the machine
        </PageLink>
      ) : (
        <a
          className={`${SMALL_ACTION_LINK} gap-1`}
          href={agent.link}
          rel="noreferrer"
          target="_blank"
        >
          {`Open in ${hostName(agent.host ?? "t3")}`}
          <LinkOutIcon className="size-3 shrink-0" />
        </a>
      )}
      {helpers.length === 0 ? null : (
        <ul aria-label="Helpers" className="factory-helpers">
          {helpers.map((helper) => (
            <li key={helper.key}>
              <Logo
                fit
                id={helper.agent.app ?? ""}
                name={helper.agent.name}
                size={12}
              />
              {helper.agent.link === null ? (
                <Clipped>{pieceTitle(helper)}</Clipped>
              ) : (
                <a
                  className="hover:text-fg min-w-0"
                  href={helper.agent.link}
                  rel="noreferrer"
                  target="_blank"
                >
                  <Clipped>{pieceTitle(helper)}</Clipped>
                </a>
              )}
              <span className="sr-only">
                {`, ${helper.agent.name}${inApp(helper.agent.name, helper.agent.host)}`}
              </span>
              <span className="text-muted ml-auto shrink-0">
                {pieceState(helper)}
              </span>
              <span className="sr-only">{requestSaid(helper.agent)}</span>
            </li>
          ))}
        </ul>
      )}
    </div>
  );
};

const Chip = ({
  children,
  href,
  what,
}: {
  children: string;
  href: string;
  what: string;
}) => {
  const { Clipped, CloseIcon, PageLink } = hub();

  return (
    <PageLink className="factory-chip factory-chip-off" href={href}>
      <Clipped>{children}</Clipped>
      <CloseIcon className="size-3 shrink-0" />
      <span className="sr-only">{`, show every ${what}`}</span>
    </PageLink>
  );
};

const Chips = ({ filter }: { filter: WorkFilter }) => {
  const { at, machine, status } = filter;

  return (
    <>
      {at === null ? null : (
        <Chip href={hrefFor({ ...filter, at: null })} what="station">
          {STATION_LABEL[at]}
        </Chip>
      )}
      {machine === null ? null : (
        <Chip href={hrefFor({ ...filter, machine: null })} what="machine">
          {machine}
        </Chip>
      )}
      {status === null ? null : (
        <Chip href={hrefFor({ ...filter, status: null })} what="status">
          {STATUS_LABEL[status]}
        </Chip>
      )}
    </>
  );
};

const StationTabs = ({
  filter,
  pieces,
}: {
  filter: WorkFilter;
  pieces: readonly Piece[];
}) => {
  const { TabRow } = hub();

  const here = pieces.filter(
    ({ machine }) => machine === (filter.machine ?? machine)
  );

  return (
    <TabRow
      bare
      current={filter.at ?? (filter.status === null ? "all" : "")}
      label="Station"
      tabs={[
        {
          count: here.length,
          href: hrefFor({ at: null, machine: filter.machine, status: null }),
          key: "all",
          label: "All",
        },
        ...STATIONS.map((at) => ({
          count: here.filter((piece) => piece.at === at).length,
          href: hrefFor({ at, machine: filter.machine, status: null }),
          key: at,
          label: STATION_LABEL[at],
        })),
      ]}
    />
  );
};

interface FactoryListProps {
  /** Every line there is, before the filter. */
  all: readonly WorkLine[];
  current: string | null;
  /** Why there is no agent in the filter, where the machines say, or null when there is one. */
  empty: string | null;
  filter: WorkFilter;
  hasTabs: boolean;
  holder: RefObject<HTMLDivElement | null>;
  /** Whether it has the work of one place alone, whose name and count the bar says. */
  isNear: boolean;
  isWhole: boolean;
  /** Those of `all` in the filter that hold the words of the search. */
  lines: readonly WorkLine[];
  now: number;
  onAll: () => void;
  onPick: (key: string) => void;
  onSearch: (query: string) => void;
  picked: string | null;
  query: string;
  showsAll: boolean;
}

/**
 * All the work there is, a row each: what needs a person first, then what is worked at, what waits in
 * a pull request or on a Board, what rests, and what is merged. A row opens to say where the work is.
 * The first few show and `Show all` has the rest, but a filter or a search shows all it finds.
 */
export const FactoryList = memo(
  ({
    all,
    current,
    empty,
    filter,
    hasTabs,
    holder,
    isNear,
    isWhole,
    lines,
    now,
    onAll,
    onPick,
    onSearch,
    picked,
    query,
    showsAll,
  }: FactoryListProps) => {
    const { hrefOf, NoneShown, TEXT_LINK, ToolSearch } = hub();
    const heading = useId();
    const list = useId();
    const pieces = piecesIn(all);
    const count = piecesIn(lines).length;

    const asking = lines.filter(
      ({ piece }) => piece.kind === "agent" && needsYou(piece.agent)
    ).length;

    const isFiltered =
      filter.at !== null || filter.machine !== null || filter.status !== null;

    const first = Math.max(FIRST_ROWS, asking);
    const isCut = isWhole && !showsAll && lines.length > first;
    const shown = isCut ? lines.slice(0, first) : lines;

    return (
      <section aria-labelledby={heading} className="factory-work" ref={holder}>
        <header className="factory-head">
          <h2 className="font-heading shrink-0 text-sm" id={heading}>
            Work{" "}
            {isNear ? null : (
              <span className="text-muted tabular-nums">{count}</span>
            )}
          </h2>
          {all.length === 0 ? null : (
            <div className="ml-auto flex min-w-0 flex-1 justify-end">
              <ToolSearch
                label="Search work"
                onChange={onSearch}
                value={query}
              />
            </div>
          )}
        </header>
        {hasTabs && all.length > 0 ? (
          <StationTabs filter={filter} pieces={pieces} />
        ) : null}
        {isFiltered && !isNear ? (
          <div className="factory-chips">
            <Chips filter={filter} />
          </div>
        ) : null}
        {lines.length === 0 ? (
          <NoneShown
            onClear={() => {
              onSearch("");
            }}
            query={query}
            searched="title, project, app, account, machine or pull request"
          >
            {empty ?? noneSaid(filter)}
            {isFiltered ? (
              <a
                className={TEXT_LINK}
                href={hrefOf({ kind: "agents", machine: null })}
              >
                See all the work
              </a>
            ) : null}
          </NoneShown>
        ) : null}
        {shown.length === 0 ? null : (
          <ul className="factory-rows" id={list}>
            {shown.map(({ helpers, piece }) => {
              const isOpen =
                piece.key === picked ||
                helpers.some(({ key }) => key === picked);

              return (
                <Row
                  key={`${piece.key}\n${partOf(piece)}`}
                  {...wordsOf(piece, now)}
                  helpers={helpers.length}
                  isCurrent={isOpen || piece.key === current}
                  isOpen={isOpen}
                  onPick={onPick}
                >
                  {isOpen ? (
                    <PieceDetail helpers={helpers} now={now} piece={piece} />
                  ) : null}
                </Row>
              );
            })}
            {isCut ? (
              <li>
                <button className="factory-all" onClick={onAll} type="button">
                  {`Show all ${count}`}
                </button>
              </li>
            ) : null}
          </ul>
        )}
      </section>
    );
  }
);

FactoryList.displayName = "FactoryList";
