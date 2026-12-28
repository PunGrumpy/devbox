import path from "node:path";

import { Host } from "@devbox/machine/host.ts";
import type { User, Users } from "@devbox/machine/vitals.ts";
import { Clock, Effect, FileSystem, Option } from "effect";

import { sendable } from "./redact.ts";
import { keysIn } from "./ssh-keys.ts";
import { within } from "./t3-reader.ts";

/** The most users a report carries besides the one devbox runs as. */
export const MOST_USERS = 50;

const NAME_CHARS = 64;
const FIRST_PERSON = 1000;
const NOBODY = 65_534;

const NO_LOGIN = new Set([
  "false",
  "git-shell",
  "halt",
  "nologin",
  "shutdown",
  "sync",
  "true",
]);

const PASSWD_LINE =
  /^(?<name>[^\s\p{Cc}:+-][^\s\p{Cc}:]*):[^:]*:(?<uid>\d{1,10}):(?<gid>\d{1,10}):[^:]*:[^:]*:(?<shell>[^:]*)$/u;

const ADMIN_GROUP =
  /^(?:admin|sudo|wheel):[^:]*:(?<gid>\d{1,10}):(?<members>[^:]*)$/u;

const linesIn = (text: string, line: RegExp) =>
  text.split("\n").flatMap((each) => {
    const found = line.exec(each.trim())?.groups;

    return found === undefined ? [] : [found];
  });

interface Entry {
  readonly name: string;
  readonly uid: number;
  readonly gid: string;
}

const entriesIn = (passwd: string) => {
  const entries = linesIn(passwd, PASSWD_LINE).map(
    ({ gid = "", name = "", shell = "", uid }) => ({
      gid,
      name,
      uid: Number(uid),
      isPerson:
        Number(uid) >= FIRST_PERSON &&
        Number(uid) !== NOBODY &&
        !NO_LOGIN.has(path.posix.basename(shell)),
    })
  );

  return new Map(entries.toReversed().map((entry) => [entry.name, entry]));
};

const adminsIn = (group: string) => {
  const groups = linesIn(group, ADMIN_GROUP);
  const gids = new Set(groups.map(({ gid }) => gid));

  const members = new Set(
    groups.flatMap((each) => each.members?.split(",") ?? [])
  );

  return ({ gid, name, uid }: Entry) =>
    uid === 0 || members.has(name) || gids.has(gid);
};

const USER_PROCESS = 7;
const USER_AT = 44;
const USER_BYTES = 32;
const MOST_RECORDS = 2048;

const RECORD_ON = new Map([
  ["x64", { bytes: 384, secondsAt: 340 }],
  ["arm64", { bytes: 400, secondsAt: 344 }],
]);

const loginIn = (record: Buffer, secondsAt: number) => {
  const user = record.subarray(USER_AT, USER_AT + USER_BYTES);

  return {
    name: user.toString("utf-8", 0, Math.max(0, user.indexOf(0))),
    at: record.readUInt32LE(secondsAt) * 1000,
    began: record.readUInt16LE(0) === USER_PROCESS,
  };
};

const FILE_BYTES = 1024 * 1024;

const regularSize = (file: string) =>
  Effect.gen(function* () {
    const fs = yield* FileSystem.FileSystem;
    const { size, type } = yield* fs.stat(file);

    return type === "File" ? Option.some(Number(size)) : Option.none<number>();
  });

const bytesAt = (file: string, position: number, most: number) =>
  Effect.scoped(
    Effect.gen(function* () {
      const fs = yield* FileSystem.FileSystem;
      const handle = yield* fs.open(file);

      const read = yield* handle.readAlloc(most, {
        position: BigInt(position),
      });

      return Buffer.from(Option.getOrElse(read, () => new Uint8Array()));
    })
  );

const textIn = (file: string) =>
  Effect.gen(function* () {
    const size = yield* regularSize(file);

    if (Option.isNone(size)) {
      return Option.none<string>();
    }

    const bytes = yield* bytesAt(file, 0, FILE_BYTES);
    const text = bytes.toString("utf-8");

    return Option.some(
      size.value > FILE_BYTES ? text.slice(0, text.lastIndexOf("\n") + 1) : text
    );
  });

const listIn = (file: string) =>
  textIn(file).pipe(Effect.orElseSucceed(() => Option.none<string>()));

const keysHere = (home: string) =>
  Effect.gen(function* () {
    const files = yield* Effect.all(
      ["authorized_keys", "authorized_keys2"].map((name) =>
        textIn(path.join(home, ".ssh", name)).pipe(
          Effect.catch(({ reason }) =>
            Effect.succeed(
              reason._tag === "NotFound"
                ? Option.some("")
                : Option.none<string>()
            )
          )
        )
      )
    );

    return Option.map(Option.all(files), (texts) => keysIn(texts.join("\n")));
  });

const loginsHere = Effect.gen(function* () {
  const host = yield* Host;
  const file = path.join(host.rootDir, "var", "log", "wtmp");
  const now = yield* Clock.currentTimeMillis;
  const size = Option.getOrElse(yield* regularSize(file), () => 0);
  const { bytes, secondsAt } = RECORD_ON.get(host.arch) ?? { bytes: 0 };

  if (secondsAt === undefined || size % bytes !== 0) {
    return new Map<string, number>();
  }

  const count = Math.min(size / bytes, MOST_RECORDS);
  const wtmp = yield* bytesAt(file, size - count * bytes, count * bytes);

  const logins = Array.from({ length: wtmp.length / bytes }, (_, at) =>
    loginIn(wtmp.subarray(at * bytes, (at + 1) * bytes), secondsAt)
  );

  return new Map(
    logins
      .filter(({ at, began }) => began && at > 0 && at <= now)
      .toSorted((a, b) => a.at - b.at)
      .map(({ at, name }) => [name, at])
  );
}).pipe(Effect.orElseSucceed(() => new Map<string, number>()));

/**
 * Who can log in to this machine, read without root, or null where it keeps no list of them, as a
 * Mac. root is left out unless devbox runs as it, since only root can tell whether root can log in.
 * Nothing but a regular file is read: a pipe or a device in its place would hold the report up.
 */
export const usersHere = (home: string) =>
  Effect.gen(function* () {
    const host = yield* Host;

    if (host.platform !== "linux") {
      return null;
    }

    const [passwd, group, logins, keys] = yield* Effect.all(
      [
        listIn(path.join(host.etc, "passwd")),
        listIn(path.join(host.etc, "group")),
        loginsHere,
        keysHere(home),
      ],
      { concurrency: 4 }
    );

    if (Option.isNone(passwd) || Option.isNone(group)) {
      return null;
    }

    const isAdmin = adminsIn(group.value);

    const userOf = (entry: Entry) => {
      const [local = ""] = entry.name.split("@");
      const at = logins.get(entry.name);

      const user: User = {
        name: sendable(local, NAME_CHARS),
        admin: isAdmin(entry),
      };

      return at === undefined
        ? user
        : { ...user, lastLogin: new Date(at).toISOString() };
    };

    const entries = entriesIn(passwd.value);

    const own: Entry = entries.get(host.user) ?? {
      gid: "",
      name: host.user,
      uid: host.uid,
    };

    const others = [...entries.values()]
      .filter(({ isPerson, name }) => isPerson && name !== host.user)
      .toSorted(
        (a, b) =>
          Number(isAdmin(b)) - Number(isAdmin(a)) ||
          a.name.localeCompare(b.name, "en")
      );

    const sent = new Map(
      others
        .slice(0, MOST_USERS)
        .map(userOf)
        .map((user) => [user.name, user])
    );

    const users: Users = {
      own: {
        ...userOf(own),
        ...Option.match(keys, {
          onNone: () => ({}),
          onSome: (each) => ({ keys: each }),
        }),
      },
      others: [...sent.values()],
      more: others.length - sent.size,
    };

    return users;
  });

/**
 * As much of `users` as takes about `most` by `sizeOf`, with what is left out counted: the user
 * devbox runs as, whose keys take no more than half of the rest, then the others. None where even
 * that user does not fit.
 */
export const fitUsers = (
  { more, others, own: { keys, ...own } }: Users,
  most: number,
  sizeOf: (json: string) => number
) => {
  const bare: Users = { own, others: [], more: others.length + more };
  const room = most - sizeOf(JSON.stringify(bare));

  if (room < 0) {
    return Option.none<Users>();
  }

  const half = room / 2;
  const { kept: listed, left } = within(keys?.listed ?? [], half, sizeOf);
  const { kept } = within(others, half + left, sizeOf);

  const users: Users = {
    own:
      keys === undefined
        ? own
        : {
            ...own,
            keys: {
              listed,
              more: keys.listed.length - listed.length + keys.more,
            },
          },
    others: kept,
    more: others.length - kept.length + more,
  };

  return Option.some(users);
};
