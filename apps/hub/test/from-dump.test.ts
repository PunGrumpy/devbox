import { describe, expect, test } from "bun:test";

import { databasesIn } from "@/lib/databases";
import {
  backupsOn,
  dumpTime,
  freeName,
  isNotSetUp,
  opsToName,
  restoreAgain,
  restorePlan,
} from "@/lib/from-dump";
import type { RestoreChoice } from "@/lib/from-dump";
import type { RootOp } from "@/lib/host";
import type { Database } from "@/lib/machines";
import type { RestoreDraft } from "@/lib/route";

import {
  database,
  databaseMachine,
  failedAt,
  withoutBackup,
} from "./support/databases";

const ALL = new Set<RootOp>(["database", "backup-database", "remove-database"]);

const UNTOUCHED = {
  dump: null,
  from: "",
  name: null,
  version: null,
} satisfies RestoreChoice;

const on = (...databases: readonly Database[]) =>
  databasesIn([databaseMachine("edge-7", databases)]);

interface Opening {
  allowed?: ReadonlySet<RootOp>;
  opened?: RestoreDraft | null;
}

const planOf = (
  choice: Partial<RestoreChoice>,
  there: ReturnType<typeof on> = [],
  { allowed = ALL, opened = null }: Opening = {}
) => restorePlan({ ...UNTOUCHED, ...choice }, { allowed, opened, there });

const failedRestore = (name: string, over: Partial<Database> = {}) =>
  database(name, {
    backup: { dumps: [], last: { last: "never" }, running: false },
    from: { database: name, dump: "a1b2c3d4e5f6", without: [] },
    image: null,
    last: failedAt(
      "restore",
      "devboxd could not read the dumps of docs, so leave them out to get the others: it is damaged"
    ),
    running: false,
    ...over,
  });

describe("a restore of a database the machine lost", () => {
  test("takes the newest dump, and the old name, so that its dumps go on", () => {
    expect(planOf({ from: "main" })).toMatchObject({
      dump: "latest",
      isThere: false,
      name: "main",
      nameProblem: null,
      replaces: null,
      version: "18",
      versions: ["18", "19"],
    });
  });

  test("asks for the old name before anything else", () => {
    expect(planOf({}).fromProblem).toStartWith("1 to 32");
    expect(planOf({}).name).toBe("");
  });
});

describe("a restore of a database that is still there", () => {
  const there = on(database("shop-db", { version: "19" }));

  test("offers its dumps, its version or a newer one, and another name", () => {
    const plan = planOf({ from: "shop-db" }, there);

    expect(plan).toMatchObject({
      dump: "a1b2c3d4e5f6",
      isThere: true,
      name: "shop-db-restored",
      version: "19",
      versions: ["19"],
    });
    expect(plan.options).toHaveLength(1);
  });

  test("never takes the place of one that worked", () => {
    const plan = planOf({ from: "shop-db", name: "shop-db" }, there);

    expect(plan.nameProblem).toContain("already");
  });
});

describe("a restore again", () => {
  const failed = failedRestore("main");
  const [one] = on(failed);

  test("starts as the one that failed, without what could not be read", () => {
    expect(one === undefined ? null : restoreAgain(one, ALL)).toEqual({
      dump: "a1b2c3d4e5f6",
      from: "main",
      name: "main",
      version: "18",
      without: ["docs"],
    });
  });

  test("keeps out what was left out before", () => {
    const [again] = on(
      failedRestore("main", {
        from: { database: "main", dump: "latest", without: ["api"] },
      })
    );

    expect(
      again === undefined ? null : restoreAgain(again, ALL).without
    ).toEqual(["api", "docs"]);
  });

  test("takes the place of the failed one, which holds nothing", () => {
    const opened = one === undefined ? null : restoreAgain(one, ALL);
    const plan = planOf({ from: "main" }, on(failed), { opened });

    expect(plan).toMatchObject({
      dump: "a1b2c3d4e5f6",
      name: "main",
      nameProblem: null,
      without: ["docs"],
    });
    expect(plan.replaces?.name).toBe("main");
  });

  test("takes another name where the hub may not remove the failed one", () => {
    const allowed = new Set<RootOp>(["backup-database"]);
    const plan = planOf({ from: "main" }, on(failed), { allowed });

    expect(plan).toMatchObject({ name: "main-restored", replaces: null });
  });

  test("forgets the dump and what it left out once the old name is another", () => {
    const opened = one === undefined ? null : restoreAgain(one, ALL);

    expect(planOf({ from: "orders" }, on(failed), { opened })).toMatchObject({
      dump: "latest",
      without: [],
    });
  });

  test("asks which it was made from where devboxd does not say, and still leaves out", () => {
    const old = failedRestore("main-2");
    Reflect.deleteProperty(old, "from");
    const [older] = on(old);
    const opened = older === undefined ? null : restoreAgain(older, ALL);

    expect(opened).toEqual({
      from: "",
      name: "main-2",
      version: "18",
      without: ["docs"],
    });
    expect(planOf({ from: "main" }, on(old), { opened })).toMatchObject({
      dump: "latest",
      name: "main-2",
      without: ["docs"],
    });
  });
});

test("a machine with no database cannot say whether it has backups set up", () => {
  expect(backupsOn(on())).toBe("unknown");
  expect(backupsOn(on(database("shop-db")))).toBe("ready");
  expect(backupsOn(on(database("shop-db", { backup: null })))).toBe("none");
  expect(backupsOn(on(withoutBackup(database("shop-db"))))).toBe("old");
});

test("a command names the op for backups only where the machine reports them", () => {
  const ops = ["database", "backup-database"] as const;

  expect(opsToName(on(database("shop-db", { backup: null })), ops)).toEqual(
    ops
  );
  expect(opsToName(on(withoutBackup(database("shop-db"))), ops)).toEqual([
    "database",
  ]);
  expect(opsToName(on(), ops)).toEqual(["database"]);
});

test("a refusal over backups that nobody set up is told by the hub's own words", async () => {
  const source = await Bun.file(
    new URL("../../../packages/cli/src/hub/act.ts", import.meta.url)
  ).text();

  expect(source).toContain("} has no backups set up. Root on $");
  expect(
    isNotSetUp(
      "edge-7 has no backups set up. Root on edge-7 sets them up once."
    )
  ).toBe(true);
  expect(isNotSetUp("edge-7 did not start the restore.")).toBe(false);
  expect(isNotSetUp(null)).toBe(false);
});

test("a free name fits what a machine takes", () => {
  const long = "a".repeat(32);

  expect(freeName("main", [{ name: "main-restored" }])).toBe("main-restored-2");
  expect(freeName(long, [])).toHaveLength(32);
});

test("a dump has a time only where its database still lists it", () => {
  const machines = [databaseMachine("edge-7", [database("shop-db")])];

  expect(dumpTime(machines, "edge-7", "a1b2c3d4e5f6")).not.toBeNull();
  expect(dumpTime(machines, "core-4", "a1b2c3d4e5f6")).toBeNull();
  expect(dumpTime(machines, "edge-7", "latest")).toBeNull();
});
