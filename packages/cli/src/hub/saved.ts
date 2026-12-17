import { Roster } from "@devbox/machine/fleet.ts";
import { Option, Schema } from "effect";

import { uncounted } from "./backups.ts";
import type { Backups } from "./backups.ts";
import type { History } from "./history.ts";
import type { Month } from "./month.ts";
import type { Ended, Watched } from "./outages.ts";
import type { Programs } from "./programs.ts";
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
  stale: Schema.optional(Schema.Number),
});

const Series = Schema.declare(
  (u: unknown): u is readonly (number | null)[] =>
    Array.isArray(u) &&
    u.every((sample) => sample === null || Number.isFinite(sample))
);

const Hours = Schema.Struct({ average: Series, peak: Series });

const Saved = Schema.fromJsonString(
  Schema.Struct({
    savedAt: Schema.String,
    history: Schema.Struct({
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
    }),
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
    month: Schema.optional(
      Schema.Struct({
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
      })
    ),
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
  readonly month?: Month;
  readonly roster?: Roster;
  /** The outages that have ended, oldest first. */
  readonly outages?: readonly Ended[];
  /** Since when the hub has watched each machine for outages. */
  readonly watched?: Watched;
}

export const serialize = (resumed: Resumed, savedAt: string) =>
  `${JSON.stringify({ savedAt, ...resumed })}\n`;

const without = <V>(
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
 * backups, what the roster remembers of it, its outages and since when it was watched. None when the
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

/**
 * The month the saved text holds, however long ago it was saved: the next sample turns the hours
 * the hub was away into rows of null and lets go of rows past 30 days. None when the text does not
 * parse or was saved before the hub kept a month.
 */
export const monthIn = (text: string) =>
  Option.flatMap(keptIn(text), ({ month }) => Option.fromUndefinedOr(month));

/**
 * The roster the saved text holds, however long ago it was saved, since a machine stays remembered
 * until it is forgotten. None when the text does not parse or was saved before the hub kept one.
 */
export const rosterIn = (text: string) =>
  Option.flatMap(keptIn(text), ({ roster }) => Option.fromUndefinedOr(roster));

/**
 * The ended outages the saved text holds, however long ago it was saved: the next sample lets go of
 * those past 30 days. None when the text does not parse or was saved before the hub kept them.
 */
export const outagesIn = (text: string) =>
  Option.flatMap(keptIn(text), ({ outages }) =>
    Option.fromUndefinedOr(outages)
  );

/**
 * Since when each machine was watched, as the saved text holds it however long ago it was saved,
 * since that time never grows stale. None when the text does not parse or was saved before the hub
 * kept it.
 */
export const watchedIn = (text: string) =>
  Option.flatMap(keptIn(text), ({ watched }) =>
    Option.fromUndefinedOr(watched)
  );

const backupsFrom = (
  { savedAt, history, backups }: typeof Saved.Type,
  now: number
) => {
  const away = now - Date.parse(savedAt);

  return backups === undefined ||
    (away >= 0 && away < history.sampleSeconds * 1000)
    ? backups
    : uncounted(backups);
};

/**
 * What was said of each machine's backups, however long ago the text was saved, so a recovery while
 * the hub was away is still said. None when the text does not parse or was saved before the hub
 * kept it.
 */
export const backupsIn = (text: string, now: number) =>
  Option.flatMap(Schema.decodeUnknownOption(Saved)(text), (saved) =>
    Option.fromUndefinedOr(backupsFrom(saved, now))
  );

const DAY_MS = 24 * 60 * 60 * 1000;

const resumedFrom = (
  { savedAt, history, watch, programs, usage, units }: typeof Saved.Type,
  now: number,
  limit: number
) => {
  const away = now - Date.parse(savedAt);

  if (!(away >= 0 && away < DAY_MS && history.sampleSeconds > 0)) {
    return Option.none();
  }

  const missed = Math.min(
    limit,
    Math.floor(away / (history.sampleSeconds * 1000))
  );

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

  return Option.some({
    history: {
      sampleSeconds: history.sampleSeconds,
      startedAt: history.startedAt,
      states,
      latency,
      vitals,
    },
    watch: { ...watch, down: watch.down ?? {} },
    units:
      units === undefined || missed === 0
        ? units
        : Object.fromEntries(
            Object.entries(units).map(([name, each]) => [
              name,
              awayOf(each, missed),
            ])
          ),
    programs,
    usage,
  });
};

/**
 * What a hub that starts again takes over from the one before. A file that does not parse, or one
 * older than the history's own 24 hours, gives nothing. The time the hub was down becomes unknown
 * samples, so the bars before it do not slide into the present. A file saved before the hub kept
 * CPU and network has none of either for the samples it holds. A file saved before the hub kept
 * reminders has no `down`, so a machine already offline then is not reminded about until it changes.
 * The units count the samples the hub was down as samples their machines did not report in.
 */
export const restore = (text: string, now: number, limit: number) =>
  Option.flatMap(Schema.decodeUnknownOption(Saved)(text), (saved) =>
    resumedFrom(saved, now, limit)
  );

/**
 * Everything a sample takes from the saved text, read in one pass: what `restore` gives as of
 * `now`, undefined when the text is too old for it, and what `keptIn` gives. None when the text
 * does not parse.
 */
export const readIn = (text: string, now: number, limit: number) =>
  Option.map(Schema.decodeUnknownOption(Saved)(text), (saved) => ({
    resumed: Option.getOrUndefined(resumedFrom(saved, now, limit)),
    month: saved.month,
    roster: saved.roster,
    outages: saved.outages,
    watched: saved.watched,
    backups: backupsFrom(saved, now),
  }));
