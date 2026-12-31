import { beforeAll, describe, expect, test } from "bun:test";
import {
  chmodSync,
  cpSync,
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
import { Effect, FileSystem, Layer, Option } from "effect";

import { runCli } from "../src/cli.ts";
import { write } from "./support/files.ts";
import { makeMachine } from "./support/host.ts";
import type { FakeMachine } from "./support/host.ts";
import {
  capture,
  devbox,
  devboxInTrouble,
  layerFor,
  runWith,
} from "./support/run.ts";

const up = async (m: FakeMachine, ...args: readonly string[]) =>
  await devbox({ HOME: m.home, PATH: "/usr/bin:/bin" }, ["up", ...args], {
    machine: m,
  });

const copyIn = (data: string) => path.join(data, ".local/opt/orca-server");

const NOTHING_ELSE = ["--agents", "none", "--tools", "none"];

describe("devbox up with a new --data", () => {
  test("a herdr the person installed is still theirs, so dropping herdr leaves it", async () => {
    const m = makeMachine({ userBus: true });
    const herdr = path.join(m.home, ".local/bin/herdr");
    const data = path.join(m.base, "volume");
    write(herdr, "my own herdr\n");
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

const NOTE = "my own notes\n";

const filesIn = (dir: string) =>
  readdirSync(dir, { recursive: true, withFileTypes: true })
    .map((entry) => {
      const file = path.join(entry.parentPath, entry.name);
      const { mode, mtimeMs } = lstatSync(file);
      const held = entry.isFile() ? readFileSync(file, "utf-8") : "";
      const led = entry.isSymbolicLink() ? readlinkSync(file) : "";

      return [file, mode, mtimeMs, held, led].join(" ");
    })
    .toSorted((x, y) => x.localeCompare(y));

const paste = (err: string) =>
  Bun.spawnSync([
    "bash",
    "-c",
    (err.match(/^mkdir -p .*$/gmu) ?? []).join("\n"),
  ]).exitCode;

const inOne = async () => {
  const m = makeMachine({ userBus: true });
  const one = path.join(m.base, "it's one");
  const two = path.join(m.base, "two $HOME");
  const notes = path.join(one, ".agents/notes.md");
  write(notes, NOTE);
  write(path.join(one, ".config/gh/hosts.yml"), "github.com: {}\n");
  write(path.join(one, ".config/git/config"), "[user]\n");
  chmodSync(notes, 0o600);
  symlinkSync("notes.md", path.join(one, ".agents/near"));
  await up(m, ...NOTHING_ELSE, "--apps", "orca", "--data", one);

  return { m, notes, one, two };
};

const KEPT = [".agents", ".config/gh", ".config/git"];

const linksOf = (m: FakeMachine) =>
  KEPT.map((name) => readlinkSync(path.join(m.home, name)));

const asideIn = (dir: string) =>
  readdirSync(dir).find((name) => name.startsWith(".agents.devbox-")) ?? "";

describe("a move from one --data to another", () => {
  test("stops before it changes anything while the new one lacks what agents may write to", async () => {
    const { m, one, two } = await inOne();
    const before = filesIn(m.base);
    const units = structuredClone([...m.units]);

    const stopped = await up(m, "--data", two);
    expect(stopped.code).toBe(2);
    expect(stopped.err).toContain(
      `${two} does not have what is in ${KEPT.map((name) => path.join(one, name)).join(", ")} yet`
    );
    expect(stopped.err).toContain("The GitHub login is then in both places");
    expect(filesIn(m.base)).toEqual(before);
    expect([...m.units]).toEqual(units);
  });
});

describe("once the printed commands ran", () => {
  let there: Awaited<ReturnType<typeof inOne>>;
  let moved: Awaited<ReturnType<typeof up>>;
  let back: Awaited<ReturnType<typeof inOne>>;
  let returned: Awaited<ReturnType<typeof up>>;
  let ran: readonly number[] = [];
  let gitIn = "";

  beforeAll(async () => {
    there = await inOne();
    const { m, notes, one, two } = there;
    mkdirSync(path.join(one, ".agents/fixed"), { mode: 0o555 });
    const { err } = await up(m, "--data", two);
    writeFileSync(notes, "newer\n");
    write(path.join(two, ".agents.devbox-part/notes.md"), "cut o");
    ran = [paste(err)];

    m.git.clear();
    const { respond } = m;
    m.respond = (argv) => {
      if (argv[0] === "git" && argv.includes("--add")) {
        gitIn = readlinkSync(path.join(m.home, ".config/git"));
      }

      if (argv.includes("uninstall")) {
        writeFileSync(path.join(m.home, ".agents/late.md"), "late\n");
      }

      return respond(argv);
    };

    moved = await up(m, "--data", two);

    back = await inOne();
    const stopped = await up(back.m, "--data", back.m.home);
    ran = [...ran, stopped.code, paste(stopped.err)];
    returned = await up(back.m, "--data", back.m.home);
  });

  test("the same devbox up goes on, and loses nothing written while it ran", async () => {
    const { m, one, two } = there;
    expect(ran).toEqual([0, 2, 0]);
    expect(moved.code).toBe(0);
    expect(linksOf(m)).toEqual(KEPT.map((name) => path.join(two, name)));
    expect(text(two, ".agents/notes.md")).toBe("newer\n");
    expect(text(one, ".agents/late.md")).toBe("late\n");
    expect(moved.err).toContain(`led to ${one}/.agents, which stays as it is`);
    const again = await up(m);
    expect(again.err).toContain("No changes.");
  });

  test("Git's settings go to the new place", () => {
    expect(gitIn).toBe(path.join(there.two, ".config/git"));
  });

  test("links and modes are as they were, and nothing half copied is left", () => {
    const { two } = there;

    const modes = [".agents/notes.md", ".agents/fixed"].map(
      (name) => lstatSync(path.join(two, name)).mode % 0o1000
    );

    expect(modes).toEqual([0o600, 0o555]);
    expect(readlinkSync(path.join(two, ".agents/near"))).toBe("notes.md");
    expect(
      readdirSync(two).filter((name) => name.startsWith(".agents."))
    ).toEqual([]);
  });

  test("a move back into the home makes them folders there again", () => {
    const { m } = back;
    expect(returned.code).toBe(0);
    expect(
      KEPT.map((name) => lstatSync(path.join(m.home, name)).isDirectory())
    ).toEqual([true, true, true]);
    expect(text(m.home, ".agents/notes.md")).toBe(NOTE);
  });
});

const NEW = "volume";

const killedFirstMove = async (at: number) => {
  const m = makeMachine({ userBus: true });
  const data = path.join(m.base, NEW);
  write(path.join(m.home, ".agents/notes.md"), NOTE);
  await up(m, ...NOTHING);

  await devboxInTrouble(
    m,
    { HOME: m.home, PATH: "/usr/bin:/bin" },
    ["up", "--data", data],
    { at, half: true, how: "kill" }
  );

  return { m, data };
};

describe("the first --data other than the home", () => {
  test("takes ~/.agents along by its name alone, so a file that is open there stays the one", async () => {
    const m = makeMachine({ userBus: true });
    const data = path.join(m.base, NEW);
    const notes = path.join(m.home, ".agents/notes.md");
    write(notes, NOTE);
    mkdirSync(path.join(m.home, ".agents/fixed"), { mode: 0o555 });
    const { ino } = lstatSync(notes);
    const moved = await up(m, ...NOTHING, "--data", data);
    expect(moved.code).toBe(0);
    expect(lstatSync(notes).ino).toBe(ino);
    expect(readlinkSync(path.join(m.home, ".agents"))).toBe(
      path.join(data, ".agents")
    );
  });

  test("stops when that is on another disk, and changes nothing", async () => {
    const m = makeMachine({ userBus: true });
    const data = path.join(m.base, NEW);
    write(path.join(m.home, ".agents/notes.md"), NOTE);
    mkdirSync(data);
    const before = filesIn(m.base);
    const { err, output } = capture();

    const disks = Layer.effect(
      FileSystem.FileSystem,
      Effect.map(FileSystem.FileSystem, (fs) => ({
        ...fs,
        stat: (file) =>
          Effect.map(fs.stat(file), (info) => ({
            ...info,
            dev: file.startsWith(data) ? info.dev + 1n : info.dev,
          })),
      }))
    ).pipe(
      Layer.provideMerge(
        layerFor({ HOME: m.home, PATH: "/usr/bin:/bin" }, output, {
          machine: m,
        })
      )
    );

    const code = await Effect.runPromise(
      runCli(["up", ...NOTHING, "--data", data]).pipe(Effect.provide(disks))
    );

    expect(code).toBe(2);
    expect(err.join("")).toContain(`cp -a '${m.home}/.agents'/. `);
    expect(filesIn(m.base)).toEqual(before);
  });

  test("leaves a folder that is in the way aside, and names it", async () => {
    const m = makeMachine({ userBus: true });
    const data = path.join(m.base, NEW);
    write(path.join(m.home, ".agents/notes.md"), NOTE);
    write(path.join(data, ".agents/notes.md"), "copied\n");
    const moved = await up(m, ...NOTHING, "--data", data);
    expect(text(m.home, ".agents/notes.md")).toBe("copied\n");
    expect(text(m.home, asideIn(m.home), "notes.md")).toBe(NOTE);
    expect(moved.err).toContain(path.join(m.home, asideIn(m.home)));
  });

  test("stops when the folder cannot be renamed after all", async () => {
    const m = makeMachine({ userBus: true });
    const agents = path.join(m.home, ".agents");
    write(path.join(agents, "notes.md"), NOTE);
    chmodSync(agents, 0o555);

    const stopped = await up(m, ...NOTHING, "--data", path.join(m.base, NEW));

    chmodSync(agents, 0o755);
    expect(stopped.code).toBe(2);
    expect(stopped.err).toContain("cp -a");
    expect(text(agents, "notes.md")).toBe(NOTE);
  });

  test.each(Array.from({ length: 16 }, (_, i) => i + 27))(
    "killed at step %i loses nothing, and the next run ends it",
    async (at) => {
      const { m, data } = await killedFirstMove(at);

      const isKept = [m.home, data].some((dir) =>
        existsSync(path.join(dir, ".agents/notes.md"))
      );

      const next = await up(m, "--data", data);
      expect([isKept, next.code]).toEqual([true, 0]);
      expect(text(data, ".agents/notes.md")).toBe(NOTE);
      expect(text(m.home, ".agents/notes.md")).toBe(NOTE);
    }
  );
});

test("a move says what of the old --data is still in use and what did not come along", async () => {
  const m = makeMachine({ userBus: true });
  const [one, two] = places(m);
  const work = path.join(one, "work");
  write(path.join(one, ".claude/history.jsonl"), "{}\n");
  await up(m, ...NOTHING, "--data", one, "--workspace", work);

  const moved = await up(m, "--data", two);
  expect(moved.err).toContain(
    `${one} stays as it is. did not come along: ${one}/.claude. still in use: ${work}`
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
  cpSync(path.join(one, ".agents"), path.join(two, ".agents"), {
    recursive: true,
  });

  await up(m, "--data", two, "--remove", "acme/skills@one");
  expect([...m.skills]).toEqual([]);

  await run(one, "acme/skills@one");
  expect(
    existsSync(path.join(one, ".claude", "skills", "one", "SKILL.md"))
  ).toBe(true);
});

test("a move that T3 Code's own service stops is not recorded, and the next run ends it", async () => {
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

  const ended = await up(m, "--data", two);
  expect(ended.code).toBe(0);
  expect(await recordedData(m)).toBe(two);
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
