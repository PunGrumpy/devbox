import { randomBytes } from "node:crypto";
import path from "node:path";

import { formatBytes, Output, plural } from "@devbox/machine/output.ts";
import {
  absolutePath,
  isUnderRoot,
  rebase,
  slugOf,
} from "@devbox/machine/paths.ts";
import type { AbsolutePath } from "@devbox/machine/paths.ts";
import {
  Context,
  Effect,
  FileSystem,
  Layer,
  Option,
  Predicate,
  Schema,
} from "effect";
import type { PlatformError } from "effect/PlatformError";

import { ClaudeHomes } from "./claude-homes.ts";
import type { ClaudeHome } from "./claude-homes.ts";

export class ClaudeFilesError extends Schema.TaggedError<ClaudeFilesError>()(
  "ClaudeFilesError",
  {
    message: Schema.String,
    hint: Schema.String,
  }
) {}

const NOTHING_CHANGED = "nothing was changed; fix the problem named above";

const fail = (message: string, hint = NOTHING_CHANGED) =>
  new ClaudeFilesError({ message, hint });

interface Parted {
  readonly session: string;
  readonly src: string;
  readonly dest: string;
}

const wentOnInBoth = (transcripts: number) =>
  `${plural(transcripts, "transcript")} went on in both folders`;

export class TranscriptsParted extends Schema.TaggedError<TranscriptsParted>()(
  "TranscriptsParted",
  {
    threads: Schema.Array(
      Schema.Struct({
        name: Schema.String,
        src: Schema.String,
        dest: Schema.String,
      })
    ),
  }
) {
  override get message() {
    const threads = this.threads.map(
      ({ name, src, dest }) => `  ${name}\n    ${src}\n    ${dest}`
    );

    return `${wentOnInBoth(threads.length)}, so the project was not renamed:\n${threads.join("\n")}`;
  }
  get hint() {
    return "each file has lines the other lacks; move the one Claude should not go on from out of its folder, then run the command again";
  }
}

export interface RootMove {
  readonly from: AbsolutePath;
  readonly to: AbsolutePath;
  readonly cwds: readonly string[];
}

interface SlugMove {
  readonly fromSlug: string;
  readonly toSlug: string;
  readonly isRoot: boolean;
}

interface FileCopy {
  readonly src: string;
  readonly dest: string;
  readonly base: string;
}

interface SlugCopy {
  readonly home: ClaudeHome;
  readonly move: SlugMove;
  readonly destDir: string;
  readonly files: readonly FileCopy[];
  readonly skipped: number;
}

interface Scan {
  readonly copies: readonly SlugCopy[];
  readonly linkedSlugs: readonly string[];
  readonly missingHomes: readonly ClaudeHome[];
  readonly rootSlugSeen: boolean;
}

export interface CopyPlan {
  readonly homes: readonly ClaudeHome[];
  readonly moves: readonly SlugMove[];
  readonly scan: Scan;
}

export interface CopyResult {
  readonly files: number;
  readonly bytes: number;
  readonly conflicts: readonly string[];
  readonly parted: readonly Parted[];
}

type Outcome = "copy" | "grown" | "there" | "parted" | "conflict";

const TRANSCRIPT = ".jsonl";

const TEMP_SUFFIX = ".devbox-migrate.tmp";

const NO_HARD_LINKS = new Set(["EPERM", "ENOTSUP", "EOPNOTSUPP", "ENOSYS"]);

const errnoOf = (error: PlatformError) => {
  const { cause } = error.reason;

  return cause instanceof Error &&
    Predicate.hasProperty(cause, "code") &&
    Predicate.isString(cause.code)
    ? cause.code
    : undefined;
};

const isNotFound = (error: PlatformError) => error.reason._tag === "NotFound";

const lstatIfExists = (fs: FileSystem.FileSystem, file: string) =>
  fs.lstat(file).pipe(
    Effect.map(Option.some),
    Effect.catchIf(isNotFound, () => Effect.succeedNone),
    Effect.mapError((error) => fail(`cannot inspect ${file}: ${error.message}`))
  );

const MAX_LINKS = 40;

export const resolvedPath: (
  target: string,
  links?: number
) => Effect.Effect<AbsolutePath, ClaudeFilesError, FileSystem.FileSystem> =
  Effect.fn("resolvedPath")(function* (target: string, links = 0) {
    const fs = yield* FileSystem.FileSystem;
    const tail: string[] = [];
    let head: string = absolutePath(target);

    for (;;) {
      const current = head;

      const real = yield* fs.realPath(current).pipe(
        Effect.map(Option.some),
        Effect.catchIf(isNotFound, () => Effect.succeedNone),
        Effect.mapError((error) =>
          fail(`cannot resolve ${current}: ${error.message}`)
        )
      );

      if (Option.isSome(real)) {
        return absolutePath(path.join(real.value, ...tail));
      }

      const entry = yield* lstatIfExists(fs, current);

      if (Option.isSome(entry) && entry.value.type === "SymbolicLink") {
        if (links >= MAX_LINKS) {
          return yield* fail(`too many symbolic links at ${current}`);
        }

        const link = yield* fs
          .readLink(current)
          .pipe(
            Effect.mapError((error) =>
              fail(`cannot resolve ${current}: ${error.message}`)
            )
          );

        const parent = yield* resolvedPath(path.dirname(current), links + 1);

        return yield* resolvedPath(
          path.join(absolutePath(link, parent), ...tail),
          links + 1
        );
      }

      const parent = path.dirname(current);

      if (parent === current) {
        return absolutePath(target);
      }

      tail.unshift(path.basename(current));
      head = parent;
    }
  });

const walk: (
  fs: FileSystem.FileSystem,
  dir: string,
  destDir: string,
  base: string
) => Effect.Effect<
  { files: readonly FileCopy[]; skipped: number },
  PlatformError
> = (fs, dir, destDir, base) =>
  Effect.gen(function* () {
    const files: FileCopy[] = [];
    let skipped = 0;

    for (const entry of yield* fs.readDirectoryEntries(dir)) {
      const src = path.join(dir, entry.name);
      const dest = path.join(destDir, entry.name);

      if (entry.type === "Directory") {
        const inner = yield* walk(fs, src, dest, base);
        files.push(...inner.files);
        skipped += inner.skipped;
      } else if (entry.name.endsWith(TEMP_SUFFIX)) {
        continue;
      } else if (entry.type === "File") {
        files.push({ src, dest, base });
      } else {
        skipped += 1;
      }
    }

    return { files, skipped };
  });

const pathIsBlocked = (fs: FileSystem.FileSystem, file: FileCopy) =>
  Effect.gen(function* () {
    let dir = file.base;

    for (const part of path
      .relative(file.base, path.dirname(file.dest))
      .split(path.sep)) {
      if (part === "") {
        continue;
      }

      dir = path.join(dir, part);
      const entry = yield* lstatIfExists(fs, dir);

      if (Option.isNone(entry)) {
        return false;
      }

      if (entry.value.type !== "Directory") {
        return true;
      }
    }

    return false;
  });

const sessionOf = ({ base, dest }: FileCopy) =>
  path.basename(path.relative(base, dest).split(path.sep)[1] ?? "", TRANSCRIPT);

const NEWLINE = 10;

const startsWithLines = (longer: Buffer, shorter: Buffer) => {
  const end = shorter.length;

  const isWholeLines = [shorter[end - 1], longer[end]].some(
    (byte) => byte === undefined || byte === NEWLINE
  );

  return isWholeLines && longer.subarray(0, end).equals(shorter);
};

const mtimeOf = ({ mtime }: FileSystem.File.Info) =>
  Option.match(mtime, { onNone: () => 0, onSome: (at) => at.getTime() });

const classify = (fs: FileSystem.FileSystem, file: FileCopy) =>
  Effect.gen(function* () {
    const source = yield* fs.lstat(file.src);

    if (source.type !== "File") {
      return yield* fail(`${file.src} is no longer a regular file`);
    }

    const size = Number(source.size);
    const result = (outcome: Outcome) => ({ outcome, size });

    if (yield* pathIsBlocked(fs, file)) {
      return result("conflict");
    }

    const existing = yield* lstatIfExists(fs, file.dest);

    if (Option.isNone(existing)) {
      return result("copy");
    }

    if (existing.value.type !== "File") {
      return result("conflict");
    }

    const arriving = Buffer.from(yield* fs.readFile(file.src));
    const there = Buffer.from(yield* fs.readFile(file.dest));

    const isTranscript = file.dest.endsWith(TRANSCRIPT);

    if (
      isTranscript ? startsWithLines(there, arriving) : there.equals(arriving)
    ) {
      return result("there");
    }

    const isCut = !isTranscript && mtimeOf(existing.value) > mtimeOf(source);

    if (!isCut && startsWithLines(arriving, there)) {
      return result("grown");
    }

    return result(isTranscript ? "parted" : "conflict");
  });

const putInPlace = (
  fs: FileSystem.FileSystem,
  file: FileCopy,
  how: "copy" | "grown"
) =>
  Effect.gen(function* () {
    const source = yield* fs.lstat(file.src);
    yield* fs.makeDirectory(path.dirname(file.dest), { recursive: true });

    const temp = path.join(
      path.dirname(file.dest),
      `.${randomBytes(8).toString("hex")}${TEMP_SUFFIX}`
    );

    return yield* Effect.gen(function* () {
      yield* fs.copyFile(file.src, temp);
      yield* fs.utimes(
        temp,
        Option.getOrElse(source.atime, () => new Date()),
        Option.getOrElse(source.mtime, () => new Date())
      );

      if (how === "grown") {
        // WARNING: rename(2) replaces, so a line another program adds to the shorter file after `classify` read it is lost.
        yield* fs.rename(temp, file.dest);

        return "placed" as const;
      }

      return yield* fs.link(temp, file.dest).pipe(
        Effect.as("placed" as const),
        Effect.catchIf(
          (error) => error.reason._tag === "AlreadyExists",
          () => Effect.succeed("exists" as const)
        ),
        Effect.catchIf(
          (error) => NO_HARD_LINKS.has(errnoOf(error) ?? ""),
          () =>
            Effect.gen(function* () {
              if (Option.isSome(yield* lstatIfExists(fs, file.dest))) {
                return "exists" as const;
              }

              // WARNING: rename(2) replaces where link(2) fails with EEXIST, and Node has no atomic no-clobber copy, so this fallback races a file that appears after the check.
              yield* fs.rename(temp, file.dest);

              return "placed" as const;
            })
        )
      );
    }).pipe(
      Effect.ensuring(fs.remove(temp, { force: true }).pipe(Effect.ignore))
    );
  });

const carry: (
  fs: FileSystem.FileSystem,
  file: FileCopy
) => Effect.Effect<
  { outcome: Outcome; size: number },
  ClaudeFilesError | PlatformError
> = (fs, file) =>
  Effect.gen(function* () {
    const found = yield* classify(fs, file);
    const { outcome } = found;

    if (outcome !== "copy" && outcome !== "grown") {
      return found;
    }

    return (yield* putInPlace(fs, file, outcome)) === "placed"
      ? found
      : yield* carry(fs, file);
  });

const placesBeforeLinks = (target: AbsolutePath) =>
  Effect.gen(function* () {
    const fs = yield* FileSystem.FileSystem;
    const places: AbsolutePath[] = [];

    for (
      let link: string = target;
      link !== path.dirname(link);
      link = path.dirname(link)
    ) {
      const entry = yield* lstatIfExists(fs, link);

      if (Option.isSome(entry) && entry.value.type === "SymbolicLink") {
        const parent = path.dirname(link);
        const place = path.relative(parent, target);
        places.push(absolutePath(place, yield* resolvedPath(parent)));
      }
    }

    return places;
  });

const slugMoves = Effect.fn("slugMoves")(function* (move: RootMove) {
  const moves = new Map<string, SlugMove>();

  const relinked =
    (yield* resolvedPath(move.from)) === (yield* resolvedPath(move.to));

  const before = relinked ? yield* placesBeforeLinks(move.from) : [];

  for (const cwd of [move.from, ...move.cwds]) {
    const toSlug = slugOf(yield* resolvedPath(rebase(cwd, move.from, move.to)));

    const sources = [
      yield* resolvedPath(cwd),
      ...before.map((place) => absolutePath(rebase(cwd, move.from, place))),
    ];

    for (const source of sources) {
      const fromSlug = slugOf(source);

      if (fromSlug === toSlug) {
        continue;
      }

      const key = `${fromSlug} ${toSlug}`;
      moves.set(key, {
        fromSlug,
        toSlug,
        isRoot:
          (!relinked && cwd === move.from) || moves.get(key)?.isRoot === true,
      });
    }
  }

  return [...moves.values()];
});

const scan = (homes: readonly ClaudeHome[], moves: readonly SlugMove[]) =>
  Effect.gen(function* () {
    const fs = yield* FileSystem.FileSystem;

    const exists = (dir: string) =>
      fs.exists(dir).pipe(Effect.orElseSucceed(() => false));

    const realOrSelf = (dir: string) =>
      fs.realPath(dir).pipe(Effect.orElseSucceed(() => dir));

    const sameDirectory = (srcDir: string, destDir: string) =>
      Effect.gen(function* () {
        if (!(yield* exists(destDir))) {
          return false;
        }

        return (yield* realOrSelf(destDir)) === (yield* realOrSelf(srcDir));
      });

    const copies: SlugCopy[] = [];
    const linkedSlugs: string[] = [];

    const missingHomes = yield* Effect.filter(homes, (home) =>
      Effect.map(exists(home.path), (found) => home.enabled && !found)
    );

    let rootSlugSeen = false;

    for (const home of homes) {
      const base = path.join(home.path, "projects");

      for (const move of moves) {
        const srcDir = path.join(base, move.fromSlug);
        const destDir = path.join(base, move.toSlug);
        const entry = yield* lstatIfExists(fs, srcDir);
        const type = Option.isSome(entry) ? entry.value.type : undefined;

        if (type === "SymbolicLink") {
          linkedSlugs.push(srcDir);
          rootSlugSeen ||= move.isRoot;
        } else if (type === "Directory") {
          rootSlugSeen ||= move.isRoot;

          if (!(yield* sameDirectory(srcDir, destDir))) {
            const { files, skipped } = yield* walk(
              fs,
              srcDir,
              destDir,
              base
            ).pipe(
              Effect.mapError((error) =>
                fail(`cannot read ${srcDir}: ${error.message}`)
              )
            );

            copies.push({ home, move, destDir, files, skipped });
          }
        }
      }
    }

    return { copies, linkedSlugs, missingHomes, rootSlugSeen } satisfies Scan;
  });

const tally = (fs: FileSystem.FileSystem, files: readonly FileCopy[]) =>
  Effect.gen(function* () {
    const count = {
      copy: 0,
      grown: 0,
      there: 0,
      parted: 0,
      conflict: 0,
      bytes: 0,
    };

    const conflicts: string[] = [];

    for (const file of files) {
      const { outcome, size } = yield* classify(fs, file);
      count[outcome] += 1;

      if (outcome === "copy" || outcome === "grown") {
        count.bytes += size;
      }

      if (outcome === "conflict" || outcome === "parted") {
        conflicts.push(file.dest);
      }
    }

    return { ...count, conflicts };
  });

const warnMissingHomes = (
  out: Output["Service"],
  homes: readonly ClaudeHome[]
) =>
  Effect.forEach(
    homes,
    (home) =>
      out.warn(
        `Claude home ${home.path} (${home.instances.join(", ")}) does not exist here, so nothing was copied from it`
      ),
    { discard: true }
  );

const asClaudeFilesError =
  (message: string, hint: string) =>
  (error: ClaudeFilesError | PlatformError) =>
    error instanceof ClaudeFilesError
      ? error
      : fail(`${message}: ${error.message}`, hint);

export class ClaudeFiles extends Context.Service<
  ClaudeFiles,
  {
    readonly plan: (
      move: RootMove
    ) => Effect.Effect<CopyPlan, ClaudeFilesError>;
    readonly show: (plan: CopyPlan) => Effect.Effect<void, ClaudeFilesError>;
    readonly apply: (
      plan: CopyPlan
    ) => Effect.Effect<CopyResult, ClaudeFilesError>;
  }
>()("devbox/migrate/ClaudeFiles") {
  static readonly layer = Layer.effect(
    ClaudeFiles,
    Effect.gen(function* () {
      const fs = yield* FileSystem.FileSystem;
      const out = yield* Output;
      const claudeHomes = yield* ClaudeHomes;
      const provide = Effect.provideService(FileSystem.FileSystem, fs);

      const plan = (move: RootMove) =>
        Effect.gen(function* () {
          const homes = yield* claudeHomes.list.pipe(
            Effect.mapError((error) => fail(error.message, error.hint))
          );

          const moves = yield* slugMoves(move);

          return { homes, moves, scan: yield* scan(homes, moves) };
        }).pipe(provide);

      const show = (copyPlan: CopyPlan) =>
        Effect.gen(function* () {
          yield* out.line();
          yield* out.log(
            "Claude transcripts and memory (copied, never moved or deleted)"
          );

          const root = copyPlan.moves.find((move) => move.isRoot);
          const { copies, linkedSlugs } = copyPlan.scan;

          if (!root && copies.length + linkedSlugs.length === 0) {
            return yield* out.log(
              out.paint(
                "dim",
                "the root keeps the same Claude slug, nothing to copy"
              )
            );
          }

          yield* warnMissingHomes(out, copyPlan.scan.missingHomes);

          for (const linked of linkedSlugs) {
            yield* out.warn(`${linked} is a symlink, so it is not copied`);
          }

          if (root && !copyPlan.scan.rootSlugSeen) {
            yield* out.warn(
              `no Claude home has projects/${root.fromSlug}; the slug format may have changed`
            );
          }

          let shown: ClaudeHome | undefined;
          let parted = 0;

          for (const copy of copies) {
            if (copy.home !== shown) {
              yield* out.line(
                `  ${out.paint("dim", copy.home.instances.join(", "))}  ${copy.home.path}`
              );
              shown = copy.home;
            }

            const t = yield* tally(fs, copy.files);
            parted += t.parted;
            yield* out.line(
              `    ${copy.move.fromSlug} ${out.paint("dim", "->")} ${copy.destDir}`
            );
            yield* out.line(
              `      ${plural(t.copy + t.grown, "file")} to copy (${formatBytes(t.bytes)}), ${t.there} already there, ${plural(t.conflicts.length, "conflict")}, ${plural(copy.skipped, "symlink or special file")} skipped`
            );

            for (const conflict of t.conflicts) {
              yield* out.line(
                `      ${out.paint("dim", "differs:")} ${conflict}`
              );
            }
          }

          if (parted > 0) {
            yield* out.warn(
              `${wentOnInBoth(parted)}, so --apply will not rename the project`
            );
          }
        }).pipe(
          Effect.mapError(
            asClaudeFilesError("cannot compare Claude files", NOTHING_CHANGED)
          )
        );

      const apply = (copyPlan: CopyPlan) =>
        Effect.gen(function* () {
          const now = yield* scan(copyPlan.homes, copyPlan.moves).pipe(provide);
          yield* warnMissingHomes(
            out,
            now.missingHomes.filter(
              (home) => !copyPlan.scan.missingHomes.includes(home)
            )
          );
          const conflicts = new Set<string>();
          const parted: Parted[] = [];
          const arrived = new Map<string, number>();
          let files = 0;
          let bytes = 0;

          if (now.copies.length === 0) {
            return { files, bytes, conflicts: [], parted: [] };
          }

          yield* Effect.gen(function* () {
            for (const copy of now.copies) {
              for (const file of copy.files) {
                const { outcome, size } = yield* carry(fs, file);

                if (outcome === "conflict") {
                  conflicts.add(file.dest);
                } else if (outcome === "parted") {
                  parted.push({
                    session: sessionOf(file),
                    src: file.src,
                    dest: file.dest,
                  });
                } else {
                  arrived.set(file.dest, size);
                }

                if (outcome === "copy" || outcome === "grown") {
                  files += 1;
                  bytes += size;
                }
              }
            }
          }).pipe(
            Effect.mapError(
              asClaudeFilesError(
                "copying Claude files failed",
                "the database was not touched; the copy is additive, so run it again"
              )
            )
          );

          const missing = yield* Effect.filter(
            now.copies
              .flatMap((copy) => copy.files)
              .filter(
                ({ dest }) =>
                  !conflicts.has(dest) &&
                  !parted.some((each) => each.dest === dest)
              ),
            (file) =>
              fs.stat(file.dest).pipe(
                Effect.map(
                  (info) =>
                    info.type !== "File" ||
                    Number(info.size) < (arrived.get(file.dest) ?? 0)
                ),
                Effect.orElseSucceed(() => true)
              )
          );

          if (missing.length > 0) {
            return yield* fail(
              `${plural(missing.length, "Claude file")} missing after the copy: ${missing[0]?.dest}`,
              "the database was not touched; delete the incomplete file at the destination, then run it again"
            );
          }

          yield* out.log(
            `copied ${plural(files, "Claude file")} (${formatBytes(bytes)}), ${plural(conflicts.size + parted.length, "conflict")}`
          );

          return {
            files,
            bytes,
            parted,
            conflicts: [...conflicts],
          };
        });

      return { plan, show, apply };
    })
  );

  static readonly layerRehearsal = Layer.effect(
    ClaudeFiles,
    Effect.gen(function* () {
      const out = yield* Output;

      const empty: CopyPlan = {
        homes: [],
        moves: [],
        scan: {
          copies: [],
          linkedSlugs: [],
          missingHomes: [],
          rootSlugSeen: false,
        },
      };

      return {
        plan: () => Effect.succeed(empty),
        show: () =>
          out.note(
            "--db points at a copy, so Claude transcripts and memory are not copied"
          ),
        apply: () =>
          Effect.succeed({ files: 0, bytes: 0, conflicts: [], parted: [] }),
      };
    })
  );
}

export const reportConflicts = (result: CopyResult) =>
  Effect.gen(function* () {
    if (result.conflicts.length === 0) {
      return;
    }

    const out = yield* Output;
    yield* out.warn(
      `${plural(result.conflicts.length, "file")} already existed with other content, or sat behind a symlink, and were left as they are:`
    );

    for (const conflict of result.conflicts) {
      yield* out.line(`  ${conflict}`);
    }
  });

export interface StrandedMemory {
  readonly project: string;
  readonly projectId: string;
  readonly home: string;
  readonly cwd: string;
  readonly unresolvedSlug: string;
  readonly liveSlug: string;
  readonly files: number;
  readonly missing: number;
  readonly liveFiles: number;
}

export const strandedMemory = Effect.fn("strandedMemory")(function* (
  projects: readonly {
    readonly projectId: string;
    readonly title: string;
    readonly workspaceRoot: string;
  }[],
  cwds: readonly string[]
) {
  const fs = yield* FileSystem.FileSystem;
  const homes = yield* (yield* ClaudeHomes).list;

  const memoryNames = (home: string, slug: string) =>
    fs.readDirectoryEntries(path.join(home, "projects", slug, "memory")).pipe(
      Effect.map((entries) =>
        entries
          .filter(
            (entry) => entry.type === "File" && entry.name.endsWith(".md")
          )
          .map((entry) => entry.name)
      ),
      Effect.orElseSucceed(() => [] satisfies string[])
    );

  const found = new Map<string, StrandedMemory>();

  for (const project of projects) {
    const root = absolutePath(project.workspaceRoot);

    const paths = new Set(
      [root, ...cwds.filter((cwd) => isUnderRoot(cwd, root))].map((dir) =>
        absolutePath(dir)
      )
    );

    for (const dir of paths) {
      const slug = slugOf(dir);
      const resolvedSlug = slugOf(yield* resolvedPath(dir));

      if (slug === resolvedSlug) {
        continue;
      }

      for (const home of homes) {
        const key = `${home.path} ${slug}`;
        const names = yield* memoryNames(home.path, slug);

        if (names.length === 0 || found.has(key)) {
          continue;
        }

        const live = new Set(yield* memoryNames(home.path, resolvedSlug));
        found.set(key, {
          project: project.title,
          projectId: project.projectId,
          home: home.path,
          cwd: dir,
          unresolvedSlug: slug,
          liveSlug: resolvedSlug,
          files: names.length,
          missing: names.filter((name) => !live.has(name)).length,
          liveFiles: live.size,
        });
      }
    }
  }

  return [...found.values()];
});
