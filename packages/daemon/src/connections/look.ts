import path from "node:path";

import type { Holder } from "@devbox/machine/connections.ts";
import { Host } from "@devbox/machine/host.ts";
import { moment } from "@devbox/machine/signed.ts";
import { Effect, FileSystem, Option } from "effect";

import { cgroupRootOf, serviceOfCgroup } from "../host/ports.ts";
import { containersByPid, PROXY_HOLDER } from "./containers.ts";
import type { Look } from "./memory.ts";
import { findHolders, namespacesHere, socketsOf } from "./namespaces.ts";
import type { Namespace } from "./namespaces.ts";
import { isAtSite, isDockers, seenIn } from "./seen.ts";
import type { Held } from "./seen.ts";
import { isLoopback } from "./sockets.ts";
import type { End, Socket } from "./sockets.ts";

/** How long one look takes at most. What it has not read by then it leaves for the next. */
export const LOOK_MS = 15_000;

/** The most sockets one look reads. One namespace takes at most half of what is left of them. */
export const MOST_SOCKETS = 200_000;

const FIRST_LENT_PORT = 32_768;

const WILDCARDS = ["0.0.0.0", "::"];

const AT_ONCE = 32;

const UNPRINTABLE = /\p{C}/gu;

const REPLACEMENT = "\uFFFD";

const textIn = (...parts: readonly string[]) =>
  Effect.gen(function* () {
    const host = yield* Host;
    const fs = yield* FileSystem.FileSystem;

    return yield* fs
      .readFileString(path.join(host.rootDir, "proc", ...parts))
      .pipe(Effect.orElseSucceed(() => ""));
  });

const holderOf = (pid: number, root: string) =>
  Effect.gen(function* () {
    const unit = serviceOfCgroup(yield* textIn(String(pid), "cgroup"), root);

    if (unit !== null) {
      return { kind: "service", name: unit } satisfies Holder;
    }

    const name = (yield* textIn(String(pid), "comm"))
      .replace(/\n$/u, "")
      .replaceAll(UNPRINTABLE, REPLACEMENT);

    return name === "" ? null : ({ name, kind: "process" } satisfies Holder);
  });

const holdersIn = (
  pids: readonly number[],
  sockets: readonly Socket[],
  root: string,
  inTime: InTime
) =>
  Effect.gen(function* () {
    const pidOf = new Map<string, number>();
    const wanted = new Set(sockets.map(({ inode }) => inode));

    if (wanted.size > 0) {
      yield* inTime(findHolders(pids, wanted, pidOf));
    }

    const holders = new Map(
      yield* Effect.forEach(
        new Set(pidOf.values()),
        (pid) => Effect.map(holderOf(pid, root), (of) => [pid, of] as const),
        { concurrency: AT_ONCE }
      )
    );

    return new Map(
      [...pidOf].map(([inode, pid]) => [inode, holders.get(pid) ?? null])
    );
  });

const listenersIn = (sockets: readonly Socket[]) => {
  const listening = new Set(
    sockets.flatMap(({ isListening, local }) =>
      isListening ? [`${local.address} ${local.port}`] : []
    )
  );

  return ({ address, port }: End) =>
    [address, ...WILDCARDS].some((each) => listening.has(`${each} ${port}`));
};

type InTime = <A, E, R>(
  read: Effect.Effect<A, E, R>
) => Effect.Effect<Option.Option<A>, E, R>;

const upTo = (ms: number) =>
  Effect.map(moment, ({ steady: from }) => {
    const inTime: InTime = (read) =>
      Effect.flatMap(moment, ({ steady }) =>
        Effect.timeoutOption(read, Math.max(0, from + ms - steady))
      );

    return inTime;
  });

type Owners = ReadonlyMap<string, Holder>;

const ownersOf = (
  namespaces: readonly Namespace[],
  containers: ReadonlyMap<number, Holder>,
  own: string
) =>
  new Map(
    namespaces.flatMap(({ id, pids }) => {
      const [holder] = pids.flatMap((pid) => containers.get(pid) ?? []);

      return id === own || holder === undefined ? [] : [[id, holder] as const];
    })
  ) satisfies Owners;

const byImportance = (own: string, owners: Owners) => {
  const rankOf = ({ id }: Namespace) =>
    Number(id !== own) + Number(id !== own && !owners.has(id));

  return (a: Namespace, b: Namespace) =>
    rankOf(a) - rankOf(b) || (a.pids[0] ?? 0) - (b.pids[0] ?? 0);
};

interface Gathered {
  readonly held: Held[];
  readonly own: Map<string, Holder | null>;
  readonly unheld: Set<string>;
  readonly unread: Set<string>;
  left: number;
  cut: boolean;
}

interface Reading {
  readonly namespace: Namespace;
  readonly owner: Holder | null;
  readonly isMachine: boolean;
  readonly site: Holder | null;
  readonly root: string;
  readonly unheldBefore: ReadonlySet<string>;
}

const claim = (
  own: Gathered["own"],
  made: readonly Socket[],
  owner: Holder | null
) => {
  for (const address of new Set(made.map(({ local }) => local.address))) {
    if (!isLoopback(address)) {
      own.set(address, own.has(address) ? null : owner);
    }
  }
};

const gather = (
  into: Gathered,
  { isMachine, namespace, owner, root, site, unheldBefore }: Reading,
  inTime: InTime
) =>
  Effect.gen(function* () {
    const most = Math.floor(into.left / 2);
    const inTheEnd = yield* inTime(socketsOf(namespace, most));
    const read = Option.getOrNull(inTheEnd);

    if (read === null) {
      if (isMachine) {
        into.unread.add("machine");
      } else if (Option.isNone(inTheEnd)) {
        into.unread.add("containers");
      }

      return;
    }

    const { cut, sockets } = read;
    const isListener = listenersIn(sockets);
    const made = sockets.filter(({ isListening }) => !isListening);
    into.left -= sockets.length;
    into.cut ||= cut;

    if (isMachine || owner !== null) {
      claim(into.own, made, owner);
    }

    const holders =
      owner === null
        ? yield* holdersIn(namespace.pids, made, root, inTime)
        : new Map<string, Holder | null>();

    const holderAt = (inode: string, local: End) => {
      const whole = owner ?? (isMachine && isAtSite(local) ? site : null);

      return whole ?? holders.get(inode) ?? null;
    };

    const isServedAt = (local: End, isContainer: boolean) =>
      isAtSite(local) ||
      isListener(local) ||
      (isContainer && local.port < FIRST_LENT_PORT);

    for (const { inode, local, remote } of made) {
      const isUnheld = owner === null && !holders.has(inode);
      const of = holderAt(inode, local);
      const isContainer = !isMachine || of === null || isDockers(of);

      if (isUnheld) {
        into.unheld.add(inode);
      }

      if (!isUnheld || unheldBefore.has(inode)) {
        into.held.push({
          isContainer,
          local,
          of,
          remote,
          namespace: namespace.id,
          isIn: isServedAt(local, isContainer),
        });
      }
    }
  });

const NOTHING: Look = { cut: false, seen: [], unread: ["machine"] };

/**
 * A reader of the TCP connections this machine has now, in each network namespace once, from `/proc`
 * alone: it sends nothing and asks nobody. devbox's containers have a namespace each, so all in it is
 * the project's, the database's or the proxy's, whatever its processes call themselves. Anywhere else
 * the socket's own process tells its service, or its name.
 *
 * A socket on the machine that docker holds, or whose holder it cannot see, counts as a container's,
 * since it may be docker's relay to one. In a container, one at a port the kernel lends to nobody who
 * connects came in, though nothing listens there any more, as while a release ends its last requests.
 *
 * Between looks it keeps which namespace is whose, for when docker does not answer, and leaves out the
 * ones it cannot place then. It also keeps which sockets no process it can see held. It tells such
 * a socket, with no holder, only when the next look finds it so too, since one that ends during a look
 * has none either.
 */
export const connectionsReader = () => {
  let owners: Owners = new Map();
  let unheldBefore: ReadonlySet<string> = new Set();

  return Effect.gen(function* () {
    const inTime = yield* upTo(LOOK_MS);
    const here = Option.flatten(yield* inTime(namespacesHere));

    if (Option.isNone(here)) {
      return NOTHING;
    }

    const { isHidden, namespaces, own } = here.value;

    const containers = Option.getOrNull(
      Option.flatten(yield* inTime(Effect.option(containersByPid)))
    );

    if (containers !== null) {
      owners = ownersOf(namespaces, containers, own);
    }

    const placed = namespaces.filter(
      ({ id }) => id === own || containers !== null || owners.has(id)
    );

    const isLeftOut = isHidden || placed.length < namespaces.length;

    const into: Gathered = {
      held: [],
      own: new Map(),
      unheld: new Set(),
      unread: new Set([
        ...(isLeftOut ? ["containers"] : []),
        ...(containers === null ? ["docker"] : []),
      ]),
      left: MOST_SOCKETS,
      cut: false,
    };

    const isPlaced = [...owners.values()].includes(PROXY_HOLDER);
    const root = cgroupRootOf(yield* textIn("1/cgroup"));

    for (const namespace of placed.toSorted(byImportance(own, owners))) {
      const isMachine = namespace.id === own;
      const owner = owners.get(namespace.id) ?? null;

      const reading: Reading = {
        isMachine,
        namespace,
        owner,
        root,
        unheldBefore,
        site: isPlaced ? PROXY_HOLDER : null,
      };

      yield* gather(into, reading, inTime);
    }

    unheldBefore = into.unheld;

    return {
      cut: into.cut,
      seen: seenIn(into.held, into.own),
      unread: [...into.unread],
    } satisfies Look;
  });
};
