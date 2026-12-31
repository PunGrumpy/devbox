import { beforeAll, describe, expect, test } from "bun:test";
import { generateKeyPairSync } from "node:crypto";
import { existsSync } from "node:fs";
import path from "node:path";

import { clearInput, WATCH_MS } from "@devbox/daemon/clean.ts";
import { REST_MS, SETTLE_MS } from "@devbox/daemon/looks.ts";
import { SOONEST_HALF_MS } from "@devbox/daemon/workspace.ts";
import {
  CLEAN_BUSY,
  CLEAN_LIST_OLD,
  CLEAN_NO_LINE,
  CLEAN_NOT_LOOKED,
  CLEAN_REFUSED,
} from "@devbox/machine/clean-ask.ts";
import { RUN_ID } from "@devbox/machine/fields.ts";
import { ALREADY_RUNNING } from "@devbox/machine/signed.ts";

import {
  askedLog,
  endClear,
  lookCount,
  makeCleanMachine,
  pageIn,
  runIn,
  withCleanAgent,
} from "./support/clean-agent.ts";
import type {
  CleanFields,
  CleanMachine,
  Playing,
} from "./support/clean-agent.ts";
import type { Killing } from "./support/clean-killed.ts";
import {
  addTree,
  age,
  asideIn,
  CACHE_BYTES,
  canLook,
  cleanCli,
  clearIn,
  commit,
  filesIn,
  git,
  makeRepo,
  putCaches,
  putProgram,
} from "./support/clean.ts";
import { write } from "./support/files.ts";
import { poll } from "./support/run.ts";

const MINUTE_MS = 60_000;

const HOUR_MS = 60 * MINUTE_MS;

const RUN = "20261210T100000000Z-abcdef";

// WARNING: a program that waits on after its test failed would have every other test find npm at work here.
const holdUntil = (go: string) =>
  `for i in $(seq 500); do [ -e "${go}" ] && break; sleep 0.02; done`;

const holdNpm = ({ of }: CleanMachine, go: string) => {
  putProgram(
    of,
    "npm",
    [
      'case "$*" in',
      `"config get cache") echo "${path.join(of.home, ".npm")}" ;;`,
      `*) touch "${go}-asked"; ${holdUntil(go)} ;;`,
      "esac",
    ].join("\n")
  );
};

const theirsIn = ({ of }: CleanMachine) =>
  filesIn(of).filter(
    (line) => !/\/var\/log\/devbox|\/run\/devboxd/u.test(line)
  );

const refusal = (status: number, error: string) => ({
  status,
  body: JSON.stringify({ error }),
});

const REFUSED = refusal(400, CLEAN_REFUSED);

const LOOK = { act: "look" } as const;

const LIST = { act: "list", from: "0" } as const;

const SECRET = "Acquire-Initech";

const busyMachine = () => {
  const machine = makeCleanMachine();
  const { base, home } = machine.of;
  const repo = makeRepo(machine.of, "atlas");

  const goes = addTree(repo, "goes", {
    at: path.join(home, SECRET, "goes"),
  });

  const stays = addTree(repo, "stays", {
    at: path.join(home, SECRET, "stays"),
  });

  putCaches(machine.of, ["npm", "pip"]);

  return { base, goes, home, machine, repo, stays };
};

const lookedAt = async ({ ask, looked, pass }: Playing) => {
  expect(await looked(async () => await ask(LOOK))).toEqual({
    status: 202,
    body: '{"looking":true}',
  });

  await pass(MINUTE_MS);
  const { lines, list } = pageIn(await ask(LIST));

  const numbers = Object.fromEntries(
    lines.map(({ line, name }) => [name, String(line)])
  );

  const lineOf = (name: string) => numbers[name] ?? "";

  return { lineOf, list };
};

const clearing = (list: string, ...lines: readonly string[]) =>
  ({ list, act: "clear", lines: lines.join(",") }) satisfies CleanFields;

describe.skipIf(!canLook)("a hub that has a machine clear", () => {
  test("gets rid of what a person picked and of nothing else, and follows it to its end", async () => {
    const { goes, machine, stays } = busyMachine();

    await withCleanAgent(machine, async (playing) => {
      const { ask, half } = playing;
      expect(await ask(LIST)).toEqual(refusal(409, CLEAN_NOT_LOOKED));
      const { lineOf, list } = await lookedAt(playing);

      expect(await playing.storage()).toMatchObject({
        list,
        back: 4 * CACHE_BYTES,
        last: null,
        state: "ready",
        goes: [
          { kind: "worktrees", count: 2 },
          { kind: "npm", count: 1 },
          { kind: "pip", count: 1 },
        ],
      });

      const began = await ask(clearing(list, "npm", lineOf("goes")));
      const run = runIn(began);
      expect(began.status).toBe(202);
      expect(run).toMatch(RUN_ID);
      expect(existsSync(goes)).toBe(true);

      const { code, log } = await endClear(machine);

      expect(code).toBe(0);
      expect(log.trimEnd().split("\n")).toEqual([
        "clean: worktrees 1 of 1",
        "clean: atlas goes went",
        "clean: worktrees went 1, stayed 0",
        "clean: npm 1 of 1",
        "clean: npm's cache went",
        "clean: npm went 1, stayed 0",
        "clean: 32.8 KB came back",
      ]);

      const { runs = [], storage } = await half();

      expect(runs[0]).toMatchObject({ id: run, status: "ok", what: "clean" });
      expect(storage).toMatchObject({
        back: 2 * CACHE_BYTES,
        last: { run, stayedCount: 0 },
        state: "ready",
      });
    });

    expect(existsSync(goes)).toBe(false);
    expect(existsSync(stays)).toBe(true);
    expect(existsSync(path.join(machine.of.home, ".cache", "pip"))).toBe(true);
  });

  test("learns no path, and no folder's name but the branch and the repo", async () => {
    const { base, machine, stays } = busyMachine();

    await withCleanAgent(machine, async (playing) => {
      const { ask, half } = playing;
      const { list } = await lookedAt(playing);
      const page = await ask(LIST);
      await ask(clearing(list, "worktrees"));
      write(path.join(stays, "a.txt"), "changed since");
      const { log } = await endClear(machine);
      const said = [page.body, log, JSON.stringify(await half())].join("\n");

      expect(log).toContain("clean: atlas stays stayed. ");
      expect(log).toContain("clean: worktrees went 1, stayed 1\n");
      expect(said).not.toContain(SECRET);
      expect(said).not.toContain(base);
      expect(askedLog(machine)).not.toContain(SECRET);
      expect(askedLog(machine)).not.toContain("atlas");
    });

    expect(existsSync(stays)).toBe(true);
  });

  test("may do so with a list of days ago, and has each thing judged as it is now", async () => {
    const { goes, home, machine, repo, stays } = busyMachine();
    const used = addTree(repo, "used");
    const again = addTree(repo, "again");
    machine.at = Date.now() - 6 * 24 * HOUR_MS;

    await withCleanAgent(machine, async (playing) => {
      const { list } = await lookedAt(playing);
      machine.looks = async () =>
        await Promise.resolve({ code: 1, stderr: "", stdout: "" });
      await playing.pass(5 * 24 * HOUR_MS);

      commit(stays, { "b.txt": "work of today" });
      age(stays);
      age(used, new Date(playing.time() - HOUR_MS));
      git(repo.main, "worktree", "remove", again);
      addTree(repo, "again-2", { at: again });

      const answered = await playing.ask(clearing(list, "worktrees", "npm"));
      expect(answered.status).toBe(202);
      const { log } = await endClear(machine);
      expect(log).toContain("clean: atlas goes went\n");
      expect(log).toContain("clean: worktrees went 1, stayed 3\n");
      expect(log).toContain("clean: npm went 1, stayed 0\n");
    });

    expect(existsSync(goes)).toBe(false);
    expect([stays, used, again].every((tree) => existsSync(tree))).toBe(true);
    expect(existsSync(path.join(home, ".cache", "pip", "http-v2"))).toBe(true);
  });

  test("has each thing judged again right before it goes", async () => {
    const { goes, machine, repo, stays } = busyMachine();

    await withCleanAgent(machine, async (playing) => {
      const { list } = await lookedAt(playing);
      expect(await playing.ask(clearing(list, "worktrees"))).toMatchObject({
        status: 202,
      });
      write(path.join(goes, "mine.txt"), "made after the list");
      write(path.join(stays, "a.txt"), "changed after the list");
      const { code, log } = await endClear(machine);

      expect(code).toBe(0);
      expect(log).toContain("clean: worktrees went 0, stayed 2");
    });

    expect(existsSync(path.join(goes, "mine.txt"))).toBe(true);
    expect(existsSync(stays)).toBe(true);
    expect(asideIn(path.dirname(goes))).toEqual([]);
    expect(asideIn(repo.trees)).toEqual([]);
  });
});

const madeUp = (list: string, home: string) => {
  const all: readonly CleanFields[] = [
    {},
    { act: "frobnicate" },
    { list, act: "Clear", lines: "npm" },
    { ...LOOK, path: home },
    { ...LOOK, list },
    { act: "list" },
    { act: "list", from: "-1" },
    { act: "list", from: "1e2" },
    { act: "list", from: "9999" },
    { ...LIST, list },
    { act: "clear", list },
    { act: "clear", lines: "npm" },
    { act: "clear", list: `../${list}`, lines: "npm" },
    { act: "clear", list: list.toUpperCase().slice(0, 23), lines: "npm" },
    { ...clearing(list, "npm"), path: home },
    { ...clearing(list, "npm"), run: "20261210T100000000Z-abcdef" },
    { ...clearing(list, "npm"), from: "0" },
    ...[
      "",
      " ",
      ",",
      "npm,",
      " npm",
      "npm,npm",
      "worktrees,1",
      "1,1",
      "01",
      "+1",
      "-1",
      "1.0",
      "0x1",
      "1 2",
      "1\n2",
      "1;2",
      "0",
      "801",
      "docker",
      "sessions",
      "*",
      home,
      `1,${home}`,
      "../../..",
      "--all",
      "$(id)",
    ].map((lines) => ({ list, lines, act: "clear" })),
  ];

  return all;
};

describe.skipIf(!canLook)(
  "a machine that somebody would have clear more",
  () => {
    test("refuses each made-up request whole, and starts nothing for it", async () => {
      const { home, machine } = busyMachine();

      await withCleanAgent(machine, async (playing) => {
        const { ask } = playing;
        const { list } = await lookedAt(playing);
        const before = theirsIn(machine);

        const sent = madeUp(list, home);

        const answered = await Array.fromAsync(
          sent,
          async (fields) => await ask(fields)
        );

        expect(
          sent.filter((_, i) => answered[i]?.body !== REFUSED.body)
        ).toEqual([]);

        expect(answered).toEqual(sent.map(() => REFUSED));

        const theirs = generateKeyPairSync("ed25519").privateKey;
        const picked = clearing(list, "npm");

        expect(await ask(picked, "clean", theirs)).toMatchObject({
          status: 403,
        });
        expect(await ask({ ...picked, act: 1 })).toMatchObject({ status: 401 });
        expect(await ask(clearing(list, "9"))).toEqual(
          refusal(409, CLEAN_NO_LINE)
        );
        expect(await ask(clearing(list, "bun"))).toEqual(
          refusal(409, CLEAN_NO_LINE)
        );

        expect(machine.m.detached).toEqual([]);
        expect(lookCount(machine)).toBe(1);
        expect(theirsIn(machine)).toEqual(before);
      });
    });

    test("takes no list but its newest", async () => {
      const { goes, machine } = busyMachine();

      await withCleanAgent(machine, async (playing) => {
        const { ask, pass } = playing;
        const first = await lookedAt(playing);
        const old = refusal(409, CLEAN_LIST_OLD);

        expect(await ask(clearing("0123456789abcdef01234567", "npm"))).toEqual(
          old
        );

        await pass(REST_MS);
        const second = await lookedAt(playing);
        expect(second.list).not.toBe(first.list);
        expect(await ask(clearing(first.list, "worktrees"))).toEqual(old);
        expect(machine.m.detached).toEqual([]);
      });

      expect(existsSync(goes)).toBe(true);
    });

    test("clears nothing when it looked again after it took the request", async () => {
      const { goes, machine } = busyMachine();

      await withCleanAgent(machine, async (playing) => {
        const { list } = await lookedAt(playing);
        const { status } = await playing.ask(clearing(list, "worktrees"));
        expect(status).toBe(202);
        await cleanCli(machine.of, ["--list"]);
        const { code, log } = await endClear(machine);

        expect(code).toBe(1);
        expect(log).toContain("this machine has made a newer list since");
      });

      expect(existsSync(goes)).toBe(true);
    });

    test("does one thing at a time, whoever asks", async () => {
      const { goes, machine, stays } = busyMachine();

      await withCleanAgent(machine, async (playing) => {
        const { ask, pass } = playing;
        const { lineOf, list } = await lookedAt(playing);
        await pass(REST_MS);

        const all = await Promise.all(
          Array.from(
            { length: 20 },
            async (_, i) =>
              await ask(clearing(list, lineOf(i % 2 === 0 ? "goes" : "stays")))
          )
        );

        const going = refusal(409, ALREADY_RUNNING);
        const refused = all.filter(({ status }) => status !== 202);

        expect(refused).toEqual(Array.from({ length: 19 }, () => going));
        expect(await ask(clearing(list, "npm"))).toEqual(going);
        expect(await ask(LOOK)).toEqual(going);
        expect(await ask(LIST)).toMatchObject({ status: 200 });
        expect(machine.m.detached).toHaveLength(1);

        expect(await endClear(machine)).toMatchObject({ code: 0 });
      });

      expect([goes, stays].filter((tree) => existsSync(tree))).toHaveLength(1);
    });

    test("waits for nobody who clears on the machine itself, and clears nothing meanwhile", async () => {
      const { goes, machine } = busyMachine();
      const { of } = machine;
      const go = path.join(of.base, "go");

      await withCleanAgent(machine, async (playing) => {
        const { ask, halfNow, pass, storage, tick } = playing;
        const { list } = await lookedAt(playing);
        await pass(REST_MS);
        holdNpm(machine, go);
        expect(await storage()).toMatchObject({ state: "ready" });
        await tick(SOONEST_HALF_MS);
        expect(await halfNow()).toBeNull();
        const typed = clearIn(of, { list, lines: "npm" });

        await poll(
          () => (existsSync(`${go}-asked`) ? true : undefined),
          200,
          10
        );
        const busy = refusal(409, CLEAN_BUSY);

        expect(await ask(LOOK)).toEqual(busy);
        expect(await ask(clearing(list, "worktrees"))).toEqual(busy);
        await tick(WATCH_MS);
        expect(await halfNow()).toMatchObject({
          storage: { state: "clearing" },
        });

        const input = clearInput({ list, act: "clear", lines: ["worktrees"] });
        const second = await cleanCli(of, ["listed", RUN], undefined, input);

        expect(second).toMatchObject({ code: 1, out: "" });
        expect(second.err).toContain(
          "nothing was cleared: this machine is looking or clearing already"
        );

        expect(existsSync(goes)).toBe(true);
        write(go);
        expect(await typed).toMatchObject({ said: { npm: null } });
      });
    });
  }
);

const signalOf = async (killing: Killing) => {
  const child = Bun.spawn([
    process.execPath,
    path.join(import.meta.dir, "support", "clean-killed.ts"),
    JSON.stringify(killing),
  ]);

  await child.exited;

  return child.signalCode;
};

const afterKill = async () => {
  const { base, goes, home, machine, repo } = busyMachine();
  const { env, t3 } = machine.of;
  const go = path.join(base, "go");

  return await withCleanAgent(machine, async (playing) => {
    const { ask, half, pass, storage, tick } = playing;
    const { list } = await lookedAt(playing);
    await pass(SETTLE_MS);
    const { status } = await ask(clearing(list, "worktrees"));

    const signal = await signalOf({
      base,
      env,
      home,
      t3,
      at: 2,
      bun: "",
      done: "moved",
      main: repo.main,
      tree: goes,
    });

    machine.m.processes = [];
    const killed = { signal, status, isMoved: !existsSync(goes) };

    const asks = [`touch "${go}-asked"`, holdUntil(go), "exit 1"];
    putProgram(machine.of, "npm", asks.join("\n"));
    const before = lookCount(machine);
    await tick(MINUTE_MS);
    await poll(() => (existsSync(`${go}-asked`) ? true : undefined), 200, 10);
    const { runs = [], storage: during } = await half();

    const mended = {
      aside: asideIn(path.dirname(goes)),
      isBack: existsSync(path.join(goes, "a.txt")),
      looks: lookCount(machine) - before,
      run: runs[0]?.status,
      storage: during,
    };

    write(go);
    await pass(MINUTE_MS);
    const after = await storage();
    const listed = await ask(LIST);

    const looked = {
      list: listed.status,
      looks: lookCount(machine) - before,
      storage: after,
    };

    return { killed, looked, mended };
  });
};

describe.skipIf(!canLook)("a clear that is killed", () => {
  let seen: Awaited<ReturnType<typeof afterKill>>;

  beforeAll(async () => {
    seen = await afterKill();
  }, 30_000);

  test("had moved a worktree when it was", () => {
    expect(seen.killed).toEqual({
      isMoved: true,
      signal: "SIGKILL",
      status: 202,
    });
  });

  test("is over for the hub, and the machine puts back what it had moved by itself", () => {
    expect(seen.mended).toMatchObject({
      aside: [],
      isBack: true,
      looks: 1,
      run: "failed",
      storage: {
        last: { run: "a-run", stayedCount: 1 },
        state: "looking",
      },
    });
  });

  test("leaves a machine that has looked again, and rests", () => {
    expect(seen.looked).toMatchObject({
      list: 200,
      looks: 1,
      storage: { last: { run: "a-run" }, state: "ready" },
    });
  });
});

describe("machines and hubs of different builds", () => {
  test("a Mac answers as a machine too old to look does, and its report leaves the rest out", async () => {
    const machine = makeCleanMachine({ platform: "darwin" });

    await withCleanAgent(machine, async ({ ask, half, pass }) => {
      const unknown = refusal(400, "this spoke does not do that");

      expect(await ask(LOOK)).toEqual(unknown);
      expect(await ask(LOOK, "frobnicate")).toEqual(unknown);
      await pass(24 * HOUR_MS);
      expect(lookCount(machine)).toBe(0);
      expect(await half()).not.toHaveProperty("storage");
    });
  });
});
