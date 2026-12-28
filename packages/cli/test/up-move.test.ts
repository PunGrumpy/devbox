import { describe, expect, test } from "bun:test";
import {
  chmodSync,
  existsSync,
  lstatSync,
  mkdirSync,
  readdirSync,
  readFileSync,
  readlinkSync,
  symlinkSync,
  writeFileSync,
} from "node:fs";
import path from "node:path";

import { lastSetUp } from "@devbox/machine/config.ts";
import { Option } from "effect";

import { makeMachine } from "./support/host.ts";
import type { FakeMachine } from "./support/host.ts";
import { devbox, devboxInTrouble, runWith } from "./support/run.ts";

const up = async (m: FakeMachine, ...args: readonly string[]) =>
  await devbox({ HOME: m.home, PATH: "/usr/bin:/bin" }, ["up", ...args], {
    machine: m,
  });

const put = (file: string, text: string) => {
  mkdirSync(path.dirname(file), { recursive: true });
  writeFileSync(file, text);
};

const copyIn = (data: string) => path.join(data, ".local/opt/orca-server");

const NOTHING_ELSE = ["--agents", "none", "--tools", "none"];

describe("devbox up with a new --data", () => {
  test("a herdr the person installed is still theirs, so dropping herdr leaves it", async () => {
    const m = makeMachine({ userBus: true });
    const herdr = path.join(m.home, ".local/bin/herdr");
    const data = path.join(m.base, "volume");
    put(herdr, "my own herdr\n");
    await up(m, ...NOTHING_ELSE, "--apps", "herdr");
    await up(m, "--data", data);

    const dropped = await up(m, "--remove", "herdr");
    expect(dropped.code).toBe(0);
    expect(readFileSync(herdr, "utf-8")).toBe("my own herdr\n");
  });

  test("Orca's server runs the copy in the new one, and stops when Orca is dropped on the way", async () => {
    const m = makeMachine({ userBus: true });
    const [one, two] = [path.join(m.base, "one"), path.join(m.base, "two")];
    await up(m, ...NOTHING_ELSE, "--apps", "orca", "--data", one);

    await up(m, "--data", two);
    expect(m.units.get("user:orca-serve.service")?.active).toBe(true);
    expect(existsSync(copyIn(one))).toBe(false);
    expect(existsSync(copyIn(two))).toBe(true);
    expect(
      m.calls.findLast((argv) => argv.join(" ").includes("service install"))
    ).toContain(path.join(copyIn(two), "bin/orca-ide"));

    await up(m, "--data", one, "--remove", "orca");
    expect(m.units.get("user:orca-serve.service")?.active).toBe(false);
    expect(existsSync(copyIn(two))).toBe(false);
  });

  test("nothing moves when an app that is dropped does not come off", async () => {
    const m = makeMachine({ userBus: true });
    await up(m, ...NOTHING_ELSE, "--apps", "orca");
    m.userBus = false;

    const args = ["--data", path.join(m.base, "volume"), "--remove", "orca"];
    const stuck = await up(m, ...args);
    expect(stuck.code).toBe(1);
    expect(stuck.err).toContain(`Orca did not come off ${m.home}`);

    m.userBus = true;
    const again = await up(m, ...args);
    expect(again.code).toBe(0);
    expect(m.units.get("user:orca-serve.service")?.active).toBe(false);
  });
});

const NOTHING = [...NOTHING_ELSE, "--apps", "none"];

const text = (...at: readonly string[]) =>
  readFileSync(path.join(...at), "utf-8");

const places = (m: FakeMachine) =>
  [path.join(m.base, "one"), path.join(m.base, "two")] as const;

const recordedData = async (m: FakeMachine) => {
  const { value } = await runWith(m, lastSetUp(m.home));

  return Option.getOrThrow(value).data;
};

describe("what ~/.agents holds", () => {
  test("comes along to a new --data, links and modes as they were, and stays in the old one", async () => {
    const m = makeMachine({ userBus: true });
    const [one, two] = places(m);
    const agents = path.join(m.home, ".agents");
    put(path.join(agents, "notes.md"), "my own notes\n");
    symlinkSync("notes.md", path.join(agents, "near"));
    symlinkSync(path.join(one, ".agents/notes.md"), path.join(agents, "far"));
    chmodSync(path.join(agents, "notes.md"), 0o600);
    await up(m, ...NOTHING, "--data", one);
    const moved = await up(m, "--data", two);
    expect(moved.err).toContain(`${one} stays as it is`);

    for (const dir of [one, two]) {
      expect(text(dir, ".agents/notes.md")).toBe("my own notes\n");
      expect(readlinkSync(path.join(dir, ".agents/near"))).toBe("notes.md");
    }

    expect(readlinkSync(path.join(two, ".agents/far"))).toBe("notes.md");
    expect(lstatSync(path.join(two, ".agents/notes.md")).mode % 0o1000).toBe(
      0o600
    );
  });

  test("comes back into the home as a folder, and the saved logins do too", async () => {
    const m = makeMachine({ userBus: true });
    const [one, two] = places(m);
    put(path.join(one, ".config/gh/hosts.yml"), "github.com: {}\n");
    put(path.join(one, ".config/git/config"), "[user]\n");
    put(path.join(m.home, ".agents/notes.md"), "my own notes\n");
    await up(m, ...NOTHING, "--data", one);
    await up(m, "--data", two);

    for (const name of [".agents", ".config/gh", ".config/git"]) {
      expect(readlinkSync(path.join(m.home, name))).toBe(path.join(two, name));
    }

    await up(m, "--data", m.home);

    for (const name of [".agents", ".config/gh", ".config/git"]) {
      expect(lstatSync(path.join(m.home, name)).isDirectory()).toBe(true);
    }

    expect(text(m.home, ".agents/notes.md")).toBe("my own notes\n");
    expect(text(m.home, ".config/gh/hosts.yml")).toBe("github.com: {}\n");
    expect(text(m.home, ".config/git/config")).toBe("[user]\n");
  });

  test.each(["two", "home"])(
    "is the newest after a move to %s and back, and the older is said to be aside",
    async (there) => {
      const m = makeMachine({ userBus: true });
      const [one] = places(m);
      const notes = path.join(m.home, ".agents/notes.md");
      put(notes, "older\n");
      await up(m, ...NOTHING, "--data", one);
      await up(m, "--data", path.join(m.base, there));
      writeFileSync(notes, "newer\n");

      const back = await up(m, "--data", one);
      expect(readFileSync(notes, "utf-8")).toBe("newer\n");

      const aside =
        readdirSync(one).find((name) => name.startsWith(".agents.devbox-")) ??
        "";

      expect(text(one, aside, "notes.md")).toBe("older\n");
      expect(back.err).toContain(path.join(one, aside));
    }
  );

  test("leaves out a socket", async () => {
    const m = makeMachine({ userBus: true });
    const [one] = places(m);
    put(path.join(m.home, ".agents/notes.md"), "my own notes\n");

    const server = Bun.listen({
      socket: {
        data: (socket) => {
          socket.end();
        },
      },
      unix: path.join(m.home, ".agents/s"),
    });

    const moved = await up(m, ...NOTHING, "--data", one);
    server.stop();
    expect(moved.code).toBe(0);
    expect(readdirSync(path.join(one, ".agents"))).toEqual(["notes.md"]);
  });

  test("stays when it is a file, which stops the move", async () => {
    const m = makeMachine({ userBus: true });
    const [one] = places(m);
    put(path.join(m.home, ".agents"), "my own notes\n");
    const stopped = await up(m, ...NOTHING, "--data", one);
    expect(stopped.code).toBe(1);
    expect(text(m.home, ".agents")).toBe("my own notes\n");
  });

  test("that cannot be read stops the move before an app comes off, and again", async () => {
    const m = makeMachine({ userBus: true });
    const [one, two] = places(m);
    const secret = path.join(m.home, ".agents/secret.md");
    put(path.join(m.home, ".agents/notes.md"), "my own notes\n");
    put(secret, "mine\n");
    await up(m, ...NOTHING_ELSE, "--apps", "orca", "--data", one);
    chmodSync(secret, 0o000);

    const stopped = await up(m, "--data", two);
    const again = await up(m, "--data", two);
    expect([stopped.code, again.code]).toEqual([1, 1]);
    expect(again.err).toContain("secret.md");
    expect(existsSync(copyIn(one))).toBe(true);
    expect(readlinkSync(path.join(m.home, ".agents"))).toBe(
      path.join(one, ".agents")
    );

    chmodSync(secret, 0o600);
    const moved = await up(m, "--data", two);
    expect(moved.code).toBe(0);
    expect(text(two, ".agents/secret.md")).toBe("mine\n");
  });
});

const NOTES = ["a.md", "b.md", "skills/c/SKILL.md"];

const killedMove = async (from: "home" | "one", at: number) => {
  const m = makeMachine({ userBus: true });
  const [one, two] = places(m);

  for (const name of NOTES) {
    put(path.join(m.home, ".agents", name), `${name}\n`);
  }

  await up(m, ...NOTHING, ...(from === "one" ? ["--data", one] : []));

  const { code } = await devboxInTrouble(
    m,
    { HOME: m.home, PATH: "/usr/bin:/bin" },
    ["up", "--data", two],
    { at, half: true, how: "kill" }
  );

  expect(code).toBeNull();

  return { m, two };
};

const KILLS = Array.from({ length: 36 }, (_, i) => i + 21);

describe.each(["home", "one"] as const)("a move from %s killed", (from) => {
  test.each(KILLS)(
    "at step %i loses no note and is ended by the next run",
    async (at) => {
      const { m, two } = await killedMove(from, at);
      const plain = await up(m);

      for (const name of NOTES) {
        expect(text(m.home, ".agents", name)).toBe(`${name}\n`);
      }

      expect(
        plain.code === 0 ||
          plain.err.includes(`began to move this machine to ${two}`)
      ).toBe(true);

      const next = await up(m, "--data", two);
      expect(next.code).toBe(0);
      expect(readlinkSync(path.join(m.home, ".agents"))).toBe(
        path.join(two, ".agents")
      );
      expect(
        readdirSync(m.home).filter((name) => name.startsWith(".agents."))
      ).toEqual([]);

      for (const name of NOTES) {
        expect(text(two, ".agents", name)).toBe(`${name}\n`);
      }

      const last = await up(m);
      expect(last.err).toContain("No changes.");
    }
  );

  test("is recorded by the last step tried", async () => {
    const { m, two } = await killedMove(from, 56);
    expect(await recordedData(m)).toBe(two);
  });
});

test("a move says what of the old --data is still in use and what did not come along", async () => {
  const m = makeMachine({ userBus: true });
  const [one, two] = places(m);
  const work = path.join(one, "work");
  put(path.join(one, ".claude/history.jsonl"), "{}\n");
  await up(m, ...NOTHING, "--data", one, "--workspace", work);

  const moved = await up(m, "--data", two);
  expect(moved.err).toContain(
    `${one} stays as it is. ${one}/.claude did not come along: Claude Code's login and history. still in use: ${work}`
  );
});

test("a --data that is the last one under another name moves nothing", async () => {
  const m = makeMachine({ userBus: true });
  const [one, alias] = places(m);
  await up(m, ...NOTHING_ELSE, "--apps", "orca,t3", "--data", one);
  symlinkSync(one, alias);

  const same = await up(
    m,
    "--data",
    alias,
    "--base-dir",
    path.join(alias, ".t3")
  );

  expect(same.err).toContain("No changes.");
  expect(await recordedData(m)).toBe(one);

  await up(m, "--data", alias, "--remove", "orca");
  expect(m.units.get("user:orca-serve.service")?.active).toBe(false);
});

test("a skill dropped in the new --data and chosen again back in the old one is added", async () => {
  const m = makeMachine({
    repos: new Map([["acme/skills", ["one"]]]),
    userBus: true,
  });

  const [one, two] = places(m);

  const run = async (data: string, skills: string) =>
    await up(
      m,
      "--agents",
      "claude",
      "--apps",
      "none",
      "--tools",
      "none",
      "--data",
      data,
      "--skills",
      skills
    );

  await run(one, "acme/skills@one");
  expect([...m.skills]).toEqual(["one"]);
  await up(m, "--data", two, "--remove", "acme/skills@one");
  expect([...m.skills]).toEqual([]);

  await run(one, "acme/skills@one");
  expect([...m.skills]).toEqual(["one"]);
});

test("a move that T3 Code's own service stops is not recorded, and no other place is taken until it ended", async () => {
  const m = makeMachine({ userBus: true });
  const [one, two] = places(m);
  await up(m, ...NOTHING_ELSE, "--apps", "t3", "--data", one);
  const { respond } = m;

  m.respond = (argv) =>
    argv.includes("restart") && argv.includes("t3code.service")
      ? { code: 1, stderr: "it failed", stdout: "" }
      : respond(argv);

  const stopped = await up(m, "--data", two);
  expect(stopped.code).toBe(1);
  expect(await recordedData(m)).toBe(one);
  m.respond = respond;

  const elsewhere = await up(m, "--data", path.join(m.base, "three"));
  expect(elsewhere.code).toBe(1);
  expect(elsewhere.err).toContain(`run \`devbox up --data '${two}'\` first`);

  const ended = await up(m, "--data", two);
  expect(ended.code).toBe(0);
  expect(await recordedData(m)).toBe(two);
  const third = await up(m, "--data", path.join(m.base, "three"));
  expect(third.code).toBe(0);
});

test("a --base-dir named as T3 Code is dropped does not keep T3 Code running from the old one", async () => {
  const m = makeMachine({ userBus: true });
  await up(m, ...NOTHING_ELSE, "--apps", "t3");
  expect(m.units.get("user:t3code.service")?.active).toBe(true);

  const dropped = await up(
    m,
    "--remove",
    "t3",
    "--base-dir",
    path.join(m.base, "t3")
  );

  expect(dropped.code).toBe(0);
  expect(dropped.err).toContain("removed T3 Code");
  expect(dropped.err).toContain(
    `kept T3 Code's threads and settings in ${m.home}/.t3`
  );
  expect(m.units.get("user:t3code.service")?.active).toBe(false);
});
