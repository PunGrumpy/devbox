import { describe, expect, test } from "bun:test";
import { existsSync, mkdirSync, readFileSync, writeFileSync } from "node:fs";
import path from "node:path";

import { makeMachine } from "./support/host.ts";
import type { FakeMachine } from "./support/host.ts";
import { devbox } from "./support/run.ts";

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

  test("what ~/.agents holds comes along from the last one, which keeps its own", async () => {
    const m = makeMachine({ userBus: true });
    const [one, two] = [path.join(m.base, "one"), path.join(m.base, "two")];
    put(path.join(m.home, ".agents/notes.md"), "my own notes\n");
    await up(m, ...NOTHING_ELSE, "--apps", "none", "--data", one);
    await up(m, "--data", two);

    for (const dir of [m.home, one, two]) {
      expect(readFileSync(path.join(dir, ".agents/notes.md"), "utf-8")).toBe(
        "my own notes\n"
      );
    }
  });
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
