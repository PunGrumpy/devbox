import { describe, expect, test } from "bun:test";
import {
  existsSync,
  mkdirSync,
  readdirSync,
  readFileSync,
  rmSync,
  writeFileSync,
} from "node:fs";
import path from "node:path";

import { APPS } from "@devbox/machine/app-list.ts";
import { Effect, Schema } from "effect";

import { FAKE_CHROME, makeMachine } from "./support/host.ts";
import type { FakeMachine } from "./support/host.ts";
import { readJson } from "./support/json.ts";
import { devbox, killedAt } from "./support/run.ts";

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

const upForClaude = async (m: FakeMachine, apps: string, remove?: string) =>
  await devbox(
    { HOME: m.home, PATH: "/usr/bin:/bin" },
    [
      "up",
      "--agents",
      "claude",
      "--apps",
      apps,
      ...(remove === undefined ? [] : ["--remove", remove]),
    ],
    { machine: m }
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

const CAPY = "https://downloads.capy.ai/stable/dock";

const capy = (m: FakeMachine) => path.join(m.home, ".capy/bin/capy");

const capyUnit = (m: FakeMachine) =>
  path.join(m.home, ".config/systemd/user/capy-dock.service");

const capyCredential = (m: FakeMachine) =>
  path.join(m.home, ".capy/dock/credential.json");

const pairCapy = (m: FakeMachine) => {
  mkdirSync(path.dirname(capyCredential(m)), { recursive: true });
  writeFileSync(capyCredential(m), "{}");
};

const fetches = (m: FakeMachine, url: string) =>
  m.calls.filter((argv) => argv[0] === "curl" && argv.at(-1) === url).length;

describe("devbox up --apps", () => {
  test("with no flag and nothing saved it sets up no app, saves nothing and asks nothing, even on a terminal", async () => {
    const m = makeMachine({ userBus: true });
    const r = await up(m, [], []);
    expect(r.code).toBe(0);
    expect(r.asked).toEqual([]);
    expect(fetched(m, REX) || fetched(m, HERDR)).toBe(false);
    expect(existsSync(appsFile(m))).toBe(false);
    expect(r.err).toContain("apps        none (default)");
    expect(r.err).toContain("is set up without T3 Code");
  });

  test("--rex on a fresh machine sets up Rex alone and saves it", async () => {
    const m = makeMachine({ userBus: true });
    const r = await up(m, ["--rex"]);
    expect(r.code).toBe(0);
    expect(r.err).toContain("apps        rex (rex)");
    expect(m.rex.installed).toBe("user");
    expect(savedApps(m)).toEqual(["rex"]);
    expect(r.err).toContain("is set up without T3 Code");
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

    const flagged = await up(m, ["--rex", "--apps", "t3", "--remove", "herdr"]);
    expect(flagged.code).toBe(0);
    expect(savedApps(m)).toEqual(["t3"]);
    expect(fetched(m, REX)).toBe(false);
  });

  test("--rex from a machine set up before --apps keeps Rex and saves it, and --apps none then turns it off", async () => {
    const m = makeMachine({ userBus: true });
    await up(m, ["--apps", "t3", "--name", "edge-7"]);
    rmSync(appsFile(m));
    rmSync(path.join(m.home, ".config/devbox/installed-apps.json"));
    const old = await up(m, ["--rex", "--name", "edge-7"]);
    expect(old.code).toBe(0);
    expect(old.err).toContain("t3, rex (rex)");
    expect(m.rex.installed).toBe("user");
    expect(savedApps(m)).toEqual(["t3", "rex"]);

    const replayed = await up(m, recordedUp(m));
    expect(replayed.err).toContain("t3, rex (saved)");

    const before = m.calls.length;

    const off = await up(m, [
      "--apps",
      "t3",
      "--name",
      "edge-7",
      "--remove",
      "rex",
    ]);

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

    const r = await up(m, [
      "--apps",
      "t3",
      "--name",
      "edge-7",
      "--remove",
      "rex",
    ]);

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
          { title: "Capy Dock", selected: false },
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
    const r = await up(m, ["--apps", "t3,orca", "--remove", "herdr"]);
    expect(r.code).toBe(0);
    expect(existsSync(herdr(m))).toBe(false);
    expect(r.err).toContain(`removed herdr from ${path.dirname(herdr(m))}`);
    expect(existsSync(orcaIde(m))).toBe(true);
    expect(savedApps(m)).toEqual(["t3", "orca"]);

    const again = await up(m, []);
    expect(again.err).toContain("No changes.");
  });
});

describe("herdr", () => {
  test("one the person installed before devbox stays once dropped", async () => {
    const m = makeMachine({ userBus: true });
    mkdirSync(path.dirname(herdr(m)), { recursive: true });
    writeFileSync(herdr(m), "mine");

    await up(m, ["--apps", "herdr"]);
    await up(m, ["--apps", "none", "--remove", "herdr"]);

    expect(readFileSync(herdr(m), "utf-8")).toBe("mine");
  });
});

const place = (file: string, text = "mine") => {
  mkdirSync(path.dirname(file), { recursive: true });
  writeFileSync(file, text);
};

describe("what the person had before devbox set an app up stays once the app is dropped", () => {
  test("Rex and its server, without devbox's drop-in", async () => {
    const m = makeMachine({ userBus: true });
    const bin = path.join(m.home, ".local/bin/rex");
    const unit = path.join(m.home, ".config/systemd/user/rex.service");
    place(bin);
    place(unit, "[Service]\nExecStart=/usr/bin/rex server run\n");
    m.units.set("user:rex.socket", { active: true, enabled: true });

    await up(m, ["--apps", "rex", "--name", "edge-7"]);

    const r = await up(m, [
      "--apps",
      "none",
      "--name",
      "edge-7",
      "--remove",
      "rex",
    ]);

    expect(r.err).not.toContain("✖");
    expect(readFileSync(bin, "utf-8")).toBe("mine");
    expect(existsSync(unit)).toBe(true);
    expect(existsSync(`${unit}.d/devbox.conf`)).toBe(false);
    expect(m.units.get("user:rex.socket")).toEqual({
      active: true,
      enabled: true,
    });
  });

  test("Rex's program alone, when devbox set its server up", async () => {
    const m = makeMachine({ userBus: true });
    const bin = path.join(m.home, ".local/bin/rex");
    place(bin);
    m.rex.installed = "user";

    await up(m, ["--apps", "rex", "--name", "edge-7"]);
    expect(m.units.get("user:rex.socket")?.enabled).toBe(true);
    await up(m, ["--apps", "none", "--name", "edge-7", "--remove", "rex"]);

    expect(readFileSync(bin, "utf-8")).toBe("mine");
    expect(m.rex.server).toBeNull();
    expect(m.units.get("user:rex.socket")?.enabled).toBe(false);
  });

  test("agent-browser and its Chrome", async () => {
    const m = makeMachine({ userBus: true });
    place(agentBrowser(m));
    place(chrome(m));

    await up(m, ["--apps", "agent-browser"]);
    await up(m, []);
    await up(m, ["--apps", "none", "--remove", "agent-browser"]);

    expect(readFileSync(agentBrowser(m), "utf-8")).toBe("mine");
    expect(readFileSync(chrome(m), "utf-8")).toBe("mine");
    expect(existsSync(path.join(m.home, ".config/devbox/own-apps.json"))).toBe(
      false
    );
  });

  test("Capy Dock and its service", async () => {
    const m = makeMachine({ userBus: true });
    pairCapy(m);
    place(capy(m), m.capyLatest ?? "");
    place(path.join(m.home, ".capy/dock-install/mine"));
    place(capyUnit(m));
    m.units.set("user:capy-dock.service", { active: true, enabled: true });

    await up(m, ["--apps", "capy"]);
    await up(m, ["--apps", "none", "--remove", "capy"]);

    expect(existsSync(capy(m))).toBe(true);
    expect(existsSync(path.join(m.home, ".capy/dock-install/mine"))).toBe(true);
    expect(m.units.get("user:capy-dock.service")).toEqual({
      active: true,
      enabled: true,
    });
  });

  test("an Orca server of the person's own, without devbox's copy", async () => {
    const m = makeMachine({ userBus: true });
    const unit = path.join(m.home, ".config/systemd/user/orca-serve.service");
    place(unit);
    m.units.set("user:orca-serve.service", { active: true, enabled: true });

    await up(m, ["--apps", "orca"]);
    await up(m, ["--apps", "none", "--remove", "orca"]);

    expect(existsSync(orcaIde(m))).toBe(false);
    expect(existsSync(unit)).toBe(true);
    expect(m.units.get("user:orca-serve.service")).toEqual({
      active: true,
      enabled: true,
    });
  });
});

describe("Orca", () => {
  test("unticked, its server stops, its unit goes and its directory is deleted", async () => {
    const m = makeMachine({ userBus: true });
    await up(m, ["--apps", "t3,orca"]);
    const r = await up(m, ["--apps", "t3", "--remove", "orca"]);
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

  test("what a run killed while it unpacked the server left goes in the next run, with Orca ticked or not", async () => {
    const m = makeMachine({ userBus: true });
    const opt = path.dirname(path.dirname(path.dirname(orcaIde(m))));

    const killedUnpacking = async () => {
      const killed = Promise.withResolvers<null>();

      const host: FakeMachine["host"] = {
        ...m.host,
        run: (argv, options) =>
          argv[0] === "tar"
            ? Effect.andThen(
                Effect.sync(() => {
                  killed.resolve(null);
                }),
                Effect.never
              )
            : m.host.run(argv, options),
      };

      await Promise.race([
        up({ ...m, host }, ["--apps", "t3,orca"]),
        killed.promise,
      ]);
    };

    await killedUnpacking();
    expect(readdirSync(opt)).toHaveLength(1);
    await up(m, ["--apps", "t3", "--remove", "orca"]);
    expect(readdirSync(opt)).toEqual([]);

    await killedUnpacking();
    await up(m, ["--apps", "t3,orca"]);
    expect(readdirSync(opt)).toEqual(["orca-server"]);
  });

  test("unticked, an uninstall Orca refuses is a failed check, and the next run removes it", async () => {
    const m = makeMachine({ userBus: true });
    await up(m, ["--apps", "t3,orca"]);
    m.respond = (argv) =>
      argv.slice(1).join(" ") === "serve service uninstall"
        ? { code: 1, stdout: "", stderr: "orca: busy" }
        : undefined;

    const stuck = await up(m, ["--apps", "t3", "--remove", "orca"]);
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

  test("unticked after a run that added its skill and failed right there, the skill comes off too", async () => {
    const m = makeMachine({ userBus: true });

    m.respond = (argv) => {
      if (argv[0] !== "npx" || argv[3] !== "add") {
        return;
      }

      m.skills.add("agent-browser");

      return { code: 1, stdout: "", stderr: "skills: connection reset" };
    };

    const stopped = await upForClaude(m, "t3,agent-browser");
    expect(stopped.err).toContain("skills: connection reset");
    expect(m.skills.has("agent-browser")).toBe(true);
    m.respond = () => {};

    await upForClaude(m, "t3", "agent-browser");
    expect(m.skills.has("agent-browser")).toBe(false);
  });

  test("ticked again after a run that took its skill off and failed right there, the skill goes back on", async () => {
    const m = makeMachine({ userBus: true });
    await upForClaude(m, "t3,agent-browser");
    m.respond = (argv) => {
      if (argv[0] !== "npx" || argv[3] !== "remove") {
        return;
      }

      m.skills.delete("agent-browser");

      return { code: 1, stdout: "", stderr: "skills: lock held" };
    };

    const stopped = await upForClaude(m, "t3", "agent-browser");
    expect(stopped.err).toContain("skills: lock held");
    expect(m.skills.has("agent-browser")).toBe(false);
    m.respond = () => {};

    await upForClaude(m, "t3,agent-browser");
    expect(m.skills.has("agent-browser")).toBe(true);
  });

  test("unticked, it comes off with its skill and its Chrome, and its own settings stay", async () => {
    const m = makeMachine({ userBus: true });

    await upForClaude(m, "t3,agent-browser");
    expect(m.skills.has("agent-browser")).toBe(true);
    const settings = path.join(m.home, ".agent-browser/config.json");
    writeFileSync(settings, "{}");

    const r = await upForClaude(m, "t3", "agent-browser");
    expect(r.code).toBe(0);
    expect(existsSync(agentBrowser(m))).toBe(false);
    expect(existsSync(chrome(m))).toBe(false);
    expect(m.skills.has("agent-browser")).toBe(false);
    expect(readFileSync(settings, "utf-8")).toBe("{}");
    expect(r.err).toContain(
      `kept agent-browser's settings in ${path.dirname(settings)}. \`rm -rf '${path.dirname(settings)}'\` deletes them`
    );

    const again = await upForClaude(m, "t3");
    expect(again.err).toContain("No changes.");
  });
});

const restartsCapy = (argv: readonly string[]) =>
  argv.join(" ") === "systemctl --user restart capy-dock.service";

describe("Capy Dock", () => {
  test("on a machine that is not paired yet, the dock is installed, no service starts, and a note says what to run", async () => {
    const m = makeMachine({ userBus: true });
    const r = await up(m, ["--apps", "t3,capy"]);
    expect(r.code).toBe(0);
    expect(m.calls).toContainEqual(["sh", "-s", "--", "--no-modify-path"]);
    expect(r.err).toContain(
      `installed Capy Dock 0.11.0 in ${path.join(m.home, ".capy")}`
    );
    expect(r.err).toContain("this machine is not paired with Capy yet");
    expect(r.err).toContain(`'${capy(m)}' dock`);
    expect(r.err).not.toContain("Capy Dock is not set up");
    expect(existsSync(capyUnit(m))).toBe(false);
    expect(savedApps(m)).toEqual(["t3", "capy"]);

    const again = await up(m, []);
    expect(again.code).toBe(0);
    expect(again.err).toContain("No changes.");
    expect(again.err).toContain("this machine is not paired with Capy yet");
    expect(fetches(m, `${CAPY}/install.sh`)).toBe(1);
  });

  test("once the machine is paired, the next up has Capy install its service, and the run after changes nothing", async () => {
    const m = makeMachine({ userBus: true });
    await up(m, ["--apps", "t3,capy"]);
    pairCapy(m);

    const r = await up(m, []);
    expect(r.code).toBe(0);
    expect(r.err).toContain(
      "set Capy Dock to start at boot as capy-dock.service"
    );
    expect(r.err).not.toContain("not paired");
    expect(m.calls).toContainEqual([capy(m), "dock", "service", "install"]);
    expect(m.units.get("user:capy-dock.service")).toEqual({
      active: true,
      enabled: true,
    });

    const before = m.calls.length;
    const again = await up(m, []);
    expect(again.err).toContain("No changes.");
    expect(m.calls.slice(before).some((argv) => argv.includes("service"))).toBe(
      false
    );
  });

  test("a service that is enabled and has stopped is started again by Capy", async () => {
    const m = makeMachine({ userBus: true });
    pairCapy(m);
    await up(m, ["--apps", "t3,capy"]);
    m.units.set("user:capy-dock.service", { active: false, enabled: true });

    const r = await up(m, []);
    expect(r.code).toBe(0);
    expect(m.units.get("user:capy-dock.service")).toEqual({
      active: true,
      enabled: true,
    });
  });

  test("when Capy publishes another version, up runs the installer again and restarts the service", async () => {
    const m = makeMachine({ userBus: true });
    pairCapy(m);
    await up(m, ["--apps", "t3,capy"]);
    m.capyLatest = "0.12.0";

    const r = await up(m, []);
    expect(r.code).toBe(0);
    expect(r.err).toContain("updated Capy Dock from 0.11.0 to 0.12.0");
    expect(r.err).toContain("restarted capy-dock.service on the new Capy Dock");
    expect(m.calls).toContainEqual([
      "systemctl",
      "--user",
      "restart",
      "capy-dock.service",
    ]);
    expect(fetches(m, `${CAPY}/install.sh`)).toBe(2);

    const again = await up(m, []);
    expect(again.err).toContain("No changes.");
  });

  test("a run killed after it updated the dock leaves the restart to the next run", async () => {
    const m = makeMachine({ userBus: true });
    pairCapy(m);
    await up(m, ["--apps", "t3,capy"]);
    m.capyLatest = "0.12.0";
    m.respond = killedAt(restartsCapy);
    await up(m, []).catch(() => null);
    m.respond = () => {};

    const before = m.calls.length;
    await up(m, []);
    const again = await up(m, []);

    expect(m.calls.slice(before).filter(restartsCapy)).toHaveLength(1);
    expect(again.err).toContain("No changes.");
  });

  test.each(["show-environment", "is-active capy-dock.service"])(
    "an updated dock is restarted though `systemctl --user %s` failed once after the update",
    async (asks) => {
      const m = makeMachine({ userBus: true });
      pairCapy(m);
      await up(m, ["--apps", "t3,capy"]);
      m.capyLatest = "0.12.0";
      let updated = false;
      let failed = false;

      m.respond = (argv) => {
        updated ||= argv.includes("--no-modify-path");

        if (!updated || failed || argv.slice(2).join(" ") !== asks) {
          return;
        }

        failed = true;

        return { code: 1, stdout: "", stderr: "Connection timed out" };
      };

      const before = m.calls.length;
      await up(m, []);
      expect(failed).toBe(true);
      await up(m, []);
      const again = await up(m, []);

      expect(m.calls.slice(before).filter(restartsCapy)).toHaveLength(1);
      expect(again.err).toContain("No changes.");
    }
  );

  test("when Capy's latest version does not answer, the dock stays as it is", async () => {
    const m = makeMachine({ userBus: true });
    pairCapy(m);
    await up(m, ["--apps", "t3,capy"]);
    m.capyLatest = null;

    const r = await up(m, []);
    expect(r.code).toBe(0);
    expect(r.err).toContain("No changes.");
    expect(fetches(m, `${CAPY}/install.sh`)).toBe(1);
    expect(existsSync(capy(m))).toBe(true);
  });

  test("a service Capy refuses on a paired machine is a failed check with what Capy said, and up still succeeds", async () => {
    const m = makeMachine({ userBus: true });
    pairCapy(m);
    m.respond = (argv) =>
      argv.join(" ").endsWith("dock service install")
        ? { code: 1, stdout: "", stderr: "Another Capy device daemon runs" }
        : undefined;

    const r = await up(m, ["--apps", "t3,capy"]);
    expect(r.code).toBe(0);
    expect(r.err).toContain(
      "Capy Dock is not set up. The next devbox up tries again"
    );
    expect(r.err).toContain("Another Capy device daemon runs");
    expect(r.err).not.toContain("not paired");
  });

  test("an installer that fails is a failed check, and the next run tries again", async () => {
    const m = makeMachine({ userBus: true });
    m.brokenInstallers.add("capy");
    const r = await up(m, ["--apps", "t3,capy"]);
    expect(r.code).toBe(0);
    expect(r.err).toContain(
      "Capy Dock is not set up. The next devbox up tries again"
    );
    expect(r.err).toContain("capy dock install: download failed");
    expect(existsSync(capy(m))).toBe(false);

    m.brokenInstallers.delete("capy");
    const again = await up(m, []);
    expect(again.code).toBe(0);
    expect(existsSync(capy(m))).toBe(true);
  });

  test("with no systemd user manager, the dock is installed and a note says how to run it by hand", async () => {
    const m = makeMachine({ userBus: false });
    pairCapy(m);
    const r = await up(m, ["--apps", "t3,capy"]);
    expect(r.code).toBe(0);
    expect(existsSync(capy(m))).toBe(true);
    expect(r.err).toContain("nothing keeps Capy Dock running here");
    expect(r.err).toContain(`'${capy(m)}' dock`);
    expect(m.calls).not.toContainEqual([capy(m), "dock", "service", "install"]);
    expect(existsSync(path.join(m.home, ".config/devbox/owed"))).toBe(false);
  });

  test("unticked, Capy stops its service and the dock goes, and the pairing stays with a note on how to delete it", async () => {
    const m = makeMachine({ userBus: true });
    pairCapy(m);
    await up(m, ["--apps", "t3,capy"]);

    const r = await up(m, ["--apps", "t3", "--remove", "capy"]);
    expect(r.code).toBe(0);
    expect(m.calls).toContainEqual([capy(m), "dock", "service", "uninstall"]);
    expect(r.err).toContain("stopped Capy Dock and removed capy-dock.service");
    expect(r.err).toContain(
      `removed Capy Dock from ${path.join(m.home, ".capy")}`
    );
    expect(r.err).toContain("kept this machine's pairing with Capy");
    expect(r.err).toContain("https://capy.ai/settings/devices");
    expect(existsSync(capyUnit(m))).toBe(false);
    expect(existsSync(capy(m))).toBe(false);
    expect(existsSync(path.join(m.home, ".capy/dock-install"))).toBe(false);
    expect(existsSync(capyCredential(m))).toBe(true);
    expect(m.units.get("user:capy-dock.service")).toEqual({
      active: false,
      enabled: false,
    });

    const again = await up(m, []);
    expect(again.err).toContain("No changes.");
  });

  test("unticked, an uninstall Capy refuses is a failed check, and the next run removes it", async () => {
    const m = makeMachine({ userBus: true });
    pairCapy(m);
    await up(m, ["--apps", "t3,capy"]);
    m.respond = (argv) =>
      argv.join(" ").endsWith("dock service uninstall")
        ? { code: 1, stdout: "", stderr: "capy: busy" }
        : undefined;

    const stuck = await up(m, ["--apps", "t3", "--remove", "capy"]);
    expect(stuck.code).toBe(0);
    expect(stuck.err).toContain(
      "Capy Dock is not removed. The next devbox up tries again"
    );
    expect(stuck.err).toContain("capy: busy");
    expect(existsSync(capy(m))).toBe(true);

    m.respond = () => {};

    const r = await up(m, []);
    expect(r.code).toBe(0);
    expect(existsSync(capy(m))).toBe(false);
  });
});
