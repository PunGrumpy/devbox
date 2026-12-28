import path from "node:path";

import { Host } from "@devbox/machine/host.ts";
import { Effect, FileSystem, Option } from "effect";

import { socketOf } from "./sockets.ts";
import type { Socket } from "./sockets.ts";

const PID = /^\d+$/u;

const AT_ONCE = 32;

const CHUNK_BYTES = 64 * 1024;

const TRIES = 4;

/** A network namespace, by the link `/proc/<pid>/ns/net` is, and the processes in it, oldest number first. */
export interface Namespace {
  readonly id: string;
  readonly pids: readonly number[];
}

const inProc = (...parts: readonly string[]) =>
  Effect.map(Host, ({ rootDir }) => path.join(rootDir, "proc", ...parts));

const namespaceOf = (pid: number) =>
  Effect.gen(function* () {
    const fs = yield* FileSystem.FileSystem;

    return yield* fs.readLink(yield* inProc(String(pid), "ns/net"));
  });

/**
 * Every network namespace a process here is in, with the machine's own, and whether devboxd may not
 * see which one some process is in, as without root. None where there is no `/proc`.
 */
export const namespacesHere = Effect.gen(function* () {
  const host = yield* Host;
  const fs = yield* FileSystem.FileSystem;

  const entries = yield* fs
    .readDirectory(yield* inProc())
    .pipe(Effect.orElseSucceed(() => []));

  const pids = entries
    .filter((entry) => PID.test(entry))
    .map(Number)
    .toSorted((a, b) => a - b);

  let isHidden = false;
  const found = new Map<string, number[]>();

  const read = yield* Effect.forEach(
    pids,
    (pid) =>
      Effect.match(namespaceOf(pid), {
        onFailure: ({ reason }) => {
          isHidden ||= reason._tag === "PermissionDenied";

          return null;
        },
        onSuccess: (id) => ({ pid, id }),
      }),
    { concurrency: AT_ONCE }
  );

  for (const each of read) {
    if (each !== null) {
      const held = found.get(each.id);

      if (held === undefined) {
        found.set(each.id, [each.pid]);
      } else {
        held.push(each.pid);
      }
    }
  }

  const own = [1, host.pid]
    .map((pid) => read.find((each) => each?.pid === pid)?.id)
    .find((id) => id !== undefined);

  return Option.map(Option.fromUndefinedOr(own), (id) => ({
    isHidden,
    own: id,
    namespaces: [...found].map(
      ([each, held]) => ({ id: each, pids: held }) satisfies Namespace
    ),
  }));
});

const socketsIn = (file: string, most: number) =>
  Effect.scoped(
    Effect.gen(function* () {
      const fs = yield* FileSystem.FileSystem;
      const opened = yield* fs.open(file);
      const sockets = new Map<string, Socket>();
      let rest = "";

      while (sockets.size <= most) {
        const chunk = yield* opened.readAlloc(CHUNK_BYTES);

        if (Option.isNone(chunk)) {
          break;
        }

        const text = Buffer.from(chunk.value).toString("latin1");
        const lines = `${rest}${text}`.split("\n");
        rest = lines.pop() ?? "";

        for (const line of lines) {
          const socket = socketOf(line);

          if (socket !== null) {
            sockets.set(socket.inode, socket);
          }
        }
      }

      return [...sockets.values()];
    })
  );

const readThrough = (pid: number, id: string, most: number) =>
  Effect.gen(function* () {
    const v4 = yield* socketsIn(yield* inProc(String(pid), "net/tcp"), most);

    const v6 = yield* socketsIn(
      yield* inProc(String(pid), "net/tcp6"),
      most - v4.length
    ).pipe(
      Effect.catchIf(
        ({ reason }) => reason._tag === "NotFound",
        () => Effect.succeed([])
      )
    );

    const sockets = [...v4, ...v6];
    const isStill = (yield* namespaceOf(pid)) === id;

    return isStill
      ? {
          cut: sockets.length > most,
          sockets: sockets.slice(0, most),
        }
      : null;
  });

/**
 * Up to `most` TCP sockets of a namespace, those that listen first, as the kernel lists them. It
 * reads through the first process that is still there, and gives null once none of a few is, as when
 * a container ends meanwhile. A process whose number went to another is not read through.
 */
export const socketsOf = ({ id, pids }: Namespace, most: number) =>
  Effect.gen(function* () {
    for (const pid of pids.slice(0, TRIES)) {
      const read = yield* readThrough(pid, id, most).pipe(
        Effect.orElseSucceed(() => null)
      );

      if (read !== null) {
        return read;
      }
    }

    return null;
  });

const SOCKET = /^socket:\[(?<inode>\d+)\]$/u;

/**
 * Puts the lowest process among `pids` that holds each socket in `wanted` in `held`, of those it may
 * look into. It fills `held` as it goes, so what it found stays when it is stopped.
 */
export const findHolders = (
  pids: readonly number[],
  wanted: ReadonlySet<string>,
  held: Map<string, number>
) =>
  Effect.gen(function* () {
    const fs = yield* FileSystem.FileSystem;

    yield* Effect.forEach(
      pids,
      (pid) =>
        Effect.gen(function* () {
          if (held.size === wanted.size) {
            return;
          }

          const dir = yield* inProc(String(pid), "fd");

          const files = yield* fs
            .readDirectory(dir)
            .pipe(Effect.orElseSucceed(() => []));

          for (const file of files) {
            const link = yield* fs
              .readLink(path.join(dir, file))
              .pipe(Effect.orElseSucceed(() => ""));

            const inode = SOCKET.exec(link)?.groups?.inode;

            if (inode !== undefined && wanted.has(inode)) {
              held.set(inode, Math.min(pid, held.get(inode) ?? pid));
            }
          }
        }),
      { concurrency: AT_ONCE, discard: true }
    );
  });
