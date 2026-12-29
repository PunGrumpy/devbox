import { describe, expect, test } from "bun:test";
import { readFileSync } from "node:fs";
import path from "node:path";

import { usersHere } from "@devbox/daemon/users.ts";
import { APPS } from "@devbox/machine/app-list.ts";

import { machineWithRoot, PASTED } from "./support/fake-root.ts";
import { makeMachine } from "./support/host.ts";
import { devbox, runWith } from "./support/run.ts";

const ROOT = path.join(import.meta.dir, "../../..");

const read = (file: string) => readFileSync(path.join(ROOT, file), "utf-8");

const [, after = ""] = read("docs/machine.md").split(
  "## What a Mac does not have\n"
);

const [section = ""] = after.split("\n## ");

const onMac = async (args: readonly string[]) => {
  const machine = makeMachine({ platform: "darwin" });

  return await devbox({ HOME: machine.home, PATH: "/usr/bin:/bin" }, args, {
    machine,
  });
};

const up = ["up", "--agents", "none"];

const OTHER_APPS = APPS.filter(({ id }) => id !== "t3");

describe("what the docs say a Mac does not have", () => {
  test("names T3 Code, which no service starts again there", async () => {
    const { code, err } = await onMac([...up, "--apps", "t3"]);

    expect(code).toBe(0);
    expect(err).toContain("supervisor: detached process");
    expect(section).toContain("T3 Code");
  });

  test.each(OTHER_APPS.map(({ id, name }) => [name, id] as const))(
    "names %s only when devbox up leaves it out there or does not keep it running",
    async (name, id) => {
      const { code, err } = await onMac([...up, "--apps", id]);

      const isLess = err
        .split("\n")
        .some(
          (line) =>
            /skipped|nothing keeps/u.test(line) &&
            line.toLowerCase().includes(id)
        );

      expect(code).toBe(0);
      expect(section.includes(name)).toBe(isLess);
    }
  );

  test.each([
    ["hub", "devbox hub"],
    ["spoke", "devbox spoke"],
  ])("names the %s, which devbox up does not start there", async (flag, by) => {
    const { err } = await onMac([...up, "--apps", "none", `--${flag}`]);

    expect(err).toContain(`no systemd here, run \`${by}\` yourself`);
    expect(section).toContain(`\`${by}\``);
  });

  test("names devbox clean, which does not run there", async () => {
    const { code, err } = await onMac(["clean", "--json"]);

    expect(code).not.toBe(0);
    expect(err).toContain("devbox cannot look at a Mac yet");
    expect(section).toContain("`devbox clean`");
  });

  test("names devboxd, which does not install there", async () => {
    const { hub, run } = machineWithRoot({ platform: "darwin", sudo: true });

    const { code, err } = await run([...PASTED, "--root"], {
      code: hub.makeCode("edge-7"),
    });

    expect(code).not.toBe(0);
    expect(err).toContain("devboxd runs on Linux alone");
    expect(section).toContain("`devboxd`");
  });

  test("names who can log in, which the hub is not told there", async () => {
    const machine = makeMachine({ platform: "darwin" });

    expect(await runWith(machine, usersHere(machine.home))).toMatchObject({
      value: null,
    });
    expect(section).toContain("Who can log in");
  });
});

test.each([
  "README.md",
  "docs/README.md",
  "docs/agents.md",
  "docs/apps.md",
  "docs/backup.md",
  "docs/clean.md",
  "docs/cloudflare.md",
  "docs/daemon.md",
  "docs/manage-machines.md",
])("%s leads to what a Mac does not have", (page) => {
  expect(read(page)).toContain("machine.md#what-a-mac-does-not-have");
});
