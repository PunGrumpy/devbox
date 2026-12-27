import { describe, expect, test } from "bun:test";
import {
  existsSync,
  linkSync,
  lstatSync,
  mkdirSync,
  readdirSync,
  readFileSync,
  readlinkSync,
  rmdirSync,
  statSync,
  symlinkSync,
  writeFileSync,
} from "node:fs";
import path from "node:path";

import { absolutePath } from "@devbox/machine/paths.ts";
import { Option, Schema } from "effect";

import { t3Bind } from "../src/machine/serve.ts";
import { makeMachine, SELF, t3ServiceUnit } from "./support/host.ts";
import { readJson } from "./support/json.ts";
import { devbox, killedAt, withT3 } from "./support/run.ts";

const MachineRecordSchema = Schema.Struct({
  url: Schema.optional(Schema.String),
  host: Schema.optional(Schema.String),
});

const NO_RELEASE = Option.getOrUndefined(Option.none<string>());

const up = async (m: ReturnType<typeof makeMachine>, ...args: string[]) =>
  await devbox(
    { HOME: m.home, PATH: "/usr/bin:/bin" },
    ["up", ...withT3(args)],
    {
      machine: m,
    }
  );

const MUTATING =
  /^(?:<detached>|<stop>|tee|npm install|git config --global (?:--add|--unset-all)|systemctl (?:enable|restart|daemon-reload)|loginctl enable-linger)/u;

const mutations = (m: ReturnType<typeof makeMachine>, from: number) =>
  m.calls
    .slice(from)
    .map((argv) =>
      argv.filter((a) => a !== "sudo" && a !== "-n" && a !== "--user").join(" ")
    )
    .filter((line) => MUTATING.test(line));

const settingsFile = (m: ReturnType<typeof makeMachine>) =>
  path.join(m.home, ".t3/userdata/settings.json");

const readMachineRecord = (m: ReturnType<typeof makeMachine>) =>
  readJson(
    MachineRecordSchema,
    readFileSync(path.join(m.home, ".config/devbox/machine.json"), "utf-8")
  );

const dropIn = (m: ReturnType<typeof makeMachine>) =>
  path.join(m.home, ".config/systemd/user/t3code.service.d/devbox.conf");

const userUnit = (m: ReturnType<typeof makeMachine>, unit: string) =>
  path.join(m.home, ".config/systemd/user", unit);

const serviceInstalls = (m: ReturnType<typeof makeMachine>) =>
  m.calls.filter((argv) => argv[1] === "service" && argv[2] === "install");

describe("flags become one machine config", () => {
  test("defaults come from the hostname and $HOME", async () => {
    const m = makeMachine();
    const r = await up(m, "--supervisor", "detached");
    expect(r.code).toBe(0);
    expect(r.err).toContain(`name        box-1.example.internal`);
    expect(r.err).toContain(`data        ${m.home}`);
    expect(r.err).toContain(`base dir    ${m.home}/.t3`);
    expect(r.err).toContain("port        3773");
    expect(r.err).toContain("channel     nightly");
    expect(
      JSON.parse(
        readFileSync(path.join(m.home, ".config/devbox/machine.json"), "utf-8")
      )
    ).toEqual({
      name: "box-1.example.internal",
      port: 3773,
      data: m.home,
      baseDir: `${m.home}/.t3`,
      t3: `${m.home}/.local/bin/t3`,
      up: [
        "--data",
        m.home,
        "--port",
        "3773",
        "--base-dir",
        `${m.home}/.t3`,
        "--workspace",
        m.home,
        "--name",
        "box-1.example.internal",
        "--channel",
        "nightly",
        "--supervisor",
        "detached",
      ],
    });
  });

  test("every machine fact is a flag, and the serve process gets them", async () => {
    const m = makeMachine();
    const data = path.join(m.base, "persist");

    const r = await up(
      m,
      "--supervisor",
      "detached",
      "--name",
      "edge-7",
      "--data",
      data,
      "--public-url",
      "https://edge-7.example.com/",
      "--port",
      "3799",
      "--channel",
      "latest",
      "--no-setup"
    );

    expect(r.code).toBe(0);
    expect(m.calls).toContainEqual(["npm", "view", "t3@latest", "version"]);
    expect(m.processes.map((p) => p.argv)).toEqual([
      [
        ...SELF,
        "serve",
        "--data",
        data,
        "--port",
        "3799",
        "--base-dir",
        `${data}/.t3`,
        "--workspace",
        data,
        "--public-url",
        "https://edge-7.example.com",
        "--no-setup",
      ],
    ]);
    expect(readMachineRecord(m).url).toBe("https://edge-7.example.com");
    expect(r.err).toContain("T3 Code answers on https://edge-7.example.com");
  });

  test.each([
    [["--port", "70000"], "--port"],
    [["--name", "two words"], "--name"],
    [["--public-url", "ftp://x"], "--public-url"],
    [["--public-url", "https://x.example.com/path"], "--public-url"],
    [["--supervisor", "cron"], "--supervisor"],
  ])("rejects %p with exit 2", async (args, flag) => {
    const m = makeMachine();
    const r = await up(m, ...args);
    expect(r.code).toBe(2);
    expect(r.err).toContain(flag);
    expect(m.calls).toEqual([]);
  });
});

describe("linked environments", () => {
  test("a new box gets a private settings.json that turns it on, and a rerun changes nothing", async () => {
    const m = makeMachine();
    const first = await up(m, "--supervisor", "detached");
    expect(first.err).toContain(`wrote ${settingsFile(m)}`);
    expect(JSON.parse(readFileSync(settingsFile(m), "utf-8"))).toEqual({
      linkedEnvironmentsEnabled: true,
    });
    expect(statSync(settingsFile(m)).mode & 0o777).toBe(0o600);

    const before = m.calls.length;
    const second = await up(m, "--supervisor", "detached");
    expect(second.err).toContain("No changes.");
    expect(mutations(m, before)).toEqual([]);
  });

  test("it keeps every other key and the file's mode when it turns the setting on", async () => {
    const m = makeMachine();
    mkdirSync(path.dirname(settingsFile(m)), { recursive: true });
    writeFileSync(
      settingsFile(m),
      JSON.stringify({
        guestSharingEnabled: true,
        linkedEnvironmentsEnabled: false,
        nested: { a: [1] },
      }),
      { mode: 0o644 }
    );
    const r = await up(m, "--supervisor", "detached");
    expect(r.code).toBe(0);
    expect(JSON.parse(readFileSync(settingsFile(m), "utf-8"))).toEqual({
      guestSharingEnabled: true,
      linkedEnvironmentsEnabled: true,
      nested: { a: [1] },
    });
    expect(statSync(settingsFile(m)).mode & 0o777).toBe(0o644);
  });

  test("it writes the new settings.json beside the old one and puts it in place whole, through a link too", async () => {
    const m = makeMachine();
    const dotfiles = path.join(m.home, "dotfiles");
    const theirs = path.join(dotfiles, "settings.json");
    const opened = path.join(dotfiles, "opened.json");
    mkdirSync(dotfiles, { recursive: true });
    writeFileSync(theirs, '{"guestSharingEnabled":true}');
    linkSync(theirs, opened);
    mkdirSync(path.dirname(settingsFile(m)), { recursive: true });
    symlinkSync(theirs, settingsFile(m));

    const r = await up(m, "--supervisor", "detached");
    expect(r.code).toBe(0);
    expect(readFileSync(opened, "utf-8")).toBe('{"guestSharingEnabled":true}');
    expect(readlinkSync(settingsFile(m))).toBe(theirs);
    expect(JSON.parse(readFileSync(theirs, "utf-8"))).toEqual({
      guestSharingEnabled: true,
      linkedEnvironmentsEnabled: true,
    });
  });

  test("a setting that is already on is left byte for byte as it is", async () => {
    const m = makeMachine();
    mkdirSync(path.dirname(settingsFile(m)), { recursive: true });
    const text = '{"linkedEnvironmentsEnabled":true,   "a": 1}';
    writeFileSync(settingsFile(m), text);
    const r = await up(m, "--supervisor", "detached");
    expect(readFileSync(settingsFile(m), "utf-8")).toBe(text);
    expect(r.err).not.toContain("settings.json");
  });

  test.each([
    ["an array", "[1]"],
    ["null", "null"],
    ["invalid JSON", "{ // comment\n}"],
    ["empty", ""],
  ])(
    "when settings.json is %s it skips with a note and does not overwrite it",
    async (_, text) => {
      const m = makeMachine();
      mkdirSync(path.dirname(settingsFile(m)), { recursive: true });
      writeFileSync(settingsFile(m), text);
      const r = await up(m, "--supervisor", "detached");
      expect(r.code).toBe(0);
      expect(r.err).toContain(`skipped ${settingsFile(m)}: not a JSON object`);
      expect(readFileSync(settingsFile(m), "utf-8")).toBe(text);
    }
  );

  test("it follows --base-dir", async () => {
    const m = makeMachine();
    const baseDir = path.join(m.base, "t3-home");
    await up(m, "--supervisor", "detached", "--base-dir", baseDir);
    expect(
      JSON.parse(
        readFileSync(path.join(baseDir, "userdata/settings.json"), "utf-8")
      )
    ).toEqual({
      linkedEnvironmentsEnabled: true,
    });
  });

  test("a running T3 reads it from the file, so the change does not restart it", async () => {
    const m = makeMachine();
    await up(m, "--supervisor", "detached");
    const [first] = m.processes;
    writeFileSync(settingsFile(m), '{"linkedEnvironmentsEnabled": false}');
    const r = await up(m, "--supervisor", "detached");
    expect(r.err).toContain(`wrote ${settingsFile(m)}`);
    expect(r.err).not.toContain("started T3 Code");
    expect(first).toBeDefined();

    if (first === undefined) {
      throw new Error("expected running T3 process");
    }

    expect(m.processes.map((p) => p.pid)).toEqual([first.pid]);
  });
});

describe("--host", () => {
  const TAILNET = "100.64.0.7";

  test("T3 listens on every interface unless told otherwise, and the probe uses loopback", async () => {
    const m = makeMachine();
    const r = await up(m, "--supervisor", "detached");
    expect(r.code).toBe(0);
    expect(m.processes[0]?.argv).not.toContain("--host");
    expect(m.probes.at(-1)).toEqual({ address: "127.0.0.1", port: 3773 });
    expect(r.err).toContain("host        0.0.0.0");
    expect(
      JSON.parse(
        readFileSync(path.join(m.home, ".config/devbox/machine.json"), "utf-8")
      )
    ).not.toHaveProperty("host");
  });

  test("T3's own unit leaves it out, since T3 Connect refuses a named origin, and the probe uses loopback", async () => {
    const m = makeMachine({ userBus: true });
    const r = await up(m, "--host", TAILNET);
    expect(r.code).toBe(0);

    expect(readFileSync(dropIn(m), "utf-8")).not.toContain("T3CODE_HOST");
    expect(readMachineRecord(m).host).toBe(TAILNET);
    expect(m.probes.at(-1)).toEqual({ address: "127.0.0.1", port: 3773 });
    expect(r.err).toContain("T3 Code answers on http://127.0.0.1:3773");

    const before = m.calls.length;
    const second = await up(m, "--host", TAILNET);
    expect(second.err).toContain("No changes.");
    expect(mutations(m, before)).toEqual([]);
  });

  test("changing it restarts a detached serve, and going back to the default removes the flag", async () => {
    const m = makeMachine();
    await up(m, "--supervisor", "detached");
    const moved = await up(m, "--supervisor", "detached", "--host", TAILNET);
    expect(moved.err).toContain("because its flags changed");
    expect(m.processes.map((p) => p.argv.slice(-2))).toEqual([
      ["--host", TAILNET],
    ]);
    const back = await up(m, "--host", "0.0.0.0");
    expect(back.err).toContain("because its flags changed");
    expect(m.processes[0]?.argv).not.toContain("--host");
  });

  test("an IPv6 address is a valid host", async () => {
    const m = makeMachine();
    const r = await up(m, "--supervisor", "detached", "--host", "fd7a:115c::7");
    expect(r.code).toBe(0);
    expect(m.probes.at(-1)?.address).toBe("fd7a:115c::7");
  });

  test.each([
    [["--host", "::"], "127.0.0.1"],
    [["--host", "0.0.0.0"], "127.0.0.1"],
  ])("a wildcard %p is probed on loopback", async (args, address) => {
    const m = makeMachine();
    await up(m, "--supervisor", "detached", ...args);
    expect(m.probes.at(-1)?.address).toBe(address);
  });

  test.each([[["--host", "two words"]], [["--host", "http://x"]]])(
    "rejects %p with exit 2 before touching the machine",
    async (args) => {
      const m = makeMachine();
      const r = await up(m, ...args);
      expect(r.code).toBe(2);
      expect(r.err).toContain("--host");
      expect(m.calls).toEqual([]);
    }
  );

  test("with --public-url the proxy listens on it, so a tunnel can reach T3 at the Tailscale address", async () => {
    const m = makeMachine();

    const r = await up(
      m,
      "--supervisor",
      "detached",
      "--host",
      TAILNET,
      "--public-url",
      "https://t3-edge-7.example.com"
    );

    expect(r.code).toBe(0);
    expect(m.processes[0]?.argv.slice(-4)).toEqual([
      "--host",
      TAILNET,
      "--public-url",
      "https://t3-edge-7.example.com",
    ]);
    expect(m.probes.at(-1)).toEqual({ address: TAILNET, port: 3773 });
    expect(r.err).toContain("T3 Code answers on https://t3-edge-7.example.com");
  });

  test("T3 listens on --host, or on loopback behind the proxy", () => {
    const base = {
      data: absolutePath("/d"),
      port: 3773,
      baseDir: absolutePath("/d/.t3"),
      workspace: absolutePath("/d"),
      setup: true,
    };

    expect(t3Bind({ ...base, host: TAILNET, publicUrl: Option.none() })).toBe(
      TAILNET
    );
    expect(t3Bind({ ...base, host: "0.0.0.0", publicUrl: Option.none() })).toBe(
      "0.0.0.0"
    );
    expect(
      t3Bind({
        ...base,
        host: "0.0.0.0",
        publicUrl: Option.some("https://x.example.com"),
      })
    ).toBe("127.0.0.1");
  });
});

describe("devbox up converges", () => {
  test("a second run changes nothing and says so", async () => {
    const m = makeMachine({ sudo: true });
    const first = await up(m, "--supervisor", "detached", "--name", "edge-7");
    expect(first.code).toBe(0);
    expect(first.err).not.toContain("No changes");
    expect(mutations(m, 0).length).toBeGreaterThan(0);

    const before = m.calls.length;
    const second = await up(m, "--supervisor", "detached", "--name", "edge-7");
    expect(second.code).toBe(0);
    expect(second.err).toContain(
      "No changes. T3 Code answers on http://127.0.0.1:3773"
    );
    expect(mutations(m, before)).toEqual([]);
    expect(m.processes).toHaveLength(1);
  });

  test("it writes the name, the profile and git as one list of settings when sudo works", async () => {
    const m = makeMachine({ sudo: true });
    writeFileSync(
      path.join(m.etc, "machine-info"),
      "PRETTY_HOSTNAME=old\nCHASSIS=vm\n"
    );
    await up(m, "--supervisor", "detached", "--name", "edge-7");
    expect(readFileSync(path.join(m.etc, "machine-info"), "utf-8")).toBe(
      "PRETTY_HOSTNAME=edge-7\nCHASSIS=vm\n"
    );

    const profile = readFileSync(
      path.join(m.etc, "profile.d/devbox.sh"),
      "utf-8"
    );

    expect(profile).toContain(`export CLAUDE_CONFIG_DIR='${m.home}/.claude'`);
    expect(profile).toContain(
      `export PATH='${m.home}/.local/bin':'${m.home}/.local/share/mise/shims':'${m.home}/.bun/bin':'${m.home}/.cargo/bin':"$PATH"`
    );
    expect(profile).not.toContain("GIT_CONFIG");
    expect(m.git.get("credential.https://github.com.helper")).toEqual([
      "",
      "!gh auth git-credential",
    ]);
  });

  test("without sudo it skips /etc with a note and still starts T3", async () => {
    const m = makeMachine({ sudo: false });
    const r = await up(m, "--supervisor", "detached");
    expect(r.code).toBe(0);
    expect(r.err).toContain(
      `skipped ${m.etc}/machine-info: no passwordless sudo`
    );
    expect(r.err).toContain(
      `skipped ${m.etc}/profile.d/devbox.sh: no passwordless sudo`
    );
    expect(existsSync(path.join(m.etc, "machine-info"))).toBe(false);
    expect(m.processes).toHaveLength(1);
  });

  test("a new release or new flags restart serve, and only then", async () => {
    const m = makeMachine();
    await up(m, "--supervisor", "detached");
    const [first] = m.processes;
    m.latest = "0.3.0";
    const updated = await up(m, "--supervisor", "detached");
    expect(updated.err).toContain("t3 0.2.0 -> 0.3.0");
    expect(updated.err).toContain(
      "started T3 Code, because T3 Code was updated"
    );
    expect(first).toBeDefined();
    expect(m.calls).toContainEqual(["<stop>", String(first?.pid)]);

    const moved = await up(m, "--supervisor", "detached", "--port", "3800");
    expect(moved.err).toContain("because its flags changed");
    expect(m.processes.map((p) => p.argv.at(-5))).toEqual(["3800"]);
  });

  test("npm down keeps the installed T3 and is not a change", async () => {
    const m = makeMachine();
    await up(m, "--supervisor", "detached");
    m.latest = NO_RELEASE;
    const r = await up(m, "--supervisor", "detached");
    expect(r.code).toBe(0);
    expect(r.err).toContain(
      "skipped t3@nightly: npm did not answer, keeping 0.2.0"
    );
    expect(r.err).toContain("No changes.");
  });

  test("with no npm and no T3 it fails before touching anything", async () => {
    const m = makeMachine({ latest: NO_RELEASE });
    const r = await up(m, "--supervisor", "detached");
    expect(r.code).toBe(1);
    expect(r.err).toContain("cannot read t3@nightly from npm");
    expect(mutations(m, 0)).toEqual([]);
  });

  test("a systemd user unit runs devbox serve and lingers", async () => {
    const m = makeMachine({ userBus: true });
    const r = await up(m, "--public-url", "https://edge-7.example.com");
    expect(r.code).toBe(0);
    expect(r.err).toContain("supervisor: systemd user unit devbox.service");

    const unit = readFileSync(
      path.join(m.home, ".config/systemd/user/devbox.service"),
      "utf-8"
    );

    expect(unit).toContain(
      `ExecStart=/opt/bun --no-env-file --config=/dev/null /opt/devbox/packages/cli/src/cli.ts serve --data ${m.home} --port 3773 --base-dir ${m.home}/.t3 --workspace ${m.home} --public-url https://edge-7.example.com\n`
    );
    expect(unit).toContain(
      `Environment=PATH=${m.home}/.local/bin:${m.home}/.local/share/mise/shims:${m.home}/.bun/bin:${m.home}/.cargo/bin:/usr/local/sbin:/usr/local/bin:/usr/sbin:/usr/bin:/sbin:/bin\n`
    );
    expect(unit).toContain("WantedBy=default.target");
    expect(unit).not.toContain("User=");
    expect(m.linger).toBe(true);
    expect(m.units.get("user:devbox.service")).toEqual({
      active: true,
      enabled: true,
    });

    const before = m.calls.length;
    const second = await up(m, "--public-url", "https://edge-7.example.com");
    expect(second.err).toContain("No changes.");
    expect(mutations(m, before)).toEqual([]);
  });

  test("with systemd and sudo it installs a system unit for this user", async () => {
    const m = makeMachine({ systemd: true, sudo: true });
    const r = await up(m);
    expect(r.code).toBe(0);

    const unit = readFileSync(
      path.join(m.etc, "systemd/system/devbox.service"),
      "utf-8"
    );

    expect(unit).toContain("User=agent\n");
    expect(unit).toContain("WantedBy=multi-user.target");
    expect(m.calls).toContainEqual([
      "sudo",
      "-n",
      "systemctl",
      "restart",
      "devbox.service",
    ]);
  });

  test("on a machine whose $HOME does not survive, agent folders and a saved gh login live in --data", async () => {
    const m = makeMachine();
    const data = path.join(m.base, "persist");
    mkdirSync(path.join(data, ".config/gh"), { recursive: true });
    writeFileSync(path.join(data, ".config/gh/hosts.yml"), "github.com: {}\n");
    mkdirSync(path.join(m.home, ".config/gh"), { recursive: true });
    await up(m, "--supervisor", "detached", "--data", data);
    expect(readlinkSync(path.join(m.home, ".agents"))).toBe(
      path.join(data, ".agents")
    );
    expect(readlinkSync(path.join(m.home, ".config/gh"))).toBe(
      path.join(data, ".config/gh")
    );
    expect(lstatSync(path.join(data, ".agents")).isDirectory()).toBe(true);
  });

  test("leaves the Git name, email and signing the machine has, and sets none where it has none", async () => {
    const own = {
      "user.name": ["Mona"],
      "user.email": ["mona@example.com"],
      "commit.gpgsign": ["true"],
    };

    const m = makeMachine();

    for (const [key, values] of Object.entries(own)) {
      m.git.set(key, values);
    }

    await up(m, "--supervisor", "detached");

    for (const [key, values] of Object.entries(own)) {
      expect(m.git.get(key)).toEqual(values);
    }

    const bare = makeMachine();
    await up(bare, "--supervisor", "detached");
    expect([...bare.git.keys()]).toEqual([
      "credential.https://github.com.helper",
    ]);
  });

  test("on a machine whose $HOME does not survive, a Git config saved in --data is linked", async () => {
    const m = makeMachine();
    const data = path.join(m.base, "persist");
    await up(m, "--supervisor", "detached", "--data", data);
    expect(existsSync(path.join(m.home, ".config/git"))).toBe(false);

    mkdirSync(path.join(data, ".config/git"), { recursive: true });
    writeFileSync(
      path.join(data, ".config/git/config"),
      "[user]\n\tname = Mona\n"
    );
    await up(m, "--supervisor", "detached", "--data", data);
    expect(readlinkSync(path.join(m.home, ".config/git"))).toBe(
      path.join(data, ".config/git")
    );
  });

  test("moving agent folders to --data keeps the files already in $HOME", async () => {
    const m = makeMachine();
    const data = path.join(m.base, "persist");
    mkdirSync(path.join(m.home, ".agents/skills/tdd"), { recursive: true });
    writeFileSync(
      path.join(m.home, ".agents/skills/tdd/SKILL.md"),
      "keep me\n"
    );
    const r = await up(m, "--supervisor", "detached", "--data", data);
    expect(r.code).toBe(0);
    expect(readlinkSync(path.join(m.home, ".agents"))).toBe(
      path.join(data, ".agents")
    );
    expect(
      readFileSync(path.join(data, ".agents/skills/tdd/SKILL.md"), "utf-8")
    ).toBe("keep me\n");
  });

  test("when $HOME and --data both hold agent files it keeps --data and moves the other aside", async () => {
    const m = makeMachine();
    const data = path.join(m.base, "persist");
    mkdirSync(path.join(m.home, ".agents"), { recursive: true });
    writeFileSync(path.join(m.home, ".agents/home.md"), "home\n");
    mkdirSync(path.join(data, ".agents"), { recursive: true });
    writeFileSync(path.join(data, ".agents/data.md"), "data\n");
    const r = await up(m, "--supervisor", "detached", "--data", data);
    expect(r.code).toBe(0);
    expect(readlinkSync(path.join(m.home, ".agents"))).toBe(
      path.join(data, ".agents")
    );
    expect(readFileSync(path.join(data, ".agents/data.md"), "utf-8")).toBe(
      "data\n"
    );

    const aside = readdirSync(m.home).find((name) =>
      name.startsWith(".agents.devbox-")
    );

    expect(aside).toBeDefined();

    if (aside === undefined) {
      throw new Error("expected moved-aside .agents directory");
    }

    expect(readFileSync(path.join(m.home, aside, "home.md"), "utf-8")).toBe(
      "home\n"
    );
  });

  test("on a machine without npm it installs Node with mise and uses that npm for T3", async () => {
    const m = makeMachine({ binaries: new Set() });
    const data = m.home;
    const shim = path.join(data, ".local/share/mise/shims/npm");
    m.respond = (argv) => {
      if (argv[0] === "curl" && argv.includes("https://mise.run")) {
        return { code: 0, stdout: "install mise", stderr: "" };
      }

      if (argv[0] === "sh") {
        mkdirSync(path.join(data, ".local/bin"), { recursive: true });
        writeFileSync(path.join(data, ".local/bin/mise"), "");

        return { code: 0, stdout: "", stderr: "" };
      }

      if (argv[0]?.endsWith("/mise") === true && argv.includes("node@lts")) {
        mkdirSync(path.dirname(shim), { recursive: true });
        writeFileSync(shim, "");

        return { code: 0, stdout: "", stderr: "" };
      }
    };

    const r = await up(m, "--supervisor", "detached");
    expect(
      m.calls.some(
        (c) => c[0]?.endsWith("/mise") === true && c.includes("node@lts")
      )
    ).toBe(true);
    expect(m.calls.some((c) => c[0] === shim && c[1] === "install")).toBe(true);
    expect(r.code).toBe(0);
  });

  test("before installing Node it adds libatomic1 when dpkg says it is missing", async () => {
    const m = makeMachine({ binaries: new Set(), sudo: true });
    m.respond = (argv) =>
      argv[0] === "dpkg"
        ? { code: 1, stdout: "", stderr: "not installed" }
        : undefined;
    await up(m, "--supervisor", "detached");
    expect(m.calls).toContainEqual([
      "sudo",
      "-n",
      "apt-get",
      "install",
      "-y",
      "-qq",
      "libatomic1",
    ]);
  });

  test("an empty agent folder left in --data does not block moving the one in $HOME", async () => {
    const m = makeMachine();
    const data = path.join(m.base, "persist");
    mkdirSync(path.join(data, ".agents"), { recursive: true });
    mkdirSync(path.join(m.home, ".agents"), { recursive: true });
    writeFileSync(path.join(m.home, ".agents/home.md"), "home\n");
    const r = await up(m, "--supervisor", "detached", "--data", data);
    expect(r.code).toBe(0);
    expect(readFileSync(path.join(data, ".agents/home.md"), "utf-8")).toBe(
      "home\n"
    );
  });

  test("npm runs with the mise data dir from --data", async () => {
    const m = makeMachine();
    const data = path.join(m.base, "persist");
    const seen: (string | undefined)[] = [];
    const { host } = m;
    m.host = {
      ...host,
      run: (argv, options) => {
        if (argv[0]?.endsWith("npm") === true) {
          seen.push(options?.env?.MISE_DATA_DIR);
        }

        return host.run(argv, options);
      },
    };
    await up(m, "--supervisor", "detached", "--data", data);
    expect(seen.length).toBeGreaterThan(0);
    expect(
      seen.every((dir) => dir === path.join(data, ".local/share/mise"))
    ).toBe(true);
  });
});

const machinePath = (home: string) =>
  `${home}/.local/bin:${home}/.local/share/mise/shims:${home}/.bun/bin:${home}/.cargo/bin:/usr/local/sbin:/usr/local/bin:/usr/sbin:/usr/bin:/sbin:/bin`;

describe("a systemd user box runs T3 as its own t3code.service", () => {
  test("a fresh box installs T3's service and gives it what devbox serve gave t3 serve", async () => {
    const m = makeMachine({ userBus: true });
    const r = await up(m);
    expect(r.code).toBe(0);
    expect(r.err).toContain("supervisor: systemd user unit t3code.service");

    expect(serviceInstalls(m)).toEqual([
      [
        `${m.home}/.local/bin/t3`,
        "service",
        "install",
        "--base-dir",
        `${m.home}/.t3`,
      ],
    ]);
    expect(readFileSync(userUnit(m, "t3code.service"), "utf-8")).toBe(
      t3ServiceUnit(`${m.home}/.t3`, "0.2.0")
    );
    expect(readFileSync(dropIn(m), "utf-8")).toBe(
      [
        "[Service]",
        `Environment=PATH=${machinePath(m.home)}`,
        "Environment=SHELL=/bin/bash",
        "Environment=T3CODE_SERVER_BROWSER_SANDBOX=0",
        "Environment=AGENT_BROWSER_ARGS=--no-sandbox",
        "Environment=T3CODE_PORT=3773",
        `WorkingDirectory=${m.home}`,
        "",
      ].join("\n")
    );
    expect(m.units.get("user:t3code.service")).toEqual({
      active: true,
      enabled: true,
    });
    expect(m.linger).toBe(true);
    expect(existsSync(userUnit(m, "devbox.service"))).toBe(false);
    expect(readFileSync(path.join(m.home, ".t3/service.env"), "utf-8")).toBe(
      "T3CODE_LAN=false\n"
    );
    expect(r.err).toContain("setup: done");
    expect(r.err).toContain("T3 Code answers on http://127.0.0.1:3773");
  });

  test("the drop-in follows the sandbox probe, --port and --workspace, and never sets T3CODE_HOST", async () => {
    const m = makeMachine({ userBus: true });
    m.respond = (argv) =>
      argv[0] === "unshare" ? { code: 0, stdout: "", stderr: "" } : undefined;
    const workspace = path.join(m.base, "work");

    const r = await up(
      m,
      "--port",
      "3799",
      "--workspace",
      workspace,
      "--host",
      "100.64.0.7",
      "--no-setup"
    );

    expect(r.code).toBe(0);

    const conf = readFileSync(dropIn(m), "utf-8");
    expect(conf).toContain("Environment=T3CODE_SERVER_BROWSER_SANDBOX=1\n");
    expect(conf).not.toContain("AGENT_BROWSER_ARGS");
    expect(conf).toContain("Environment=T3CODE_PORT=3799\n");
    expect(conf).not.toContain("T3CODE_HOST");
    expect(conf).toContain(`WorkingDirectory=${workspace}\n`);
    expect(m.probes.at(-1)).toEqual({ address: "127.0.0.1", port: 3799 });
  });

  test("--no-setup leaves the setup out", async () => {
    const m = makeMachine({ userBus: true });
    const r = await up(m, "--no-setup");
    expect(r.code).toBe(0);
    expect(r.err).not.toContain("setup:");
  });

  test.each([
    { active: true, still: "runs" },
    { active: false, still: "starts at boot" },
  ])(
    "a unit that still $still after systemd refused keeps its file, and the next run removes it",
    async ({ active, still }) => {
      const m = makeMachine({ userBus: true });
      await up(m, "--spoke");
      m.units.set("user:devbox-spoke.service", { active, enabled: true });
      const unit = userUnit(m, "devbox-spoke.service");
      m.respond = (argv) =>
        argv.join(" ") === "systemctl --user disable --now devbox-spoke.service"
          ? { code: 1, stdout: "", stderr: "Connection timed out" }
          : undefined;

      const stuck = await up(m, "--no-spoke");
      expect(stuck.code).toBe(1);
      expect(stuck.err).toContain(`devbox-spoke.service still ${still}`);
      expect(stuck.err).toContain("Connection timed out");
      expect(existsSync(unit)).toBe(true);
      m.respond = () => {};

      const r = await up(m);
      expect(r.code).toBe(0);
      expect(existsSync(unit)).toBe(false);
      expect(m.units.get("user:devbox-spoke.service")).toEqual({
        active: false,
        enabled: false,
      });
    }
  );

  test("a box that ran devbox.service stops, disables and deletes it before T3's service starts", async () => {
    const m = makeMachine({ userBus: true, linger: true });
    mkdirSync(path.dirname(userUnit(m, "devbox.service")), { recursive: true });
    writeFileSync(userUnit(m, "devbox.service"), "[Service]\n");
    m.units.set("user:devbox.service", { active: true, enabled: true });

    const r = await up(m, "--no-setup");
    expect(r.code).toBe(0);
    expect(r.err).toContain(
      "removed devbox.service, because T3 Code runs as t3code.service"
    );
    expect(existsSync(userUnit(m, "devbox.service"))).toBe(false);
    expect(m.units.get("user:devbox.service")).toEqual({
      active: false,
      enabled: false,
    });

    const at = (argv: readonly string[]) =>
      m.calls.findIndex((call) => call.join(" ") === argv.join(" "));

    const disabled = at([
      "systemctl",
      "--user",
      "disable",
      "--now",
      "devbox.service",
    ]);

    expect(disabled).toBeGreaterThan(-1);
    expect(disabled).toBeLessThan(
      m.calls.findIndex((call) => call[1] === "service")
    );
    expect(m.units.get("user:t3code.service")?.active).toBe(true);
  });

  test("a second run changes nothing and does not reinstall the service", async () => {
    const m = makeMachine({ userBus: true });
    await up(m);
    const before = m.calls.length;
    const second = await up(m);
    expect(second.err).toContain("No changes.");
    expect(second.err).not.toContain("setup:");
    expect(mutations(m, before)).toEqual([]);
    expect(serviceInstalls(m)).toHaveLength(1);
  });

  test("a new release reinstalls the service on it, and a changed drop-in restarts it", async () => {
    const m = makeMachine({ userBus: true });
    await up(m, "--no-setup");
    m.latest = "0.3.0";
    const updated = await up(m, "--no-setup");
    expect(updated.err).toContain(
      "started T3 Code, because T3 Code was updated"
    );
    expect(serviceInstalls(m)).toHaveLength(2);
    expect(readFileSync(userUnit(m, "t3code.service"), "utf-8")).toBe(
      t3ServiceUnit(`${m.home}/.t3`, "0.3.0")
    );

    const before = m.calls.length;
    const moved = await up(m, "--no-setup", "--port", "3800");
    expect(moved.err).toContain("started T3 Code, because the unit changed");
    expect(readFileSync(dropIn(m), "utf-8")).toContain("T3CODE_PORT=3800\n");
    expect(m.calls.slice(before)).toContainEqual([
      "systemctl",
      "--user",
      "restart",
      "t3code.service",
    ]);
  });

  test("a run killed after it installed a new release leaves the restart to the next run", async () => {
    const m = makeMachine({ userBus: true });
    await up(m, "--no-setup");
    m.latest = "0.3.0";
    m.respond = killedAt((argv) => argv[1] === "service");
    await up(m, "--no-setup").catch(() => null);
    m.respond = () => {};

    const before = m.calls.length;
    const next = await up(m, "--no-setup");
    const again = await up(m, "--no-setup");

    expect(next.code).toBe(0);
    expect(m.calls.slice(before)).toContainEqual([
      "systemctl",
      "--user",
      "restart",
      "t3code.service",
    ]);
    expect(again.err).toContain("No changes.");
  });

  test("a run killed during the setup leaves the setup to the next run", async () => {
    const m = makeMachine({ userBus: true });
    m.respond = killedAt((argv) => argv.at(-1) === "https://mise.run");
    await up(m).catch(() => null);
    m.respond = () => {};

    const next = await up(m);
    const again = await up(m);

    expect(next.err).toContain("setup: done");
    expect(again.err).toContain("No changes.");
  });

  test("a run killed before it removed T3 Code leaves the setup an earlier run owed to the next run", async () => {
    const m = makeMachine({ userBus: true });
    m.respond = killedAt((argv) => argv.at(-1) === "https://mise.run");
    await up(m).catch(() => null);
    m.respond = killedAt((argv) => argv[1] === "service");
    await up(m, "--remove", "t3").catch(() => null);
    m.respond = () => {};

    const next = await up(m, "--apps", "t3");
    const again = await up(m, "--apps", "t3");

    expect(next.err).toContain("setup: done");
    expect(again.err).toContain("No changes.");
  });

  test("a setup that could not place a file of the shell's runs again in the next run", async () => {
    const m = makeMachine({ userBus: true });
    const starship = path.join(m.home, ".config/starship.toml");
    mkdirSync(starship, { recursive: true });
    const stuck = await up(m);
    rmdirSync(starship);

    const next = await up(m);
    const again = await up(m);

    expect(stuck.err).toContain(`shell: cannot link ${starship}`);
    expect(next.err).toContain(`shell: linked ${starship}`);
    expect(again.err).toContain("No changes.");
  });

  test("with --public-url it keeps devbox.service, which runs the proxy", async () => {
    const m = makeMachine({ userBus: true });
    const r = await up(m, "--public-url", "https://edge-7.example.com");
    expect(r.code).toBe(0);
    expect(existsSync(userUnit(m, "devbox.service"))).toBe(true);
    expect(existsSync(dropIn(m))).toBe(false);
    expect(serviceInstalls(m)).toEqual([]);
  });

  test("npm's `t3` downloads T3 Code to the base dir, not to a second copy under ~/.t3", async () => {
    const m = makeMachine({ userBus: true });
    const args = ["--no-setup", "--base-dir", path.join(m.base, "t3-base")];
    await up(m, ...args);
    await up(m, ...args, "--public-url", "https://edge-7.example.com");
    expect(
      m.runs.flatMap(({ argv, env }) =>
        argv[1] === "service" ? [[argv[2], env?.T3CODE_HOME]] : []
      )
    ).toEqual([
      ["install", path.join(m.base, "t3-base")],
      ["uninstall", path.join(m.base, "t3-base")],
    ]);
  });

  test("adding --public-url hands T3's service back with `t3 service uninstall`, so one T3 Code runs", async () => {
    const m = makeMachine({ userBus: true });
    const first = await up(m, "--no-setup");
    expect(first.code).toBe(0);

    const r = await up(
      m,
      "--no-setup",
      "--public-url",
      "https://edge-7.example.com"
    );

    expect(r.code).toBe(0);
    expect(m.calls).toContainEqual([
      `${m.home}/.local/bin/t3`,
      "service",
      "uninstall",
      "--base-dir",
      `${m.home}/.t3`,
    ]);
    expect(m.units.get("user:t3code.service")?.active).toBe(false);
    expect(existsSync(userUnit(m, "t3code.service"))).toBe(false);
    expect(existsSync(dropIn(m))).toBe(false);
    expect(m.units.get("user:devbox.service")?.active).toBe(true);
    expect(r.err).toContain(
      "started T3 Code, because it moved from the user unit t3code.service to the user unit devbox.service, which ends every agent session once"
    );
  });

  test("a system unit stays devbox.service", async () => {
    const m = makeMachine({ systemd: true, sudo: true, userBus: true });
    const r = await up(m);
    expect(r.code).toBe(0);
    expect(r.err).toContain("supervisor: systemd system unit devbox.service");
    expect(existsSync(dropIn(m))).toBe(false);
    expect(serviceInstalls(m)).toEqual([]);
  });
});

test.each([
  ["up", "--port", "abc"],
  ["up", "--port", "0"],
  ["serve", "--port", "1.5"],
  ["hub", "--port", "70000"],
  ["spoke", "--port", "-1"],
  ["machines", "--t3-port", "x"],
  ["machines", "--spoke-port", "80a"],
])("%s %s=%p says what a port is", async (command, flag, port) => {
  const m = makeMachine({});

  const r = await devbox(
    { HOME: m.home, PATH: "/usr/bin:/bin" },
    [command, `${flag}=${port}`],
    { machine: m }
  );

  expect(r.code).toBe(2);
  expect(r.err).toContain(
    `Invalid value for flag ${flag}: "${port}". Expected a port, a whole number from 1 to 65535`
  );
});
