import { describe, expect, test } from "bun:test";
import { existsSync, mkdirSync, readFileSync, writeFileSync } from "node:fs";
import path from "node:path";

import { Schema } from "effect";

import { APPS } from "../src/machine/app-list.ts";
import { FAKE_CHROME, makeMachine } from "./support/host.ts";
import type { FakeMachine } from "./support/host.ts";
import { readJson } from "./support/json.ts";
import { devbox } from "./support/run.ts";

const APP_LIST = APPS.map((app) => app.id).join(", ");

const REX = "https://pkgs.superlogical.com/rex/install.sh";
const HERDR = "https://herdr.dev/install.sh";
const ORCA = "https://github.com/stablyai/orca/releases/latest/download";

const AppsFile = Schema.Struct({ apps: Schema.Array(Schema.String) });

const MachineRecord = Schema.Struct({ up: Schema.Array(Schema.String) });

const up = async (
  m: FakeMachine,
  args: readonly string[],
  pick?: readonly (readonly string[])[]
) =>
  await devbox(
    { HOME: m.home, PATH: "/usr/bin:/bin" },
    ["up", "--agents", "none", ...args],
    { machine: m, pick }
  );

const appsFile = (m: FakeMachine) =>
  path.join(m.home, ".config/devbox/apps.json");

const savedApps = (m: FakeMachine) =>
  readJson(AppsFile, readFileSync(appsFile(m), "utf-8")).apps;

const saveApps = (m: FakeMachine, apps: readonly string[]) => {
  mkdirSync(path.dirname(appsFile(m)), { recursive: true });
  writeFileSync(appsFile(m), JSON.stringify({ apps }));
};

const recordedUp = (m: FakeMachine) =>
  readJson(
    MachineRecord,
    readFileSync(path.join(m.home, ".config/devbox/machine.json"), "utf-8")
  ).up;

const fetched = (m: FakeMachine, url: string) =>
  m.calls.some((argv) => argv[0] === "curl" && argv.at(-1) === url);

const herdr = (m: FakeMachine) => path.join(m.home, ".local/bin/herdr");

const orcaIde = (m: FakeMachine) =>
  path.join(m.home, ".local/opt/orca-server/bin/orca-ide");

describe("devbox up --apps", () => {
  test("with no flag and nothing saved it sets up T3 Code alone, saves nothing and asks nothing, even on a terminal", async () => {
    const m = makeMachine({ userBus: true });
    const r = await up(m, [], []);
    expect(r.code).toBe(0);
    expect(r.asked).toEqual([]);
    expect(fetched(m, REX) || fetched(m, HERDR)).toBe(false);
    expect(existsSync(appsFile(m))).toBe(false);
    expect(r.err).toContain("t3 (default)");
  });

  test("a list installs those apps and saves them, and the recorded flags name neither --apps nor --rex", async () => {
    const m = makeMachine({ userBus: true });
    const r = await up(m, ["--apps", "t3,herdr,rex"]);
    expect(r.code).toBe(0);
    expect(m.rex.installed).toBe("user");
    expect(existsSync(herdr(m))).toBe(true);
    expect(r.err).toContain(`installed herdr in ${path.dirname(herdr(m))}`);
    expect(savedApps(m)).toEqual(["t3", "rex", "herdr"]);
    expect(recordedUp(m)).not.toContain("--rex");
    expect(recordedUp(m).some((arg) => arg.startsWith("--apps"))).toBe(false);
  });

  test("a later run reads the saved apps and changes nothing", async () => {
    const m = makeMachine({ userBus: true });
    await up(m, ["--apps", "t3,herdr"]);
    const before = m.calls.length;
    const again = await up(m, []);
    expect(again.code).toBe(0);
    expect(again.err).toContain("t3, herdr (saved)");
    expect(again.err).toContain("No changes.");
    expect(m.calls.slice(before)).not.toContainEqual(["curl", "-fsSL", HERDR]);
  });

  test("the flag wins over the saved apps, and the saved apps win over --rex", async () => {
    const m = makeMachine({ userBus: true });
    saveApps(m, ["t3", "herdr"]);
    const r = await up(m, ["--rex"]);
    expect(r.code).toBe(0);
    expect(fetched(m, HERDR)).toBe(true);
    expect(fetched(m, REX)).toBe(false);

    const flagged = await up(m, ["--rex", "--apps", "t3"]);
    expect(flagged.code).toBe(0);
    expect(savedApps(m)).toEqual(["t3"]);
    expect(fetched(m, REX)).toBe(false);
  });

  test("--rex from a machine set up before --apps keeps Rex and saves it, and --apps none then turns it off", async () => {
    const m = makeMachine({ userBus: true });
    const old = await up(m, ["--rex", "--name", "edge-7"]);
    expect(old.code).toBe(0);
    expect(old.err).toContain("t3, rex (rex)");
    expect(m.rex.installed).toBe("user");
    expect(savedApps(m)).toEqual(["t3", "rex"]);

    const replayed = await up(m, recordedUp(m));
    expect(replayed.err).toContain("t3, rex (saved)");

    const before = m.calls.length;
    const off = await up(m, ["--apps", "t3", "--name", "edge-7"]);
    expect(off.code).toBe(0);
    expect(savedApps(m)).toEqual(["t3"]);
    expect(
      m.calls.slice(before).some((argv) => argv[0]?.split("/").at(-1) === "rex")
    ).toBe(false);
    expect(off.err).toContain("stopped Rex Server and its start at boot");
    expect(m.units.get("user:rex.socket")).toEqual({
      active: false,
      enabled: false,
    });
    expect(m.rex.server).toBeNull();
    expect(existsSync(path.join(m.home, ".local/bin/rex"))).toBe(false);
    expect(
      existsSync(path.join(m.home, ".config/systemd/user/rex.service"))
    ).toBe(false);
    expect(
      existsSync(
        path.join(m.home, ".config/systemd/user/rex.service.d/devbox.conf")
      )
    ).toBe(false);

    const again = await up(m, ["--name", "edge-7"]);
    expect(again.err).toContain("No changes.");
  });

  test("unticked, Rex comes off and the Tailscale key devbox keeps for it stays", async () => {
    const m = makeMachine({ userBus: true });
    const key = path.join(m.home, ".config/devbox/rex-tailscale-key");
    mkdirSync(path.dirname(key), { recursive: true });
    writeFileSync(key, "made-up-key");
    await up(m, ["--apps", "t3,rex", "--name", "edge-7"]);

    const r = await up(m, ["--apps", "t3", "--name", "edge-7"]);
    expect(r.code).toBe(0);
    expect(m.rex.server).toBeNull();
    expect(readFileSync(key, "utf-8")).toBe("made-up-key");
    expect(r.err).toContain(
      `kept Rex's Tailscale key in ${key}. \`rm '${key}'\` deletes it`
    );
  });

  test("pick asks once, with the saved apps ticked, and saves the answer", async () => {
    const m = makeMachine({ userBus: true });
    saveApps(m, ["herdr"]);
    const r = await up(m, ["--apps", "pick"], [["herdr", "Orca"]]);
    expect(r.code).toBe(0);
    expect(r.asked).toEqual([
      {
        question: "Which apps should this machine run?",
        choices: [
          { title: "T3 Code", selected: false },
          { title: "Rex Server", selected: false },
          { title: "herdr", selected: true },
          { title: "Orca", selected: false },
          { title: "agent-browser", selected: false },
          { title: "Board", selected: false },
        ],
      },
    ]);
    expect(savedApps(m)).toEqual(["herdr", "orca"]);
  });

  test("pick without a terminal says to name them", async () => {
    const m = makeMachine({ userBus: true });
    const r = await up(m, ["--apps", "pick"]);
    expect(r.code).not.toBe(0);
    expect(r.err).toContain("--apps pick needs a terminal");
    expect(r.err).toContain("--apps rex,herdr");
  });

  test("--help names every app and every agent the flags take", async () => {
    const m = makeMachine({ userBus: true });
    const r = await up(m, ["--help"]);
    expect(r.code).toBe(0);
    expect(r.out).toContain(`pick, none, or a comma list of ${APP_LIST}`);
    expect(r.out).toContain(
      "pick, none, or a comma list of claude, codex, devin, opencode, agy, grok"
    );
    expect(m.calls).toEqual([]);
  });

  test("an unknown app is refused before anything runs", async () => {
    const m = makeMachine({ userBus: true });
    const r = await up(m, ["--apps", "rex,vim"]);
    expect(r.code).not.toBe(0);
    expect(r.err).toContain(
      `Invalid value for flag --apps: "rex,vim". Expected pick, none, or a comma list of ${APP_LIST}. devbox has no app "vim".`
    );
    expect(r.err).not.toContain("Expected:");
    expect(m.calls).toEqual([]);
  });

  test("an app whose installer fails is a failed check, up still succeeds, and the next run tries again", async () => {
    const m = makeMachine({ userBus: true });
    m.brokenInstallers.add("herdr");
    const r = await up(m, ["--apps", "herdr,orca"]);
    expect(r.code).toBe(0);
    expect(r.err).toContain(
      "herdr is not set up. The next devbox up tries again"
    );
    expect(existsSync(orcaIde(m))).toBe(true);

    m.brokenInstallers.delete("herdr");
    const again = await up(m, []);
    expect(again.code).toBe(0);
    expect(existsSync(herdr(m))).toBe(true);
  });

  test("herdr already on PATH is left alone", async () => {
    const m = makeMachine({ userBus: true });
    m.binaries.add("herdr");
    const r = await up(m, ["--apps", "herdr"]);
    expect(r.code).toBe(0);
    expect(fetched(m, HERDR)).toBe(false);
  });

  test("unticked, herdr comes off and the other apps stay", async () => {
    const m = makeMachine({ userBus: true });
    await up(m, ["--apps", "t3,herdr,orca"]);
    const r = await up(m, ["--apps", "t3,orca"]);
    expect(r.code).toBe(0);
    expect(existsSync(herdr(m))).toBe(false);
    expect(r.err).toContain(`removed herdr from ${path.dirname(herdr(m))}`);
    expect(existsSync(orcaIde(m))).toBe(true);
    expect(savedApps(m)).toEqual(["t3", "orca"]);

    const again = await up(m, []);
    expect(again.err).toContain("No changes.");
  });
});

describe("Orca", () => {
  test("unticked, its server stops, its unit goes and its directory is deleted", async () => {
    const m = makeMachine({ userBus: true });
    await up(m, ["--apps", "t3,orca"]);
    const r = await up(m, ["--apps", "t3"]);
    expect(r.code).toBe(0);
    expect(m.units.get("user:orca-serve.service")).toEqual({
      active: false,
      enabled: false,
    });
    expect(existsSync(path.dirname(path.dirname(orcaIde(m))))).toBe(false);
    expect(r.err).toContain(
      "stopped Orca's server and removed orca-serve.service"
    );

    const again = await up(m, []);
    expect(again.err).toContain("No changes.");
  });

  test("unticked, an uninstall Orca refuses is a failed check, and the next run removes it", async () => {
    const m = makeMachine({ userBus: true });
    await up(m, ["--apps", "t3,orca"]);
    m.respond = (argv) =>
      argv.slice(1).join(" ") === "serve service uninstall"
        ? { code: 1, stdout: "", stderr: "orca: busy" }
        : undefined;

    const stuck = await up(m, ["--apps", "t3"]);
    expect(stuck.code).toBe(0);
    expect(stuck.err).toContain(
      "Orca is not removed. The next devbox up tries again"
    );
    expect(stuck.err).toContain("orca: busy");
    expect(existsSync(orcaIde(m))).toBe(true);

    m.respond = () => {};

    const r = await up(m, []);
    expect(r.code).toBe(0);
    expect(existsSync(orcaIde(m))).toBe(false);
  });

  test("a server that is set to start at boot and has stopped is started again", async () => {
    const m = makeMachine({ userBus: true });
    await up(m, ["--apps", "t3,orca"]);
    m.units.set("user:orca-serve.service", { active: false, enabled: true });

    const r = await up(m, []);
    expect(r.code).toBe(0);
    expect(r.err).toContain("started Orca's server, orca-serve.service");
    expect(m.units.get("user:orca-serve.service")).toEqual({
      active: true,
      enabled: true,
    });

    const again = await up(m, []);
    expect(again.err).not.toContain("started Orca's server");
  });

  test("a server that dies as it starts is a failed check, not a change, on every run", async () => {
    const m = makeMachine({ userBus: true });
    await up(m, ["--apps", "t3,orca"]);
    m.units.set("user:orca-serve.service", { active: false, enabled: true });
    m.orcaStays = false;

    const first = await up(m, []);
    const second = await up(m, []);

    for (const r of [first, second]) {
      expect(r.code).toBe(0);
      expect(r.err).not.toContain("started Orca's server");
      expect(r.err).toContain(
        "Orca's server did not stay up: orca-serve.service is inactive right after it started"
      );
      expect(r.err).toContain("journalctl --user -u orca-serve.service");
      expect(r.err).toContain("No changes.");
    }
  });

  test("downloads the server for this machine's arch, checks its sum, unpacks it under <data>, and starts it at boot", async () => {
    const m = makeMachine({ userBus: true, arch: "arm64" });
    const r = await up(m, ["--apps", "t3,orca"]);
    expect(r.code).toBe(0);
    expect(fetched(m, `${ORCA}/orca-server-linux-arm64.tar.gz`)).toBe(true);
    expect(fetched(m, `${ORCA}/orca-server-sha256sums.txt`)).toBe(true);
    expect(existsSync(orcaIde(m))).toBe(true);
    expect(m.calls).toContainEqual([
      orcaIde(m),
      "serve",
      "service",
      "install",
      "--command",
      orcaIde(m),
    ]);
    expect(m.units.get("user:orca-serve.service")).toEqual({
      active: true,
      enabled: true,
    });
    expect(
      m.calls.some(
        (argv) => argv[0] === "sudo" && argv.join(" ").includes("orca")
      )
    ).toBe(false);

    const before = m.calls.length;
    const again = await up(m, []);
    expect(again.err).toContain("No changes.");
    expect(
      m.calls
        .slice(before)
        .some(
          (argv) => argv[0] === "curl" && argv.at(-1)?.startsWith(ORCA) === true
        )
    ).toBe(false);
  });

  test("a tarball that does not match its published sum is never unpacked", async () => {
    const m = makeMachine({ userBus: true, orcaTampered: true });
    const r = await up(m, ["--apps", "orca"]);
    expect(r.code).toBe(0);
    expect(r.err).toContain(
      "orca-server-linux-x64.tar.gz does not match its sum in orca-server-sha256sums.txt"
    );
    expect(m.calls.some((argv) => argv[0] === "tar")).toBe(false);
    expect(existsSync(orcaIde(m))).toBe(false);
  });

  test("a run without XDG_RUNTIME_DIR, as a system unit's process has, reaches the user's manager in /run/user/<uid>", async () => {
    const m = makeMachine({ userBus: true, env: {} });
    const r = await up(m, ["--apps", "orca", "--supervisor", "detached"]);
    expect(r.code).toBe(0);
    expect(r.err).not.toContain("skipped Orca");
    expect(m.units.get("user:orca-serve.service")).toEqual({
      active: true,
      enabled: true,
    });

    const none = makeMachine({ userBus: true, env: {}, runUserDir: false });

    const skipped = await up(none, [
      "--apps",
      "orca",
      "--supervisor",
      "detached",
    ]);

    expect(skipped.err).toContain("skipped Orca: no systemd user manager");
  });

  test("off Linux, or without a systemd user manager, it says why and finishes", async () => {
    const mac = makeMachine({ userBus: true, platform: "darwin" });
    const onMac = await up(mac, ["--apps", "orca"]);
    expect(onMac.code).toBe(0);
    expect(onMac.err).toContain(
      "skipped Orca: devbox sets up its server on Linux, and this is darwin"
    );

    const bare = makeMachine();

    const noBus = await up(bare, [
      "--apps",
      "t3,orca",
      "--supervisor",
      "detached",
    ]);

    expect(noBus.code).toBe(0);
    expect(noBus.err).toContain("skipped Orca: no systemd user manager");
    expect(bare.calls.some((argv) => argv[0] === "curl")).toBe(false);
  });
});

const agentBrowser = (m: FakeMachine) =>
  path.join(m.home, ".local/bin/agent-browser");

const chrome = (m: FakeMachine) =>
  path.join(
    m.home,
    ".agent-browser/browsers",
    FAKE_CHROME,
    "chrome-linux64/chrome"
  );

const npmInstalls = (m: FakeMachine, from = 0) =>
  m.calls
    .slice(from)
    .filter(
      (argv) =>
        argv.includes("install") && argv.at(-1) === "agent-browser@latest"
    );

const chromeInstalls = (m: FakeMachine, from = 0) =>
  m.calls
    .slice(from)
    .filter(
      (argv) =>
        argv[0]?.split("/").at(-1) === "agent-browser" && argv[1] === "install"
    );

const SKILL_ADD = [
  "npx",
  "-y",
  "skills",
  "add",
  "vercel-labs/agent-browser",
  "--global",
  "--yes",
  "--copy",
  "--agent",
];

const skillAdds = (m: FakeMachine, from = 0) =>
  m.calls
    .slice(from)
    .filter((argv) => argv.join(" ").startsWith(SKILL_ADD.join(" ")));

describe("agent-browser", () => {
  test("installs it under <data>/.local with npm and downloads its Chrome without sudo, and a later run changes nothing", async () => {
    const m = makeMachine({ userBus: true });
    const r = await up(m, ["--apps", "t3,agent-browser"]);
    expect(r.code).toBe(0);
    expect(existsSync(agentBrowser(m))).toBe(true);
    expect(existsSync(chrome(m))).toBe(true);
    expect(r.err).toContain(
      `installed agent-browser in ${path.dirname(agentBrowser(m))}`
    );
    expect(
      m.calls.some(
        (argv) => argv[0] === "sudo" && argv.join(" ").includes("agent-browser")
      )
    ).toBe(false);

    const before = m.calls.length;
    const again = await up(m, []);
    expect(again.err).toContain("No changes.");
    expect(npmInstalls(m, before)).toEqual([]);
    expect(chromeInstalls(m, before)).toEqual([]);
  });

  test("on PATH with its Chrome downloaded, it is left alone", async () => {
    const m = makeMachine({ userBus: true });
    m.binaries.add("agent-browser");
    mkdirSync(path.dirname(chrome(m)), { recursive: true });
    writeFileSync(chrome(m), "");
    const r = await up(m, ["--apps", "agent-browser"]);
    expect(r.code).toBe(0);
    expect(npmInstalls(m)).toEqual([]);
    expect(chromeInstalls(m)).toEqual([]);
  });

  test("adds its skill for the chosen agents that take skills, once", async () => {
    const m = makeMachine({ userBus: true });

    const run = async () =>
      await devbox(
        { HOME: m.home, PATH: "/usr/bin:/bin" },
        ["up", "--agents", "claude", "--apps", "agent-browser"],
        { machine: m }
      );

    const first = await run();
    expect(first.code).toBe(0);
    expect(skillAdds(m)).toEqual([[...SKILL_ADD, "claude-code"]]);

    const before = m.calls.length;
    const again = await run();
    expect(again.code).toBe(0);
    expect(skillAdds(m, before)).toEqual([]);
  });

  test("a failed install is a failed check, up still succeeds, and the next run tries again", async () => {
    const m = makeMachine({ userBus: true });
    m.brokenInstallers.add("agent-browser");
    const r = await up(m, ["--apps", "agent-browser"]);
    expect(r.code).toBe(0);
    expect(r.err).toContain(
      "agent-browser is not set up. The next devbox up tries again"
    );

    m.brokenInstallers.delete("agent-browser");
    const again = await up(m, []);
    expect(again.code).toBe(0);
    expect(existsSync(chrome(m))).toBe(true);
  });

  test("on Linux arm64, where this release has no Chrome, up notes it, still adds the skill, and fails no check", async () => {
    const m = makeMachine({ userBus: true, arch: "arm64" });

    const r = await devbox(
      { HOME: m.home, PATH: "/usr/bin:/bin" },
      ["up", "--agents", "claude", "--apps", "agent-browser"],
      { machine: m }
    );

    expect(r.code).toBe(0);
    expect(r.err).toContain(
      "skipped agent-browser's Chrome: this agent-browser release has no Chrome for Testing for Linux arm64. Set AGENT_BROWSER_EXECUTABLE_PATH"
    );
    expect(r.err).not.toContain("agent-browser is not set up");
    expect(skillAdds(m)).toEqual([[...SKILL_ADD, "claude-code"]]);
    expect(existsSync(agentBrowser(m))).toBe(true);
  });

  test("a Chrome download that fails for another reason is a failed check that names it", async () => {
    const m = makeMachine({ userBus: true });
    m.respond = (argv) =>
      argv[0]?.split("/").at(-1) === "agent-browser" && argv[1] === "install"
        ? { code: 1, stdout: "", stderr: "✗ download timed out" }
        : undefined;

    const r = await up(m, ["--apps", "agent-browser"]);
    expect(r.code).toBe(0);
    expect(r.err).toContain(
      "agent-browser is not set up. The next devbox up tries again"
    );
    expect(r.err).toContain("download timed out");
    expect(r.err).not.toContain("skipped agent-browser's Chrome");
  });

  test("unticked, it comes off with its skill and its Chrome, and its own settings stay", async () => {
    const m = makeMachine({ userBus: true });

    const run = async (apps: string) =>
      await devbox(
        { HOME: m.home, PATH: "/usr/bin:/bin" },
        ["up", "--agents", "claude", "--apps", apps],
        { machine: m }
      );

    await run("t3,agent-browser");
    expect(m.skills.has("agent-browser")).toBe(true);
    const settings = path.join(m.home, ".agent-browser/config.json");
    writeFileSync(settings, "{}");

    const r = await run("t3");
    expect(r.code).toBe(0);
    expect(existsSync(agentBrowser(m))).toBe(false);
    expect(existsSync(chrome(m))).toBe(false);
    expect(m.skills.has("agent-browser")).toBe(false);
    expect(readFileSync(settings, "utf-8")).toBe("{}");
    expect(r.err).toContain(
      `kept agent-browser's settings in ${path.dirname(settings)}. \`rm -rf '${path.dirname(settings)}'\` deletes them`
    );

    const again = await run("t3");
    expect(again.err).toContain("No changes.");
  });
});
