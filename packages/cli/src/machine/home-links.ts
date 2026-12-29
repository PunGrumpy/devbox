import { rmdir } from "node:fs/promises";
import path from "node:path";

import { ACCOUNTS_DIR } from "@devbox/machine/accounts.ts";
import { UsageError } from "@devbox/machine/errors.ts";
import { Output } from "@devbox/machine/output.ts";
import { shellQuote } from "@devbox/machine/settings.ts";
import { Effect, FileSystem, Option } from "effect";

const AGENTS = ".agents";
const GH = path.join(".config", "gh");

const KEPT_IN_DATA = [
  { name: AGENTS, savedAs: null },
  { name: GH, savedAs: "hosts.yml" },
  { name: path.join(".config", "git"), savedAs: "config" },
  { name: ACCOUNTS_DIR, savedAs: "." },
] as const;

/** The folders of a home that are links to devbox's data folder, where that is another. */
export const LINKED_TO_DATA = KEPT_IN_DATA.map(({ name }) => name);

/** A folder of the home at `path` that is to be a link to `target`, or a folder where they are one. */
export interface HomeLink {
  readonly path: string;
  readonly target: string;
}

interface Copy {
  readonly at: string;
  readonly from: string;
  readonly to: string;
}

const linkAt = (file: string) =>
  Effect.flatMap(FileSystem.FileSystem, (fs) =>
    fs.readLink(file).pipe(Effect.option)
  );

const holds = (dir: string) =>
  Effect.gen(function* () {
    const fs = yield* FileSystem.FileSystem;

    return (yield* fs.exists(dir)) && (yield* fs.readDirectory(dir)).length > 0;
  });

const diskOf = (file: string) =>
  Effect.gen(function* () {
    const fs = yield* FileSystem.FileSystem;
    let dir = file;

    while (!(yield* fs.exists(dir))) {
      dir = path.dirname(dir);
    }

    return (yield* fs.stat(dir)).dev;
  });

const commandOf = ({ at, from, to }: Copy) =>
  Effect.gen(function* () {
    const fs = yield* FileSystem.FileSystem;
    const part = shellQuote(`${to}.devbox-part`);
    const isLink = Option.isSome(yield* linkAt(to));

    return [
      `mkdir -p ${part}`,
      `cp -a ${shellQuote(from)}/. ${part}`,
      ...(isLink ? [`rm ${shellQuote(to)}`] : []),
      ...(!isLink && at !== to && (yield* fs.exists(to))
        ? [`rmdir ${shellQuote(to)}`]
        : []),
      `mv ${part} ${shellQuote(to)}`,
    ].join(" && ");
  });

const copyFirst = (data: string, copies: readonly Copy[]) =>
  Effect.gen(function* () {
    const commands = yield* Effect.forEach(copies, commandOf);
    const froms = copies.map(({ from }) => from).join(", ");

    const login = copies.some(({ to }) => to.endsWith(GH))
      ? "\nThe GitHub login is then in both places"
      : "";

    return yield* new UsageError({
      message: `${data} does not have what is in ${froms} yet, and devbox does not copy folders that are in use. Nothing moved`,
      hint: `end the open agent sessions first, then run this and the same devbox up again:\n${commands.join("\n")}${login}`,
    });
  });

/**
 * The links from the home that a run with this `data` has to make, `left` being the `--data` of the
 * last run. It stops, before anything changed, where the new place lacks what the old one holds:
 * agents may write there at any time, so only the person can copy it. `~/.agents` of a home on the
 * same disk needs no copy, since `placeLink` renames it.
 */
export const linksToPlace = (home: string, data: string, left: string) =>
  Effect.gen(function* () {
    const fs = yield* FileSystem.FileSystem;

    const isHome =
      (yield* fs.realPath(data).pipe(Effect.orElseSucceed(() => data))) ===
      (yield* fs.realPath(home));

    const links: HomeLink[] = [];
    const copies: Copy[] = [];

    for (const { name, savedAs } of KEPT_IN_DATA) {
      const at = path.join(home, name);
      const target = isHome ? at : path.join(data, name);
      const before = path.join(left, name);
      const link = yield* linkAt(at);
      const isMissing = Option.isNone(link) && !(yield* fs.exists(at));

      const isLeft =
        left !== data &&
        (Option.contains(link, before) || (isMissing && name === AGENTS));

      const isWanted =
        !isHome &&
        (savedAs === null || (yield* fs.exists(path.join(target, savedAs))));

      if (Option.contains(link, target) || !(isLeft || isWanted)) {
        continue;
      }

      const from = isLeft ? before : at;

      const isLacking =
        (isHome || !(yield* holds(target))) && (yield* holds(from));

      const isFolder = from === at && Option.isNone(link);

      const isOneDisk = (yield* diskOf(at)) === (yield* diskOf(target));

      if (isLacking && !(isFolder && isOneDisk)) {
        copies.push({ at, from, to: target });
      }

      links.push({ target, path: at });
    }

    return copies.length > 0 ? yield* copyFirst(data, copies) : links;
  });

const outOfTheWay = (at: string, target: string) =>
  Effect.gen(function* () {
    const fs = yield* FileSystem.FileSystem;
    const out = yield* Output;

    if (!(yield* holds(target))) {
      return yield* fs
        .rename(at, target)
        .pipe(
          Effect.catch(() =>
            copyFirst(path.dirname(target), [{ at, from: at, to: target }])
          )
        );
    }

    const wasEmpty = yield* Effect.tryPromise(async () => {
      await rmdir(at);
    }).pipe(Effect.option);

    if (Option.isNone(wasEmpty)) {
      const aside = `${at}.devbox-${Date.now()}`;
      yield* fs.rename(at, aside);
      yield* out.warn(
        `${at} and ${target} both held files; kept ${target} and moved the other to ${aside}`
      );
    }
  });

/** Makes one link of `linksToPlace`. A folder in its way is renamed, never deleted. */
export const placeLink = ({ path: at, target }: HomeLink) =>
  Effect.gen(function* () {
    const fs = yield* FileSystem.FileSystem;
    const out = yield* Output;
    const link = yield* linkAt(at);

    if (at === target) {
      yield* fs.remove(at, { force: true });

      return yield* fs.makeDirectory(at, { recursive: true });
    }

    const led = yield* fs.realPath(at).pipe(Effect.option);
    const next = `${at}.tmp`;
    yield* fs.makeDirectory(path.dirname(at), { recursive: true });
    yield* fs.makeDirectory(path.dirname(target), { recursive: true });
    yield* fs.remove(next, { force: true });
    yield* fs.symlink(target, next);

    yield* Option.isNone(link) && (yield* fs.exists(at))
      ? outOfTheWay(at, target)
      : fs.makeDirectory(target, { recursive: true });
    yield* fs.rename(next, at);

    if (
      Option.isSome(link) &&
      Option.isSome(led) &&
      (yield* holds(led.value))
    ) {
      yield* out.note(`${at} led to ${led.value}, which stays as it is`);
    }
  });
