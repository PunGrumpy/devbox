import { accountsOn } from "@/lib/accounts";
import type { FleetAccount } from "@/lib/accounts";
import { needsYou } from "@/lib/agents";
import type { AgentStatus, FleetAgent } from "@/lib/agents";
import type { BoardTask } from "@/lib/board";
import type { Machine } from "@/lib/machines";
import { signInDriver } from "@/lib/sign-ins";
import { STATION_LABEL } from "@/lib/stations";
import type { Station } from "@/lib/stations";
import {
  changedAt,
  groupsOf,
  NO_PLACES,
  placesOf,
  pullRequestText,
  titleOf,
  whereOf,
  withHelpers,
  workFound,
} from "@/lib/work";
import type { Places, Work } from "@/lib/work";

/** A task on the Board of `machine`. Nothing links it to the agent that may do it. */
export interface MachineTask {
  readonly machine: string;
  readonly task: BoardTask;
}

/** One piece of work as the Factory page shows it: an agent at it, or a task on a Board. */
export type Piece = {
  readonly at: Station;
  readonly key: string;
  readonly machine: string;
} & (
  | {
      readonly agent: FleetAgent;
      readonly kind: "agent";
      readonly status: AgentStatus;
    }
  | { readonly kind: "task"; readonly task: BoardTask }
);

export type AgentPiece = Extract<Piece, { kind: "agent" }>;

/** A row of the list: a piece of work, and those of the helpers folded into it. */
export interface WorkLine {
  readonly helpers: readonly AgentPiece[];
  readonly piece: Piece;
}

/** What the address of the page narrows the list to. */
export interface WorkFilter {
  readonly at: Station | null;
  readonly machine: string | null;
  readonly status: AgentStatus | null;
}

/** What the page calls each status, wherever an agent stands. */
export const STATUS_LABEL = {
  blocked: "Waiting for you",
  done: "Done",
  failed: "Failed",
  idle: "Idle",
  unknown: "Status unknown",
  working: "Working",
} satisfies Record<AgentStatus, string>;

const collator = new Intl.Collator("en", { numeric: true });

/**
 * Where an agent's work stands. It is in its pull request only while the agent rests, since one that
 * works, waits or failed has it in hand again. A pull request closed with no merge leaves it with
 * the agent.
 */
export const stationOf = (
  { thread }: Pick<FleetAgent, "thread">,
  status: AgentStatus
) => {
  const state = thread?.pullRequest?.state;

  if (status !== "idle") {
    return "agent" satisfies Station;
  }

  if (state === "merged") {
    return "merged" satisfies Station;
  }

  return state === "open" || state === "draft"
    ? ("pull-request" satisfies Station)
    : ("agent" satisfies Station);
};

const pieceOf = (agent: FleetAgent, status: AgentStatus) =>
  ({
    agent,
    status,
    at: stationOf(agent, status),
    key: agent.key,
    kind: "agent",
    machine: agent.machine,
  }) satisfies AgentPiece;

const taskPiece = ({ machine, task }: MachineTask) =>
  ({
    machine,
    task,
    at: "board",
    key: [machine, "task", task.id].join("\n"),
    kind: "task",
  }) satisfies Piece;

const standOf = (piece: Piece) =>
  piece.kind === "task" || piece.at !== "agent" ? piece.at : piece.status;

/** The part of the list that a piece is in. It is another only once the piece moves to another part. */
export const partOf = (piece: Piece) =>
  piece.kind === "agent" && needsYou(piece.agent) ? "need" : standOf(piece);

const ORDER: readonly (AgentStatus | Station)[] = [
  "working",
  "done",
  "pull-request",
  "board",
  "idle",
  "unknown",
  "merged",
];

/** What the lines keep their order by, so that a row moves only when its own state does. */
export interface Order {
  readonly places: Places;
  /** The keys of the agents that need a person, in the order the card has them. */
  readonly queue: readonly string[];
}

const linesIn = (
  work: readonly Work[],
  tasks: readonly MachineTask[],
  { places, queue }: Order
) => {
  const turns = new Map(queue.map((key, index) => [key, index]));

  const orderOf = ({ piece }: WorkLine) => {
    const turn = turns.get(piece.key);

    if (turn !== undefined) {
      return turn;
    }

    return turns.size + ORDER.indexOf(standOf(piece));
  };

  const lines: WorkLine[] = [
    ...groupsOf(work, places).flatMap((group) =>
      group.work.map(({ agent, helpers, status }) => ({
        helpers: helpers.map((helper) => pieceOf(helper, helper.status)),
        piece: pieceOf(agent, status),
      }))
    ),
    ...tasks.map((task) => ({ helpers: [], piece: taskPiece(task) })),
  ];

  return lines.toSorted((one, other) => orderOf(one) - orderOf(other));
};

/**
 * All the work there is, a line each: what needs a person first, then what is worked at, what is in a
 * pull request, on a Board, at rest, and last what is merged.
 */
export const allWork = (
  agents: readonly FleetAgent[],
  tasks: readonly MachineTask[],
  order: Order
) => linesIn(withHelpers(agents), tasks, order);

/** Every piece in `lines`, each helper after the one that started it. */
export const piecesIn = (lines: readonly WorkLine[]) =>
  lines.flatMap(({ helpers, piece }) => [piece, ...helpers]);

const taskHolds = ({ machine, task }: MachineTask, query: string) => {
  const wanted = query.trim().toLocaleLowerCase("en");

  return [task.text, task.channel, task.claimedBy ?? "", machine, "Board"].some(
    (text) => text.toLocaleLowerCase("en").includes(wanted)
  );
};

const isOf = <Part extends string>(wanted: Part | null, own: Part | null) =>
  wanted === null || wanted === own;

const isIn = (piece: Piece, { at, machine, status }: WorkFilter) =>
  isOf(at, piece.at) &&
  isOf(machine, piece.machine) &&
  isOf(status, piece.kind === "agent" ? piece.agent.status : null);

/** The part of `all` that is in the filter and holds the words of a search. */
export const workIn = (
  all: readonly WorkLine[],
  filter: WorkFilter,
  query: string,
  order: Order
) => {
  const found = piecesIn(all).filter((piece) => isIn(piece, filter));

  return linesIn(
    workFound(
      found.flatMap((piece) => (piece.kind === "agent" ? [piece.agent] : [])),
      query
    ),
    found.flatMap((piece) =>
      piece.kind === "task" && taskHolds(piece, query) ? [piece] : []
    ),
    order
  );
};

const stoodSince = (agent: FleetAgent) =>
  changedAt(agent) ?? Number.MAX_SAFE_INTEGER;

/**
 * The agents that need a person: those that wait first, then those that failed, and in each the one
 * that has stood the longest first. One that says no time comes after those that do.
 */
export const inNeed = (agents: readonly FleetAgent[]) =>
  agents
    .filter(needsYou)
    .toSorted(
      (one, other) =>
        Number(one.status === "failed") - Number(other.status === "failed") ||
        stoodSince(one) - stoodSince(other) ||
        collator.compare(one.key, other.key)
    );

/**
 * `keys` in the order a person has them in: those that were there `before` keep it, and what is new
 * goes to the end, so the one in hand never moves. Hands back `before` when nothing changed.
 */
export const keepOrder = (
  before: readonly string[],
  keys: readonly string[]
) => {
  const now = new Set(keys);
  const had = new Set(before);

  const next = [
    ...before.filter((key) => now.has(key)),
    ...keys.filter((key) => !had.has(key)),
  ];

  return next.length === before.length &&
    next.every((key, index) => key === before[index])
    ? before
    : next;
};

/**
 * What a person has in hand once the queue went from `before` to `now`: the same one while it is
 * there, else the first after it that still is, else the last one before it.
 */
export const nextInHand = (
  before: readonly string[],
  now: readonly string[],
  hand: string | null
) => {
  if (hand === null || now.includes(hand)) {
    return hand ?? now[0] ?? null;
  }

  const left = new Set(now);
  const at = before.indexOf(hand);

  return (
    before.slice(at + 1).find((key) => left.has(key)) ??
    before.slice(0, Math.max(0, at)).findLast((key) => left.has(key)) ??
    now[0] ??
    null
  );
};

/** What the page keeps from one report to the next, so that what a person looks at stays put. */
export interface Kept extends Order {
  /** The key of the agent on the card, or null when none needs a person. */
  readonly hand: string | null;
}

export const NOTHING_KEPT: Kept = { hand: null, places: NO_PLACES, queue: [] };

/** What the page keeps once `agents` are what the machines report. Hands back `before` when that is the same. */
export const keptAfter = (before: Kept, agents: readonly FleetAgent[]) => {
  const places = placesOf(agents, before.places);

  const queue = keepOrder(
    before.queue,
    inNeed(agents).map(({ key }) => key)
  );

  const hand = nextInHand(before.queue, queue, before.hand);

  return places === before.places &&
    queue === before.queue &&
    hand === before.hand
    ? before
    : ({ hand, places, queue } satisfies Kept);
};

/** What a piece of work is called. */
export const pieceTitle = (piece: Piece) =>
  piece.kind === "task" ? piece.task.text : titleOf(piece.agent);

/** How a piece of work stands, in a word or two. */
export const pieceState = (piece: Piece) => {
  if (piece.kind === "task") {
    return piece.task.claimedBy === null
      ? "Nobody has it"
      : `${piece.task.claimedBy} has it`;
  }

  return piece.at === "agent"
    ? STATUS_LABEL[piece.status]
    : STATION_LABEL[piece.at];
};

/** What a person hears of a piece on the floor, where its row says the same in columns. */
export const pieceSaid = (piece: Piece) => {
  const parts =
    piece.kind === "task"
      ? [`on the Board of ${piece.machine}`]
      : [
          piece.agent.name === pieceTitle(piece) ? null : piece.agent.name,
          whereOf(piece.agent),
        ];

  const pullRequest =
    piece.kind === "agent" ? pullRequestText(piece.agent) : null;

  return [
    pieceTitle(piece),
    pieceState(piece),
    ...parts,
    pullRequest === null ? null : `pull request ${pullRequest}`,
  ]
    .filter((part) => part !== null)
    .join(", ");
};

const FULL = 100;

/** How much of an account is left by its fullest limit, in percent, or null where nothing says. */
export const roomLeft = ({ limits }: Pick<FleetAccount, "limits">) => {
  const used = Math.max(0, ...limits.map(({ percent }) => percent ?? 0));

  return limits.length === 0 ? null : FULL - Math.min(FULL, used);
};

/**
 * Another account of the same agent on the machine called `name`, which has the most room, for work
 * whose own has none, or null.
 */
export const roomiest = (
  accounts: readonly FleetAccount[],
  name: string,
  { driver, id }: FleetAccount["account"]
) =>
  accountsOn(accounts, name)
    .filter(
      ({ account, on, standing }) =>
        standing === "has-room" &&
        account.driver === driver &&
        !on.some((place) => place.machine === name && place.id === id)
    )
    .toSorted((one, other) => (roomLeft(other) ?? 0) - (roomLeft(one) ?? 0))
    .at(0) ?? null;

/** What a room says of an account: signed out, or how much of its limits is left. */
export const accountSays = (account: FleetAccount) => {
  if (account.standing === "signed-out") {
    return "signed out";
  }

  const left = roomLeft(account);

  return left === null ? "no limit known" : `${left}% left`;
};

/** What the sheet of a piece of work has on it. */
export type Look = "cross" | "rest" | "text" | "tick" | "unknown";

const LOOK = {
  blocked: "text",
  done: "text",
  failed: "cross",
  idle: "rest",
  unknown: "unknown",
  working: "text",
} satisfies Record<AgentStatus, Look>;

/** How the sheet of a piece of work looks. */
export const lookOf = (piece: Piece) => {
  if (piece.at === "merged") {
    return "tick" satisfies Look;
  }

  return piece.kind === "task" || piece.at === "pull-request"
    ? ("text" satisfies Look)
    : LOOK[piece.status];
};

/** The account an agent failed on that a person has to sign in to first, where the hub can do that, or null. */
export const signsInFirst = (
  { status, thread }: FleetAgent,
  machine: Machine
) => {
  const account = thread?.account ?? null;

  return status === "failed" &&
    account?.signedIn === false &&
    signInDriver(machine, account) !== null
    ? account
    : null;
};
