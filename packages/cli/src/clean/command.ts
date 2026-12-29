import { randomBytes } from "node:crypto";

import { Aborted, UsageError } from "@devbox/machine/errors.ts";
import { Host } from "@devbox/machine/host.ts";
import type { LockFailed } from "@devbox/machine/lock.ts";
import { formatBytes, Output, plural } from "@devbox/machine/output.ts";
import { CLEARED } from "@devbox/machine/storage.ts";
import type { Cleared, Reason } from "@devbox/machine/storage.ts";
import { Effect, Option, Schema } from "effect";
import { Command, Flag } from "effect/cli";

import { clear, lookNow } from "./clear.ts";
import type { Mended } from "./clear.ts";
import { cutTo, freedBy, lossOf, publicLine } from "./list.ts";
import type { Line, Stay } from "./list.ts";
import type { Look } from "./look.ts";
import { placesHere } from "./places.ts";
import type { Places } from "./places.ts";
import {
  CACHE_NAMES,
  MERGED_AS,
  reasonsInWords,
  stayInWords,
  WHY,
} from "./words.ts";

class CleanFailed extends Schema.TaggedError<CleanFailed>()("CleanFailed", {
  message: Schema.String,
  hint: Schema.optional(Schema.String),
}) {}

interface Group {
  readonly name: (count: number) => string;
  readonly kinds: readonly Cleared[];
  readonly why: string;
}

const GROUPS: readonly Group[] = [
  {
    name: (count) => plural(count, "finished worktree"),
    kinds: ["worktrees"],
    why: "Every commit is in the default branch, and nothing else is in them",
  },
  {
    name: () => "Package caches",
    kinds: ["bun", "pnpm", "npm", "uv", "pip"],
    why: "The next install downloads what it needs",
  },
  {
    name: () => CACHE_NAMES.go,
    kinds: ["go"],
    why: "The next build makes them again",
  },
];

const has = ({ kinds }: Group, { kind }: Pick<Line, "kind">) =>
  kinds.includes(kind);

const KEEPS = [...CLEARED, "caches"];

const keptKinds = (words: readonly string[]) => {
  const named = words.flatMap((word) => word.split(","));
  const wrong = named.find((word) => !KEEPS.includes(word));

  return wrong === undefined
    ? Effect.succeed(
        new Set(
          CLEARED.filter(
            (kind) =>
              named.includes(kind) ||
              (named.includes("caches") && kind !== "worktrees")
          )
        )
      )
    : Effect.fail(
        new UsageError({
          message: `there is no kind "${cutTo(wrong)}" to keep`,
          hint: `it is one of ${KEEPS.join(", ")}`,
        })
      );
};

const SIZE = 10;

const NAME = 26;

const named = ({
  name,
  repo,
}: {
  readonly name: string;
  readonly repo: string | null;
}) =>
  [repo ?? "", name]
    .map((part) => cutTo(part))
    .join(" ")
    .trim();

const calledOf = (line: Line) =>
  line.kind === "worktrees" ? named(line) : CACHE_NAMES[line.kind];

const wayOf = ({ merged, pull, thread }: Line) =>
  [
    merged === null ? "" : MERGED_AS[merged],
    pull === null ? "" : `#${pull}`,
    cutTo(thread ?? ""),
  ]
    .filter((part) => part !== "")
    .join(", ");

interface Chosen {
  readonly look: Look;
  readonly lines: readonly Line[];
  readonly back: number;
}

const usageOf = (places: Places) =>
  Effect.gen(function* () {
    const { diskOf } = yield* Host;
    const disk = Option.getOrNull(yield* diskOf(places.home));

    return disk === null || disk.total === 0
      ? { now: "", whole: "" }
      : {
          now: `${Math.round((disk.used / disk.total) * 100)}% is in use now`,
          whole: `${Math.round((disk.used / disk.total) * 100)}% of ${formatBytes(disk.total)} is in use`,
        };
  });

const sayable = ({ back, look: { list } }: Chosen) =>
  list.partial ? `at least ${formatBytes(back)}` : formatBytes(back);

const headline = (said: string, usage: string) =>
  Effect.gen(function* () {
    const { line, paint } = yield* Output;
    const whole = `${said.charAt(0).toUpperCase()}${said.slice(1)}`;
    yield* line(`${paint("bold", whole)} ${paint("dim", usage)}`.trimEnd());
  });

const heading = (title: string) =>
  Effect.gen(function* () {
    const { line, paint } = yield* Output;
    yield* line();
    yield* line(paint("dim", title));
  });

const row = (size: number | null, name: string, why = "") =>
  Effect.gen(function* () {
    const { line, paint } = yield* Output;
    const bytes = size === null ? "" : formatBytes(size);

    yield* line(
      `${bytes.padStart(SIZE)}  ${name.padEnd(NAME)}  ${paint("dim", why)}`.trimEnd()
    );
  });

const printGoes = ({ lines, look: { list } }: Chosen, isLong: boolean) =>
  Effect.gen(function* () {
    yield* heading("Goes");
    const goes = { lines, shared: list.shared };

    for (const group of GROUPS) {
      const own = lines.filter((each) => has(group, each));

      if (own.length > 0) {
        yield* row(lossOf(goes, own), group.name(own.length), group.why);
      }

      if (isLong && !group.kinds.includes("go")) {
        yield* Effect.forEach(
          own,
          (each) => row(each.back, `  ${calledOf(each)}`, wayOf(each)),
          { discard: true }
        );
      }
    }
  });

const sizeOf = (stays: readonly Stay[]) =>
  stays.every(({ size }) => size === null)
    ? null
    : stays.reduce((sum, { size }) => sum + (size ?? 0), 0);

const printStays = (stays: readonly Stay[], isLong: boolean) =>
  Effect.gen(function* () {
    yield* heading("Stays");

    for (const [kind, own] of Map.groupBy(stays, (stay) => stay.kind)) {
      yield* row(sizeOf(own), ...stayInWords(kind, own));

      if (isLong && !(kind in CACHE_NAMES)) {
        yield* Effect.forEach(
          own.toSorted((a, b) => (b.size ?? 0) - (a.size ?? 0)),
          (each) =>
            row(
              each.size,
              `  ${named(each)}`,
              kind === "worktrees" ? reasonsInWords(each.why) : ""
            ),
          { discard: true }
        );
      }
    }
  });

const printLook = (chosen: Chosen, places: Places, isLong: boolean) =>
  Effect.gen(function* () {
    const { line } = yield* Output;
    const { whole } = yield* usageOf(places);
    const { stays } = chosen.look;

    if (chosen.lines.length === 0) {
      yield* headline("Nothing to clear.", whole);
    } else {
      yield* headline(`${sayable(chosen)} can come back`, whole);
      yield* printGoes(chosen, isLong);
    }

    if (stays.length > 0) {
      yield* printStays(stays, isLong);
    }

    yield* line();
  });

const MENDED = {
  stayed: "is back in its place",
  cleared: "is cleared now",
  left: "could not be put back or cleared, and the next run tries again",
} as const satisfies Record<Mended["now"], string>;

const sayMended = (mended: readonly Mended[]) =>
  Effect.gen(function* () {
    const { note } = yield* Output;

    yield* Effect.forEach(
      mended,
      ({ name, now }) =>
        note(`a run was stopped before its end. ${cutTo(name)} ${MENDED[now]}`),
      { discard: true }
    );
  });

const jsonOf = ({ back, lines, look: { stays, summary } }: Chosen) => ({
  ...summary,
  back,
  goes: summary.goes.filter(({ kind }) =>
    lines.some((line) => line.kind === kind)
  ),
  lines: lines.map(publicLine),
  kept: stays.map((stay) => ({ ...stay, name: cutTo(stay.name) })),
});

const busy = ({ held, message }: LockFailed) =>
  new CleanFailed(
    held
      ? {
          message: "devbox clean is at work on this machine already",
          hint: "wait for it to end, then try again",
        }
      : { message: `devbox cannot keep what it finds: ${message}` }
  );

const REFUSED = {
  malformed: "the lines to clear are not written as they should be",
  "not-looked": "there is no list yet",
  old: "this machine has made a newer list since",
  "no-such-line": "the list has no such line",
} as const;

const makeHear = (lines: readonly Line[]) =>
  Effect.map(Output, ({ line: print, paint }) => {
    const left = new Map(
      GROUPS.map((group) => [
        group,
        lines.filter((line) => has(group, line)).length,
      ])
    );

    const went = new Map<Group, Line[]>();

    return (line: Line, why: Reason | null) =>
      Effect.gen(function* () {
        const group = GROUPS.find((each) => has(each, line));

        if (group === undefined) {
          return;
        }

        const done = went.get(group) ?? [];
        const more = (left.get(group) ?? 1) - 1;
        left.set(group, more);

        if (why === null) {
          went.set(group, [...done, line]);
        } else {
          yield* print(`  ${paint("yellow", "!")} ${calledOf(line)} stayed`);
          yield* print(`    ${paint("dim", WHY[why])}`);
        }

        const all = went.get(group) ?? [];

        if (more === 0 && all.length > 0) {
          yield* print(`  ${paint("green", "✓")} ${group.name(all.length)}`);
        }
      });
  });

const mayClear = (
  chosen: Chosen,
  { json, yes }: { readonly json: boolean; readonly yes: boolean }
) =>
  Effect.gen(function* () {
    const { confirm, interactive } = yield* Output;

    if (yes) {
      return;
    }

    if (json || !interactive) {
      return yield* new UsageError({
        message: json
          ? "--json asks nothing, so nothing was cleared"
          : "there is no terminal to ask on, so nothing was cleared",
        hint: "add --yes to clear it, or --list to look only",
      });
    }

    const isAgreed = yield* confirm(
      chosen.back === 0 ? "Clear all under Goes?" : `Clear ${sayable(chosen)}?`
    );

    if (!isAgreed) {
      return yield* new Aborted();
    }
  });

const clearChosen = (places: Places, { lines, look: { list } }: Chosen) =>
  Effect.gen(function* () {
    const hear = yield* makeHear(lines);

    return yield* clear(places, {
      hear,
      from: list,
      list: list.list,
      lines: lines.map(({ line }) => line).join(","),
      run: randomBytes(12).toString("hex"),
    });
  }).pipe(
    Effect.catchTags({
      LockFailed: (failed) => Effect.fail(busy(failed)),
      ClearRefused: ({ why }) =>
        Effect.fail(
          new CleanFailed({
            message: `nothing was cleared: ${REFUSED[why]}`,
            hint: "run devbox clean again to look anew",
          })
        ),
    })
  );

export const clean = Command.make(
  "clean",
  {
    list: Flag.Boolean("list").pipe(
      Flag.withDefault(false),
      Flag.withDescription(
        "name each thing that goes or stays, and clear nothing"
      )
    ),
    keep: Flag.String("keep").pipe(
      Flag.withDescription(
        `leave a kind alone: ${KEEPS.join(", ")}. Give it more than once for more`
      ),
      Flag.atLeast(0)
    ),
    yes: Flag.Boolean("yes").pipe(
      Flag.withDefault(false),
      Flag.withAlias("y"),
      Flag.withDescription("clear without asking")
    ),
    json: Flag.Boolean("json").pipe(
      Flag.withDefault(false),
      Flag.withDescription(
        "print what goes and what stays as JSON, and ask nothing"
      )
    ),
  },
  ({ json, keep, list: isLong, yes }) =>
    Effect.gen(function* () {
      const out = yield* Output;
      const { platform } = yield* Host;

      if (platform !== "linux") {
        return yield* new CleanFailed({
          message:
            platform === "darwin"
              ? "devbox cannot look at a Mac yet"
              : "devbox clean works on Linux only",
        });
      }

      const kept = yield* keptKinds(keep);
      const places = yield* placesHere;

      const looking = lookNow(places).pipe(
        Effect.catchTag("LockFailed", (failed) => Effect.fail(busy(failed)))
      );

      const { found, mended } = yield* json
        ? looking
        : out.step("Looking at what fills this machine", looking);

      const lines = found.list.lines.filter(({ kind }) => !kept.has(kind));

      const chosen = {
        lines,
        look: found,
        back: freedBy(found.list, lines),
      } satisfies Chosen;

      if (!json) {
        yield* sayMended(mended);
        yield* printLook(chosen, places, isLong);
      }

      if (isLong || lines.length === 0) {
        return json ? yield* out.json(jsonOf(chosen)) : undefined;
      }

      if (json && !yes) {
        yield* out.json(jsonOf(chosen));
      }

      if (!json && !yes) {
        yield* out.line(
          out.paint(
            "dim",
            "devbox clean --list names each one, --keep worktrees leaves a group"
          )
        );
      }

      yield* mayClear(chosen, { json, yes });
      const { last, summary } = yield* clearChosen(places, chosen);

      if (json) {
        return yield* out.json(summary);
      }

      const { now } = yield* usageOf(places);

      return yield* headline(`${formatBytes(last.back)} came back.`, now);
    })
).pipe(
  Command.withDescription(
    "Show what can be cleared from this machine and what stays, then clear it after one question: worktrees whose work is in the default branch, and package caches"
  )
);
