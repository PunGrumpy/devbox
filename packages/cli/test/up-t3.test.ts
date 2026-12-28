import { describe, expect, test } from "bun:test";
import {
  existsSync,
  mkdirSync,
  readFileSync,
  rmSync,
  writeFileSync,
} from "node:fs";
import path from "node:path";

import { Schema } from "effect";

import { makeMachine } from "./support/host.ts";
import type { FakeMachine } from "./support/host.ts";
import { readJson } from "./support/json.ts";
import { devbox } from "./support/run.ts";

const AppsFile = Schema.Struct({ apps: Schema.Array(Schema.String) });

const KEPT =
  "T3 Code is one of --apps now. It was here before it was a choice, so this run kept it";

const up = async (
  m: FakeMachine,
  args: readonly string[],
  pick?: readonly (readonly string[])[]
) =>
  await devbox(
    { HOME: m.home, PATH: "/usr/bin:/bin" },
    ["up", "--agents", "none", "--tools", "none", ...args],
    { machine: m, pick }
  );

const configFile = (m: FakeMachine, name: string) =>
  path.join(m.home, ".config/devbox", name);

const listIn = (m: FakeMachine, name: string) =>
  readJson(AppsFile, readFileSync(configFile(m, name), "utf-8")).apps;

const write = (m: FakeMachine, name: string, apps: readonly string[]) => {
  mkdirSync(path.dirname(configFile(m, name)), { recursive: true });
  writeFileSync(configFile(m, name), JSON.stringify({ apps }));
};

const t3Package = (m: FakeMachine) =>
  path.join(m.home, ".local/lib/node_modules/t3/package.json");

const t3Running = (m: FakeMachine) =>
  m.units.get("user:t3code.service")?.active === true;

const KEPT_DEFAULT =
  "devbox sets up no app unless --apps names it now. This machine got T3 Code when it was the default, so this run kept it and saved it in the apps";

const SESSIONS =
  "removed T3 Code, because t3 is not one of --apps here. That ended every agent session on this machine";

const removedT3 = (m: FakeMachine, from: number) =>
  m.calls
    .slice(from)
    .some((argv) => argv.includes("rm") && argv.at(-1) === "t3");

const machineThatChoseT3 = async (m = makeMachine({ userBus: true })) => {
  const first = await up(m, ["--apps", "t3"]);
  expect(first.code).toBe(0);
  expect(t3Running(m)).toBe(true);

  return m;
};

const legacyMachine = async (
  apps: readonly string[],
  installed: "listed" | "absent"
) => {
  const m = await machineThatChoseT3();
  write(m, "apps.json", apps);

  if (installed === "listed") {
    write(m, "installed-apps.json", apps);
  } else {
    rmSync(configFile(m, "installed-apps.json"));
  }

  return m;
};

const machineThatGotT3AsTheDefault = async (
  m = makeMachine({ userBus: true })
) => {
  await machineThatChoseT3(m);
  rmSync(configFile(m, "apps.json"));
  expect(listIn(m, "installed-apps.json")).toEqual(["t3"]);

  return m;
};

const recordedFlags = (m: FakeMachine) =>
  readJson(
    Schema.Struct({ up: Schema.Array(Schema.String) }),
    readFileSync(configFile(m, "machine.json"), "utf-8")
  ).up;

const upWithRecordedFlagsAsUpdateRuns = async (m: FakeMachine) =>
  await devbox(
    { HOME: m.home, PATH: "/usr/bin:/bin" },
    ["up", ...recordedFlags(m)],
    { machine: m }
  );

describe("T3 Code as one of --apps", () => {
  test("a fresh machine that names no apps gets no T3 Code and says so last, and --apps t3 then installs it", async () => {
    const m = makeMachine({ userBus: true });
    const r = await up(m, ["--name", "edge-7"]);
    expect(r.code).toBe(0);
    expect(r.err).toContain("apps        none (default)");
    expect(existsSync(t3Package(m))).toBe(false);
    expect(m.units.has("user:t3code.service")).toBe(false);
    expect(m.probes.filter(({ port }) => port === 3773)).toEqual([]);
    expect(r.err.trim().split("\n").at(-1)).toContain(
      "edge-7 is set up without T3 Code"
    );
    expect(existsSync(configFile(m, "apps.json"))).toBe(false);
    expect(r.err).not.toContain(KEPT_DEFAULT);

    const chosen = await up(m, ["--apps", "t3", "--name", "edge-7"]);
    expect(chosen.code).toBe(0);
    expect(chosen.err).toContain("apps        t3 (flag)");
    expect(existsSync(t3Package(m))).toBe(true);
    expect(t3Running(m)).toBe(true);
    expect(listIn(m, "apps.json")).toEqual(["t3"]);
    expect(listIn(m, "installed-apps.json")).toEqual(["t3"]);
  });

  test("--apps pick on a fresh machine offers T3 Code first, with no app ticked", async () => {
    const m = makeMachine({ userBus: true });
    const r = await up(m, ["--apps", "pick"], [["T3 Code", "herdr"]]);
    expect(r.code).toBe(0);
    expect(r.asked[0]?.question).toBe("Which apps should this machine run?");
    expect(r.asked[0]?.choices[0]).toEqual({
      title: "T3 Code",
      selected: false,
    });
    expect(r.asked[0]?.choices.filter(({ selected }) => selected)).toEqual([]);
    expect(listIn(m, "apps.json")).toEqual(["t3", "herdr"]);
  });

  test("a machine that got T3 Code as the default keeps it and its unit, says why once, and saves t3", async () => {
    const m = await machineThatGotT3AsTheDefault();
    const before = m.calls.length;

    const r = await up(m, ["--name", "edge-7"]);
    expect(r.code).toBe(0);
    expect(r.err).toContain("apps        t3 (default)");
    expect(r.err).toContain(KEPT_DEFAULT);
    expect(r.err).not.toContain(SESSIONS);
    expect(r.err).not.toContain("started T3 Code");
    expect(removedT3(m, before)).toBe(false);
    expect(t3Running(m)).toBe(true);
    expect(listIn(m, "apps.json")).toEqual(["t3"]);

    const again = await up(m, ["--name", "edge-7"]);
    expect(again.code).toBe(0);
    expect(again.err).toContain("apps        t3 (saved)");
    expect(again.err).not.toContain(KEPT_DEFAULT);
    expect(t3Running(m)).toBe(true);
  });

  test("on a machine that got T3 Code as the default, pick ticks it, and --apps none still takes it off", async () => {
    const m = await machineThatGotT3AsTheDefault();
    const picked = await up(m, ["--apps", "pick"], [["T3 Code"]]);
    expect(picked.code).toBe(0);
    expect(picked.asked[0]?.choices[0]).toEqual({
      title: "T3 Code",
      selected: true,
    });

    rmSync(configFile(m, "apps.json"));
    const r = await up(m, ["--apps", "none", "--remove", "t3"]);
    expect(r.code).toBe(0);
    expect(r.err).not.toContain(KEPT_DEFAULT);
    expect(r.err).toContain(SESSIONS);
    expect(existsSync(t3Package(m))).toBe(false);
  });

  for (const [kind, made, notes] of [
    [
      "that chose it with --apps t3",
      async () => await machineThatChoseT3(),
      [],
    ],
    [
      "whose saved list is from before T3 Code was an app",
      async () => await legacyMachine([], "listed"),
      [KEPT],
    ],
    [
      "that got it as the default",
      async () => await machineThatGotT3AsTheDefault(),
      [KEPT_DEFAULT],
    ],
  ] as const) {
    test(`a machine ${kind} keeps T3 Code and its unit through the update the hub starts`, async () => {
      const m = await made();
      const before = m.calls.length;

      const r = await upWithRecordedFlagsAsUpdateRuns(m);
      expect(r.code).toBe(0);
      expect(r.err.split("so this run kept it")).toHaveLength(notes.length + 1);
      expect(
        [KEPT, KEPT_DEFAULT].filter((note) => r.err.includes(note))
      ).toEqual([...notes]);
      expect(r.err).not.toContain(SESSIONS);
      expect(r.err).not.toContain("set up without T3 Code");
      expect(removedT3(m, before)).toBe(false);
      expect(existsSync(t3Package(m))).toBe(true);
      expect(t3Running(m)).toBe(true);
      expect(m.units.get("user:t3code.service")?.enabled).toBe(true);
      expect(listIn(m, "apps.json")).toContain("t3");

      const again = await upWithRecordedFlagsAsUpdateRuns(m);
      expect(again.code).toBe(0);
      expect(again.err).not.toContain("so this run kept it");
      expect(removedT3(m, before)).toBe(false);
      expect(t3Running(m)).toBe(true);
    });
  }

  for (const [what, args, apps] of [
    ["--apps none", ["--apps", "none", "--remove", "rex"], ["rex"]],
    ["--apps rex", ["--apps", "rex"], []],
    ["no flag and a saved list", [], ["rex"]],
  ] as const) {
    test(`a machine that had T3 Code before it was a choice keeps it with ${what}, records it, and says so once`, async () => {
      const m = await legacyMachine(apps, "listed");
      const before = m.calls.length;

      const r = await up(m, [...args, "--name", "edge-7"]);
      expect(r.code).toBe(0);
      expect(r.err).toContain(KEPT);
      expect(r.err).not.toContain("started T3 Code");
      expect(existsSync(t3Package(m))).toBe(true);
      expect(t3Running(m)).toBe(true);
      expect(removedT3(m, before)).toBe(false);
      expect(listIn(m, "apps.json")).toContain("t3");
      expect(listIn(m, "installed-apps.json")).toContain("t3");

      const again = await up(m, ["--name", "edge-7"]);
      expect(again.code).toBe(0);
      expect(again.err).not.toContain(KEPT);
      expect(t3Running(m)).toBe(true);
    });
  }

  test("a machine from before devbox kept a list of what it installed keeps T3 Code too", async () => {
    const m = await legacyMachine([], "absent");
    const r = await up(m, ["--apps", "none"]);
    expect(r.code).toBe(0);
    expect(r.err).toContain(KEPT);
    expect(t3Running(m)).toBe(true);
    expect(listIn(m, "apps.json")).toEqual(["t3"]);
    expect(listIn(m, "installed-apps.json")).toEqual(["t3"]);
  });

  test("on a machine that keeps T3 Code from before, pick ticks it", async () => {
    const m = await legacyMachine(["herdr"], "listed");
    const r = await up(m, ["--apps", "pick"], [["T3 Code", "herdr"]]);
    expect(r.code).toBe(0);
    expect(r.asked[0]?.choices.slice(0, 3)).toEqual([
      { title: "T3 Code", selected: true },
      { title: "Rex Server", selected: false },
      { title: "herdr", selected: true },
    ]);
    expect(r.err).not.toContain(KEPT);
  });
});

const t3Calls = (m: FakeMachine) =>
  m.calls.filter(
    (argv) =>
      argv.some((arg) => arg.startsWith("t3@")) ||
      argv[0]?.split("/").at(-1) === "t3"
  );

describe("a machine without T3 Code", () => {
  test("is set up with nothing of T3 Code: no package, no npm read, no unit, no wait on its port, and the setup still runs", async () => {
    const m = makeMachine({ userBus: true });
    const r = await up(m, ["--apps", "none", "--name", "edge-7"]);
    expect(r.code).toBe(0);
    expect(r.err).toContain("apps        none (flag)");
    expect(t3Calls(m)).toEqual([]);
    expect(existsSync(t3Package(m))).toBe(false);
    expect(m.units.has("user:t3code.service")).toBe(false);
    expect(m.units.has("user:devbox.service")).toBe(false);
    expect(
      existsSync(path.join(m.home, ".config/systemd/user/t3code.service.d"))
    ).toBe(false);
    expect(existsSync(path.join(m.home, ".t3"))).toBe(false);
    expect(m.probes.filter(({ port }) => port === 3773)).toEqual([]);
    expect(r.err).toContain("setup: starting");
    expect(r.err).toContain("Success! edge-7 is set up without T3 Code");
    expect(listIn(m, "installed-apps.json")).toEqual([]);

    const again = await up(m, ["--name", "edge-7"]);
    expect(again.code).toBe(0);
    expect(again.err).toContain("apps        none (saved)");
    expect(again.err).toContain(
      "Success! No changes. edge-7 is set up without T3 Code"
    );
    expect(t3Calls(m)).toEqual([]);
  });

  test("an update the hub starts replays the recorded flags, which name no apps, and T3 Code stays off", async () => {
    const m = makeMachine({ userBus: true });
    await up(m, ["--apps", "none", "--name", "edge-7", "--spoke"]);

    expect(recordedFlags(m).some((arg) => arg.startsWith("--apps"))).toBe(
      false
    );

    const replayed = await upWithRecordedFlagsAsUpdateRuns(m);

    expect(replayed.code).toBe(0);
    expect(replayed.err).toContain("apps        none (saved)");
    expect(replayed.err).toContain("edge-7 is set up without T3 Code");
    expect(t3Calls(m)).toEqual([]);
  });

  test("--no-setup leaves the setup out there too", async () => {
    const m = makeMachine({ userBus: true });
    const r = await up(m, ["--apps", "none", "--no-setup"]);
    expect(r.code).toBe(0);
    expect(r.err).not.toContain("setup: starting");
  });

  test("flags that only mean something with T3 Code do not fail the run, and say what they would have done", async () => {
    const m = makeMachine({ userBus: true });

    const r = await up(m, [
      "--apps",
      "none",
      "--tunnel",
      "--public-url",
      "https://edge-7.example.com",
      "--port",
      "4000",
    ]);

    expect(r.code).toBe(0);
    expect(r.err).toContain(
      "skipped serving T3 Code on https://edge-7.example.com: T3 Code is not one of --apps here"
    );
    expect(r.err).toContain(
      "skipped tunnel: T3 Code is not one of --apps here, so it has nothing to reach"
    );
    expect(m.units.has("user:cloudflared-t3.service")).toBe(false);
    expect(m.probes).toEqual([]);
  });
});

const keptNote = (m: FakeMachine) => {
  const base = path.join(m.home, ".t3");

  return `kept T3 Code's threads and settings in ${base}. \`rm -rf '${base}'\` deletes them`;
};

describe("T3 Code unticked", () => {
  test("--remove t3 takes the public address and the tunnel with it, so T3 Code added back is private", async () => {
    const m = makeMachine({ userBus: true });
    const bin = path.join(m.home, ".local/bin");
    mkdirSync(bin, { recursive: true });
    writeFileSync(path.join(bin, "mise"), "");
    writeFileSync(path.join(bin, "cloudflared"), "");
    mkdirSync(path.join(m.home, ".config/cloudflared"), { recursive: true });
    writeFileSync(path.join(m.home, ".config/cloudflared/token"), "made-up");

    const address = "https://edge-7.example.com";

    const tunnelRuns = () =>
      m.units.get("user:cloudflared-t3.service")?.active === true;

    const first = await up(m, [
      "--apps",
      "t3",
      "--tunnel",
      "--public-url",
      address,
    ]);

    expect(first.code).toBe(0);
    expect(tunnelRuns()).toBe(true);

    const dropped = await up(m, ["--remove", "t3"]);
    expect(dropped.code).toBe(0);
    expect(tunnelRuns()).toBe(false);

    const back = await up(m, ["--apps", "t3"]);
    expect(back.code).toBe(0);
    expect(back.err).toContain("public url  none");
    expect(tunnelRuns()).toBe(false);
  });

  test("where T3 runs its own service, the service, devbox's drop-in and the package go, and the threads stay", async () => {
    const m = makeMachine({ userBus: true });
    await up(m, ["--apps", "t3"]);
    const settings = path.join(m.home, ".t3/userdata/settings.json");
    expect(existsSync(settings)).toBe(true);

    const r = await up(m, [
      "--apps",
      "none",
      "--name",
      "edge-7",
      "--remove",
      "t3",
    ]);

    expect(r.code).toBe(0);
    expect(r.err).toContain(
      `${SESSIONS}: removed t3code.service with \`t3 service uninstall\`, uninstalled t3 0.2.0`
    );
    expect(r.err).toContain(keptNote(m));
    expect(m.units.get("user:t3code.service")?.active).toBe(false);
    expect(
      existsSync(path.join(m.home, ".config/systemd/user/t3code.service"))
    ).toBe(false);
    expect(
      existsSync(
        path.join(m.home, ".config/systemd/user/t3code.service.d/devbox.conf")
      )
    ).toBe(false);
    expect(existsSync(t3Package(m))).toBe(false);
    expect(existsSync(path.join(m.home, ".local/bin/t3"))).toBe(false);
    expect(existsSync(settings)).toBe(true);
    expect(listIn(m, "installed-apps.json")).toEqual([]);
    expect(r.err).toContain("edge-7 is set up without T3 Code");

    const again = await up(m, ["--name", "edge-7"]);
    expect(again.code).toBe(0);
    expect(again.err).toContain("No changes. edge-7 is set up without T3 Code");
    expect(again.err).not.toContain(SESSIONS);
  });

  test("the drop-in of a run whose `t3 service install` failed goes too", async () => {
    const m = makeMachine({ userBus: true });

    const dropIn = path.join(
      m.home,
      ".config/systemd/user/t3code.service.d/devbox.conf"
    );

    m.respond = (argv) =>
      argv.slice(1, 3).join(" ") === "service install"
        ? { code: 1, stdout: "", stderr: "t3: no space left" }
        : undefined;

    const stopped = await up(m, ["--apps", "t3"]);
    expect(stopped.code).toBe(1);
    expect(existsSync(dropIn)).toBe(true);

    m.respond = () => {};

    const r = await up(m, ["--apps", "none", "--remove", "t3"]);
    expect(r.code).toBe(0);
    expect(r.err).toContain(
      `removed ${dropIn}, because t3code.service is not here`
    );
    expect(existsSync(dropIn)).toBe(false);

    const again = await up(m, ["--apps", "none"]);
    expect(again.err).toContain("No changes.");
  });

  test("where devbox runs T3 Code as a system unit, the unit and the package go", async () => {
    const m = makeMachine({ systemd: true, sudo: true });
    await up(m, ["--apps", "t3"]);
    const unit = path.join(m.etc, "systemd/system/devbox.service");
    expect(existsSync(unit)).toBe(true);

    const r = await up(m, ["--apps", "none", "--remove", "t3"]);
    expect(r.code).toBe(0);
    expect(r.err).toContain(
      `${SESSIONS}: removed devbox.service, uninstalled t3 0.2.0`
    );
    expect(existsSync(unit)).toBe(false);
    expect(m.units.get("system:devbox.service")?.active).toBe(false);
    expect(existsSync(t3Package(m))).toBe(false);
  });

  test("where devbox serves T3 Code as a detached process, the process stops and the package goes", async () => {
    const m = makeMachine();
    await up(m, ["--apps", "t3", "--supervisor", "detached"]);
    expect(m.processes.some((p) => p.argv.includes("serve"))).toBe(true);

    const r = await up(m, [
      "--apps",
      "none",
      "--supervisor",
      "detached",
      "--remove",
      "t3",
    ]);

    expect(r.code).toBe(0);
    expect(r.err).toContain(
      `${SESSIONS}: stopped \`devbox serve\`, uninstalled t3 0.2.0`
    );
    expect(m.processes.some((p) => p.argv.includes("serve"))).toBe(false);
    expect(existsSync(t3Package(m))).toBe(false);
  });

  test("a removal that fails is a failed check, up still succeeds, the list keeps t3, and the next run removes it", async () => {
    const m = makeMachine({ userBus: true });
    await up(m, ["--apps", "t3"]);
    m.respond = (argv) =>
      argv[0]?.split("/").at(-1) === "t3" && argv[2] === "uninstall"
        ? { code: 1, stdout: "", stderr: "t3: busy" }
        : undefined;

    const stuck = await up(m, ["--apps", "none", "--remove", "t3"]);
    expect(stuck.code).toBe(0);
    expect(stuck.err).toContain(
      "T3 Code is not removed. The next devbox up tries again"
    );
    expect(stuck.err).toContain("t3: busy");
    expect(stuck.err).not.toContain(SESSIONS);
    expect(listIn(m, "installed-apps.json")).toEqual(["t3"]);
    expect(listIn(m, "apps.json")).toEqual([]);
    expect(existsSync(t3Package(m))).toBe(true);

    m.respond = () => {};

    const r = await up(m, []);
    expect(r.code).toBe(0);
    expect(r.err).not.toContain(KEPT);
    expect(r.err).toContain(SESSIONS);
    expect(existsSync(t3Package(m))).toBe(false);
    expect(listIn(m, "installed-apps.json")).toEqual([]);
  });

  test("on a machine that kept T3 Code from before, the next run whose --apps leaves it out removes it", async () => {
    const m = await legacyMachine(["rex"], "listed");

    const kept = await up(m, [
      "--apps",
      "none",
      "--name",
      "edge-7",
      "--remove",
      "rex",
    ]);

    expect(kept.err).toContain(KEPT);
    expect(t3Running(m)).toBe(true);

    const r = await up(m, [
      "--apps",
      "none",
      "--name",
      "edge-7",
      "--remove",
      "t3",
    ]);

    expect(r.code).toBe(0);
    expect(r.err).not.toContain(KEPT);
    expect(r.err).toContain(SESSIONS);
    expect(existsSync(t3Package(m))).toBe(false);
    expect(listIn(m, "installed-apps.json")).toEqual([]);
  });
});
