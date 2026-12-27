import { describe, expect, test } from "bun:test";
import { mkdirSync, writeFileSync } from "node:fs";
import path from "node:path";

import type { Ran } from "@devbox/machine/host.ts";

import { makeMachine, SELF } from "./support/host.ts";
import { manifestWanting } from "./support/manifest.ts";
import { devbox, devboxInTrouble } from "./support/run.ts";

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

  m.respond = (argv) =>
    argv[0] === "git" && argv[3] === "rev-parse" ? said(`${HEAD}\n`) : ok;

  return { m, mise, up };
};

const said = (stdout: string) => ({ ...ok, stdout }) satisfies Ran;

const HEAD = "4cd7dcc";
const NEXT = "9e1f2ab";
const CHECKOUT = "/opt/devbox";

const DEPS = [
  SELF[0],
  "install",
  "--frozen-lockfile",
  "--production",
  "--filter",
  "devbox",
  "--omit=peer",
  "--silent",
];

const headCalls = ["git", "-C", CHECKOUT, "rev-parse", "--short", "HEAD"];
const fetchCall = ["git", "-C", CHECKOUT, "fetch", "-q"];

const showCall = [
  "git",
  "-C",
  CHECKOUT,
  "show",
  "@{upstream}:packages/cli/package.json",
];

const mergeCall = [
  "git",
  "-C",
  CHECKOUT,
  "merge",
  "-q",
  "--ff-only",
  "@{upstream}",
];

const behind = (m: ReturnType<typeof boxWith>["m"], deps: Ran = ok) => {
  let head = HEAD;

  m.respond = (argv) => {
    if (argv[0] === "git" && argv[3] === "merge") {
      head = NEXT;

      return ok;
    }

    if (argv[0] === "git" && argv[3] === "rev-parse") {
      return said(`${head}\n`);
    }

    return argv[1] === "install" ? deps : ok;
  };
};

describe("devbox update", () => {
  test("updates devbox's own code, mise, its tools, then runs devbox up with the recorded flags", async () => {
    const { m, mise, up } = boxWith();
    behind(m);

    const ran = await devbox({ HOME: m.home }, ["update"], { machine: m });

    expect(ran.code).toBe(0);
    expect(ran.err).toContain(`devbox: updated from ${HEAD} to ${NEXT}`);
    expect(m.calls).toEqual([
      headCalls,
      fetchCall,
      showCall,
      mergeCall,
      headCalls,
      DEPS,
      [mise, "self-update", "--yes"],
      [mise, "upgrade", "--yes"],
      [...SELF, "up", ...up, "--restart"],
    ]);
    expect(ran.err).toContain("pinned versions untouched");
  });

  test("runs devbox up without a hub the machine left while the tools updated", async () => {
    const { m, mise, up } = boxWith();
    const left = up.filter((arg) => arg !== "--spoke");

    m.respond = (argv) => {
      if (argv[0] === mise && argv[1] === "upgrade") {
        writeFileSync(
          path.join(m.home, ".config", "devbox", "machine.json"),
          JSON.stringify({ data: path.join(m.home, "data"), up: left })
        );
      }

      return ok;
    };

    const ran = await devbox({ HOME: m.home }, ["update"], { machine: m });

    expect(ran.code).toBe(0);
    expect(m.calls.at(-1)).toEqual([...SELF, "up", ...left, "--restart"]);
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
    expect(m.calls).toContainEqual([...SELF, "up", ...up, "--restart"]);
  });

  test("skips mise where devbox did not install it, and still runs devbox up", async () => {
    const { m, up } = boxWith({ mise: false });

    const ran = await devbox({ HOME: m.home }, ["update"], { machine: m });

    expect(ran.code).toBe(0);
    expect(m.calls.filter((argv) => argv[0] !== "git")).toEqual([
      [...SELF, "up", ...up, "--restart"],
    ]);
  });

  test("installs nothing for devbox when its code is already current", async () => {
    const { m, up } = boxWith();

    const ran = await devbox({ HOME: m.home }, ["update"], { machine: m });

    expect(ran.code).toBe(0);
    expect(ran.err).toContain(`devbox: ${HEAD} is current`);
    expect(m.calls).not.toContainEqual(DEPS);
    expect(m.calls.at(-1)).toEqual([...SELF, "up", ...up, "--restart"]);
  });

  test.each(["fetch", "merge"])(
    "goes on with the code it has when git %s fails, and says why",
    async (half) => {
      const { m, mise, up } = boxWith();
      m.respond = (argv) => {
        if (argv[3] === half) {
          return {
            code: 128,
            stdout: "",
            stderr: "fatal: Not possible to fast-forward, aborting.\n",
          };
        }

        return argv[3] === "rev-parse" ? said(`${HEAD}\n`) : ok;
      };

      const ran = await devbox({ HOME: m.home }, ["update"], { machine: m });

      expect(ran.code).toBe(0);
      expect(ran.err).toContain(
        `devbox: could not fast-forward ${CHECKOUT}, staying on ${HEAD} (fatal: Not possible to fast-forward, aborting.)`
      );
      expect(m.calls).not.toContainEqual(DEPS);
      expect(m.calls).toContainEqual([mise, "upgrade", "--yes"]);
      expect(m.calls.at(-1)).toEqual([...SELF, "up", ...up, "--restart"]);
    }
  );

  test("goes on with the code it has when git cannot read the checkout, and says why", async () => {
    const { m, up } = boxWith();
    m.respond = (argv) =>
      argv[0] === "git"
        ? { code: 128, stdout: "", stderr: "fatal: not a git repository\n" }
        : ok;

    const ran = await devbox({ HOME: m.home }, ["update"], { machine: m });

    expect(ran.code).toBe(0);
    expect(ran.err).toContain(
      `devbox: git cannot read ${CHECKOUT} (fatal: not a git repository), so its code stays as it is`
    );
    expect(m.calls).not.toContainEqual(fetchCall);
    expect(m.calls.at(-1)).toEqual([...SELF, "up", ...up, "--restart"]);
  });

  test("leaves a compiled devbox's code alone and still updates the rest", async () => {
    const { m, up } = boxWith();
    const compiled = ["/usr/local/bin/devbox"];
    m.host = { ...m.host, self: compiled };

    const ran = await devbox({ HOME: m.home }, ["update"], { machine: m });

    expect(ran.code).toBe(0);
    expect(ran.err).toContain(
      "devbox: not run from a checkout, so its code stays as it is"
    );
    expect(m.calls.some((argv) => argv[0] === "git")).toBe(false);
    expect(m.calls.at(-1)).toEqual([...compiled, "up", ...up, "--restart"]);
  });

  test("stops before mise and devbox up when devbox's new dependencies do not install", async () => {
    const { m } = boxWith();
    behind(m, { code: 1, stdout: "", stderr: "" });

    const ran = await devbox({ HOME: m.home }, ["update"], { machine: m });

    expect(ran.code).not.toBe(0);
    expect(ran.err).toContain(
      `devbox's dependencies did not install after the update to ${NEXT}`
    );
    expect(m.calls.at(-1)).toEqual(DEPS);
  });

  test("refuses code its Bun is too old for before it takes any of it, and goes on once Bun is newer", async () => {
    const { m } = boxWith();
    const pulled: string[] = [];

    const offered = (oldest: string) => {
      behind(m);
      const usual = m.respond;

      m.respond = (argv, env) => {
        if (argv[3] === "show") {
          return said(manifestWanting(oldest));
        }

        if (argv[3] === "merge") {
          pulled.push(oldest);
        }

        return usual(argv, env);
      };
    };

    offered("99.0.0");
    const old = await devbox({ HOME: m.home }, ["update"], { machine: m });
    expect(old.code).toBe(1);
    expect(old.err).toContain("the new devbox needs Bun >=99.0.0");
    expect(old.err).toContain("Nothing changed");
    expect(old.err).toContain("run `bun upgrade`");
    expect(m.calls.at(-1)).toEqual(showCall);

    offered(Bun.version);
    const next = await devbox({ HOME: m.home }, ["update"], { machine: m });
    expect(next.code).toBe(0);
    expect(pulled).toEqual([Bun.version]);
    expect(m.calls).toContainEqual(DEPS);
  });

  test("installs devbox's new dependencies on the next run when the run that pulled them could not", async () => {
    const { m } = boxWith();
    behind(m, { code: 1, stdout: "", stderr: "" });
    await devbox({ HOME: m.home }, ["update"], { machine: m });
    m.respond = (argv) => (argv[3] === "rev-parse" ? said(`${NEXT}\n`) : ok);

    m.calls.length = 0;
    const next = await devbox({ HOME: m.home }, ["update"], { machine: m });
    expect(next.code).toBe(0);
    expect(m.calls).toContainEqual(DEPS);

    m.calls.length = 0;
    await devbox({ HOME: m.home }, ["update"], { machine: m });
    expect(m.calls).not.toContainEqual(DEPS);
  });

  test("runs devbox up on new code with its dependencies, wherever an update before it was killed", async () => {
    const killedAt: (at: number) => Promise<number> = async (at) => {
      const { m } = boxWith();
      const has = { code: HEAD, deps: HEAD };
      const ups: boolean[] = [];

      m.respond = (argv) => {
        if (argv[3] === "merge") {
          has.code = NEXT;
        } else if (argv[1] === "install") {
          has.deps = has.code;
        } else if (argv.includes("up")) {
          ups.push(has.code === has.deps);
        }

        return argv[3] === "rev-parse" ? said(`${has.code}\n`) : ok;
      };

      const { code } = await devboxInTrouble(m, { HOME: m.home }, ["update"], {
        at,
        how: "kill",
        half: false,
      });

      await devbox({ HOME: m.home }, ["update"], { machine: m });
      expect({ at, ups }).toEqual({ at, ups: ups.map(() => true) });
      expect(ups.length).toBeGreaterThan(0);

      return code === null ? 1 + (await killedAt(at + 1)) : 0;
    };

    expect(await killedAt(1)).toBeGreaterThan(5);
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
