import { beforeAll, describe, expect, test } from "bun:test";
import { readFileSync } from "node:fs";
import path from "node:path";

import {
  FULL,
  LONGEST_LOOK_MS,
  QUIET_HOUR,
  QUIET_MS,
  REST_MS,
  SETTLE_MS,
} from "@devbox/daemon/looks.ts";
import { HALF_MS } from "@devbox/daemon/workspace.ts";
import { CLEAN_BUSY } from "@devbox/machine/clean-ask.ts";

import {
  lookCount,
  lookLines,
  makeCleanMachine,
  pageIn,
  withCleanAgent,
} from "./support/clean-agent.ts";
import type { CleanMachine, Playing } from "./support/clean-agent.ts";
import {
  addTree,
  canLook,
  makeRepo,
  putCaches,
  putProgram,
} from "./support/clean.ts";
import { endRun, SELF } from "./support/host.ts";

const LOOK = { act: "look" } as const;

const LIST = { act: "list", from: "0" } as const;

const HOUR_MS = 60 * HALF_MS;

const DAY_MS = 24 * HOUR_MS;

const NOON = new Date(2026, 11, 29, 12).getTime();

const TO_QUIET = (24 - 12 + QUIET_HOUR) * HOUR_MS;

const CLI = path.join(import.meta.dir, "..", "src", "cli.ts");

const statusesOf = (answers: readonly { readonly status: number }[]) =>
  answers.map(({ status }) => status);

const fill = ({ m, of }: CleanMachine, share: number) => {
  m.disks.set(of.home, { total: 1000, used: share * 1000 });
};

const failing = async () =>
  await Promise.resolve({ code: 1, stderr: "devbox: it broke", stdout: "" });

const minutes = async ({ pass }: Playing, ms: number) => {
  await Array.fromAsync({ length: ms / HALF_MS }, async () => {
    await pass(HALF_MS);
  });
};

const untilLooked: (
  machine: CleanMachine,
  playing: Playing
) => Promise<number> = async (machine, playing) => {
  if (lookCount(machine) > 1) {
    return playing.time();
  }

  await playing.pass(5 * HALF_MS);

  return await untilLooked(machine, playing);
};

describe.skipIf(!canLook)("a machine that nobody asks", () => {
  test("looks once it has settled, and then once a night", async () => {
    const machine = makeCleanMachine({ at: NOON });

    await withCleanAgent(machine, async ({ pass, time }) => {
      await pass(SETTLE_MS - 1);
      expect(lookCount(machine)).toBe(0);
      await pass(1);
      expect(lookCount(machine)).toBe(1);

      await pass(NOON + TO_QUIET - 1 - time());
      expect(lookCount(machine)).toBe(1);
      await pass(QUIET_MS);
      await pass(HALF_MS);
      expect(lookCount(machine)).toBe(2);

      await pass(NOON + DAY_MS + TO_QUIET - 1 - time());
      expect(lookCount(machine)).toBe(2);
      await pass(QUIET_MS);
      await pass(HALF_MS);
      expect(lookCount(machine)).toBe(3);
    });
  });

  test("looks at another moment of the night than the next machine", async () => {
    const looked = await Promise.all(
      Array.from({ length: 6 }, async () => {
        const machine = makeCleanMachine({ at: NOON });
        let at = 0;

        await withCleanAgent(machine, async (playing) => {
          await playing.pass(SETTLE_MS);
          await playing.pass(NOON + TO_QUIET - playing.time());

          at = await untilLooked(machine, playing);
        });

        return at;
      })
    );

    expect(new Set(looked).size).toBeGreaterThan(1);
  });

  test("looks as soon as it is back when it was off at night", async () => {
    const machine = makeCleanMachine({ at: NOON });

    await withCleanAgent(machine, async ({ pass }) => {
      await pass(SETTLE_MS);
    });

    machine.at = NOON + DAY_MS;

    await withCleanAgent(machine, async ({ pass }) => {
      expect(lookCount(machine)).toBe(1);
      await pass(SETTLE_MS);
      expect(lookCount(machine)).toBe(2);
      await pass(TO_QUIET - HOUR_MS);
      expect(lookCount(machine)).toBe(2);
    });
  });

  test("does not take the list from under a person who reads it", async () => {
    const machine = makeCleanMachine({ at: NOON });

    await withCleanAgent(machine, async (playing) => {
      const { ask, pass, time } = playing;
      await pass(SETTLE_MS);
      await pass(NOON + TO_QUIET - 1 - time());

      await Array.fromAsync({ length: 25 }, async () => {
        expect(await ask(LIST)).toMatchObject({ status: 200 });
        await pass(5 * HALF_MS);
      });

      expect(lookCount(machine)).toBe(1);
      await pass(REST_MS);
      expect(lookCount(machine)).toBe(2);
    });
  });

  test("looks when its disk fills up, but not at a list under an hour old", async () => {
    const machine = makeCleanMachine({ at: NOON });
    fill(machine, FULL);

    await withCleanAgent(machine, async (playing) => {
      const { pass } = playing;
      await pass(SETTLE_MS);
      expect(lookCount(machine)).toBe(1);
      await pass(5 * HOUR_MS);
      expect(lookCount(machine)).toBe(1);

      fill(machine, FULL - 0.01);
      await pass(HALF_MS);
      fill(machine, FULL);
      await pass(HALF_MS);
      expect(lookCount(machine)).toBe(2);

      fill(machine, FULL - 0.01);
      await pass(HALF_MS);
      fill(machine, FULL);
      await pass(HALF_MS);
      expect(lookCount(machine)).toBe(2);
      await pass(HOUR_MS);
      expect(lookCount(machine)).toBe(3);
      await pass(5 * HOUR_MS);
      expect(lookCount(machine)).toBe(3);
    });
  });

  test("still looks with a disk that never answers", async () => {
    const machine = makeCleanMachine();
    machine.m.hungDisks.add(machine.of.home);

    await withCleanAgent(machine, async ({ pass }) => {
      await pass(SETTLE_MS);
      expect(lookCount(machine)).toBe(0);
      await pass(5000);
      expect(lookCount(machine)).toBe(1);
    });
  });

  test("waits with its look until a run is over", async () => {
    const machine = makeCleanMachine();

    await withCleanAgent(machine, async ({ ask, pass }) => {
      expect(await ask({}, "update")).toMatchObject({ status: 202 });
      await pass(SETTLE_MS + HOUR_MS);
      expect(lookCount(machine)).toBe(0);
      endRun(machine.m, 0);
      await pass(HALF_MS);
      expect(lookCount(machine)).toBe(1);
    });
  });
});

describe.skipIf(!canLook)("a hub that asks for a look", () => {
  test("gets one in 10 minutes, however often it asks, and then another", async () => {
    const machine = makeCleanMachine();

    await withCleanAgent(machine, async ({ ask, pass }) => {
      const at = await Promise.all(
        Array.from({ length: 20 }, async () => await ask(LOOK))
      );

      expect(statusesOf(at).filter((status) => status === 202)).toHaveLength(1);
      expect(lookCount(machine)).toBe(1);
      await pass(HALF_MS);

      const later = await Array.fromAsync(
        { length: 8 },
        async () => await ask(LOOK)
      );

      const { at: looked } = pageIn(await ask(LIST));
      expect(new Set(later.map(({ body }) => body))).toEqual(
        new Set([JSON.stringify({ looked })])
      );
      expect(new Set(statusesOf(later))).toEqual(new Set([200]));
      expect(lookCount(machine)).toBe(1);

      await pass(REST_MS);
      expect(await ask(LOOK)).toMatchObject({ status: 202 });
      expect(lookCount(machine)).toBe(2);
    });
  });

  test("gets no second one while the machine looks by itself, nor the machine while the hub's goes", async () => {
    const machine = makeCleanMachine();
    const { looks } = machine;
    const { promise, resolve } = Promise.withResolvers<undefined>();

    machine.looks = async (args) => {
      await promise;

      return await looks(args);
    };

    await withCleanAgent(machine, async ({ ask, half, tick }) => {
      expect(await ask(LOOK)).toMatchObject({ status: 202 });
      await tick(SETTLE_MS);
      await tick(DAY_MS);
      expect(lookCount(machine)).toBe(1);
      expect(await ask(LOOK)).toEqual({
        status: 409,
        body: JSON.stringify({ error: CLEAN_BUSY }),
      });

      expect(await ask({}, "log")).toMatchObject({ status: 400 });
      expect(await ask({}, "update")).toMatchObject({ status: 202 });
      endRun(machine.m, 0);
      const { runs = [] } = await half();
      expect(runs[0]).toMatchObject({
        status: "ok",
        what: "update",
      });

      resolve(undefined);
    });
  });
});

const signalOf = async (
  { env }: CleanMachine["of"],
  args: readonly string[]
) => {
  const child = Bun.spawn([process.execPath, CLI, "clean", ...args.slice(1)], {
    env,
    stderr: "ignore",
    stdout: "ignore",
  });

  await child.exited;

  return child.signalCode;
};

describe.skipIf(!canLook)("a look that fails", () => {
  test("leaves the last good list, and is not tried again for an hour but by a hub", async () => {
    const machine = makeCleanMachine();
    const { of } = machine;
    addTree(makeRepo(of, "atlas"), "goes");

    await withCleanAgent(machine, async (playing) => {
      const { ask, pass, storage } = playing;
      await pass(SETTLE_MS);
      const good = await storage();
      const page = await ask(LIST);
      expect(good?.goes).toMatchObject([{ kind: "worktrees", count: 1 }]);

      machine.looks = failing;
      await pass(DAY_MS);
      expect(lookCount(machine)).toBe(2);
      await minutes(playing, HOUR_MS - 10 * HALF_MS);
      expect(lookCount(machine)).toBe(2);
      expect(await storage()).toEqual(good);
      expect(await ask(LIST)).toEqual(page);
      expect(await ask(LOOK)).toMatchObject({ status: 202 });
      expect(lookCount(machine)).toBe(3);
      await minutes(playing, HOUR_MS);
      expect(lookCount(machine)).toBe(4);
    });
  });
});

const afterKill = async () => {
  const machine = makeCleanMachine();
  const { looks: works, of } = machine;
  const signals: unknown[] = [];
  addTree(makeRepo(of, "atlas"), "goes");
  putCaches(of, ["npm"]);

  return await withCleanAgent(machine, async ({ ask, pass, storage }) => {
    await pass(SETTLE_MS);
    const good = await storage();
    putProgram(of, "npm", "kill -9 $PPID");

    machine.looks = async (args) => {
      signals.push(await signalOf(of, args));

      return { code: 137, stderr: "", stdout: "" };
    };

    await pass(DAY_MS);
    const kept = await storage();
    const { status } = await ask(LIST);
    const looks = lookCount(machine);

    putCaches(of, ["npm"]);
    machine.looks = works;
    await pass(HOUR_MS);

    return {
      good,
      kept,
      looks,
      signals,
      status,
      looksThen: lookCount(machine),
      next: await storage(),
    };
  });
};

describe.skipIf(!canLook)("a look that is killed", () => {
  let seen: Awaited<ReturnType<typeof afterKill>>;

  beforeAll(async () => {
    seen = await afterKill();
  }, 30_000);

  test("leaves the last good list, and the next look goes through", () => {
    const { good, kept, looks, looksThen, next, signals, status } = seen;

    expect(signals).toEqual(["SIGKILL"]);
    expect([looks, looksThen]).toEqual([2, 3]);
    expect(good?.goes).toHaveLength(2);
    expect(kept).toEqual(good);
    expect(status).toBe(200);
    expect(next).toMatchObject({ state: "ready", goes: good?.goes ?? [] });
    expect(next?.list).not.toBe(good?.list ?? "");
  });
});

const PASSES_ON = {
  ionice: 'shift 2; exec "$@"',
  nice: 'shift 2; exec "$@"',
  "systemd-run": 'shift 6; exec "$@"',
};

const NO_WEIGHT = 'case "$*" in *idle*) exit 1 ;; esac; shift 6; exec "$@"';

const SCOPE = "systemd-run --user --scope --quiet --collect -p CPUWeight=";

const WANTED = `devbox ${SELF[1]} clean --list --json`;

const runLine = async (programs: Readonly<Record<string, string>>) => {
  const machine = makeCleanMachine();
  const { of } = machine;
  machine.looks = failing;

  await withCleanAgent(machine, async ({ ask }) => {
    await ask(LOOK);
  });

  const bin = path.join(of.base, "bin");
  const said = path.join(of.base, "said");
  const oom = path.join(of.base, "oom");

  const all = {
    ...programs,
    devbox: `echo a list; read -r oom </proc/self/oom_score_adj; echo "$oom" > ${oom}; echo it broke >&2; exit 3`,
    true: "",
  };

  for (const [name, script] of Object.entries(all)) {
    putProgram(of, name, `echo "${name} $*" >> ${said}\n${script}`);
  }

  const [line = []] = lookLines(machine);

  const ran = Bun.spawnSync(
    line.map((word) => (word === SELF[0] ? "devbox" : word)),
    { env: { PATH: bin } }
  );

  return {
    code: ran.exitCode,
    err: ran.stderr.toString(),
    oom: readFileSync(oom, "utf-8").trim(),
    said: readFileSync(said, "utf-8").trimEnd().split("\n"),
    out: ran.stdout.toString(),
  };
};

describe.skipIf(!canLook).each([
  [
    "all it could want",
    PASSES_ON,
    `nice -n 19 ionice -c 3 ${SCOPE}idle ${WANTED}`,
  ],
  [
    "a systemd that knows no idle weight",
    { ...PASSES_ON, "systemd-run": NO_WEIGHT },
    `nice -n 19 ionice -c 3 ${SCOPE}1 ${WANTED}`,
  ],
  [
    "no systemd of the user's",
    { ...PASSES_ON, "systemd-run": "exit 1" },
    `nice -n 19 ionice -c 3 ${WANTED}`,
  ],
  ["nothing but nice", { nice: PASSES_ON.nice }, `nice -n 19 ${WANTED}`],
])("the command line of a look, with %s", (_, programs, wanted) => {
  let ran: Awaited<ReturnType<typeof runLine>>;

  beforeAll(async () => {
    ran = await runLine(programs);
  });

  test("comes last for the processor and the disk, and goes first for memory", () => {
    const { oom, said, ...ended } = ran;

    expect(said).toContain(wanted);
    expect(said.at(-1)).toBe(WANTED);
    expect(ended).toEqual({ code: 3, err: "it broke\n", out: "" });
    expect(oom).toBe("1000");
  });
});

describe.skipIf(!canLook)("a look nobody hears of again", () => {
  test("is ended by the agent", async () => {
    const machine = makeCleanMachine();

    await withCleanAgent(machine, async ({ ask }) => {
      await ask(LOOK);
    });

    const [line] = lookLines(machine);
    const ran = machine.m.runs.find(({ argv }) => argv === line);
    expect(ran?.timeoutMs).toBe(LONGEST_LOOK_MS);
  });
});
