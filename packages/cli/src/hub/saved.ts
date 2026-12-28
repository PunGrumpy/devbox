import { Roster } from "@devbox/machine/fleet.ts";
import { Effect, Option, Schema } from "effect";

import type { Backups } from "./backups.ts";
import { SAMPLE_MS } from "./history.ts";
import type { History } from "./history.ts";
import type { Month } from "./month.ts";
import type { Ended, Watched } from "./outages.ts";
import type { Programs } from "./programs.ts";
import type { KeptProjects } from "./project-troubles.ts";
import { awayOf } from "./units.ts";
import type { Units } from "./units.ts";
import type { Usage } from "./usage.ts";
import type { Watch } from "./watch.ts";

const State = Schema.Literals(["t3", "online", "offline"]);

const Alarming = Schema.Literals(["blocked", "failed"]);

const Level = Schema.Literals(["ok", "warning", "high"]);

const Told = Schema.Struct({
  said: Level,
  pending: Schema.optional(
    Schema.Struct({ level: Level, samples: Schema.Number })
  ),
  missed: Schema.optional(Schema.Number),
  size: Schema.optional(Schema.Number),
});

const Counted = Schema.Struct({
  seen: Schema.Number,
  recent: Schema.Array(Schema.Number),
  looping: Schema.Boolean,
  away: Schema.optional(Schema.Number),
});

const KeptBackups = Schema.Struct({
  said: Schema.Literals(["ok", "failed", "stale"]),
  since: Schema.String,
  stale: Schema.optional(
    Schema.Struct({ samples: Schema.Number, at: Schema.String })
  ),
});

const KeptProject = Schema.Struct({
  backup: Schema.NullOr(
    Schema.Struct({
      ...KeptBackups.fields,
      at: Schema.NullOr(Schema.String),
      workedAt: Schema.NullOr(Schema.String),
    })
  ).pipe(Schema.withDecodingDefaultKey(Effect.succeed(null))),
  down: Schema.NullOr(
    Schema.Struct({
      since: Schema.String,
      why: Schema.NullOr(Schema.String),
      back: Schema.NullOr(
        Schema.Struct({ heardAt: Schema.String, since: Schema.String })
      ),
    })
  ),
  failed: Schema.NullOr(
    Schema.Struct({
      release: Schema.String,
      live: Schema.NullOr(Schema.String),
    })
  ),
});

const Series = Schema.declare(
  (u: unknown): u is readonly (number | null)[] =>
    Array.isArray(u) &&
    u.every((sample) => sample === null || Number.isFinite(sample))
);

const Hours = Schema.Struct({ average: Series, peak: Series });

/** The day of samples, as the saved text and the rows of finished hours beside it hold it. */
export const KeptHistory = Schema.Struct({
  sampleSeconds: Schema.Number,
  startedAt: Schema.String,
  states: Schema.Record(Schema.String, Schema.String),
  latency: Schema.optional(Schema.Record(Schema.String, Series)),
  vitals: Schema.optional(
    Schema.Record(
      Schema.String,
      Schema.Struct({
        load: Series,
        cpu: Schema.optional(Series),
        memory: Series,
        disk: Series,
        network: Schema.optional(Series),
      })
    )
  ),
});

/** The month of hours, as the saved text and the rows of finished days beside it hold it. */
export const KeptMonth = Schema.Struct({
  hourAt: Schema.String,
  vitals: Schema.Record(
    Schema.String,
    Schema.Struct({
      load: Hours,
      cpu: Hours,
      memory: Hours,
      disk: Hours,
      network: Hours,
    })
  ),
});

const Saved = Schema.fromJsonString(
  Schema.Struct({
    savedAt: Schema.String,
    history: KeptHistory,
    watch: Schema.Struct({
      announced: Schema.Record(Schema.String, State),
      pending: Schema.Record(
        Schema.String,
        Schema.Struct({ state: State, samples: Schema.Number })
      ),
      down: Schema.optional(
        Schema.Record(
          Schema.String,
          Schema.Struct({ since: Schema.String, told: Schema.String })
        )
      ),
    }),
    programs: Schema.optional(
      Schema.Record(Schema.String, Schema.Record(Schema.String, Alarming))
    ),
    usage: Schema.optional(
      Schema.Record(Schema.String, Schema.Record(Schema.String, Told))
    ),
    units: Schema.optional(
      Schema.Record(Schema.String, Schema.Record(Schema.String, Counted))
    ),
    backups: Schema.optional(Schema.Record(Schema.String, KeptBackups)),
    projects: Schema.optional(
      Schema.Record(Schema.String, Schema.Record(Schema.String, KeptProject))
    ),
    month: Schema.optional(KeptMonth),
    roster: Schema.optional(Roster),
    outages: Schema.optional(
      Schema.Array(
        Schema.Struct({
          machine: Schema.String,
          since: Schema.String,
          until: Schema.String,
        })
      )
    ),
    watched: Schema.optional(Schema.Record(Schema.String, Schema.String)),
  })
);

export interface Resumed {
  readonly history: History;
  readonly watch: Watch;
  readonly programs?: Programs;
  readonly usage?: Usage;
  readonly units?: Units;
  readonly backups?: Backups;
  readonly projects?: KeptProjects;
  readonly month?: Month;
  readonly roster?: Roster;
  /** The outages that have ended, oldest first. */
  readonly outages?: readonly Ended[];
  /** Since when the hub has watched each machine for outages. */
  readonly watched?: Watched;
}

export const serialize = (resumed: Resumed, savedAt: string) =>
  `${JSON.stringify({ savedAt, ...resumed })}\n`;

/** `record` with nothing under `name`, in any case, and undefined when it was undefined. */
export const without = <V>(
  record: Readonly<Record<string, V>> | undefined,
  name: string
) =>
  record === undefined
    ? undefined
    : Object.fromEntries(
        Object.entries(record).filter(
          ([key]) => key.toLowerCase() !== name.toLowerCase()
        )
      );

/**
 * The saved text with nothing left of the machine `name`: its samples, its latency and usage, its
 * month, what was announced about it, its programs, what was said of its usage, its units and its
 * backups, its projects, what the roster remembers of it, its outages and since when it was watched. None when the
 * text does not parse.
 */
export const forgetIn = (text: string, name: string) =>
  Option.map(Schema.decodeUnknownOption(Saved)(text), (saved) =>
    Schema.encodeSync(Saved)({
      ...saved,
      history: {
        ...saved.history,
        states: without(saved.history.states, name) ?? {},
        latency: without(saved.history.latency, name),
        vitals: without(saved.history.vitals, name),
      },
      watch: {
        announced: without(saved.watch.announced, name) ?? {},
        pending: without(saved.watch.pending, name) ?? {},
        down: without(saved.watch.down, name),
      },
      programs: without(saved.programs, name),
      usage: without(saved.usage, name),
      units: without(saved.units, name),
      backups: without(saved.backups, name),
      projects: without(saved.projects, name),
      month:
        saved.month === undefined
          ? undefined
          : {
              hourAt: saved.month.hourAt,
              vitals: without(saved.month.vitals, name) ?? {},
            },
      roster: without(saved.roster, name),
      outages: saved.outages?.filter(
        ({ machine }) => machine.toLowerCase() !== name.toLowerCase()
      ),
      watched: without(saved.watched, name),
    })
  );

/**
 * What the saved text holds however long ago it was saved, read in one pass: the month, the roster,
 * the ended outages and since when each machine was watched, each undefined when the text was
 * saved before the hub kept it. None when the text does not parse.
 */
export const keptIn = (text: string) =>
  Option.map(
    Schema.decodeUnknownOption(Saved)(text),
    ({ month, roster, outages, watched }) => ({
      month,
      roster,
      outages,
      watched,
    })
  );

const DAY_MS = 24 * 60 * 60 * 1000;

const afterGap = (
  { history, units }: Pick<typeof Saved.Type, "history" | "units">,
  missed: number,
  limit: number
) => {
  const gap = " ".repeat(missed);

  const states = Object.fromEntries(
    Object.entries(history.states)
      .map(
        ([name, samples]) => [name, `${samples}${gap}`.slice(-limit)] as const
      )
      .filter(([, samples]) => samples.trim() !== "")
  );

  const nullGap: readonly null[] = Array.from({ length: missed }, () => null);

  const fill = (samples: readonly (number | null)[]) =>
    [...samples, ...nullGap].slice(-limit);

  const kept = <V>(record: Readonly<Record<string, V>> | undefined) =>
    Object.entries(record ?? {}).filter(([name]) =>
      Object.hasOwn(states, name)
    );

  const latency = Object.fromEntries(
    kept(history.latency).map(([name, samples]) => [name, fill(samples)])
  );

  const vitals = Object.fromEntries(
    kept(history.vitals).map(([name, { load, cpu, memory, disk, network }]) => {
      const none = load.map(() => null);

      return [
        name,
        {
          load: fill(load),
          cpu: fill(cpu ?? none),
          memory: fill(memory),
          disk: fill(disk),
          network: fill(network ?? none),
        },
      ];
    })
  );

  return {
    history: {
      sampleSeconds: history.sampleSeconds,
      startedAt: history.startedAt,
      states,
      latency,
      vitals,
    },
    units:
      units === undefined || missed === 0
        ? units
        : Object.fromEntries(
            Object.entries(units).map(([name, each]) => [
              name,
              awayOf(each, missed),
            ])
          ),
  };
};

const resumedFrom = (
  { savedAt, history, watch, programs, usage, units }: typeof Saved.Type,
  now: number,
  limit: number
) => {
  const last = Date.parse(savedAt);
  const step = history.sampleSeconds * 1000;
  const away = now - last;

  if (!(step > 0 && away >= -step && away < DAY_MS)) {
    return Option.none();
  }

  const missed = Math.floor(now / step) - Math.floor(last / step);

  return Option.some({
    ...afterGap(
      { history, units },
      Math.min(limit, Math.max(0, missed)),
      limit
    ),
    watch: { ...watch, down: watch.down ?? {} },
    programs,
    usage,
  });
};

/**
 * What a hub that starts again takes over from the one before, `now` being a minute before its next
 * sample. A file that does not parse, or one older than the history's own 24 hours, gives nothing.
 * The time the hub was down becomes unknown samples, so the bars before it do not slide into the
 * present. A file saved before the hub kept CPU and network has none of either for the samples it
 * holds. A file saved before the hub kept reminders has no `down`, so a machine already offline then
 * is not reminded about until it changes. The units count the samples the hub was down as samples
 * their machines did not report in.
 */
export const restore = (text: string, now: number, limit: number) =>
  Option.flatMap(Schema.decodeUnknownOption(Saved)(text), (saved) =>
    resumedFrom(saved, now, limit)
  );

/** What the hub keeps between samples, any part of it missing before the first one that keeps it. */
export type Kept = Partial<Resumed>;

/**
 * Everything a sample takes from the saved text, read in one pass: what `restore` gives as of
 * `now`, missing when the text is too old for it, and what `keptIn` gives. None when the text does
 * not parse.
 */
export const readIn = (text: string, now: number, limit: number) =>
  Option.map(Schema.decodeUnknownOption(Saved)(text), (saved) => {
    const kept: Kept = {
      ...Option.getOrUndefined(resumedFrom(saved, now, limit)),
      month: saved.month,
      roster: saved.roster,
      outages: saved.outages,
      watched: saved.watched,
      backups: saved.backups,
      projects: saved.projects,
    };

    return kept;
  });

/** How many samples a hub that ran on missed between its last one, at `last`, and the one at `at`. */
export const missedBetween = (last: number, at: number) =>
  at - last < SAMPLE_MS * 1.5
    ? 0
    : Math.floor(at / SAMPLE_MS) - Math.floor(last / SAMPLE_MS) - 1;

/**
 * `kept` as a hub that ran on has it for its next sample, at `at`, when it took the last one at
 * `last`. The minutes its computer slept become unknown samples, as they do for a hub that starts
 * again. A sample less than half a minute late missed none.
 */
export const caughtUp = (
  kept: Kept,
  last: number,
  at: number,
  limit: number
) => {
  const { history, units } = kept;
  const missed = missedBetween(last, at);

  if (history === undefined || missed === 0) {
    return kept;
  }

  return {
    ...kept,
    ...afterGap({ history, units }, Math.min(limit, missed), limit),
  } satisfies Kept;
};

/**
 * `kept` with what it holds of each of `names` under that spelling. A machine's name is the same in
 * any case, so one that joined again under another keeps its samples, and what was said about it.
 */
export const respelled = (kept: Kept, names: readonly string[]) => {
  const spelled = new Map(names.map((name) => [name.toLowerCase(), name]));

  const each = <V>(record: Readonly<Record<string, V>> = {}) => {
    const entries = Object.entries(record);

    return Object.fromEntries([
      ...entries.map(
        ([name, value]) =>
          [spelled.get(name.toLowerCase()) ?? name, value] as const
      ),
      ...entries.filter(([name]) => spelled.get(name.toLowerCase()) === name),
    ]);
  };

  return {
    ...kept,
    history: kept.history && {
      ...kept.history,
      states: each(kept.history.states),
      latency: each(kept.history.latency),
      vitals: each(kept.history.vitals),
    },
    watch: kept.watch && {
      announced: each(kept.watch.announced),
      pending: each(kept.watch.pending),
      down: each(kept.watch.down),
    },
    programs: each(kept.programs),
    usage: each(kept.usage),
    units: each(kept.units),
    backups: each(kept.backups),
    projects: each(kept.projects),
    month: kept.month && { ...kept.month, vitals: each(kept.month.vitals) },
  } satisfies Kept;
};
