import { listsHere } from "@devbox/daemon/chosen.ts";
import { t3Here } from "@devbox/machine/apps.ts";
import { lastSetUp } from "@devbox/machine/config.ts";
import {
  dataHere,
  dotfilesFolder,
  isAsPut,
  lineOfCurrent,
  linesIn,
  STATE_FILE,
  stateIn,
  topOf,
} from "@devbox/machine/dotfiles-here.ts";
import type { State } from "@devbox/machine/dotfiles-here.ts";
import { secretsIn, visible } from "@devbox/machine/dotfiles.ts";
import { UsageError } from "@devbox/machine/errors.ts";
import { Locations } from "@devbox/machine/locations.ts";
import { inWords, Output, plural } from "@devbox/machine/output.ts";
import { exists } from "@devbox/machine/paths.ts";
import { digestOf } from "@devbox/machine/safe-folder.ts";
import { Config, Effect, FileSystem, Option } from "effect";
import { Argument, Command } from "effect/cli";

import { bringLists, listed, listsFor, NO_LISTS } from "./dotfiles-lists.ts";
import { planBack, planUse } from "./dotfiles-plan.ts";
import type { Step } from "./dotfiles-plan.ts";
import {
  carryOut,
  finish,
  lastUse,
  layDown,
  newRun,
  saveState,
  stillLoading,
  writeDown,
} from "./dotfiles-run.ts";
import type { Run, Went } from "./dotfiles-run.ts";
import { sayLines, sayLists, saySteps, titleOf } from "./dotfiles-say.ts";
import {
  finishCutOff,
  holding,
  onDisk,
  placeName,
  sawIn,
  sayLeft,
} from "./dotfiles-settle.ts";
import type { Roots } from "./dotfiles-settle.ts";
import { hubAt, takeFrom } from "./dotfiles-take.ts";
import type { HubAt, Taken } from "./dotfiles-take.ts";
import { DotfilesFailed, lookAt } from "./dotfiles-writer.ts";
import type { Move } from "./dotfiles-writer.ts";
import { toolsNotTaken } from "./new-tools.ts";
import { shellSource } from "./shell.ts";

const failed = (message: string, hint?: string) =>
  new DotfilesFailed({ hint, message });

const NO_USE = failed(
  "there is nothing to go back to",
  "devbox keeps the old files of the last 5 uses"
);

const atATerminal = (what: string) =>
  Effect.gen(function* () {
    const out = yield* Output;

    if (!out.interactive) {
      return yield* new UsageError({
        message: `${what} shows what it changes and asks first, and there is no terminal to ask on`,
        hint: "run it at a terminal on this machine",
      });
    }
  });

const held = (home: string, data: string) =>
  Effect.gen(function* () {
    const out = yield* Output;

    if (Option.isNone(yield* holding(home, data))) {
      return yield* failed(
        "another devbox changes this machine's dotfiles now",
        "run this again once it is done"
      );
    }

    const finished = yield* onDisk(home, data, finishCutOff);

    if (finished !== null) {
      yield* out.note("finished a run that was cut off");
      yield* sayLeft({ data, home }, finished);
    }

    const state = yield* onDisk(home, data, (kit) =>
      stateIn(kit.data, kit.disk)
    );

    return yield* Option.match(state, {
      onNone: () =>
        Effect.fail(
          failed(
            `devbox cannot read ${dotfilesFolder(data)}/${STATE_FILE}, where it wrote down which dotfiles this machine has`,
            "a newer devbox may have written it. Run `devbox update`"
          )
        ),
      onSome: Effect.succeed,
    });
  });

const STARSHIP = ".config/starship.toml";

const shellHere = (home: string) =>
  Effect.gen(function* () {
    const fs = yield* FileSystem.FileSystem;
    const setUp = yield* lastSetUp(home);

    const isHere = Option.exists(setUp, ({ up }) => !up.includes("--no-setup"));

    const texts = new Map<string, string>();

    for (const at of [".zshenv", ".zprofile", ".zshrc", STARSHIP]) {
      const source = shellSource(at);

      if (isHere && source !== null) {
        const text = yield* fs.readFileString(source).pipe(Effect.option);
        Option.map(text, (says) => texts.set(at, says));
      }
    }

    return (at: string) => texts.get(at) ?? null;
  });

const mayChangeHub = (state: State, words: string) =>
  Effect.gen(function* () {
    const out = yield* Output;
    yield* out.note(words);

    if (!(yield* out.confirm("Take its dotfiles from this hub from now on?"))) {
      return yield* failed(
        `this machine keeps ${titleOf(state)}`,
        "nothing changed"
      );
    }
  });

const code = Effect.gen(function* () {
  const given = yield* Config.option(Config.String("DEVBOX_DOTFILES"));

  if (Option.isNone(given) || given.value.trim() === "") {
    return yield* new UsageError({
      message: "there is no code in DEVBOX_DOTFILES",
      hint: "copy the whole line from the Dotfiles page of your hub: DEVBOX_DOTFILES=<code> devbox dotfiles use https://hub.example.com",
    });
  }

  return given.value.trim();
}).pipe(Effect.catchTag("ConfigError", Effect.die));

const sayDoubts = ({ files }: Taken) =>
  Effect.gen(function* () {
    const out = yield* Output;

    for (const { path: name, text } of files) {
      for (const { kind, line } of secretsIn(text)) {
        yield* out.note(
          `${visible(name)} line ${line} holds ${kind}. Whoever saved it said it is no secret`
        );
      }
    }
  });

const choose = (roots: Roots, steps: readonly Step[]) =>
  Effect.gen(function* () {
    const out = yield* Output;
    const asks = steps.filter(({ kind }) => kind === "asks");

    if (asks.length === 0) {
      return new Set<Step>();
    }

    return new Set(
      yield* out.pick(
        "These are your own. Tick the ones to replace, and the rest stay",
        asks.map((step) => ({
          selected: false,
          title: placeName(roots, step.spot),
          value: step,
        }))
      )
    );
  });

const movesOf = (steps: readonly Step[], taken: ReadonlySet<Step>) =>
  steps.flatMap((step) => {
    const move = taken.has(step) ? step.taken : step.move;

    return move === null ? [] : [{ ...move, how: step.spot.how }];
  });

const mustLetGo = (
  { data, home }: Roots,
  from: State | null,
  paths: readonly string[],
  steps: readonly Step[]
) =>
  Effect.gen(function* () {
    const goes = new Set(
      steps.flatMap(({ move, spot }) => (move === null ? [] : [spot.path]))
    );

    const loading = yield* onDisk(home, data, (kit) =>
      stillLoading(kit, from, new Set(paths))
    );

    const holds = loading.find((file) => !goes.has(file.path));

    if (holds !== undefined) {
      return yield* failed(
        `${placeName({ data, home }, holds)} would go on loading dotfiles that are gone, with a line devbox does not take out itself: ${lineOfCurrent(data, holds)}`,
        "nothing changed. Take that line out, then run this again"
      );
    }
  });

const MOST_ROUNDS = 3;

const NONE: readonly Move[] = [];

const wentThrough = (home: string, data: string, run: Run) =>
  Effect.gen(function* () {
    const out = yield* Output;
    yield* onDisk(home, data, (kit) => {
      writeDown(kit, run);
    });

    const round: (
      now: Run,
      left: number
    ) => Effect.Effect<
      { readonly run: Run; readonly went: Went },
      DotfilesFailed,
      Output
    > = (now, left) =>
      Effect.gen(function* () {
        const went = yield* onDisk(home, data, (kit) => carryOut(kit, now));

        const changed = went.filter(
          ({ outcome }) => outcome.kind === "changed"
        );

        if (changed.length === 0 || left === 0) {
          return { went, run: now };
        }

        const again = yield* out
          .pick(
            "These changed while devbox looked. Tick the ones to replace, and the rest stay",
            changed.map(({ move }) => ({
              selected: false,
              title: placeName({ data, home }, move),
              value: move,
            }))
          )
          .pipe(Effect.orElseSucceed(() => NONE));

        if (again.length === 0) {
          return { went, run: now };
        }

        const next = yield* onDisk(home, data, (kit) => {
          const seen = {
            ...now,
            moves: now.moves.map((move) =>
              again.some((each) => each === move)
                ? { ...move, saw: sawIn(lookAt(kit, move)) }
                : move
            ),
          };

          writeDown(kit, seen);

          return seen;
        });

        return yield* round(next, left - 1);
      });

    const done = yield* round(run, MOST_ROUNDS);

    const state = yield* onDisk(home, data, (kit) =>
      finish(kit, done.run, done.went)
    );

    yield* sayLeft({ data, home }, done.went);

    return state;
  });

const mayRestart = (home: string, agents: readonly string[]) =>
  Effect.gen(function* () {
    const out = yield* Output;

    if (
      agents.length === 0 ||
      (yield* t3Here(yield* dataHere(home))) === "none"
    ) {
      return false;
    }

    return yield* out.confirm(
      `T3 Code may have to restart for ${inWords(agents)}, which ends the agent sessions open in it. May it?`
    );
  });

const bring = (home: string, data: string, state: State, restart: boolean) =>
  Effect.gen(function* () {
    const out = yield* Output;
    const { owed } = state;

    if (owed === null) {
      return;
    }

    const names = inWords([...listed(owed.add), ...listed(owed.remove)]);
    const ended = yield* bringLists(home, owed, restart);

    if (Option.isNone(ended)) {
      return yield* out.warn(
        `no devbox up has set this machine up, so ${names} stays as it is. Run devbox up, then devbox dotfiles`
      );
    }

    if (ended.value !== 0) {
      return yield* failed(
        `the files are in place, and devbox up ended with status ${ended.value} on ${names}`,
        "run `devbox dotfiles` to try that again"
      );
    }

    yield* onDisk(home, data, (kit) => {
      saveState(kit, { ...state, owed: null });
    });
  });

const stateOf = (
  taken: Taken,
  hub: HubAt,
  steps: readonly Step[],
  chosen: ReadonlySet<Step>,
  lists: Pick<ReturnType<typeof listsFor>, "brought" | "owed">
) => {
  const spots = new Map(steps.map((step) => [step.spot.path, step]));

  return {
    hub: { at: hub.origin, key: taken.hub },
    set: taken.id,
    name: taken.name,
    version: taken.n,
    hash: taken.hash,
    later: false,
    ...lists,
    files: taken.files.flatMap(({ path: name, runs, text }) => {
      const step = spots.get(name);

      if (step === undefined) {
        return [];
      }

      const isKept =
        step.kind === "barred" ||
        (step.kind === "asks" && step.move === null && !chosen.has(step));

      return [
        {
          ...step.spot,
          runs,
          sha256: digestOf(text),
          put: isKept ? ("kept" as const) : ("set" as const),
        },
      ];
    }),
  } satisfies State;
};

const showing = (roots: Roots, steps: readonly Step[]) =>
  Effect.map(Output, (out) => ({
    key: "d",
    does: "shows the lines",
    show: Effect.provideService(sayLines(roots, steps), Output, out),
  }));

const use = Command.make(
  "use",
  {
    hub: Argument.String("hub").pipe(
      Argument.withDescription(
        "the address of your hub, such as https://hub.example.com. Its Dotfiles page gives the whole line, with the code in DEVBOX_DOTFILES"
      )
    ),
  },
  ({ hub: text }) =>
    Effect.gen(function* () {
      const out = yield* Output;
      const { home } = yield* Locations;
      const given = yield* code;
      yield* atATerminal("devbox dotfiles use");
      const hub = yield* hubAt(text);
      const data = yield* dataHere(home);
      const state = yield* held(home, data);

      const isElsewhere = state !== null && state.hub.at !== hub.origin;

      if (isElsewhere) {
        yield* mayChangeHub(
          state,
          `this machine has ${titleOf(state)} from ${state.hub.at}`
        );
      }

      const taken = yield* out.step(
        `fetching from ${hub.origin}`,
        takeFrom(hub, given)
      );

      if (state !== null && !isElsewhere && state.hub.key !== taken.hub) {
        yield* mayChangeHub(
          state,
          `the hub at ${hub.origin} has another key than the one this machine has ${titleOf(state)} from`
        );
      }

      const shellText = yield* shellHere(home);
      const had = yield* listsHere(home);

      const isForClaude =
        had.agents.includes("claude") && Option.isSome(yield* lastSetUp(home));

      const steps = yield* onDisk(home, data, (kit) =>
        planUse(kit, {
          isForClaude,
          shellText,
          state,
          files: taken.files,
          hash: taken.hash,
        })
      );

      const lists = listsFor(
        taken,
        had,
        state?.brought,
        yield* toolsNotTaken(data, taken.tools, had.tools)
      );

      const { owed } = lists;
      const title = titleOf({ name: taken.name, version: taken.n });

      yield* saySteps({ data, home }, title, steps);
      yield* sayLists(lists);
      yield* sayDoubts(taken);

      yield* mustLetGo(
        { data, home },
        state,
        taken.files.map((file) => file.path),
        steps
      );

      const changes = steps.some(
        ({ kind }) => kind === "goes" || kind === "asks"
      );

      if (
        (changes || owed !== null) &&
        !(yield* out.confirm(
          `Put ${title} on this machine?`,
          "no",
          yield* showing({ data, home }, steps)
        ))
      ) {
        return yield* out.log("nothing changed");
      }

      const chosen = yield* choose({ data, home }, steps);

      const restart = yield* mayRestart(home, owed?.add.agents ?? []);

      const run = yield* onDisk(home, data, (kit) => {
        layDown(kit, taken.hash, taken.files);

        return {
          ...newRun(kit),
          from: state,
          moves: movesOf(steps, chosen),
          to: stateOf(taken, hub, steps, chosen, lists),
          undoes: null,
          what: "use",
        } satisfies Run;
      });

      const now = yield* wentThrough(home, data, run);

      yield* out.success(
        `this machine has ${title}. \`devbox dotfiles back\` puts back what was here`
      );

      if (now !== null) {
        yield* bring(home, data, now, restart);
      }
    }).pipe(Effect.scoped)
).pipe(
  Command.withDescription(
    "Put a version of your dotfiles from your hub on this machine. It shows every file it changes and asks first, and keeps the old ones"
  )
);

const back = Command.make("back", {}, () =>
  Effect.gen(function* () {
    const out = yield* Output;
    const { home } = yield* Locations;
    yield* atATerminal("devbox dotfiles back");
    const data = yield* dataHere(home);

    if (!(yield* exists(dotfilesFolder(data)))) {
      return yield* NO_USE;
    }

    const state = yield* held(home, data);
    const last = yield* onDisk(home, data, lastUse);

    if (Option.isNone(last)) {
      return yield* NO_USE;
    }

    const was = last.value;

    const steps = yield* onDisk(home, data, (kit) => planBack(kit, was, state));

    const title =
      was.state === null
        ? "What was here before your dotfiles"
        : titleOf(was.state);

    yield* saySteps({ data, home }, title, steps);

    yield* mustLetGo(
      { data, home },
      state,
      (was.state?.files ?? []).map((file) => file.path),
      steps
    );

    if (
      !(yield* out.confirm(
        "Put these back?",
        "no",
        yield* showing({ data, home }, steps)
      ))
    ) {
      return yield* out.log("nothing changed");
    }

    const chosen = yield* choose({ data, home }, steps);
    const stays = state?.brought ?? NO_LISTS;

    const run = yield* onDisk(
      home,
      data,
      (kit) =>
        ({
          ...newRun(kit),
          from: state,
          moves: movesOf(steps, chosen),
          to:
            was.state === null
              ? null
              : { ...was.state, brought: stays, owed: null },
          undoes: was.n,
          what: "back",
        }) satisfies Run
    );

    yield* wentThrough(home, data, run);
    yield* out.success(
      was.state === null
        ? "this machine has none of your dotfiles from a hub any more"
        : `this machine has ${title} again`
    );

    const names = [...stays.agents, ...stays.tools, ...stays.skills];

    if (names.length > 0) {
      yield* out.note(
        `what the set installed stays. \`devbox up --remove ${names.join(",")}\` takes it off`
      );
    }
  }).pipe(Effect.scoped)
).pipe(
  Command.withDescription(
    "Put back the files that stood here before the last `devbox dotfiles use`. It shows each one and asks first. Run it again for the use before that"
  )
);

const sayFiles = (home: string, data: string, state: State) =>
  Effect.gen(function* () {
    const out = yield* Output;

    const seen = yield* onDisk(home, data, (kit) =>
      state.files.map((file) => ({ file, now: lookAt(kit, file) }))
    );

    yield* out.table(
      [
        { header: "File", cell: ({ file }) => placeName({ data, home }, file) },
        {
          header: "",
          cell: ({ file, now }) => {
            const own =
              file.how === "loaded" && now.kind === "file"
                ? linesIn(topOf(now.bytes).own)
                : 0;

            if (file.put === "kept") {
              return "your own, not the one in the set";
            }

            const words = isAsPut(data, file, now)
              ? "as in the set"
              : "not as in the set";

            return own === 0
              ? words
              : `${words}, and ${plural(own, "line")} of its own`;
          },
        },
      ],
      seen
    );
  });

/**
 * Says which dotfiles this machine has from a hub and what differs here, and finishes a run that was cut
 * off. `use` puts a version on this machine and `back` undoes that.
 */
export const dotfiles = Command.make("dotfiles", {}, () =>
  Effect.gen(function* () {
    const out = yield* Output;
    const { home } = yield* Locations;
    const data = yield* dataHere(home);

    const state = (yield* exists(dotfilesFolder(data)))
      ? yield* held(home, data)
      : null;

    if (state === null) {
      return yield* out.log(
        "this machine has no dotfiles from a hub. The Dotfiles page of your hub gives the line that puts them here"
      );
    }

    yield* out.line(
      `${out.paint("bold", titleOf(state))} from ${state.hub.at}`
    );
    yield* sayFiles(home, data, state);

    if (state.owed === null) {
      return;
    }

    yield* sayLists({ owed: state.owed, unknown: [] });

    if (
      out.interactive &&
      (yield* out.confirm("devbox up has not done that yet. Run it now?"))
    ) {
      yield* bring(
        home,
        data,
        state,
        yield* mayRestart(home, state.owed.add.agents)
      );
    }
  }).pipe(Effect.scoped)
).pipe(
  Command.withSubcommands([use, back]),
  Command.withDescription(
    "Say which dotfiles this machine has from your hub, and what differs here"
  )
);
