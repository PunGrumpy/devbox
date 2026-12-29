import { describe, expect, test } from "bun:test";

import {
  backupKind,
  databaseFailure,
  databasesIn,
  databasesOf,
  databaseStanding,
  databaseSteps,
  databaseTitle,
  engineText,
  freeEnv,
  envStand,
  isDatabaseMoving,
  isDumpMissing,
  isFromDump,
  nameProblem,
  projectsLeft,
  unreadIn,
} from "@/lib/databases";
import { snapshotSchema } from "@/lib/machines";

import {
  database,
  databaseMachine,
  failedAt,
  goingAt,
  withoutBackup,
} from "./support/databases";
import { project } from "./support/projects";

const UNREAD = failedAt(
  "restore",
  "devboxd could not read the dumps of docs, api, so leave them out to get the others: the archive is damaged"
);

const NEW = { isRestore: false, isUpdate: false };

const wordsOf = (steps: ReturnType<typeof databaseSteps>) =>
  steps.map(({ state, step }) => `${step} ${state}`);

describe("what a machine says of its databases", () => {
  test("keeps one with an engine, an outcome and a step the hub does not know, and drops one it cannot read", () => {
    const odd = database("sessions", {
      engine: "valkey",
      last: { ...goingAt("warm-up"), outcome: "paused" },
      version: "9.1",
    });

    const read = snapshotSchema.parse({
      cloudflare: null,
      enroll: false,
      generatedAt: "2026-12-02T10:00:00Z",
      history: {
        latency: {},
        sampleSeconds: 60,
        startedAt: "2026-12-02T10:00:00Z",
        states: {},
        vitals: {},
      },
      key: "pub-key-123",
      latest: { t3: null, t3os: null },
      looping: {},
      machines: [
        {
          ...databaseMachine("edge-7", [odd]),
          host: {
            ...databaseMachine("edge-7", []).host,
            databases: [odd, { name: 7 }],
          },
        },
      ],
      tailscale: true,
    });

    const [kept, ...others] = databasesIn(read.machines);

    expect(others).toEqual([]);
    expect(kept?.name).toBe("sessions");
    expect(engineText(odd)).toBe("valkey 9.1");
    expect(databaseStanding(odd)).toBe("up");
    expect(databaseFailure(failedAt("warm-up", "no")).sentence).toBe(
      "It failed at warm-up."
    );
    expect(
      databaseSteps({ last: goingAt("warm-up") }, NEW).every(
        ({ state }) => state === "waiting"
      )
    ).toBe(true);
  });

  test("tells a devboxd that makes no backups from a machine where none are set up", () => {
    expect(
      [withoutBackup(database("a")), { backup: null }, database("a")].map(
        backupKind
      )
    ).toEqual(["old", "none", "ready"]);
  });

  test("moves while one is on its way or backed up, unless its machine is away", () => {
    const going = databaseMachine("edge-7", [
      database("a", { last: goingAt("pull") }),
    ]);

    expect(isDatabaseMoving({ machines: [going] })).toBe(true);
    expect(
      isDatabaseMoving({
        machines: [
          databaseMachine("edge-7", [
            database("a", {
              backup: { dumps: [], last: { last: "never" }, running: true },
            }),
          ]),
        ],
      })
    ).toBe(true);
    expect(
      isDatabaseMoving({ machines: [{ ...going, state: "offline" }] })
    ).toBe(false);
    expect(
      isDatabaseMoving({ machines: [databaseMachine("edge-7", null)] })
    ).toBe(false);
  });
});

describe("how a database stands", () => {
  test.each([
    ["settling", database("a", { last: goingAt("pull") })],
    ["failed", database("a", { image: null, last: failedAt("start", "no") })],
    ["held", database("a", { last: failedAt("check", "no") })],
    ["down", database("a", { running: false })],
    ["up", database("a")],
  ] as const)("is %s", (standing, one) => {
    expect(databaseStanding(one)).toBe(standing);
  });
});

describe("the steps of a database", () => {
  test("have no stop in a first start, and none of a restore", () => {
    expect(wordsOf(databaseSteps({ last: goingAt("start") }, NEW))).toEqual([
      "find done",
      "pull done",
      "start now",
      "check waiting",
      "settle waiting",
    ]);
  });

  test("have the stop of an update, and end at what failed", () => {
    expect(
      wordsOf(
        databaseSteps(
          { last: failedAt("check", "no") },
          { isRestore: false, isUpdate: true }
        )
      )
    ).toEqual([
      "find done",
      "pull done",
      "stop done",
      "start done",
      "check failed",
      "settle unreached",
    ]);
  });

  test("show the restore once the machine is at it, though nothing said so before", () => {
    expect(
      wordsOf(databaseSteps({ last: goingAt("restore") }, NEW)).at(-2)
    ).toBe("restore now");
  });

  test("are titled by what was asked", () => {
    const first = database("shop-db", { image: null });

    expect(
      [
        databaseTitle({ ...first, last: goingAt("pull") }, false),
        databaseTitle({ ...first, last: goingAt("pull") }, true),
        databaseTitle({ ...first, last: UNREAD }, true),
        databaseTitle({ ...first, last: failedAt("start", "no") }, false),
        databaseTitle(database("shop-db", { last: goingAt("pull") }), false),
        databaseTitle(database("shop-db"), false),
      ].join("\n")
    ).toBe(
      [
        "Making shop-db",
        "Restoring shop-db",
        "shop-db was not restored",
        "shop-db was not made",
        "Updating shop-db",
        "shop-db is up",
      ].join("\n")
    );
  });
});

describe("a restore that failed over a project's dump", () => {
  test("names the projects to leave out in the words devboxd has for them", async () => {
    const source = await Bun.file(
      new URL(
        "../../../packages/daemon/src/databases/dumps.ts",
        import.meta.url
      )
    ).text();

    expect(source).toContain("`devboxd could not read the dumps of $");
    expect(source).toContain('", so leave them out to get the others"');
    expect(unreadIn(UNREAD)).toEqual(["docs", "api"]);
  });

  test("names none when no dump could be read, since nothing is left then", () => {
    expect(
      unreadIn(
        failedAt("restore", "devboxd could not read the dumps of docs: no")
      )
    ).toEqual([]);
  });

  test("knows the words for a dump that is not there", async () => {
    const source = await Bun.file(
      new URL(
        "../../../packages/daemon/src/databases/dumps.ts",
        import.meta.url
      )
    ).text();

    expect(source).toContain("`the repository has no dump of $");
    expect(source).toContain("} is no dump of $");
    expect(
      [
        "the repository has no dump of oders",
        "a1b2c3d4 is no dump of shop-db",
        "docker does not answer",
      ].map((why) => isDumpMissing(failedAt("restore", why)))
    ).toEqual([true, true, false]);
  });

  test("names none once it is tried again", () => {
    expect(unreadIn({ ...UNREAD, outcome: "settling" })).toEqual([]);
  });
});

test("a database says itself whether a dump made it, and an older devboxd only at that step", () => {
  const from = { database: "main", dump: "latest", without: [] };
  const last = goingAt("pull");

  expect(isFromDump({ from, last })).toBe(true);
  expect(isFromDump({ last, from: null })).toBe(false);
  expect(isFromDump({ last })).toBe(false);
  expect(isFromDump({ last: goingAt("restore") })).toBe(true);
});

describe("the name a project gets an address under", () => {
  const shop = project("shop", { secrets: ["DATABASE_URL"] });

  const databases = databasesIn([
    databaseMachine("edge-7", [
      database("orders-db", {
        projects: [{ connected: true, env: "ORDERS_URL", project: "shop" }],
      }),
    ]),
    databaseMachine("core-4", [
      database("other-db", {
        projects: [{ connected: true, env: "OTHER_URL", project: "shop" }],
      }),
    ]),
  ]);

  test.each([
    ["DATABASE_URL", { kind: "set" }],
    ["ORDERS_URL", { by: "orders-db", kind: "held" }],
    ["OTHER_URL", { kind: "free" }],
    ["9LIVES", { kind: "invalid" }],
    ["", { kind: "invalid" }],
  ] as const)("%p stands as %p", (env, stand) => {
    expect(envStand(env, shop, databases, "new-db")).toEqual(stand);
  });

  test("starts as one the project does not have, whatever it has and whatever the database is called", () => {
    const names = ["", "new-db", "9lives", "database", "a".repeat(32)];

    for (const name of names) {
      const taken: string[] = [];

      for (let more = 0; more < 8; more += 1) {
        const holder = project("shop", { secrets: [...taken] });
        const offered = freeEnv(holder, databases, name);

        expect([
          name,
          taken,
          envStand(offered, holder, databases, name),
        ]).toEqual([name, taken, { kind: "free" }]);
        taken.push(offered);
      }

      expect(taken[0]).toBe("DATABASE_URL");
    }

    expect(freeEnv(shop, databases, "new-db")).toBe("NEW_DB_URL");
    expect(freeEnv(shop, databases, "9lives")).toBe("DB_9LIVES_URL");
  });
});

test("a name is refused when a machine could not take it, or has it already", () => {
  const there = [{ name: "shop-db" }];

  expect(nameProblem("orders-db", there)).toBeNull();
  expect(nameProblem("shop-db", there)).toContain("already");
  expect(
    ["", "Shop", "-shop", "shop-", "a".repeat(33)].every((name) =>
      (nameProblem(name, there) ?? "").startsWith("1 to 32")
    )
  ).toBe(true);
});

test("only a project of the same machine that is not connected yet is left to connect", () => {
  const [one] = databasesIn([
    databaseMachine("edge-7", [
      database("shop-db", {
        projects: [{ connected: true, env: "DATABASE_URL", project: "shop" }],
      }),
    ]),
  ]);

  const projects = [
    project("shop"),
    project("api"),
    project("blog", { machine: "core-4" }),
  ];

  expect(
    one === undefined
      ? null
      : projectsLeft(one, projects).map(({ name }) => name)
  ).toEqual(["api"]);
  expect(
    databasesOf(one === undefined ? [] : [one], project("shop")).map(
      ({ connection }) => connection.env
    )
  ).toEqual(["DATABASE_URL"]);
});
