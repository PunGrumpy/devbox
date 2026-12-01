import { describe, expect, test } from "bun:test";
import { existsSync, mkdirSync, readFileSync, writeFileSync } from "node:fs";
import path from "node:path";

import { Schema } from "effect";

import { makeMachine } from "./support/host.ts";
import type { FakeMachine } from "./support/host.ts";
import { readJson } from "./support/json.ts";
import { devbox } from "./support/run.ts";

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
  test("with no flag and nothing saved it sets up no app, saves nothing and asks nothing, even on a terminal", async () => {
    const m = makeMachine({ userBus: true });
    const r = await up(m, [], []);
    expect(r.code).toBe(0);
    expect(r.asked).toEqual([]);
    expect(fetched(m, REX) || fetched(m, HERDR)).toBe(false);
    expect(existsSync(appsFile(m))).toBe(false);
    expect(r.err).toContain("none (default)");
  });

  test("a list installs those apps and saves them, and the recorded flags name neither --apps nor --rex", async () => {
    const m = makeMachine({ userBus: true });
    const r = await up(m, ["--apps", "herdr,rex"]);
    expect(r.code).toBe(0);
    expect(m.rex.installed).toBe("user");
    expect(existsSync(herdr(m))).toBe(true);
    expect(r.err).toContain(`installed herdr in ${path.dirname(herdr(m))}`);
    expect(savedApps(m)).toEqual(["rex", "herdr"]);
    expect(recordedUp(m)).not.toContain("--rex");
    expect(recordedUp(m).some((arg) => arg.startsWith("--apps"))).toBe(false);
  });

  test("a later run reads the saved apps and changes nothing", async () => {
    const m = makeMachine({ userBus: true });
    await up(m, ["--apps", "herdr"]);
    const before = m.calls.length;
    const again = await up(m, []);
    expect(again.code).toBe(0);
    expect(again.err).toContain("herdr (saved)");
    expect(again.err).toContain("No changes.");
    expect(m.calls.slice(before)).not.toContainEqual(["curl", "-fsSL", HERDR]);
  });

  test("the flag wins over the saved apps, and the saved apps win over --rex", async () => {
    const m = makeMachine({ userBus: true });
    saveApps(m, ["herdr"]);
    const r = await up(m, ["--rex"]);
    expect(r.code).toBe(0);
    expect(fetched(m, HERDR)).toBe(true);
    expect(fetched(m, REX)).toBe(false);

    const flagged = await up(m, ["--rex", "--apps", "none"]);
    expect(flagged.code).toBe(0);
    expect(savedApps(m)).toEqual([]);
    expect(fetched(m, REX)).toBe(false);
  });

  test("--rex from a machine set up before --apps keeps Rex and saves it, and --apps none then turns it off", async () => {
    const m = makeMachine({ userBus: true });
    const old = await up(m, ["--rex", "--name", "edge-7"]);
    expect(old.code).toBe(0);
    expect(old.err).toContain("rex (rex)");
    expect(m.rex.installed).toBe("user");
    expect(savedApps(m)).toEqual(["rex"]);

    const replayed = await up(m, recordedUp(m));
    expect(replayed.err).toContain("rex (saved)");

    const before = m.calls.length;
    const off = await up(m, ["--apps", "none", "--name", "edge-7"]);
    expect(off.code).toBe(0);
    expect(savedApps(m)).toEqual([]);
    expect(
      m.calls.slice(before).some((argv) => argv[0]?.split("/").at(-1) === "rex")
    ).toBe(false);
    expect(off.err).toContain(
      "skipped Rex Server: no longer chosen, left installed. `systemctl --user disable --now rex.socket rex.service` stops it"
    );
  });

  test("pick asks once, with the saved apps ticked, and saves the answer", async () => {
    const m = makeMachine({ userBus: true });
    saveApps(m, ["herdr"]);
    const r = await up(m, ["--apps", "pick"], [["herdr", "Orca"]]);
    expect(r.code).toBe(0);
    expect(r.asked).toEqual([
      {
        question: "Which apps should run beside T3 Code?",
        choices: [
          { title: "Rex Server", selected: false },
          { title: "herdr", selected: true },
          { title: "Orca", selected: false },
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

  test("an unknown app is refused before anything runs", async () => {
    const m = makeMachine({ userBus: true });
    const r = await up(m, ["--apps", "rex,vim"]);
    expect(r.code).not.toBe(0);
    expect(r.err).toContain('unknown app "vim"; known: rex, herdr, orca');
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
});

describe("Orca", () => {
  test("downloads the server for this machine's arch, checks its sum, unpacks it under <data>, and starts it at boot", async () => {
    const m = makeMachine({ userBus: true, arch: "arm64" });
    const r = await up(m, ["--apps", "orca"]);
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
    expect(m.calls.slice(before).some((argv) => argv[0] === "curl")).toBe(
      false
    );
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
      "orca",
      "--supervisor",
      "detached",
    ]);

    expect(noBus.code).toBe(0);
    expect(noBus.err).toContain("skipped Orca: no systemd user manager");
    expect(bare.calls.some((argv) => argv[0] === "curl")).toBe(false);
  });
});
