import { Option, Schema } from "effect";

import type { Kv } from "./enroll.ts";
import { HISTORY_LIMIT, SAMPLE_MS } from "./history.ts";
import type { History, Series, UsageSeries } from "./history.ts";
import { MONTH_LIMIT } from "./month.ts";
import type { Month } from "./month.ts";
import { own } from "./own.ts";
import { KeptHistory, KeptMonth, without } from "./saved.ts";
import type { Kept } from "./saved.ts";

const HOUR_MINUTES = 60;
const DAY_HOURS = 24;
const MONTH_DAYS = 31;
const HOUR_MS = HOUR_MINUTES * SAMPLE_MS;

const READINGS = ["load", "cpu", "memory", "disk", "network"] as const;

const DAY = "day:";
const MONTH = "month:";

const DayRow = Schema.fromJsonString(
  Schema.Struct({ end: Schema.Number, history: KeptHistory })
);

const MonthRow = Schema.fromJsonString(KeptMonth);

const dayKey = (hour: number) => `${DAY}${hour % DAY_HOURS}`;

const monthKey = (day: number) => `${MONTH}${day % MONTH_DAYS}`;

const hourOf = (at: string) => Math.floor(Date.parse(at) / HOUR_MS);

const read = <A, I>(schema: Schema.Codec<A, I>, text: string | undefined) =>
  Option.getOrUndefined(
    Option.flatMap(
      Option.fromNullishOr(text),
      Schema.decodeUnknownOption(schema)
    )
  );

const nulls = (length: number) => {
  const empty: (number | null)[] = Array.from({ length }, () => null);

  return empty;
};

const widthOf = (history: History) =>
  Math.max(0, ...Object.values(history.states).map((states) => states.length));

const wholeHistory = (history: typeof KeptHistory.Type) =>
  ({
    ...history,
    latency: history.latency ?? {},
    vitals: Object.fromEntries(
      Object.entries(history.vitals ?? {}).map(([name, usage]) => [
        name,
        { ...usage, cpu: usage.cpu ?? [], network: usage.network ?? [] },
      ])
    ),
  }) satisfies History;

interface Piece {
  readonly hour: number;
  readonly end: number;
  readonly history: History;
}

const blankEnd = (texts: readonly string[]) =>
  texts.length === 0
    ? 0
    : Math.min(...texts.map((text) => text.length - text.trimEnd().length));

const cutHours = (history: History, end: number) => {
  const width = widthOf(history);
  const pieces: Piece[] = [];

  if (width === 0) {
    return pieces;
  }

  const first = end - width + 1;
  const open = Math.floor((end + 1) / HOUR_MINUTES);

  for (
    let hour = Math.floor(first / HOUR_MINUTES);
    hour <= Math.floor(end / HOUR_MINUTES);
    hour += 1
  ) {
    const from = Math.max(0, hour * HOUR_MINUTES - first);
    const until = Math.min(width, (hour + 1) * HOUR_MINUTES - first);

    const sampled = Object.entries(history.states).flatMap(([name, states]) => {
      const off = width - states.length;

      const text = states.slice(
        Math.max(0, from - off),
        Math.max(0, until - off)
      );

      return text.trim() === "" ? [] : [[name, text] as const];
    });

    const blank = hour < open ? blankEnd(sampled.map(([, text]) => text)) : 0;

    const to = until - blank;
    const names = sampled.map(([name]) => name);

    const cut = (series: Series) => {
      const off = width - series.length;

      return series.slice(Math.max(0, from - off), Math.max(0, to - off));
    };

    const usageOf = (name: string) => {
      const usage = own(history.vitals, name);

      return usage === undefined
        ? []
        : ([
            [
              name,
              {
                load: cut(usage.load),
                cpu: cut(usage.cpu),
                memory: cut(usage.memory),
                disk: cut(usage.disk),
                network: cut(usage.network),
              } satisfies UsageSeries,
            ],
          ] as const);
    };

    pieces.push({
      hour,
      end: first + to - 1,
      history: {
        ...history,
        states: Object.fromEntries(
          sampled.map(([name, text]) => [
            name,
            text.slice(0, text.length - blank),
          ])
        ),
        latency: Object.fromEntries(
          names.flatMap((name) => {
            const series = own(history.latency, name);

            return series === undefined ? [] : [[name, cut(series)] as const];
          })
        ),
        vitals: Object.fromEntries(names.flatMap(usageOf)),
      },
    });
  }

  return pieces;
};

interface Rows {
  readonly average: (number | null)[];
  readonly peak: (number | null)[];
}

type Grid = { readonly [Key in keyof UsageSeries]: Rows };

type Plot = { readonly [Key in keyof UsageSeries]: (number | null)[] };

const plot = (width: number) =>
  ({
    load: nulls(width),
    cpu: nulls(width),
    memory: nulls(width),
    disk: nulls(width),
    network: nulls(width),
  }) satisfies Plot;

const paired = (slots: number) => ({
  average: nulls(slots),
  peak: nulls(slots),
});

const grid = (slots: number) =>
  ({
    load: paired(slots),
    cpu: paired(slots),
    memory: paired(slots),
    disk: paired(slots),
    network: paired(slots),
  }) satisfies Grid;

const place = (into: (number | null)[], from: Series, right: number) => {
  const off = right - from.length + 1;

  for (const [index, value] of from.entries()) {
    const slot = off + index;

    if (value !== null && slot >= 0 && slot < into.length) {
      into[slot] = value;
    }
  }
};

const sliced = (pair: Rows, first: number) => ({
  average: pair.average.slice(first),
  peak: pair.peak.slice(first),
});

const trimmed = (hours: Grid, first: number) =>
  ({
    load: sliced(hours.load, first),
    cpu: sliced(hours.cpu, first),
    memory: sliced(hours.memory, first),
    disk: sliced(hours.disk, first),
    network: sliced(hours.network, first),
  }) satisfies Grid;

const laid = (pieces: readonly Month[], end: number, slots: number) => {
  const by = new Map<string, { name: string; readonly hours: Grid }>();

  for (const piece of pieces) {
    const right = hourOf(piece.hourAt) - (end - slots + 1);

    for (const [name, usage] of Object.entries(piece.vitals)) {
      const key = name.toLowerCase();
      const found = by.get(key) ?? { name, hours: grid(slots) };
      found.name = name;
      by.set(key, found);

      for (const reading of READINGS) {
        place(found.hours[reading].average, usage[reading].average, right);
        place(found.hours[reading].peak, usage[reading].peak, right);
      }
    }
  }

  const vitals = Object.fromEntries(
    [...by.values()].flatMap(({ name, hours }) => {
      const first = Math.min(
        ...READINGS.map((reading) => {
          const at = hours[reading].average.findIndex(
            (value) => value !== null
          );

          return at === -1 ? slots : at;
        })
      );

      return first >= slots ? [] : [[name, trimmed(hours, first)] as const];
    })
  );

  return {
    hourAt: new Date(end * HOUR_MS).toISOString(),
    vitals,
  } satisfies Month;
};

const movedHistory = (
  kv: Kv,
  history: History | undefined,
  minute: number,
  hour: number
) => {
  if (history === undefined) {
    return;
  }

  const pieces = cutHours(history, minute - 1);
  const mine = pieces.find((piece) => piece.hour === hour)?.history;

  for (const piece of pieces) {
    if (piece.hour < hour) {
      kv.put(
        dayKey(piece.hour),
        Schema.encodeSync(DayRow)({ end: piece.end, history: piece.history })
      );
    }
  }

  return {
    ...history,
    states: mine?.states ?? {},
    latency: mine?.latency ?? {},
    vitals: mine?.vitals ?? {},
  } satisfies History;
};

const movedMonth = (kv: Kv, month: Month | undefined, hour: number) => {
  if (month === undefined) {
    return;
  }

  const end = hourOf(month.hourAt);

  const width = Math.max(
    0,
    ...Object.values(month.vitals).map((usage) => usage.load.average.length)
  );

  const first = end - width + 1;
  const last = Math.min(end, hour - 1);

  if (width === 0 || last < first) {
    return month;
  }

  for (
    let day = Math.floor(first / DAY_HOURS);
    day <= Math.floor(last / DAY_HOURS);
    day += 1
  ) {
    const top = Math.min(day * DAY_HOURS + DAY_HOURS - 1, last);
    const had = read(MonthRow, kv.get(monthKey(day)));

    const same =
      had === undefined || Math.floor(hourOf(had.hourAt) / DAY_HOURS) !== day
        ? []
        : [had];

    kv.put(
      monthKey(day),
      Schema.encodeSync(MonthRow)(
        laid([...same, month], top, top - day * DAY_HOURS + 1)
      )
    );
  }
};

/**
 * What the hub keeps for the sample due in the minute `minute`, with every hour before the one that
 * minute falls in moved out of it: each finished hour of samples into the day's rows, and each
 * finished hour of the month into the month's rows. A hub that reads what the old one saved whole
 * moves it all out in this one step. The rows are a ring, so the row of an hour a day ago, or of a
 * day a month ago, is the one this overwrites, and nothing has to be deleted. An hour's row ends with
 * the last minute the hub sampled, so the minutes it could not save never make the row longer than
 * what it did save.
 */
export const moveOut = (kv: Kv, kept: Kept, minute: number) => {
  const hour = Math.floor(minute / HOUR_MINUTES);

  return {
    ...kept,
    history: movedHistory(kv, kept.history, minute, hour),
    month: movedMonth(kv, kept.month, hour),
  } satisfies Kept;
};

interface Row {
  name: string;
  readonly states: string[];
  readonly latency: (number | null)[];
  readonly vitals: Plot;
}

const layText = (into: string[], text: string, right: number) => {
  const off = right - text.length + 1;

  for (let index = 0; index < text.length; index += 1) {
    const slot = off + index;
    const sample = text[index];

    if (sample !== undefined && slot >= 0 && slot < into.length) {
      into[slot] = sample;
    }
  }
};

/**
 * The whole day of samples that ends with the minute `end`: the finished hours in the rows beside
 * `history`, and `history` itself over them. A row the hub wrote a day ago or more is left out. The
 * window starts at the first sample the hub ever took, or 24 hours back, whichever is later.
 */
export const dayAt = (kv: Kv, history: History, end: number) => {
  const started = Math.floor(Date.parse(history.startedAt) / SAMPLE_MS);
  const back = end - HISTORY_LIMIT + 1;
  const first = Number.isFinite(started) ? Math.max(back, started) : back;
  const width = end - first + 1;

  if (width <= 0) {
    return history;
  }

  const by = new Map<string, Row>();

  const add = (piece: History, right: number) => {
    for (const name of Object.keys(piece.states)) {
      const key = name.toLowerCase();

      const row = by.get(key) ?? {
        name,
        states: Array.from({ length: width }, () => " "),
        latency: nulls(width),
        vitals: plot(width),
      };

      row.name = name;
      by.set(key, row);
      layText(row.states, own(piece.states, name) ?? "", right - first);
      place(row.latency, own(piece.latency, name) ?? [], right - first);

      const usage = own(piece.vitals, name);

      for (const reading of READINGS) {
        place(row.vitals[reading], usage?.[reading] ?? [], right - first);
      }
    }
  };

  for (
    let hour = Math.floor(first / HOUR_MINUTES);
    hour <= Math.floor(end / HOUR_MINUTES);
    hour += 1
  ) {
    const row = read(DayRow, kv.get(dayKey(hour)));

    if (row !== undefined && Math.floor(row.end / HOUR_MINUTES) === hour) {
      add(wholeHistory(row.history), row.end);
    }
  }

  add(history, end);

  const shown = [...by.values()].flatMap((row) => {
    const states = row.states.join("");

    return states.trim() === "" ? [] : [{ ...row, states }];
  });

  return {
    sampleSeconds: history.sampleSeconds,
    startedAt: history.startedAt,
    states: Object.fromEntries(shown.map(({ name, states }) => [name, states])),
    latency: Object.fromEntries(
      shown.map(({ name, latency }) => [name, latency])
    ),
    vitals: Object.fromEntries(shown.map(({ name, vitals }) => [name, vitals])),
  } satisfies History;
};

/**
 * The whole month of hours that ends with the hour `month` names: the finished days in the rows
 * beside it, and `month` itself over them. A row the hub wrote a month ago or more is left out.
 */
export const monthAt = (kv: Kv, month: Month) => {
  const end = hourOf(month.hourAt);
  const days: Month[] = [];

  for (
    let day = Math.floor((end - MONTH_LIMIT + 1) / DAY_HOURS);
    day <= Math.floor(end / DAY_HOURS);
    day += 1
  ) {
    const row = read(MonthRow, kv.get(monthKey(day)));

    if (
      row !== undefined &&
      Math.floor(hourOf(row.hourAt) / DAY_HOURS) === day
    ) {
      days.push(row);
    }
  }

  return laid([...days, month], end, MONTH_LIMIT);
};

const holds = (keys: readonly string[], name: string) =>
  keys.some((key) => key.toLowerCase() === name.toLowerCase());

/** Takes the machine `name` out of every row of finished hours and finished days. */
export const forgetRows = (kv: Kv, name: string) => {
  for (const [key, text] of kv.list(DAY)) {
    const row = read(DayRow, text);

    if (row !== undefined && holds(Object.keys(row.history.states), name)) {
      kv.put(
        key,
        Schema.encodeSync(DayRow)({
          end: row.end,
          history: {
            ...row.history,
            states: without(row.history.states, name) ?? {},
            latency: without(row.history.latency, name),
            vitals: without(row.history.vitals, name),
          },
        })
      );
    }
  }

  for (const [key, text] of kv.list(MONTH)) {
    const row = read(MonthRow, text);

    if (row !== undefined && holds(Object.keys(row.vitals), name)) {
      kv.put(
        key,
        Schema.encodeSync(MonthRow)({
          hourAt: row.hourAt,
          vitals: without(row.vitals, name) ?? {},
        })
      );
    }
  }
};
