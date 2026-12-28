import { beforeAll, describe, expect, test } from "bun:test";
import { mkdirSync, readFileSync, writeFileSync } from "node:fs";
import path from "node:path";

import { publicKeyOf, signRequest } from "@devbox/machine/signed.ts";
import { SpokeAnswer } from "@devbox/machine/vitals.ts";
import { Effect, Schema } from "effect";

import { freePort } from "../src/machine/proxy.ts";
import { endRun, makeMachine, ok } from "./support/host.ts";
import type { FakeMachine } from "./support/host.ts";
import { readJson } from "./support/json.ts";
import { dashedHubKey } from "./support/keys.ts";
import { devbox, killedAt, poll, start, withT3 } from "./support/run.ts";

const OLD = "1".repeat(40);
const NEW = "2".repeat(40);
const HUB_TREE = "3".repeat(40);

const hubKey = dashedHubKey();
const KEY = publicKeyOf(hubKey);

interface Checkout {
  tree: string | null;
  upstream: string | null;
  ran: string[][];
}

const onCode = (overrides: Partial<FakeMachine> = {}) => {
  const m = makeMachine(overrides);
  const checkout = path.join(m.base, "devbox");
  const code: Checkout = { tree: OLD, upstream: null, ran: [] };
  mkdirSync(path.join(checkout, "apps", "hub", "out"), { recursive: true });
  m.host = {
    ...m.host,
    self: ["/opt/bun", path.join(checkout, "packages", "cli", "src", "cli.ts")],
  };
  m.respond = (argv) => {
    if (argv[0] === "git" && argv[1] === "-C" && argv[3] === "rev-parse") {
      if (argv[4] === "HEAD:apps/hub") {
        return ok(`${HUB_TREE}\n`);
      }

      if (argv[4] !== "HEAD:packages" && argv[4] !== "--short") {
        return { code: 128, stdout: "", stderr: "fatal: not a tree" };
      }

      return code.tree === null
        ? { code: 128, stdout: "", stderr: "fatal: not a git repository" }
        : ok(`${code.tree}\n`);
    }

    if (argv[0] === "git" && (argv[3] === "fetch" || argv[3] === "show")) {
      return ok();
    }

    if (argv[0] === "git" && argv[3] === "merge") {
      code.tree = code.upstream ?? code.tree;

      return ok();
    }

    if (
      argv[0] === "/opt/bun" &&
      (argv[1] === "install" || argv[1] === "run")
    ) {
      return ok();
    }

    if (argv[0] === "/opt/bun" && argv[2] === "up") {
      code.ran.push(argv.slice(2));

      return ok();
    }

    if (argv[0] === "systemd-detect-virt") {
      return ok("kvm\n");
    }
  };

  return { m, code };
};

const up = async (m: FakeMachine, ...args: string[]) =>
  await devbox(
    { HOME: m.home, PATH: "/usr/bin:/bin" },
    ["up", ...withT3(args)],
    {
      machine: m,
    }
  );

const userUnit = (m: FakeMachine, unit: string) =>
  path.join(m.home, ".config", "systemd", "user", unit);

const systemUnit = (m: FakeMachine, unit: string) =>
  path.join(m.etc, "systemd", "system", unit);

const byText = (a = "", b = "") => a.localeCompare(b);

const restarts = (m: FakeMachine, from: number) =>
  m.calls
    .slice(from)
    .filter((argv) => argv.includes("restart"))
    .map((argv) => argv.at(-1));

const FLAGS = " --no-env-file --config=/dev/null";

describe("what a unit starts devbox with", () => {
  let said: readonly string[] = [];

  beforeAll(async () => {
    const { m } = onCode({
      userBus: true,
      binaries: new Set(["restic", "sqlite3"]),
    });

    const script = path.join(m.base, "said.ts");
    writeFileSync(script, "console.log(process.env.LEFT, globalThis.LEFT);\n");
    writeFileSync(path.join(m.home, ".env"), "LEFT=env\n");
    writeFileSync(
      path.join(m.home, "bunfig.toml"),
      'preload = ["./left.ts"]\n'
    );
    writeFileSync(
      path.join(m.home, "left.ts"),
      'globalThis.LEFT = "preload";\n'
    );
    m.host = { ...m.host, self: [process.execPath, script] };
    const { respond } = m;
    m.respond = (argv) => (argv[0] === process.execPath ? ok() : respond(argv));
    mkdirSync(path.join(m.home, ".config/devbox/backup"), { recursive: true });
    writeFileSync(
      path.join(m.home, ".config/devbox/backup/env"),
      "RESTIC_REPOSITORY=/srv/restic-repo\nRESTIC_PASSWORD=x\n"
    );

    await up(
      m,
      "--hub",
      "--spoke",
      "--public-url",
      "https://edge-7.example.com"
    );

    const spoke = readFileSync(userUnit(m, "devbox-spoke.service"), "utf-8");
    mkdirSync(path.join(m.etc, "devbox"), { recursive: true });
    writeFileSync(path.join(m.etc, "devbox/workspace"), `${m.host.user}\n`);
    await up(m);

    const units = [
      "devbox.service",
      "devbox-hub.service",
      "devbox-backup.service",
      "devbox-workspace.service",
    ].map((unit) => readFileSync(userUnit(m, unit), "utf-8"));

    const { LEFT: _, ...env } = process.env;

    said = [spoke, ...units].map((unit) => {
      const argv = /^ExecStart=(?<argv>.+)$/mu.exec(unit)?.groups?.argv ?? "";

      return Bun.spawnSync(argv.split(" "), {
        env,
        cwd: m.home,
      }).stdout.toString();
    });
  }, 30_000);

  test("no .env and no bunfig.toml in the home reach it, in any unit", () => {
    expect(said).toEqual(Array.from(said, () => "undefined undefined\n"));
    expect(said).toHaveLength(5);
  });

  test("a machine set up before that gets it at the next devbox up, and T3 Code runs on", async () => {
    const { m } = onCode({ userBus: true });
    const flags = ["--spoke", "--public-url", "https://edge-7.example.com"];
    await up(m, ...flags);

    for (const unit of ["devbox.service", "devbox-spoke.service"]) {
      const file = userUnit(m, unit);
      const text = readFileSync(file, "utf-8");
      expect(text).toContain(FLAGS);
      writeFileSync(file, text.replace(FLAGS, ""));
    }

    const before = m.calls.length;
    const next = await up(m, ...flags);
    expect(next.code).toBe(0);
    expect(next.err).toContain("reloaded devbox.service");
    expect(restarts(m, before)).toEqual(["devbox-spoke.service"]);
    expect(readFileSync(userUnit(m, "devbox.service"), "utf-8")).toContain(
      FLAGS
    );
    expect(
      m.calls.slice(before).filter((argv) => argv.includes("daemon-reload"))
    ).toHaveLength(2);

    const again = await up(m, ...flags);
    expect(again.err).toContain("No changes.");
  });
});

describe("devbox up after new devbox code", () => {
  test("restarts the hub and the spoke under system units, says why, leaves devbox serve and T3 Code running, and then has nothing to do", async () => {
    const { m, code } = onCode({ systemd: true, sudo: true });
    const first = await up(m, "--hub", "--spoke", "--no-setup");
    expect(first.code).toBe(0);
    const serveUnit = readFileSync(systemUnit(m, "devbox.service"), "utf-8");
    expect(serveUnit).not.toContain("DEVBOX_REVISION");

    for (const unit of ["devbox-hub.service", "devbox-spoke.service"]) {
      expect(readFileSync(systemUnit(m, unit), "utf-8")).toContain(
        `Environment=DEVBOX_REVISION=${OLD}\n`
      );
    }

    const same = await up(m, "--hub", "--spoke", "--no-setup");
    expect(same.err).toContain("No changes.");

    code.tree = NEW;
    const before = m.calls.length;
    const updated = await up(m, "--hub", "--spoke", "--no-setup");
    expect(updated.code).toBe(0);
    expect(updated.err).not.toContain("No changes.");
    expect(updated.err).not.toContain("started T3 Code");
    expect(updated.err).toContain(
      "restarted devbox-hub.service, because devbox was updated"
    );
    expect(updated.err).toContain(
      "restarted devbox-spoke.service, because devbox was updated"
    );
    expect(restarts(m, before).toSorted(byText)).toEqual([
      "devbox-hub.service",
      "devbox-spoke.service",
    ]);
    expect(readFileSync(systemUnit(m, "devbox.service"), "utf-8")).toBe(
      serveUnit
    );
    expect(
      readFileSync(systemUnit(m, "devbox-spoke.service"), "utf-8")
    ).toContain(`Environment=DEVBOX_REVISION=${NEW}\n`);

    const after = m.calls.length;
    const again = await up(m, "--hub", "--spoke", "--no-setup");
    expect(again.err).toContain("No changes.");
    expect(restarts(m, after)).toEqual([]);
  });

  test("restarts the hub when the run that wrote its unit was killed before it did", async () => {
    const { m, code } = onCode({ userBus: true });
    const { respond } = m;
    await up(m, "--hub");
    code.tree = NEW;
    m.respond = killedAt((argv) => argv[2] === "daemon-reload", respond);

    await up(m, "--hub").catch(() => null);
    m.respond = respond;
    const before = m.calls.length;
    const next = await up(m, "--hub");
    const again = await up(m, "--hub");

    expect(next.code).toBe(0);
    expect(restarts(m, before)).toEqual(["devbox-hub.service"]);
    expect(again.err).toContain("No changes.");
  });

  test("restarts the hub and the spoke under user units, and leaves T3's own unit alone", async () => {
    const { m, code } = onCode({ userBus: true });
    await up(m, "--hub", "--spoke", "--no-setup");
    const dropIn = userUnit(m, "t3code.service.d/devbox.conf");
    const t3Unit = readFileSync(userUnit(m, "t3code.service"), "utf-8");
    const dropInBefore = readFileSync(dropIn, "utf-8");
    expect(dropInBefore).not.toContain("DEVBOX_REVISION");
    expect(t3Unit).not.toContain("DEVBOX_REVISION");

    code.tree = NEW;
    const before = m.calls.length;
    const updated = await up(m, "--hub", "--spoke", "--no-setup");
    expect(updated.code).toBe(0);
    expect(updated.err).toContain(
      "restarted devbox-hub.service, because devbox was updated"
    );
    expect(updated.err).toContain(
      "restarted devbox-spoke.service, because devbox was updated"
    );
    expect(updated.err).not.toContain("started T3 Code");
    expect(restarts(m, before).toSorted(byText)).toEqual([
      "devbox-hub.service",
      "devbox-spoke.service",
    ]);
    expect(readFileSync(dropIn, "utf-8")).toBe(dropInBefore);
    expect(readFileSync(userUnit(m, "t3code.service"), "utf-8")).toBe(t3Unit);
  });

  test("leaves a detached devbox serve and T3 Code running, and says there are no changes", async () => {
    const { m, code } = onCode();
    const first = await up(m, "--no-setup");
    expect(first.code).toBe(0);
    const [served] = m.detached;

    if (served === undefined) {
      throw new Error("devbox up started no devbox serve");
    }

    code.tree = NEW;
    const updated = await up(m, "--no-setup");
    expect(updated.code).toBe(0);
    expect(updated.err).toContain("No changes.");
    expect(updated.err).not.toContain("started T3 Code");
    expect(m.calls).not.toContainEqual(["<stop>", String(served.pid)]);
    expect(m.detached).toHaveLength(1);
    expect(m.processes.map((p) => p.pid)).toContain(served.pid);
  });

  test("a spoke that an older devbox set up, before units said what code they run, restarts once", async () => {
    const { m, code } = onCode({ userBus: true });
    code.tree = null;
    await up(m, "--spoke", "--no-setup");
    const unit = readFileSync(userUnit(m, "devbox-spoke.service"), "utf-8");
    expect(unit).not.toContain("DEVBOX_REVISION");

    code.tree = NEW;
    const updated = await up(m, "--spoke", "--no-setup");
    expect(updated.err).toContain(
      "restarted devbox-spoke.service, because devbox was updated"
    );
    const again = await up(m, "--spoke", "--no-setup");
    expect(again.err).toContain("No changes.");
  });

  test("when the code's revision cannot be read, it restarts nothing and does not fail", async () => {
    const { m, code } = onCode({ userBus: true });
    code.tree = null;
    const first = await up(m, "--hub", "--spoke", "--no-setup");
    expect(first.code).toBe(0);
    expect(
      readFileSync(userUnit(m, "devbox-spoke.service"), "utf-8")
    ).not.toContain("DEVBOX_REVISION");

    const before = m.calls.length;
    const again = await up(m, "--hub", "--spoke", "--no-setup");
    expect(again.code).toBe(0);
    expect(again.err).toContain("No changes.");
    expect(restarts(m, before)).toEqual([]);
  });

  test("when git stops answering and then answers again, it restarts nothing until the code really changes", async () => {
    const { m, code } = onCode({ systemd: true, sudo: true });
    await up(m, "--hub", "--spoke", "--no-setup");
    const units = ["devbox-hub.service", "devbox-spoke.service"];

    const read = () =>
      units.map((unit) => readFileSync(systemUnit(m, unit), "utf-8"));

    const written = read();

    const quietOn = async (tree: string | null) => {
      code.tree = tree;
      const before = m.calls.length;
      const ran = await up(m, "--hub", "--spoke", "--no-setup");
      expect(ran.code).toBe(0);
      expect(ran.err).toContain("No changes.");
      expect(restarts(m, before)).toEqual([]);
      expect(read()).toEqual(written);
    };

    await quietOn(null);
    await quietOn(OLD);
    await quietOn(null);

    code.tree = NEW;
    const before = m.calls.length;
    const updated = await up(m, "--hub", "--spoke", "--no-setup");
    expect(updated.err).toContain(
      "restarted devbox-hub.service, because devbox was updated"
    );
    expect(updated.err).toContain(
      "restarted devbox-spoke.service, because devbox was updated"
    );
    expect(restarts(m, before).toSorted(byText)).toEqual(units);
  });

  test("new code and a changed flag at once restart the spoke once, and do not say the code alone was why", async () => {
    const { m, code } = onCode({ userBus: true });
    await up(m, "--spoke", "--no-setup");

    code.tree = NEW;
    const before = m.calls.length;
    const updated = await up(m, "--spoke", `--trust=${KEY}`, "--no-setup");
    expect(updated.code).toBe(0);
    expect(updated.err).toContain("enabled devbox-spoke.service on");
    expect(updated.err).not.toContain("because devbox was updated");
    expect(restarts(m, before)).toEqual(["devbox-spoke.service"]);
  });

  test("a stopped hub on new code is started, not said to be restarted", async () => {
    const { m, code } = onCode({ userBus: true });
    await up(m, "--hub", "--no-setup");
    m.units.set("user:devbox-hub.service", { active: false, enabled: true });

    code.tree = NEW;
    const updated = await up(m, "--hub", "--no-setup");
    expect(updated.code).toBe(0);
    expect(updated.err).toContain("enabled devbox-hub.service on");
    expect(updated.err).not.toContain("restarted devbox-hub.service");
    expect(m.units.get("user:devbox-hub.service")?.active).toBe(true);
  });
});

const ChallengeSchema = Schema.Struct({ nonce: Schema.String });

const askUpdate = async (base: string) => {
  const challenge = await fetch(`${base}/api/challenge`);
  const { nonce } = readJson(ChallengeSchema, await challenge.text());
  const signed = signRequest(hubKey, new Date(), nonce, "update", {});

  const response = await fetch(`${base}/api/do`, {
    method: "POST",
    headers: { "content-type": "application/json", ...signed.headers },
    body: signed.body,
  });

  return response.status;
};

const runsOf = async (base: string) => {
  const response = await fetch(`${base}/api/spoke`);

  return Schema.decodeUnknownSync(SpokeAnswer)(await response.text()).runs;
};

const spokeOn = async (m: FakeMachine) => {
  const port = await Effect.runPromise(freePort);

  const spoke = start(
    { HOME: m.home },
    ["spoke", "--port", String(port), `--trust=${KEY}`],
    { machine: m }
  );

  await poll(
    () => (spoke.err().includes("spoke:") ? true : undefined),
    100,
    20
  );

  return { spoke, base: `http://127.0.0.1:${port}` };
};

describe("an update that could not install devbox's new dependencies", () => {
  test("leaves them to the next update, though a devbox up ran in between", async () => {
    const { m, code } = onCode({ userBus: true });
    await up(m, "--no-setup");
    code.upstream = NEW;
    const answers = m.respond;
    let installs = 0;

    m.respond = (argv, env) => {
      if (argv[1] !== "install" || argv[0] !== "/opt/bun") {
        return answers(argv, env);
      }

      installs += 1;

      return { code: installs === 1 ? 1 : 0, stdout: "", stderr: "" };
    };

    const env = { HOME: m.home, PATH: "/usr/bin:/bin" };
    const failed = await devbox(env, ["update"], { machine: m });
    expect(failed.err).toContain("dependencies did not install");
    const between = await up(m, "--no-setup");
    expect(between.code).toBe(0);

    await devbox(env, ["update"], { machine: m });

    expect(installs).toBe(2);
  });
});

describe("an update the hub asks for, on new devbox code", () => {
  test("the run pulls new code, its devbox up restarts the spoke that started it into a unit that keeps KillMode=process, which spares the run, and the next spoke reports how it ended", async () => {
    const { m, code } = onCode({ userBus: true });
    await up(m, "--spoke", `--trust=${KEY}`, "--no-setup");

    const old = await spokeOn(m);
    let run: FakeMachine["detached"][number] | undefined;

    try {
      expect(await askUpdate(old.base)).toBe(202);
      run = m.detached.at(-1);
    } finally {
      await old.spoke.stop();
    }

    if (run === undefined) {
      throw new Error("the spoke started no run");
    }

    const args = run.argv.slice(m.host.self.length);
    expect(args).toEqual(["update"]);
    m.cgroups.set("user:devbox-spoke.service", [run.pid]);

    code.upstream = NEW;
    const env = { HOME: m.home, PATH: "/usr/bin:/bin" };
    const updated = await devbox(env, args, { machine: m });
    expect(updated.code).toBe(0);
    expect(updated.err).toContain(`devbox: updated from ${OLD} to ${NEW}`);

    const [upArgs] = code.ran;

    if (upArgs === undefined) {
      throw new Error("devbox update ran no devbox up");
    }

    const ran = await devbox(env, upArgs, { machine: m });

    expect(ran.code).toBe(0);
    expect(ran.err).toContain(
      "restarted devbox-spoke.service, because devbox was updated"
    );
    expect(
      readFileSync(userUnit(m, "devbox-spoke.service"), "utf-8").split("\n")
    ).toContain("KillMode=process");
    expect(m.processes.map((p) => p.pid)).toContain(run.pid);

    endRun(m, 0, `${updated.err}${ran.err}`);
    const fresh = await spokeOn(m);

    try {
      const [reported] = (await runsOf(fresh.base)) ?? [];
      expect(reported?.what).toBe("update");
      expect(reported?.status).toBe("ok");
      expect(reported?.tail).toContain(
        "✔ restarted devbox-spoke.service, because devbox was updated"
      );
    } finally {
      await fresh.spoke.stop();
    }
  });
});
