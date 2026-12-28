import { describe, expect, test } from "bun:test";
import {
  existsSync,
  mkdirSync,
  readFileSync,
  statSync,
  writeFileSync,
} from "node:fs";
import path from "node:path";

import { checkedAt, isDue, settledAt } from "@devbox/daemon/deploy/watch.ts";
import type { Checks } from "@devbox/daemon/deploy/watch.ts";
import { WATCHED_DAYS } from "@devbox/machine/project.ts";
import type { Project } from "@devbox/machine/project.ts";
import { Effect } from "effect";

import {
  aSecond,
  commitOf,
  daemon,
  deployed,
  goBy,
  push,
  serverWith,
  WEB,
} from "./support/projects.ts";
import type { Hub, Server } from "./support/projects.ts";

const SILENT = "nothing answered on port 3000";

const behaves = ({ docker }: Server, how: "well" | "answers-500") => {
  docker.behaviours.set(commitOf("a"), how);
};

const liveOf = ({ docker }: Server) => {
  const container = docker.containers.get("devbox-web-1");

  if (container === undefined) {
    throw new Error("release 1 has no container");
  }

  return container;
};

const fileOf = ({ state }: Server) => path.join(state, "watch", "web.json");

const recordOf = ({ state }: Server) =>
  readFileSync(path.join(state, "projects", "web.json"), "utf-8");

const checksOf = ({ watch }: Project) => ({
  up: watch?.up,
  why: watch?.why,
  checks: watch?.days.reduce((sum, day) => sum + day.checks, 0),
  failed: watch?.days.reduce((sum, day) => sum + day.failed, 0),
});

const countingChanges = (hub: Hub) =>
  Effect.gen(function* () {
    const seen = { changes: 0 };

    yield* Effect.forkChild(
      Effect.forever(
        Effect.tap(hub.changed, () =>
          Effect.sync(() => {
            seen.changes += 1;
          })
        )
      )
    );

    return seen;
  });

const deploying = (hub: Hub) => Effect.andThen(hub.settle(WEB), hub.settled());

const downBy = async (breaks: (server: Server) => void) => {
  const server = serverWith();
  await deployed(server);

  const { value } = await daemon(server, (hub) =>
    Effect.gen(function* () {
      breaks(server);
      yield* goBy(130);

      return yield* hub.project();
    })
  );

  return value.watch;
};

const downWhenHangsFrom = async (offset: number) => {
  const server = serverWith();

  const { value } = await daemon(server, (hub) =>
    Effect.gen(function* () {
      yield* deploying(hub);
      yield* goBy(offset + 1);
      server.m.answerMs = 60_000;
      let seconds = 0;

      while ((yield* hub.project()).watch?.up !== false && seconds < 300) {
        yield* aSecond;
        seconds += 1;
      }

      return seconds;
    })
  );

  return value;
};

describe("what devboxd knows of whether a project answers", () => {
  test("is nothing before the first release is live, and that it is up once it is", async () => {
    const server = serverWith();

    const { value } = await daemon(server, (hub) =>
      Effect.gen(function* () {
        behaves(server, "answers-500");
        yield* hub.settle(WEB);
        yield* goBy(5);
        const before = yield* hub.project();
        behaves(server, "well");
        const after = yield* hub.settled();

        return { before: before.watch, after };
      })
    );

    expect(value.before).toBeNull();
    expect(checksOf(value.after)).toMatchObject({ up: true, why: null });
    expect(value.after.watch?.days).toHaveLength(1);
  });

  test("turns down on the second failed check in a row, a minute after the first, and up on one good one", async () => {
    const server = serverWith();

    const { value } = await daemon(server, (hub) =>
      Effect.gen(function* () {
        const start = yield* deploying(hub);
        behaves(server, "answers-500");
        const seen: ReturnType<typeof checksOf>[] = [];
        const failed = checksOf(start).failed ?? 0;

        for (let second = 0; second < 150; second += 1) {
          yield* aSecond;
          const now = checksOf(yield* hub.project());

          if (now.failed !== (seen.at(-1)?.failed ?? failed)) {
            seen.push(now);
          }
        }

        behaves(server, "well");
        yield* goBy(65);

        return { seen, last: checksOf(yield* hub.project()) };
      })
    );

    expect(value.seen.slice(0, 2)).toMatchObject([
      { up: true, why: null, failed: 1 },
      { up: false, why: "/healthz answered 500", failed: 2 },
    ]);
    expect(value.seen.length).toBeLessThanOrEqual(3);
    expect(value.last).toMatchObject({ up: true, why: null });
  });

  test("turns down as soon for an app that hangs as for one that answers badly, whenever it began to", async () => {
    const all = await Promise.all(
      Array.from({ length: 6 }, async (_, i) => await downWhenHangsFrom(i * 10))
    );

    expect(Math.max(...all)).toBeLessThanOrEqual(2 * 60 + 10);
  });

  test("says apart that nothing answered, that the container exited, and that docker is silent", async () => {
    const silent = await downBy(({ m }) => {
      m.answer = () => {};
    });

    const exited = await downBy((server) => {
      Object.assign(liveOf(server), { running: false, restarting: true });
    });

    const noDocker = await downBy(({ docker }) => {
      docker.answers = false;
    });

    expect(silent).toMatchObject({ up: false, why: SILENT });
    expect(exited).toMatchObject({
      up: false,
      why: "the container exited with code 3",
    });
    expect(noDocker).toMatchObject({
      up: false,
      why: "docker does not answer",
    });
  });

  test("reaches the hub when it turns, and not on every check", async () => {
    const server = serverWith();

    const { value } = await daemon(server, (hub) =>
      Effect.gen(function* () {
        yield* deploying(hub);
        const seen = yield* countingChanges(hub);
        yield* aSecond;
        const at = seen.changes;
        yield* goBy(130);
        const well = seen.changes - at;
        behaves(server, "answers-500");
        yield* goBy(250);
        const down = seen.changes - at;
        behaves(server, "well");
        yield* goBy(130);

        return [well, down, seen.changes - at];
      })
    );

    expect(value).toEqual([0, 1, 2]);
  });

  test("counts no check while a release is on its way, through a devboxd that starts again while docker is silent, and is up once it settles", async () => {
    const server = serverWith();

    const { value: before } = await daemon(server, (hub) =>
      Effect.gen(function* () {
        yield* deploying(hub);
        behaves(server, "answers-500");
        yield* goBy(160);
        push(server.docker, "b", "answers-500");
        yield* hub.deploy();
        yield* goBy(20);

        return yield* hub.project();
      })
    );

    server.docker.answers = false;

    const { value: again } = await daemon(server, (hub) =>
      Effect.gen(function* () {
        yield* goBy(130);
        server.docker.answers = true;
        yield* goBy(35);
        const during = yield* hub.project();
        server.docker.behaviours.set(commitOf("b"), "well");

        return { during, after: yield* hub.settled() };
      })
    );

    expect(before.watch?.up).toBe(false);
    expect(again.during.deployment.next).toBe("2");
    expect(again.during.watch).toEqual(before.watch);
    expect(again.after.deployment.live).toBe("2");
    expect(again.after.watch).toMatchObject({ up: true, why: null });
  });

  test("outlives devboxd, which does not turn it for having started again", async () => {
    const server = serverWith();

    const { value: before } = await daemon(server, (hub) =>
      Effect.gen(function* () {
        yield* deploying(hub);
        behaves(server, "answers-500");
        yield* goBy(130);

        return yield* hub.project();
      })
    );

    const { value: after } = await daemon(server, (hub) =>
      Effect.andThen(goBy(2), hub.project())
    );

    expect(before.watch?.up).toBe(false);
    expect(after.watch).toMatchObject({
      up: false,
      since: before.watch?.since ?? "",
      why: "/healthz answered 500",
    });
  });

  test("is in a file of its own only root reads, which counting writes and the record does not", async () => {
    const server = serverWith();
    await deployed(server);
    const record = recordOf(server);
    const counted = readFileSync(fileOf(server), "utf-8");

    await daemon(server, () => goBy(130));

    expect(statSync(fileOf(server)).mode % 0o1000).toBe(0o600);
    expect(recordOf(server)).toBe(record);
    expect(readFileSync(fileOf(server), "utf-8")).not.toBe(counted);
  });

  test("starts over from a file devboxd cannot read, and leaves with the project", async () => {
    const server = serverWith();
    await deployed(server);
    mkdirSync(path.dirname(fileOf(server)), { recursive: true });
    writeFileSync(fileOf(server), "{half a fi");

    const { value } = await daemon(server, (hub) =>
      Effect.gen(function* () {
        yield* goBy(5);
        const { watch } = yield* hub.project();
        yield* hub.ask("remove-project", { project: "web", by: "octocat" });

        return watch;
      })
    );

    expect(value).toMatchObject({ up: true, days: [{ checks: 1, failed: 0 }] });
    expect(existsSync(fileOf(server))).toBe(false);
  });
});

const T0 = Date.parse("2026-12-01T00:00:00.000Z");
const MINUTE = 60_000;
const DAY = 24 * 60;

const isoAt = (minute: number) => new Date(T0 + minute * MINUTE).toISOString();

const NONE: Checks = { last: null, misses: 0 };

const through = (
  checks: Checks,
  spells: readonly (readonly [minute: number, why: string | null])[]
) => {
  let now = checks;

  for (const [minute, why] of spells) {
    now = checkedAt(now, why, isoAt(minute));
  }

  return now;
};

describe("counting a project's checks", () => {
  test("two that failed with the machine off between them are not in a row", () => {
    const apart = through(NONE, [
      [0, null],
      [1, SILENT],
      [600, SILENT],
    ]);

    const inARow = checkedAt(apart, SILENT, isoAt(601));

    expect(apart.last?.watch).toMatchObject({ up: true, since: isoAt(0) });
    expect(inARow.last?.watch).toMatchObject({ up: false, since: isoAt(601) });
  });

  test("one good check between two failed ones starts the row again", () => {
    const { last } = through(NONE, [
      [0, SILENT],
      [1, null],
      [2, SILENT],
    ]);

    expect(last?.watch).toEqual({
      up: true,
      since: isoAt(0),
      why: null,
      days: [{ day: "2026-12-01", checks: 3, failed: 2 }],
    });
  });

  test("a check is due about a minute after the last, whoever made it, and once a clock is set back", () => {
    const checks = through(NONE, [[10, null]]);

    expect(
      [9, 10.5, 11, 600].map((minute) => isDue(checks, isoAt(minute)))
    ).toEqual([true, false, true, true]);
    expect(isDue(NONE, isoAt(0))).toBe(true);
  });

  test("a project that stays down keeps since when, and says what the last check met", () => {
    const { last } = through(NONE, [
      [0, SILENT],
      [1, SILENT],
      [2, "/healthz answered 500"],
    ]);

    expect(last?.watch).toMatchObject({
      up: false,
      since: isoAt(1),
      why: "/healthz answered 500",
    });
  });

  test("keeps the last 30 days, the oldest first, and leaves out a day with no check", () => {
    const days = Array.from({ length: 40 }, (_, day) => day).filter(
      (day) => day !== 35
    );

    const kept =
      through(
        NONE,
        days.map((day) => [day * DAY, null] as const)
      ).last?.watch.days.map(({ day }) => day) ?? [];

    expect(kept).toHaveLength(WATCHED_DAYS - 1);
    expect([kept[0], kept.at(-1)]).toEqual(["2026-12-11", "2027-01-09"]);
    expect(kept).not.toContain("2027-01-05");
    expect(kept).toEqual(kept.toSorted());
  });

  test("a new release settling turns it up then, and one that settles while it is up changes nothing", () => {
    const down = through(NONE, [
      [0, SILENT],
      [1, SILENT],
    ]);

    const up = settledAt(down, isoAt(5));

    expect(up.last?.watch).toMatchObject({ up: true, since: isoAt(5) });
    expect(up.last?.watch.why).toBeNull();
    expect(settledAt(up, isoAt(9)).last).toBe(up.last);
    expect(settledAt(NONE, isoAt(9)).last).toBeNull();
  });
});
