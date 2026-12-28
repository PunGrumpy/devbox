import { isDeepStrictEqual } from "node:util";

import { Option } from "effect";

import {
  MAX_RECORD_ROWS,
  RECORD_MS,
  RECORD_PAGE,
  recordIn,
} from "../../src/hub/record.ts";
import type { Asker, Sql } from "../../src/hub/record.ts";
import { databaseOver, memorySql } from "../support/record.ts";
import { agentToken } from "../support/tokens.ts";
import { firstBroken } from "./search.ts";
import type { Random, Search } from "./search.ts";

const START = Date.parse("2026-12-02T10:00:00.000Z");
const DAY_MS = 24 * 60 * 60_000;

const personOf = (id: string) =>
  ({ id, kind: "person", login: `user-${id}`, role: "owner" }) satisfies Asker;

const agentOf = (id: string) =>
  ({
    kind: "agent",
    held: agentToken({ id, name: `Codex ${id}` }),
  }) satisfies Asker;

const ASKERS: readonly [Asker, ...Asker[]] = [
  personOf("17"),
  personOf("4242"),
  agentOf("17"),
  agentOf("4242"),
];

const STATUSES = [200, 201, 202, 204, 403, 404, 502, 503, 504, null] as const;

const WAITS = [
  1,
  DAY_MS,
  RECORD_MS - DAY_MS,
  RECORD_MS,
  RECORD_MS + 1,
  -DAY_MS,
] as const;

type Step =
  | { readonly do: "begin"; readonly by: number; readonly times: number }
  | {
      readonly do: "end";
      readonly back: number;
      readonly status: (typeof STATUSES)[number];
    }
  | {
      readonly do: "with a change";
      readonly by: number;
      readonly undone: boolean;
    }
  | { readonly do: "fill"; readonly by: number; readonly room: number }
  | { readonly do: "fail"; readonly after: number }
  | { readonly do: "wait"; readonly ms: number }
  | { readonly do: "restart" };

const DOES = [
  "begin",
  "begin",
  "begin",
  "begin",
  "end",
  "end",
  "end",
  "with a change",
  "with a change",
  "fail",
  "fail",
  "wait",
  "restart",
] as const satisfies readonly Step["do"][];

const STEPS: Readonly<Record<Step["do"], (random: Random) => Step>> = {
  begin: (random) => ({
    do: "begin",
    by: random.int(ASKERS.length),
    times: random.pick([1, 1, 1, 1, 2, 2, 3, RECORD_PAGE]),
  }),
  end: (random) => ({
    do: "end",
    back: random.int(4),
    status: random.pick(STATUSES),
  }),
  "with a change": (random) => ({
    do: "with a change",
    by: random.int(ASKERS.length),
    undone: random.chance(0.5),
  }),
  fill: (random) => ({
    do: "fill",
    by: random.int(ASKERS.length),
    room: random.int(4),
  }),
  fail: (random) => ({ do: "fail", after: random.int(5) }),
  wait: (random) => ({ do: "wait", ms: random.pick(WAITS) }),
  restart: () => ({ do: "restart" }),
};

interface Row {
  readonly id: number;
  readonly at: number;
  readonly by: number;
  status: number | null;
  open: boolean;
}

const outcomeOf = ({ open, status }: Row) => {
  if (open) {
    return "under-way";
  }

  if (status === null || status === 502 || status === 504) {
    return "unknown";
  }

  if (status === 403) {
    return "refused";
  }

  if (status >= 300) {
    return "failed";
  }

  return status === 202 ? "started" : "done";
};

interface Who {
  readonly kind: string;
  readonly id?: string;
  readonly login?: string;
  readonly name?: string;
}

const WHO: readonly [Who, ...Who[]] = [
  { kind: "person", id: "17", login: "user-17" },
  { kind: "person", id: "4242", login: "user-4242" },
  { kind: "agent", id: "17", name: "Codex 17" },
  { kind: "agent", id: "4242", name: "Codex 4242" },
];

const PERSON = ["17", "4242", "agent:17", "agent:4242"] as const;

/**
 * The record holds each change that the hub said it wrote down, once, under who asked and with how
 * it ended, for 90 days and at most 10,000 of them, and none it said it could not write down. Past
 * the limit the oldest of whoever has the most goes. A row written with a change goes with it when
 * the change is undone. It holds whichever write fails and whatever
 * the clock is set to, and a restart leaves what was under way as unknown.
 */
export const record: Search<Step> = {
  steps: (random) => [
    ...(random.chance(0.05) ? [STEPS.fill(random)] : []),
    ...Array.from({ length: 4 + random.int(20) }, () =>
      STEPS[random.pick(DOES)](random)
    ),
  ],

  broken: async (steps) => {
    const inner = memorySql();
    let failsAfter: number | null = null;
    let now = START;
    let rows: Row[] = [];
    let newest = 0;

    const sql: Sql = (statement, ...values) => {
      if (failsAfter === 0) {
        failsAfter = null;

        throw new Error("database or disk is full");
      }

      failsAfter = failsAfter === null ? null : failsAfter - 1;

      return inner(statement, ...values);
    };

    let book = recordIn(databaseOver(sql));

    const makeRoom = () => {
      rows = rows.filter(({ at }) => at >= now - RECORD_MS);

      while (rows.length >= MAX_RECORD_ROWS) {
        const [most = []] = [
          ...Map.groupBy(rows, ({ by }) => by).values(),
        ].toSorted((a, b) => b.length - a.length);

        rows = rows.filter((row) => row !== most[0]);
      }
    };

    const begin = (by: number) => {
      const asker = ASKERS[by] ?? ASKERS[0];

      try {
        const id = book.begin(
          asker,
          { action: "reboot", machine: "edge-7", about: {} },
          now
        );

        if (id <= newest) {
          return "gave an id twice";
        }

        newest = id;
        makeRoom();
        rows.push({ id, by, at: now, status: null, open: true });
      } catch {
        return null;
      }

      return null;
    };

    const end = (back: number, status: number | null) => {
      const open = rows.filter((each) => each.open);
      const row = open.at(-1 - back);

      if (row === undefined) {
        return;
      }

      row.open = false;

      try {
        book.end(row.id, status);
        row.status = status;
      } catch {
        row.status = null;
      }
    };

    const withChange = (by: number, undone: boolean) => {
      const write = Option.liftThrowable(() =>
        databaseOver(sql).atomically(() => {
          const written = book.begin(
            ASKERS[by] ?? ASKERS[0],
            { action: "come-in", machine: null, about: {} },
            now
          );

          book.end(written, 200);

          if (undone) {
            throw new Error("the change it says could not be kept");
          }

          return written;
        })
      );

      for (const id of Option.toArray(write())) {
        newest = id;
        makeRoom();
        rows.push({ id, by, at: now, status: 200, open: false });
      }
    };

    const look = () => {
      const failing = failsAfter;
      failsAfter = null;
      const shown: ReturnType<typeof book.read>[number][] = [];

      for (;;) {
        const page = book.read(shown.at(-1)?.id ?? null, now);
        shown.push(...page);

        if (page.length < RECORD_PAGE || shown.length >= 3 * RECORD_PAGE) {
          break;
        }
      }

      failsAfter = failing;

      const due = rows
        .filter(({ at }) => at >= now - RECORD_MS)
        .toReversed()
        .slice(0, shown.length < 3 * RECORD_PAGE ? undefined : shown.length);

      if (
        !isDeepStrictEqual(
          shown.map(({ at, by, id, outcome }) => ({ at, by, id, outcome })),
          due.map((row) => ({
            at: new Date(row.at).toISOString(),
            by: WHO[row.by],
            id: row.id,
            outcome: outcomeOf(row),
          }))
        )
      ) {
        return "the record is not what the hub said it wrote down";
      }

      return isDeepStrictEqual(
        inner("SELECT id FROM record ORDER BY id").map((each) => ({ ...each })),
        rows.map(({ id }) => ({ id }))
      )
        ? null
        : "the record lost a row, or kept more than it may";
    };

    const play = (step: Step) => {
      switch (step.do) {
        case "begin": {
          for (let i = 0; i < step.times; i += 1) {
            const why = begin(step.by);

            if (why !== null) {
              return why;
            }
          }

          return null;
        }

        case "end": {
          end(step.back, step.status);

          return null;
        }

        case "with a change": {
          withChange(step.by, step.undone);

          return null;
        }

        case "fill": {
          const more = MAX_RECORD_ROWS - rows.length - step.room;
          const { login = null, name = login } = WHO[step.by] ?? WHO[0];

          inner(
            `WITH RECURSIVE n(i) AS (SELECT 1 UNION ALL SELECT i + 1 FROM n WHERE i < ?)
             INSERT INTO record (at, person, login, action, machine, about)
             SELECT ?, ?, ?, 'reboot', 'edge-7', '{}' FROM n`,
            more,
            now,
            PERSON[step.by] ?? null,
            name
          );

          for (let i = 0; i < more; i += 1) {
            newest += 1;
            rows.push({
              id: newest,
              by: step.by,
              at: now,
              status: null,
              open: false,
            });
          }

          return null;
        }

        case "fail": {
          failsAfter = step.after;

          return null;
        }

        case "wait": {
          now += step.ms;

          return null;
        }

        case "restart": {
          book = recordIn(databaseOver(sql));

          for (const row of rows) {
            row.open = false;
          }

          return null;
        }

        default: {
          return step satisfies never;
        }
      }
    };

    book.read(null, now);

    return await firstBroken(
      steps,
      async (step) => await Promise.resolve(play(step) ?? look())
    );
  },
};
