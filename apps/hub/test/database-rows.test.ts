import { describe, expect, test } from "bun:test";

import { backupRows } from "@/lib/backups";
import { databaseTabFor, looksOf, urgentCount } from "@/lib/look";
import type { Look } from "@/lib/look";
import type { Database, Machine } from "@/lib/machines";
import { hrefOf, parseRoute } from "@/lib/route";
import type { Route } from "@/lib/route";

import {
  database,
  databaseMachine,
  failedAt,
  goingAt,
  withoutBackup,
} from "./support/databases";

const NOW = Date.parse("2026-12-02T10:00:00Z");

const NEVER = {
  dumps: [],
  last: { last: "never" },
  running: false,
} satisfies Database["backup"];

const FAILED = {
  dumps: [],
  last: {
    at: "2026-12-02T03:40:00Z",
    last: "failed",
    workedAt: "2026-12-01T03:40:00Z",
  },
  running: false,
} satisfies Database["backup"];

const looksAt = (...machines: readonly Machine[]) =>
  looksOf({ machines, items: [], now: NOW, projects: [], troubles: {} });

const shortOf = (looks: readonly Look[]) =>
  looks.flatMap((look) =>
    look.kind === "database"
      ? [`${look.database.name}: ${look.trouble}, ${look.mend ?? "nothing"}`]
      : []
  );

const BAD = [
  database("up"),
  database("on-its-way", { image: null, last: goingAt("pull") }),
  database("never-made", {
    backup: NEVER,
    image: null,
    last: failedAt("start", "no"),
    running: false,
  }),
  database("unread", {
    backup: NEVER,
    image: null,
    last: failedAt(
      "restore",
      "devboxd could not read the dumps of docs, so leave them out to get the others: no"
    ),
    running: false,
  }),
  database("held", { last: failedAt("check", "no") }),
  database("stopped", { running: false }),
  database("not-dumped", { backup: FAILED }),
];

describe("the databases that need a look", () => {
  test("are those that failed, are down, or whose last backup failed, each with what mends it", () => {
    const looks = looksAt(databaseMachine("edge-7", BAD));

    expect(shortOf(looks).toSorted()).toEqual([
      "held: held, try-again",
      "never-made: failed, try-again",
      "not-dumped: backup, back-up",
      "stopped: down, start",
      "unread: failed, leave-out",
    ]);
    expect(urgentCount(looks)).toBe(4);
  });

  test("lead to how the hub may act where the machine does not let it", () => {
    expect(
      shortOf(
        looksAt(
          databaseMachine(
            "edge-7",
            [database("stopped", { running: false })],
            []
          )
        )
      )
    ).toEqual(["stopped: down, allow"]);
  });

  test("are none on a machine that is away", () => {
    expect(
      shortOf(looksAt({ ...databaseMachine("edge-7", BAD), state: "offline" }))
    ).toEqual([]);
  });

  test("lead to the tab that says more", () => {
    expect([databaseTabFor("backup"), databaseTabFor("down")]).toEqual([
      "backups",
      "overview",
    ]);
  });
});

test("Backups lists each database with how its dumps stand", () => {
  const rows = backupRows([], {
    machines: [
      databaseMachine("edge-7", [
        database("fine"),
        database("bad", { backup: FAILED }),
        database("none", { backup: null }),
        withoutBackup(database("old")),
      ]),
    ],
  });

  expect(
    Object.fromEntries(
      rows
        .filter((row) => row.database !== null)
        .map(({ name, state }) => [name, state])
    )
  ).toEqual({ bad: "failed", fine: "ok", none: "none", old: "old" });
});

describe("the addresses of the database pages", () => {
  test.each([
    ["#/databases", { kind: "databases" }],
    ["#/databases/new", { kind: "database-form" }],
    [
      "#/databases/new?machine=lab%2F7&project=shop",
      { kind: "database-form", machine: "lab/7", project: "shop" },
    ],
    ["#/databases/new?from=", { kind: "database-form", restore: { from: "" } }],
    [
      "#/databases/new?machine=edge-7&from=main&dump=a1b2c3d4&name=main-2&version=19&without=docs%2Capi",
      {
        kind: "database-form",
        machine: "edge-7",
        restore: {
          dump: "a1b2c3d4",
          from: "main",
          name: "main-2",
          version: "19",
          without: ["docs", "api"],
        },
      },
    ],
    [
      "#/databases/lab%2F7/shop-db",
      { kind: "database", machine: "lab/7", name: "shop-db", tab: "overview" },
    ],
    [
      "#/databases/edge-7/shop-db/backups",
      { kind: "database", machine: "edge-7", name: "shop-db", tab: "backups" },
    ],
  ] satisfies [string, Route][])(
    "%s names its page and back",
    (hash, route) => {
      expect(parseRoute(hash)).toEqual(route);
      expect(hrefOf(route)).toBe(hash);
    }
  );
});
