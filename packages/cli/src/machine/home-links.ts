import path from "node:path";

import { Output } from "@devbox/machine/output.ts";
import { AbsolutePath, isUnderRoot, rebase } from "@devbox/machine/paths.ts";
import type { PlatformError } from "effect";
import { Effect, FileSystem, Option } from "effect";

/** The folders of the home that a `--data` other than `$HOME` holds, with a link to each. */
export const KEPT_IN_DATA = {
  agents: ".agents",
  gh: path.join(".config", "gh"),
  git: path.join(".config", "git"),
} as const;

/** A folder of the home at `path` that is to be, or be a link to, `target`. */
export interface HomeLink {
  readonly path: string;
  readonly target: string;
  /** What `path` holds is of the `--data` this machine leaves, so it is newer than what `target` does. */
  readonly leaves: boolean;
}

interface Copy {
  readonly from: AbsolutePath;
  readonly to: AbsolutePath;
}

const nextTo = (file: string) => AbsolutePath.make(`${file}.devbox-next`);
const wasAt = (file: string) => `${file}.devbox-was`;

const entriesOf = (dir: string) =>
  Effect.flatMap(FileSystem.FileSystem, (fs) =>
    fs.readDirectory(dir).pipe(
      Effect.catchIf(
        (error) => error.reason._tag === "NotFound",
        () => Effect.succeed([])
      )
    )
  );

const isThere = (file: string) =>
  Effect.gen(function* () {
    const fs = yield* FileSystem.FileSystem;

    return (
      Option.isSome(yield* fs.readLink(file).pipe(Effect.option)) ||
      (yield* fs.exists(file))
    );
  });

const leadsTo = (file: string, target: string) =>
  Effect.gen(function* () {
    const fs = yield* FileSystem.FileSystem;
    const real = (at: string) => fs.realPath(at).pipe(Effect.option);
    const to = yield* real(target);

    return Option.isSome(to) && Option.contains(yield* real(file), to.value);
  });

const setAside = (from: string, file: string, why: string) =>
  Effect.gen(function* () {
    const fs = yield* FileSystem.FileSystem;
    const out = yield* Output;
    const aside = `${file}.devbox-${Date.now()}`;
    yield* out.warn(`${why}, and moved the other to ${aside}`);
    yield* fs.rename(from, aside);
  });

const copyWhole: (
  file: string,
  all: Copy
) => Effect.Effect<void, PlatformError.PlatformError, FileSystem.FileSystem> = (
  file,
  all
) =>
  Effect.gen(function* () {
    const fs = yield* FileSystem.FileSystem;
    const to = rebase(file, all.from, all.to);
    const link = yield* fs.readLink(file).pipe(Effect.option);

    if (Option.isSome(link)) {
      const { value } = link;

      return yield* fs.symlink(
        isUnderRoot(value, all.from)
          ? path.relative(path.dirname(file), value)
          : value,
        to
      );
    }

    const { mode, type } = yield* fs.stat(file);

    if (type === "File") {
      return yield* fs.copyFile(file, to);
    }

    if (type !== "Directory" || file === all.to) {
      return;
    }

    yield* fs.makeDirectory(to, { mode: 0o700 });

    for (const name of yield* fs.readDirectory(file)) {
      yield* copyWhole(path.join(file, name), all);
    }

    yield* fs.chmod(to, mode % 0o1_0000);
  });

/**
 * Copies what a folder of the home holds beside where it will be, so `placeLink` only renames. It
 * changes nothing in use, so a file it cannot read stops the run at no cost. What `target` holds
 * already stays there, unless the machine leaves the `--data` with the newer one.
 */
export const copyBeside = ({ path: at, target, leaves }: HomeLink) =>
  Effect.gen(function* () {
    const fs = yield* FileSystem.FileSystem;
    const next = nextTo(target);
    yield* fs.remove(next, { recursive: true, force: true });

    const from = yield* fs.realPath(at).pipe(Effect.option);

    if (
      Option.isNone(from) ||
      (yield* entriesOf(from.value)).length === 0 ||
      (!leaves && (yield* entriesOf(target)).length > 0)
    ) {
      return;
    }

    yield* fs.makeDirectory(path.dirname(target), { recursive: true });
    yield* copyWhole(from.value, {
      from: AbsolutePath.make(from.value),
      to: next,
    });
  });

const dropOld = (at: string) =>
  Effect.gen(function* () {
    const fs = yield* FileSystem.FileSystem;

    const isLink = (file: string) =>
      Effect.map(fs.readLink(file).pipe(Effect.option), Option.isSome);

    yield* (yield* isLink(at)) || (yield* isLink(wasAt(at)))
      ? fs.remove(wasAt(at), { recursive: true, force: true })
      : setAside(wasAt(at), at, `kept ${at} as it is now`);
  });

/** Puts what `copyBeside` copied in its place, and the link to it. */
export const placeLink = ({ path: at, target }: HomeLink) =>
  Effect.gen(function* () {
    const fs = yield* FileSystem.FileSystem;
    const next = nextTo(target);
    const isCopied = yield* fs.exists(next);
    const isLink = at !== target;
    yield* fs.makeDirectory(path.dirname(at), { recursive: true });

    if (isCopied && isLink) {
      yield* (yield* entriesOf(target)).length > 0
        ? setAside(target, target, `put what ${at} holds in ${target}`)
        : fs.remove(target, { recursive: true, force: true });
    } else if (isLink) {
      yield* fs.makeDirectory(target, { recursive: true });

      if (!(yield* leadsTo(at, target)) && (yield* entriesOf(at)).length > 0) {
        yield* setAside(at, at, `kept ${target} for ${at}`);
      }
    }

    if (yield* isThere(at)) {
      yield* fs.rename(at, wasAt(at));
    }

    if (isLink) {
      yield* fs.symlink(target, at);
    }

    if (isCopied) {
      yield* fs.rename(next, target);
    } else if (!isLink) {
      yield* fs.makeDirectory(at);
    }

    yield* dropOld(at);
  });

/** Ends what a run that was killed in `placeLink` left half done, so nothing is out of sight. */
export const mendLinks = (home: string) =>
  Effect.gen(function* () {
    const fs = yield* FileSystem.FileSystem;

    for (const name of Object.values(KEPT_IN_DATA)) {
      const at = path.join(home, name);
      const link = yield* fs.readLink(at).pipe(Effect.option);

      if (
        Option.isSome(link) &&
        !(yield* fs.exists(link.value)) &&
        (yield* fs.exists(nextTo(link.value)))
      ) {
        yield* fs.rename(nextTo(link.value), link.value);
      }

      if (yield* isThere(wasAt(at))) {
        yield* (yield* isThere(at)) ? dropOld(at) : fs.rename(wasAt(at), at);
      }
    }
  });
