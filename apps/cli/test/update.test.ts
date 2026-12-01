import { describe, expect, test } from "bun:test";
import { mkdirSync, writeFileSync } from "node:fs";
import path from "node:path";

import type { Ran } from "../src/machine/host.ts";
import { makeMachine, SELF } from "./support/host.ts";
import { devbox } from "./support/run.ts";

const ok = { code: 0, stdout: "", stderr: "" } satisfies Ran;

const boxWith = (options: { recorded?: boolean; mise?: boolean } = {}) => {
  const m = makeMachine();
  const data = path.join(m.home, "data");
  const mise = path.join(data, ".local", "bin", "mise");
  const up = ["--data", data, "--name", "edge-7", "--spoke"];

  const setUp = {
    data,
    name: "edge-7",
    port: 3773,
    baseDir: path.join(data, ".t3"),
    t3: path.join(data, ".local", "bin", "t3"),
  };

  const record = options.recorded === false ? setUp : { ...setUp, up };

  mkdirSync(path.join(m.home, ".config", "devbox"), { recursive: true });
  writeFileSync(
    path.join(m.home, ".config", "devbox", "machine.json"),
    JSON.stringify(record)
  );

  if (options.mise !== false) {
    mkdirSync(path.dirname(mise), { recursive: true });
    writeFileSync(mise, "");
  }

  m.respond = () => ok;

  return { m, mise, up };
};

describe("devbox update", () => {
  test("updates mise, its tools, then runs devbox up with the recorded flags", async () => {
    const { m, mise, up } = boxWith();

    const ran = await devbox({ HOME: m.home }, ["update"], { machine: m });

    expect(ran.code).toBe(0);
    expect(m.calls).toEqual([
      [mise, "self-update", "--yes"],
      [mise, "upgrade", "--yes"],
      [...SELF, "up", ...up],
    ]);
    expect(ran.err).toContain("pinned versions untouched");
  });

  test("never asks mise to move a tool past its configured version", async () => {
    const { m } = boxWith();

    await devbox({ HOME: m.home }, ["update"], { machine: m });

    expect(m.calls.flat()).not.toContain("--bump");
  });

  test("goes on when mise will not update itself, and says why", async () => {
    const { m, mise, up } = boxWith();
    m.respond = (argv) =>
      argv[1] === "self-update"
        ? { code: 1, stdout: "", stderr: "mise was installed by apt\n" }
        : ok;

    const ran = await devbox({ HOME: m.home }, ["update"], { machine: m });

    expect(ran.code).toBe(0);
    expect(ran.err).toContain("mise was installed by apt");
    expect(m.calls).toContainEqual([mise, "upgrade", "--yes"]);
    expect(m.calls).toContainEqual([...SELF, "up", ...up]);
  });

  test("skips mise where devbox did not install it, and still runs devbox up", async () => {
    const { m, up } = boxWith({ mise: false });

    const ran = await devbox({ HOME: m.home }, ["update"], { machine: m });

    expect(ran.code).toBe(0);
    expect(m.calls).toEqual([[...SELF, "up", ...up]]);
  });

  test("stops before devbox up when a tool fails to upgrade", async () => {
    const { m } = boxWith();
    m.respond = (argv) =>
      argv[1] === "upgrade" ? { code: 1, stdout: "", stderr: "" } : ok;

    const ran = await devbox({ HOME: m.home }, ["update"], { machine: m });

    expect(ran.code).not.toBe(0);
    expect(ran.err).toContain("mise upgrade failed");
    expect(m.calls.some((argv) => argv.includes("up"))).toBe(false);
  });

  test("fails when devbox up ends with an error", async () => {
    const { m } = boxWith();
    m.respond = (argv) =>
      argv.includes("up") ? { code: 3, stdout: "", stderr: "" } : ok;

    const ran = await devbox({ HOME: m.home }, ["update"], { machine: m });

    expect(ran.code).not.toBe(0);
    expect(ran.err).toContain("devbox up ended with status 3");
  });

  test("changes nothing on a machine devbox up never recorded", async () => {
    const { m } = boxWith({ recorded: false });

    const ran = await devbox({ HOME: m.home }, ["update"], { machine: m });

    expect(ran.code).not.toBe(0);
    expect(ran.err).toContain("run `devbox up`");
    expect(m.calls).toEqual([]);
  });
});
