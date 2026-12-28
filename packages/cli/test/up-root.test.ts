import { describe, expect, test } from "bun:test";
import { readdirSync, readFileSync, rmSync, statSync } from "node:fs";
import path from "node:path";

import { sha256 } from "@devbox/daemon/dial.ts";
import { recordingExit } from "@devbox/machine/host.ts";

import { WITHOUT_ROOT } from "../src/machine/reporting.ts";
import { machineWithRoot, PASTED } from "./support/fake-root.ts";
import type { RootMachine, Typed } from "./support/fake-root.ts";
import type { FakeMachine } from "./support/host.ts";
import { writeRoot } from "./support/proc.ts";
import { devboxInTrouble } from "./support/run.ts";

const NAME = "edge-7";
const QUESTION = "Install devboxd as root?";
const AS_ROOT = [...PASTED, "--root"];

const ADDS =
  "To add that, make a code for edge-7 on the hub's page, and run `DEVBOX_JOIN=<code> devbox up --root`. --ops says what else the hub may do here then";

const filesUnder = (dir: string) =>
  readdirSync(dir, { recursive: true, withFileTypes: true })
    .filter((entry) => entry.isFile())
    .map((entry) => path.join(entry.parentPath, entry.name))
    .toSorted();

const everythingOf = ({ m, hub }: RootMachine) => ({
  files: filesUnder(m.base).map((file) => [
    file,
    readFileSync(file, "utf-8"),
    statSync(file).mode,
  ]),
  units: [...m.units].toSorted(([a], [b]) => a.localeCompare(b)),
  asked: m.requests.length,
  closed: hub.closed.length,
});

const onSpoke = async (
  overrides: Partial<FakeMachine> = {},
  ...more: readonly string[]
) => {
  const f = machineWithRoot(overrides);

  const ran = await f.run([...PASTED, "--no-root", ...more], {
    code: f.hub.makeCode(NAME),
  });

  expect(ran.code).toBe(0);
  expect(f.heardFrom(NAME)).toEqual(["spoke"]);
  expect(f.root.runs).toEqual([]);

  return f;
};

const ON_TAILNET = ["--host", "100.64.0.5"] as const;

const READ_BY_ANOTHER =
  "devboxd cannot take this machine over: the spoke here listens on 100.64.0.5, where a hub on another machine reads it over HTTP";

const t3Of = ({ m }: RootMachine) =>
  ["user:t3code.service", "system:devbox.service"].flatMap((unit) => {
    const state = m.units.get(unit);

    return state === undefined ? [] : [{ unit, ...state }];
  });

const touchesT3 = (argv: readonly string[]) =>
  argv.some((word) => /^(?:t3code|devbox)\.service$/u.test(word)) &&
  argv.some((word) =>
    ["start", "restart", "stop", "disable", "enable"].includes(word)
  );

const expectAllOfIt = (f: RootMachine) => {
  expect(f.heardFrom(NAME)).toEqual(["devboxd"]);
  expect(f.agentRuns()).toBe(true);
  expect(t3Of(f)).toMatchObject([{ active: true, enabled: true }]);
};

const expectDone = async (
  f: RootMachine,
  args: readonly string[],
  code: string
) => {
  const runs = f.root.runs.length;
  const again = await f.run(args, { code });

  expect({ code: again.code, err: again.err }).toMatchObject({ code: 0 });
  expect(again.err).toContain("No changes.");
  expect(f.root.runs).toHaveLength(runs);
  expectAllOfIt(f);
};

const expectFinished = async (
  f: RootMachine,
  args: readonly string[],
  code: string
) => {
  const again = await f.run(args, { code });

  expect({ code: again.code, err: again.err }).toMatchObject({ code: 0 });
  expectAllOfIt(f);
  await expectDone(f, args, code);
};

describe("the hub's command on a machine that is not set up", () => {
  test("asks once, and Enter installs devboxd as root with T3 Code and the agent as the user", async () => {
    const f = machineWithRoot();
    const code = f.hub.makeCode(NAME);
    const ran = await f.run(PASTED, { code, answers: ["\n"] });

    expect({ code: ran.code, err: ran.err }).toMatchObject({ code: 0 });
    expect(ran.err).toContain(
      "devboxd runs as root here, so that https://hub.example.com sees this machine's services, ports and updates. T3 Code and the agents run as agent, not as root"
    );
    expect(ran.err).toContain(
      "It writes /usr/local/bin/devboxd, /etc/devbox, /var/lib/devbox, /var/log/devbox and devboxd.service. The hub may ask it for: workspace\n"
    );
    expect(ran.err.split(QUESTION)).toHaveLength(2);
    expect(ran.err).not.toContain(WITHOUT_ROOT);
    expect(ran.err).not.toContain("has not run devbox up yet");
    expect(ran.err).toContain(
      "devbox up sets up agent's side now, and starts the workspace agent"
    );
    expect(f.root.runs.map(({ argv }) => argv.slice(0, 3))).toEqual([
      ["sudo", "-k", "--preserve-env=DEVBOX_JOIN"],
    ]);
    expect(f.ops()).toEqual(["workspace"]);
    expect(t3Of(f).map(({ unit }) => unit)).toEqual(["user:t3code.service"]);
    expectAllOfIt(f);
    await expectDone(f, PASTED, code);
  });

  test("a no leaves the spoke, and says last what is missing and what adds it", async () => {
    const f = machineWithRoot({ sudo: true });

    const ran = await f.run(PASTED, {
      code: f.hub.makeCode(NAME),
      answers: ["n\n"],
    });

    expect(ran.code).toBe(0);
    expect(f.root.runs).toEqual([]);
    expect(f.heardFrom(NAME)).toEqual(["spoke"]);
    expect(ran.err.trimEnd()).toEndWith(`${WITHOUT_ROOT} ${ADDS}`);
  });

  test("without a terminal it goes on where sudo asks nothing, and says so", async () => {
    const f = machineWithRoot({ sudo: true });
    const code = f.hub.makeCode(NAME);
    const ran = await f.run(PASTED, { code });

    expect({ code: ran.code, err: ran.err }).toMatchObject({ code: 0 });
    expect(ran.err).toContain(
      "no terminal to ask on, and sudo needs no password, so this run installs it. --no-root leaves it out"
    );
    expectAllOfIt(f);
    await expectDone(f, PASTED, code);
  });

  test("without a terminal, and with a sudo that asks for a password, it is the spoke and says so", async () => {
    const f = machineWithRoot();
    const ran = await f.run(PASTED, { code: f.hub.makeCode(NAME) });

    expect(ran.code).toBe(0);
    expect(f.root.runs).toEqual([]);
    expect(f.heardFrom(NAME)).toEqual(["spoke"]);
    expect(ran.err).toContain(`${WITHOUT_ROOT} ${ADDS}`);
  });

  test("install.sh's terminal is asked about root and about nothing else", async () => {
    const named = PASTED.slice(0, PASTED.indexOf("--agents"));
    const f = machineWithRoot({ sudo: true });

    const ran = await f.run([...named, "--apps", "t3", "--no-setup"], {
      code: f.hub.makeCode(NAME),
      answers: ["\n"],
      ask: "root",
    });

    expect({ code: ran.code, err: ran.err }).toMatchObject({ code: 0 });
    expect(ran.asked).toEqual([]);
    expect(ran.err).toContain(QUESTION);
    expectAllOfIt(f);
  });

  test("--root asks nothing on a terminal", async () => {
    const f = machineWithRoot();

    const ran = await f.run(AS_ROOT, {
      code: f.hub.makeCode(NAME),
      answers: [],
    });

    expect({ code: ran.code, err: ran.err }).toMatchObject({ code: 0 });
    expectAllOfIt(f);
  });

  test("--ops is what the hub may ask of it, and the same code with others changes them", async () => {
    const f = machineWithRoot({ sudo: true });
    const code = f.hub.makeCode(NAME);
    const ops = ["--ops", "updates,workspace"];
    const first = await f.run([...AS_ROOT, ...ops], { code });

    expect(first.code).toBe(0);
    expect(f.ops()).toEqual(["updates", "workspace"]);
    await expectDone(f, [...AS_ROOT, ...ops], code);
    await expectDone(f, AS_ROOT, code);

    const other = await f.run([...AS_ROOT, "--ops", "workspace"], { code });

    expect({ code: other.code, err: other.err }).toMatchObject({ code: 0 });
    expect(f.ops()).toEqual(["workspace"]);
    expectAllOfIt(f);
  });
});

const expectStays = async (
  f: RootMachine,
  args: readonly string[],
  given: Typed
) => {
  const ran = await f.run(args, given);

  expect({ code: ran.code, err: ran.err }).toMatchObject({ code: 0 });
  expect(ran.err).not.toContain(QUESTION);
  expect(f.root.runs).toEqual([]);
  expect(f.heardFrom(NAME)).toEqual(["spoke"]);
  expect(ran.err).toContain(`${WITHOUT_ROOT} ${ADDS}`);
};

describe("a machine devboxd cannot run on, without --root", () => {
  test("keeps the spoke, and is told of nothing it could add", async () => {
    const f = machineWithRoot({ systemd: false, sudo: true });
    const ran = await f.run(PASTED, { code: f.hub.makeCode(NAME) });

    expect({ code: ran.code, err: ran.err }).toMatchObject({ code: 0 });
    expect(f.root.runs).toEqual([]);
    expect(ran.err).not.toContain(WITHOUT_ROOT);
  });

  test("as root, hears that the agents run as root, and how to run it as a user", async () => {
    const f = machineWithRoot({ uid: 0, sudo: true });
    const ran = await f.run(PASTED, { code: f.hub.makeCode(NAME) });

    const how =
      "make a user with `adduser dev && adduser dev sudo`, sign in as dev, and run the same command there";

    expect({ code: ran.code, err: ran.err }).toMatchObject({ code: 0 });
    expect(f.root.runs).toEqual([]);
    expect(ran.err).toContain(
      `this is root, so T3 Code and every agent would run as root. To run them as a user, stop this now, ${how}`
    );
    expect(ran.err.trimEnd()).toEndWith(`${WITHOUT_ROOT} To add that, ${how}`);
  });
});

describe("a machine that reports by its spoke", () => {
  test("stays on it without a terminal, with a new code too", async () => {
    const f = await onSpoke({ sudo: true });
    await expectStays(f, ["up"], {});
    await expectStays(f, PASTED, { code: f.hub.makeCode(NAME) });
  });

  test("stays on it on a terminal that gives no new code", async () => {
    const f = await onSpoke({ sudo: true });
    await expectStays(f, ["up"], { answers: [] });
  });

  test("stays on it where another hub may read it, and a person is told so and not asked", async () => {
    const f = await onSpoke({ sudo: true }, ...ON_TAILNET);

    const ran = await f.run(["up"], {
      code: f.hub.makeCode(NAME),
      answers: ["y\n"],
    });

    expect(ran.code).toBe(0);
    expect(ran.err).toContain(READ_BY_ANOTHER);
    expect(ran.err).not.toContain(QUESTION);
    expect(f.root.runs).toEqual([]);
    expect(f.heardFrom(NAME)).toEqual(["spoke"]);
  });

  test("stays on it through a run the hub started, whatever that one has", async () => {
    const f = await onSpoke({ sudo: true });
    const id = "20261211T090000000Z-abcdef";
    const runs = "home/.devbox-logs/runs";
    writeRoot(
      f.m,
      `${runs}/${id}.json`,
      JSON.stringify({ what: "apply", startedAt: "2026-12-11T09:00:00Z" })
    );
    f.m.processes.push({
      pid: 4321,
      argv: recordingExit(
        [...f.m.self, "up"],
        path.join(f.m.home, ".devbox-logs/runs", `${id}.exit`)
      ),
    });
    writeRoot(
      f.m,
      `proc/${f.m.pid}/stat`,
      `${f.m.pid} (bun) S 4321 ${f.m.pid} ${f.m.pid} 0 -1 0\n`
    );
    writeRoot(f.m, "proc/4321/stat", "4321 (bun) S 1 4321 4321 0 -1 0\n");
    await expectStays(f, AS_ROOT, { code: f.hub.makeCode(NAME), answers: [] });
  });

  for (const [how, args, given] of [
    ["--root", ["up", "--root"], {}],
    ["a yes", ["up"], { answers: ["y\n"] }],
  ] as const) {
    test(`moves to devboxd with ${how}, and T3 Code runs on`, async () => {
      const f = await onSpoke({ sudo: true });
      const t3 = t3Of(f);
      const code = f.hub.makeCode(NAME);
      f.m.calls.length = 0;
      const ran = await f.run(args, { ...given, code });

      expect({ code: ran.code, err: ran.err }).toMatchObject({ code: 0 });
      expect(ran.err).not.toContain("No changes.");
      expect(t3Of(f)).toEqual(t3);
      expect(f.m.calls.filter(touchesT3)).toEqual([]);
      expectAllOfIt(f);
      await expectDone(f, args, code);
    });
  }
});

const onDevboxd = async () => {
  const f = machineWithRoot({ sudo: true });
  const ran = await f.run(AS_ROOT, { code: f.hub.makeCode(NAME) });
  expect(ran.code).toBe(0);
  f.root.runs.length = 0;

  return f;
};

describe("a machine devboxd carries", () => {
  for (const args of [["up"], ["up", "--no-root"], ["up", "--root"]]) {
    test(`needs no root for ${args.join(" ")}, and changes nothing`, async () => {
      const f = await onDevboxd();
      const ran = await f.run(args);

      expect({ code: ran.code, err: ran.err }).toMatchObject({ code: 0 });
      expect(ran.err).toContain("No changes.");
      expect(f.root.runs).toEqual([]);
      expectAllOfIt(f);
    });
  }

  test("refuses an op devboxd does not know, and one beside none", async () => {
    const f = await onDevboxd();
    const unknown = await f.run([...PASTED, "--ops", "workspace,upgrade"]);
    const beside = await f.run([...PASTED, "--ops", "none,updates"]);

    expect(unknown.code).toBe(2);
    expect(unknown.err).toContain('devboxd does no "upgrade"');
    expect(beside.code).toBe(2);
    expect(beside.err).toContain("or none alone");
  });

  test("changes no ops without a code, and says what does", async () => {
    const f = await onDevboxd();
    const alone = await f.run(["up", "--ops", "updates"]);
    const named = await f.run([...PASTED, "--ops", "updates"]);

    expect(alone.code).toBe(2);
    expect(alone.err).toContain("`sudo devboxd enroll --ops` changes them");
    expect(named.code).toBe(0);
    expect(named.err).toContain("`sudo devboxd enroll --ops` changes it");
    expect(f.ops()).toEqual(["workspace"]);
  });
});

describe("--root on a machine that cannot", () => {
  const without = (...left: readonly string[]) =>
    AS_ROOT.filter((flag) => !left.some((name) => flag.startsWith(name)));

  const cases: readonly (readonly [
    string,
    () => Promise<RootMachine> | RootMachine,
    readonly string[],
    "no code"?,
  ])[] = [
    [
      "devboxd runs on Linux alone",
      () => machineWithRoot({ platform: "darwin", sudo: true }),
      AS_ROOT,
    ],
    [
      "devboxd needs systemd",
      () => machineWithRoot({ systemd: false, sudo: true }),
      AS_ROOT,
    ],
    [
      "devboxd is built for x86_64 and aarch64 alone",
      () => machineWithRoot({ arch: "riscv64", sudo: true }),
      AS_ROOT,
    ],
    [
      "this is root, and the user devboxd carries is one who is not",
      () => machineWithRoot({ uid: 0, sudo: true }),
      AS_ROOT,
    ],
    [
      "devboxd carries another user of this machine",
      () => {
        const f = machineWithRoot({ sudo: true });
        writeRoot(f.m, "etc/devbox/workspace", "someone-else\n");

        return f;
      },
      AS_ROOT,
    ],
    [
      "devboxd carries a user whose name has only a-z, 0-9, _ and - in it",
      () => {
        const f = machineWithRoot({ sudo: true });
        f.m.host = { ...f.m.host, user: "An.Agent" };

        return f;
      },
      AS_ROOT,
    ],
    [
      "this devbox does not run from a checkout",
      () => {
        const f = machineWithRoot({ sudo: true });
        rmSync(path.join(f.m.home, ".devbox/daemon.sh"));

        return f;
      },
      AS_ROOT,
    ],
    [
      "this run names none",
      () => machineWithRoot({ sudo: true }),
      without("--trust"),
    ],
    [
      "devboxd reports to a hub on Cloudflare alone",
      () => machineWithRoot({ sudo: true }),
      ["up", "--root", "--no-setup"],
      "no code",
    ],
    [
      "this run has none that is not spent",
      () => machineWithRoot({ sudo: true }),
      AS_ROOT,
      "no code",
    ],
    [
      "sudo is not here, or needs a password and has no terminal",
      () => machineWithRoot(),
      AS_ROOT,
    ],
    [
      "sudo is not here, or needs a password and has no terminal",
      async () => await onSpoke(),
      ["up", "--root"],
    ],
    [
      `${READ_BY_ANOTHER}. Nothing changed`,
      async () => await onSpoke({ sudo: true }, ...ON_TAILNET),
      ["up", "--root"],
    ],
  ];

  for (const [i, [says, make, args, noCode]] of cases.entries()) {
    test(`${i + 1}. stops with "${says}" before anything changed`, async () => {
      const f = await make();
      const code = noCode === undefined ? { code: f.hub.makeCode(NAME) } : {};
      const before = everythingOf(f);
      const ran = await f.run(args, code);

      expect(ran.code).not.toBe(0);
      expect(ran.err).toContain(says);
      expect(f.root.runs).toEqual([]);
      expect(everythingOf(f)).toEqual(before);
    });
  }

  test("a code the spoke here spent buys no root", async () => {
    const f = machineWithRoot({ sudo: true });
    const code = f.hub.makeCode(NAME);
    const spoke = await f.run([...PASTED, "--no-root"], { code });
    expect(spoke.code).toBe(0);
    const before = everythingOf(f);
    const ran = await f.run(AS_ROOT, { code });

    expect(ran.code).toBe(1);
    expect(ran.err).toContain("this run has none that is not spent");
    expect(everythingOf(f)).toEqual(before);
  });
});

describe("a run that stops once devboxd's install began", () => {
  test("a wrong password ends it with no spoke in its place, and the same command finishes", async () => {
    const f = machineWithRoot();
    const code = f.hub.makeCode(NAME);
    f.root.password = "wrong";
    const ran = await f.run(PASTED, { code, answers: ["\n"] });

    expect(ran.code).toBe(1);
    expect(ran.err).toContain("sudo: 3 incorrect password attempts");
    expect(ran.err).toContain(
      "run the same command again once that is fixed: it goes on from where this stopped, and spends no code twice"
    );
    expect(f.heardFrom(NAME)).toEqual([]);
    expect(f.m.requests).toEqual([]);

    f.root.password = "right";
    const again = await f.run(PASTED, { code, answers: ["\n"] });

    expect({ code: again.code, err: again.err }).toMatchObject({ code: 0 });
    expectAllOfIt(f);
  });

  for (const args of [["up"], ["up", "--no-root"]]) {
    test(`while no hub hears from devboxd yet, ${args.join(" ")} without the code takes no spoke off`, async () => {
      const f = await onSpoke({ sudo: true });
      writeRoot(f.m, "etc/devbox/workspace", "agent\n");
      const before = everythingOf(f);
      const ran = await f.run(args);

      expect(ran.code).toBe(1);
      expect(ran.err).toContain(
        "devboxd was not installed all the way, and no hub hears from it yet, so this run leaves the spoke as it is"
      );
      expect(everythingOf(f)).toEqual(before);
      expect(f.heardFrom(NAME)).toEqual(["spoke"]);
    });
  }

  const NEW_CODE = "make a new code for this machine on the hub's page";
  const ASKS_HUB = 3;
  const KEEPS_TOKEN = 12;
  const MOST_STEPS = 36;

  for (const { where, args, make, changes } of [
    {
      where: "a new machine",
      args: AS_ROOT,
      make: () => machineWithRoot({ sudo: true }),
      changes: 59,
    },
    {
      where: "a machine with a spoke",
      args: ["up", "--root"],
      make: async () => await onSpoke({ sudo: true }),
      changes: 9,
    },
  ]) {
    const cutAt = async (at: number) => {
      const f = await make();
      const code = f.hub.makeCode(NAME);
      f.root.killAt = at;
      await f.run(args, { code });
      f.root.killAt = null;

      return { f, code };
    };

    const steps = Array.from({ length: MOST_STEPS }, (_, i) => i + 1);

    const isSpent = (at: number) => at > ASKS_HUB && at <= KEEPS_TOKEN;

    for (const at of steps.filter((step) => !isSpent(step))) {
      test(`on ${where}, killed before step ${at} of devboxd's install, is finished by the same command`, async () => {
        const { f, code } = await cutAt(at);
        await expectFinished(f, args, code);
      });
    }

    for (const at of steps.filter(isSpent)) {
      test(`on ${where}, killed before step ${at} of devboxd's install, is finished by the same command with the new code it asks for`, async () => {
        const { f, code } = await cutAt(at);
        const refused = await f.run(args, { code });

        expect(refused.code).toBe(1);
        expect(refused.err).toContain(NEW_CODE);
        await expectFinished(f, args, f.hub.makeCode(NAME));
      });
    }

    for (let at = 1; at <= changes; at += 1) {
      for (const half of [false, true]) {
        test(`on ${where}, killed ${half ? "half way through" : "before"} change ${at} of devbox up itself, is finished by the same command`, async () => {
          const f = await make();
          const code = f.hub.makeCode(NAME);
          const env = { ...f.env, DEVBOX_JOIN: code };
          await devboxInTrouble(f.m, env, args, { how: "kill", at, half });
          await expectFinished(f, args, code);
        });
      }
    }

    test(`on ${where}, has no step and no change past the last ones above`, async () => {
      const f = await make();
      f.root.killAt = MOST_STEPS + 1;

      const ran = await devboxInTrouble(
        f.m,
        { ...f.env, DEVBOX_JOIN: f.hub.makeCode(NAME) },
        args
      );

      expect(ran).toMatchObject({ code: 0, steps: { kill: changes } });
    });
  }
});

describe("the join code", () => {
  test("is in no argument, no output and no file, and only its hash is kept", async () => {
    const f = await onSpoke({ sudo: true });
    const code = f.hub.makeCode(NAME);
    f.root.killAt = 20;

    const cut = await f.run(["up", "--root"], { code });
    f.root.killAt = null;
    const done = await f.run(["up", "--root"], { code });
    expect(done.code).toBe(0);
    expect(f.root.runs.map((ran) => ran.code)).toEqual([code, code]);

    const said = [cut, done].flatMap(({ err, out }) => [err, out]);
    const argv = [...f.m.calls, ...f.root.runs.map((ran) => ran.argv)].flat();

    const files = filesUnder(f.m.base).map((file) => [
      file,
      readFileSync(file, "utf-8"),
    ]);

    expect([...said, ...argv].filter((text) => text.includes(code))).toEqual(
      []
    );
    expect(files.filter(([, text = ""]) => text.includes(code))).toEqual([]);

    const kept = path.join(f.m.home, ".config/devbox/devboxd-asked");
    expect(readFileSync(kept, "utf-8")).toContain(sha256(code));
    expect(statSync(kept).mode & 0o777).toBe(0o600);
  });
});
