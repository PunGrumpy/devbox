import { describe, expect, test } from "bun:test";
import {
  existsSync,
  mkdirSync,
  readFileSync,
  rmSync,
  writeFileSync,
} from "node:fs";
import path from "node:path";

import { makeMachine } from "./support/host.ts";
import type { FakeMachine } from "./support/host.ts";
import { devbox, killedAt } from "./support/run.ts";

const BOARD_URL = "http://127.0.0.1:4100/api/board";

const up = async (m: FakeMachine, args: readonly string[]) =>
  await devbox(
    { HOME: m.home, PATH: "/usr/bin:/bin" },
    ["up", "--agents", "none", ...args],
    { machine: m }
  );

const vb = (m: FakeMachine) => path.join(m.home, ".local/bin/vb");

const unitPath = (m: FakeMachine) =>
  path.join(m.home, ".config/systemd/user/devbox-board.service");

const systemUnitPath = (m: FakeMachine) =>
  path.join(m.etc, "systemd/system/devbox-board.service");

const unit = (m: FakeMachine) => readFileSync(unitPath(m), "utf-8");

const t3Restarts = (m: FakeMachine, from = 0) =>
  m.calls
    .slice(from)
    .filter(
      (argv) => argv.join(" ") === "systemctl --user restart t3code.service"
    );

const execStart = (m: FakeMachine) =>
  unit(m)
    .split("\n")
    .find((line) => line.startsWith("ExecStart="));

const t3DropIn = (m: FakeMachine) =>
  readFileSync(
    path.join(m.home, ".config/systemd/user/t3code.service.d/devbox.conf"),
    "utf-8"
  );

const boardInstalls = (m: FakeMachine, from = 0) =>
  m.calls
    .slice(from)
    .filter(
      (argv) =>
        argv[1] === "install" &&
        argv.at(-1)?.startsWith("@vercel/board@") === true
    );

const restarts = (m: FakeMachine, from = 0) =>
  m.calls
    .slice(from)
    .filter(
      (argv) =>
        argv.join(" ") === "systemctl --user restart devbox-board.service"
    );

const refusedForPort = (r: { code: number; err: string }) => {
  expect(r.code).toBe(0);
  expect(r.err).toContain(
    "Board is not set up. The next devbox up tries again"
  );
  expect(r.err).toContain(
    "another program answers on 127.0.0.1:4100, where Board listens, so devbox did not start devbox-board.service"
  );
  expect(r.err).not.toContain("started Board");
};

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

const SKILL_ADD =
  "npx -y skills add vercel/board --skill board --global --yes --copy --agent";

const skillAdds = (m: FakeMachine, from = 0) =>
  m.calls.slice(from).filter((argv) => argv.join(" ").startsWith(SKILL_ADD));

describe("Board", () => {
  test("installs @vercel/board under <data>/.local without sudo, keeps vb serve running on loopback, and a later run changes nothing", async () => {
    const m = makeMachine({ userBus: true });
    const r = await up(m, ["--apps", "t3,board"]);
    expect(r.code).toBe(0);
    expect(existsSync(vb(m))).toBe(true);
    expect(r.err).toContain(`installed Board 0.57.0 in ${path.dirname(vb(m))}`);
    expect(boardInstalls(m)).toEqual([
      [
        "npm",
        "install",
        "-g",
        "--prefix",
        path.join(m.home, ".local"),
        "@vercel/board@0.57.0",
      ],
    ]);
    expect(execStart(m)).toBe(
      `ExecStart=${vb(m)} serve --no-open --port 4100 --dir ${path.join(m.home, ".local/share/board")}`
    );
    expect(unit(m)).toContain("Restart=always");
    expect(unit(m)).toContain("RuntimeMaxSec=7d");
    expect(unit(m)).toContain(
      `Environment=MISE_DATA_DIR=${path.join(m.home, ".local/share/mise")}`
    );
    expect(m.units.get("user:devbox-board.service")).toEqual({
      active: true,
      enabled: true,
    });
    expect(r.err).toContain(
      `started Board as devbox-board.service, for this machine's agents at ${BOARD_URL}`
    );
    expect(
      m.calls.some(
        (argv) => argv[0] === "sudo" && argv.join(" ").includes("board")
      )
    ).toBe(false);

    const before = m.calls.length;
    const again = await up(m, []);
    expect(again.code).toBe(0);
    expect(again.err).toContain("No changes.");
    expect(boardInstalls(m, before)).toEqual([]);
    expect(restarts(m, before)).toEqual([]);
  });

  test("keeps the board under --data, so it survives a rebuild", async () => {
    const m = makeMachine({ userBus: true });
    const data = path.join(m.base, "persist");
    const r = await up(m, ["--apps", "t3,board", "--data", data]);
    expect(r.code).toBe(0);
    expect(existsSync(path.join(data, ".local/bin/vb"))).toBe(true);
    expect(execStart(m)).toBe(
      `ExecStart=${path.join(data, ".local/bin/vb")} serve --no-open --port 4100 --dir ${path.join(data, ".local/share/board")}`
    );
  });

  test("gives T3 Code's agents BOARD_URL for the board on this machine, and drops it with the app", async () => {
    const m = makeMachine({ userBus: true });
    await up(m, ["--apps", "t3,board"]);
    expect(t3DropIn(m)).toContain(`Environment=BOARD_URL=${BOARD_URL}`);

    await up(m, ["--apps", "t3", "--remove", "board"]);
    expect(t3DropIn(m)).not.toContain("BOARD_URL");
  });

  test("where T3 runs as a system unit, Board does too, as the user and through sudo, even from a hub-started up with no user manager", async () => {
    const m = makeMachine({ systemd: true, sudo: true, userBus: false });
    const dropIn = path.join(`${systemUnitPath(m)}.d`, "tailnet.conf");
    mkdirSync(path.dirname(dropIn), { recursive: true });
    writeFileSync(dropIn, "[Service]\nEnvironment=MINE=1\n");

    const r = await devbox(
      { HOME: m.home },
      ["up", "--agents", "none", "--apps", "t3,board"],
      { machine: m }
    );

    expect(r.code).toBe(0);
    const unitText = readFileSync(systemUnitPath(m), "utf-8");
    expect(unitText).toContain("\nUser=agent\n");
    expect(unitText).toContain("WantedBy=multi-user.target");
    expect(unitText).toContain(
      `ExecStart=${vb(m)} serve --no-open --port 4100 --dir ${path.join(m.home, ".local/share/board")}`
    );
    expect(m.calls).toContainEqual(["sudo", "-n", "tee", systemUnitPath(m)]);
    expect(m.calls).toContainEqual([
      "sudo",
      "-n",
      "systemctl",
      "restart",
      "devbox-board.service",
    ]);
    expect(
      m.calls.some(
        (argv) =>
          argv[0] === "systemctl" && argv.includes("devbox-board.service")
      )
    ).toBe(false);
    expect(existsSync(unitPath(m))).toBe(false);
    expect(m.units.get("system:devbox-board.service")).toEqual({
      active: true,
      enabled: true,
    });
    expect(
      readFileSync(path.join(m.etc, "systemd/system/devbox.service"), "utf-8")
    ).toContain(`Environment=BOARD_URL=${BOARD_URL}`);
    expect(
      readFileSync(path.join(m.etc, "profile.d/devbox.sh"), "utf-8")
    ).toContain(`export BOARD_URL='${BOARD_URL}'`);

    const again = await up(m, []);
    expect(again.err).toContain("No changes.");
    expect(readFileSync(dropIn, "utf-8")).toBe(
      "[Service]\nEnvironment=MINE=1\n"
    );
  });

  test("a drop-in of your own beside the user unit stays", async () => {
    const m = makeMachine({ userBus: true });
    const dropIn = path.join(`${unitPath(m)}.d`, "tailnet.conf");
    mkdirSync(path.dirname(dropIn), { recursive: true });
    writeFileSync(dropIn, "[Service]\nEnvironment=MINE=1\n");
    await up(m, ["--apps", "t3,board"]);
    m.boardLatest = "0.58.0";
    await up(m, []);
    expect(readFileSync(dropIn, "utf-8")).toBe(
      "[Service]\nEnvironment=MINE=1\n"
    );
  });

  test("a machine that does not choose Board gets T3's unit, drop-in and login profile exactly as before Board existed", async () => {
    const sys = makeMachine({ systemd: true, sudo: true });
    const r = await up(sys, ["--apps", "t3"]);
    expect(r.code).toBe(0);
    const home = (text: string) => text.replaceAll("<HOME>", sys.home);

    const pathLine = home(
      "Environment=PATH=<HOME>/.local/bin:<HOME>/.local/share/mise/shims:<HOME>/.bun/bin:<HOME>/.cargo/bin:/usr/local/sbin:/usr/local/bin:/usr/sbin:/usr/bin:/sbin:/bin"
    );

    expect(
      readFileSync(path.join(sys.etc, "systemd/system/devbox.service"), "utf-8")
    ).toBe(
      [
        "[Unit]",
        "Description=T3 Code, kept running by devbox",
        "After=network-online.target",
        "Wants=network-online.target",
        "",
        "[Service]",
        "User=agent",
        pathLine,
        home(
          "ExecStart=/opt/bun --no-env-file --config=/dev/null /opt/devbox/packages/cli/src/cli.ts serve --data <HOME> --port 3773 --base-dir <HOME>/.t3 --workspace <HOME>"
        ),
        "SuccessExitStatus=130",
        "Restart=always",
        "RestartSec=5",
        "",
        "[Install]",
        "WantedBy=multi-user.target",
        "",
      ].join("\n")
    );
    expect(
      readFileSync(path.join(sys.etc, "profile.d/devbox.sh"), "utf-8")
    ).toBe(
      home(
        [
          `if [ "$(id -un)" = 'agent' ]; then`,
          "  export MISE_DATA_DIR='<HOME>/.local/share/mise'",
          "  export RUSTUP_HOME='<HOME>/.rustup'",
          "  export CARGO_HOME='<HOME>/.cargo'",
          "  export CLAUDE_CONFIG_DIR='<HOME>/.claude'",
          `  export PATH='<HOME>/.local/bin':'<HOME>/.local/share/mise/shims':'<HOME>/.bun/bin':'<HOME>/.cargo/bin':"$PATH"`,
          "fi",
          "",
        ].join("\n")
      )
    );
    const settled = await up(sys, []);
    expect(settled.err).toContain("No changes.");

    const usr = makeMachine({ userBus: true });
    await up(usr, ["--apps", "t3"]);
    expect(t3DropIn(usr)).toBe(
      [
        "[Service]",
        pathLine.replaceAll(sys.home, usr.home),
        "Environment=SHELL=/bin/bash",
        "Environment=T3CODE_SERVER_BROWSER_SANDBOX=0",
        "Environment=AGENT_BROWSER_ARGS=--no-sandbox",
        "Environment=T3CODE_PORT=3773",
        `WorkingDirectory=${usr.home}`,
        "",
      ].join("\n")
    );
    const userSettled = await up(usr, []);
    expect(userSettled.err).toContain("No changes.");
  });

  test("adds the board skill for the chosen agents that take skills, once", async () => {
    const m = makeMachine({ userBus: true });

    const run = async () =>
      await devbox(
        { HOME: m.home, PATH: "/usr/bin:/bin" },
        ["up", "--agents", "claude", "--apps", "t3,board"],
        { machine: m }
      );

    const first = await run();
    expect(first.code).toBe(0);
    expect(skillAdds(m).map((argv) => argv.join(" "))).toEqual([
      `${SKILL_ADD} claude-code`,
    ]);

    const before = m.calls.length;
    const again = await run();
    expect(again.code).toBe(0);
    expect(skillAdds(m, before)).toEqual([]);
  });

  test("a Node older than 22.18 is a failed check that says to add the node tool, up still succeeds, and the next run tries again", async () => {
    const m = makeMachine({ userBus: true, node: "v20.11.1" });
    const r = await up(m, ["--apps", "t3,board", "--tools", "go,rust"]);
    expect(r.code).toBe(0);
    expect(r.err).toContain(
      "Board is not set up. The next devbox up tries again"
    );
    expect(r.err).toContain(
      "Board needs Node.js 22.18 or later, and node is v20.11.1: add the node tool: devbox up --tools node,go,rust"
    );
    expect(boardInstalls(m)).toEqual([]);
    expect(existsSync(unitPath(m))).toBe(false);

    m.node = "v22.18.0";
    const again = await up(m, []);
    expect(again.code).toBe(0);
    expect(existsSync(vb(m))).toBe(true);
    expect(m.units.get("user:devbox-board.service")?.active).toBe(true);
  });

  test("with no node, choosing Board leaves T3's environment alone and does not restart it, and once node is there one run adds BOARD_URL and the next changes nothing", async () => {
    const m = makeMachine({ userBus: true, node: null });
    await up(m, ["--apps", "t3"]);
    const before = t3DropIn(m);
    const from = m.calls.length;

    const r = await up(m, [
      "--apps",
      "t3,board",
      "--tools",
      "none",
      "--remove",
      "go,rust",
    ]);

    expect(r.code).toBe(0);
    expect(r.err).toContain(
      "Board needs Node.js 22.18 or later, and there is no node on PATH: add the node tool: devbox up --tools node"
    );
    expect(t3DropIn(m)).toBe(before);
    expect(t3Restarts(m, from)).toEqual([]);

    m.node = "v24.11.1";
    const added = m.calls.length;
    const fixed = await up(m, []);
    expect(fixed.code).toBe(0);
    expect(t3DropIn(m)).toContain(`Environment=BOARD_URL=${BOARD_URL}`);
    expect(t3Restarts(m, added)).toHaveLength(1);
    expect(m.units.get("user:devbox-board.service")?.active).toBe(true);

    const settled = await up(m, []);
    expect(settled.err).toContain("No changes.");
  });

  test("a fresh machine with a good Node ends its first run with Board running and BOARD_URL set, and the second run changes nothing", async () => {
    const m = makeMachine({ userBus: true });
    const r = await up(m, ["--apps", "t3,board"]);
    expect(r.code).toBe(0);
    expect(t3DropIn(m)).toContain(`Environment=BOARD_URL=${BOARD_URL}`);
    expect(m.units.get("user:devbox-board.service")?.active).toBe(true);
    const settled = await up(m, []);
    expect(settled.err).toContain("No changes.");
  });

  test("a newer Board on npm is installed and the board restarts on it", async () => {
    const m = makeMachine({ userBus: true });
    await up(m, ["--apps", "t3,board"]);
    m.boardLatest = "0.58.0";
    const before = m.calls.length;
    const r = await up(m, []);
    expect(r.code).toBe(0);
    expect(r.err).toContain("updated Board from 0.57.0 to 0.58.0");
    expect(boardInstalls(m, before).map((argv) => argv.at(-1))).toEqual([
      "@vercel/board@0.58.0",
    ]);
    expect(restarts(m, before)).toHaveLength(1);
  });

  test("a run killed after it updated Board leaves the restart to the next run", async () => {
    const m = makeMachine({ userBus: true });
    await up(m, ["--apps", "t3,board"]);
    m.boardLatest = "0.58.0";
    m.respond = killedAt((argv) => argv[2] === "daemon-reload");
    await up(m, []).catch(() => null);
    m.respond = () => {};

    const before = m.calls.length;
    await up(m, []);
    const again = await up(m, []);

    expect(restarts(m, before)).toHaveLength(1);
    expect(again.err).toContain("No changes.");
  });

  test("a run killed before it took Board off leaves the restart an earlier run owed to the next run", async () => {
    const m = makeMachine({ userBus: true });
    await up(m, ["--apps", "t3,board"]);
    m.boardLatest = "0.58.0";
    m.respond = killedAt((argv) => argv[2] === "daemon-reload");
    await up(m, []).catch(() => null);
    m.respond = killedAt((argv) => argv[2] === "disable");
    await up(m, ["--apps", "t3", "--remove", "board"]).catch(() => null);
    m.respond = () => {};

    const before = m.calls.length;
    await up(m, ["--apps", "t3,board"]);

    expect(restarts(m, before)).toHaveLength(1);
  });

  test("npm not answering keeps the installed Board, and with none installed is a failed check", async () => {
    const m = makeMachine({ userBus: true });
    await up(m, ["--apps", "t3,board"]);
    m.boardLatest = null;
    const kept = await up(m, []);
    expect(kept.code).toBe(0);
    expect(kept.err).toContain(
      "skipped updating Board: npm gave no version, keeping 0.57.0"
    );

    const fresh = makeMachine({ userBus: true, boardLatest: null });
    const r = await up(fresh, ["--apps", "t3,board"]);
    expect(r.code).toBe(0);
    expect(r.err).toContain(
      "Board is not set up. The next devbox up tries again"
    );
  });

  test.each(['"0.58.0"', "npm warn config json\n0.58.0"])(
    "npm printing %j keeps the installed Board and still starts a stopped one",
    async (printed) => {
      const m = makeMachine({ userBus: true });
      await up(m, ["--apps", "t3,board"]);
      m.boardLatest = printed;
      m.units.set("user:devbox-board.service", {
        active: false,
        enabled: true,
      });
      const before = m.calls.length;
      const r = await up(m, []);
      expect(r.code).toBe(0);
      expect(r.err).toContain(
        "skipped updating Board: npm gave no version, keeping 0.57.0"
      );
      expect(boardInstalls(m, before)).toEqual([]);
      expect(restarts(m, before)).toHaveLength(1);
      expect(m.units.get("user:devbox-board.service")?.active).toBe(true);
    }
  );

  test("a failed install is a failed check, up still succeeds, and the next run tries again", async () => {
    const m = makeMachine({ userBus: true });
    m.brokenInstallers.add("board");
    const r = await up(m, ["--apps", "t3,board"]);
    expect(r.code).toBe(0);
    expect(r.err).toContain(
      "Board is not set up. The next devbox up tries again"
    );
    expect(r.err).toContain("board: install failed");

    m.brokenInstallers.delete("board");
    const again = await up(m, []);
    expect(again.code).toBe(0);
    expect(existsSync(vb(m))).toBe(true);
  });

  test("another program on port 4100 is a failed check, Board is not started, each run tries again, and once the port is free a run starts it and the next changes nothing", async () => {
    const m = makeMachine({ userBus: true, boardPortHeld: true });

    refusedForPort(await up(m, ["--apps", "t3,board"]));
    const from = m.calls.length;
    refusedForPort(await up(m, []));
    expect(restarts(m)).toEqual([]);
    expect(
      m.calls
        .slice(from)
        .filter((argv) => argv.join(" ").includes("is-active devbox-board"))
    ).not.toEqual([]);

    m.boardPortHeld = false;
    const freed = await up(m, []);
    expect(freed.err).toContain("started Board as devbox-board.service");
    const settled = await up(m, []);
    expect(settled.err).toContain("No changes.");
  });

  test("a board that exits right after it starts is a failed check that names its log, not a start, and the next run tries again", async () => {
    const m = makeMachine({ userBus: true, boardStays: false });
    const r = await up(m, ["--apps", "t3,board"]);
    expect(r.code).toBe(0);
    expect(restarts(m)).toHaveLength(1);
    expect(r.err).toContain(
      "Board did not stay up: devbox-board.service is inactive right after it started, most often because another program holds port 4100: its log is in `journalctl --user -u devbox-board.service`"
    );
    expect(r.err).not.toContain("started Board");

    m.boardStays = true;
    const again = await up(m, []);
    expect(again.err).toContain("started Board as devbox-board.service");
    const settled = await up(m, []);
    expect(settled.err).toContain("No changes.");
  });

  test("a stopped board is started again", async () => {
    const m = makeMachine({ userBus: true });
    await up(m, ["--apps", "t3,board"]);
    m.units.set("user:devbox-board.service", { active: false, enabled: true });
    const before = m.calls.length;
    const r = await up(m, []);
    expect(r.code).toBe(0);
    expect(restarts(m, before)).toHaveLength(1);
    expect(m.units.get("user:devbox-board.service")?.active).toBe(true);
  });

  test("with no systemd to run T3, it installs Board, says how to run it, and puts BOARD_URL nowhere", async () => {
    const m = makeMachine({ sudo: true });
    const r = await up(m, ["--apps", "t3,board", "--supervisor", "detached"]);
    expect(r.code).toBe(0);
    expect(existsSync(vb(m))).toBe(true);
    expect(r.err).toContain(
      `skipped keeping Board running: no systemd runs T3 Code here, so nothing keeps it up. Run \`${vb(m)} serve --no-open --port 4100 --dir ${path.join(m.home, ".local/share/board")}\` yourself, and give your agents BOARD_URL=${BOARD_URL}`
    );
    expect(existsSync(unitPath(m))).toBe(false);
    expect(existsSync(systemUnitPath(m))).toBe(false);
    expect(
      readFileSync(path.join(m.etc, "profile.d/devbox.sh"), "utf-8")
    ).not.toContain("BOARD_URL");
  });

  test("unticked after a run that added its skill and failed right there, the skill comes off too", async () => {
    const m = makeMachine({ userBus: true });
    m.respond = (argv) => {
      if (argv[0] !== "npx" || argv[3] !== "add") {
        return;
      }

      m.skills.add("board");

      return { code: 1, stdout: "", stderr: "skills: connection reset" };
    };

    const stopped = await upForClaude(m, "t3,board");
    expect(stopped.err).toContain("skills: connection reset");
    expect(m.skills.has("board")).toBe(true);
    m.respond = () => {};

    await upForClaude(m, "t3", "board");
    expect(m.skills.has("board")).toBe(false);
  });

  test("ticked again after a run that took its skill off and failed right there, the skill goes back on", async () => {
    const m = makeMachine({ userBus: true });
    await upForClaude(m, "t3,board");
    m.respond = (argv) => {
      if (argv[0] !== "npx" || argv[3] !== "remove") {
        return;
      }

      m.skills.delete("board");

      return { code: 1, stdout: "", stderr: "skills: lock held" };
    };

    const stopped = await upForClaude(m, "t3", "board");
    expect(stopped.err).toContain("skills: lock held");
    expect(m.skills.has("board")).toBe(false);
    m.respond = () => {};

    await upForClaude(m, "t3,board");
    expect(m.skills.has("board")).toBe(true);
  });

  test("unticked, Board comes off the machine and its messages stay, and the run after changes nothing", async () => {
    const m = makeMachine({ userBus: true });

    await upForClaude(m, "t3,board");
    const messages = path.join(m.home, ".local/share/board");
    mkdirSync(messages, { recursive: true });
    writeFileSync(path.join(messages, "board.db"), "my messages");

    const r = await upForClaude(m, "t3", "board");
    expect(r.code).toBe(0);
    expect(existsSync(vb(m))).toBe(false);
    expect(
      existsSync(path.join(m.home, ".local/lib/node_modules/@vercel/board"))
    ).toBe(false);
    expect(existsSync(unitPath(m))).toBe(false);
    expect(m.units.get("user:devbox-board.service")).toEqual({
      active: false,
      enabled: false,
    });
    expect(
      m.calls.some(
        (argv) => argv.join(" ") === "npx -y skills remove board --global --yes"
      )
    ).toBe(true);
    expect(existsSync(path.join(m.home, ".config/devbox/board-skill"))).toBe(
      false
    );
    expect(readFileSync(path.join(messages, "board.db"), "utf-8")).toBe(
      "my messages"
    );
    expect(r.err).toContain("removed Board");
    expect(r.err).toContain(
      `kept Board's messages in ${messages}. \`rm -rf '${messages}'\` deletes them`
    );
    expect(r.err).not.toContain("No changes.");

    const again = await upForClaude(m, "t3");
    expect(again.code).toBe(0);
    expect(again.err).toContain("No changes.");
    expect(again.err).not.toContain("Board");
  });

  test("unticked, a Board the person installed stays, and the unit devbox gave it goes", async () => {
    const m = makeMachine({ userBus: true });
    const pkg = path.join(m.home, ".local/lib/node_modules/@vercel/board");
    mkdirSync(pkg, { recursive: true });
    writeFileSync(
      path.join(pkg, "package.json"),
      JSON.stringify({ version: "0.1.0" })
    );

    await up(m, ["--apps", "board"]);
    expect(existsSync(unitPath(m))).toBe(true);
    await up(m, ["--apps", "none", "--remove", "board"]);

    expect(existsSync(unitPath(m))).toBe(false);
    expect(existsSync(path.join(pkg, "package.json"))).toBe(true);
  });

  test("unticked where it ran as a system unit, its unit comes off through sudo", async () => {
    const m = makeMachine({ systemd: true, sudo: true });
    await up(m, ["--apps", "t3,board"]);
    const r = await up(m, ["--apps", "t3", "--remove", "board"]);
    expect(r.code).toBe(0);
    expect(existsSync(systemUnitPath(m))).toBe(false);
    expect(m.units.get("system:devbox-board.service")).toEqual({
      active: false,
      enabled: false,
    });
    expect(m.calls).toContainEqual([
      "sudo",
      "-n",
      "systemctl",
      "disable",
      "--now",
      "devbox-board.service",
    ]);
    expect(existsSync(vb(m))).toBe(false);
  });

  test("unticked with no systemd, its package comes off and there is no unit to stop", async () => {
    const m = makeMachine();
    await up(m, ["--apps", "t3,board", "--supervisor", "detached"]);

    const r = await up(m, [
      "--apps",
      "t3",
      "--supervisor",
      "detached",
      "--remove",
      "board",
    ]);

    expect(r.code).toBe(0);
    expect(existsSync(vb(m))).toBe(false);
    expect(r.err).not.toContain("devbox-board.service");
  });

  test("a removal that fails is a failed check, the run goes on, and the next run finishes it", async () => {
    const m = makeMachine({ userBus: true });
    await up(m, ["--apps", "t3,board"]);
    m.respond = (argv) =>
      argv[1] === "rm" && argv.at(-1) === "@vercel/board"
        ? { code: 1, stdout: "", stderr: "npm error EACCES" }
        : undefined;

    const failed = await up(m, ["--apps", "t3,herdr", "--remove", "board"]);
    expect(failed.code).toBe(0);
    expect(failed.err).toContain(
      "Board is not removed. The next devbox up tries again"
    );
    expect(failed.err).toContain("npm error EACCES");
    expect(failed.err).toContain("installed herdr");
    expect(existsSync(vb(m))).toBe(true);
    expect(existsSync(unitPath(m))).toBe(false);

    m.respond = () => {};

    const retried = await up(m, []);
    expect(retried.code).toBe(0);
    expect(retried.err).toContain("removed Board");
    expect(existsSync(vb(m))).toBe(false);

    const again = await up(m, []);
    expect(again.err).toContain("No changes.");
  });

  test("a run cut short after it saved the new choice leaves Board for the next run to remove", async () => {
    const m = makeMachine({ userBus: true });
    await up(m, ["--apps", "t3,board"]);
    writeFileSync(
      path.join(m.home, ".config/devbox/apps.json"),
      `${JSON.stringify({ apps: ["t3"] }, null, 2)}\n`
    );

    const r = await up(m, []);
    expect(r.code).toBe(0);
    expect(r.err).toContain("apps        t3 (saved)");
    expect(existsSync(vb(m))).toBe(false);
    expect(m.units.get("user:devbox-board.service")?.active).toBe(false);
  });

  test("on a machine set up before devbox kept a list of what it installed, the saved choice says what to remove", async () => {
    const m = makeMachine({ userBus: true });
    await up(m, ["--apps", "t3,board"]);
    rmSync(path.join(m.home, ".config/devbox/installed-apps.json"));

    const r = await up(m, ["--apps", "t3", "--remove", "board"]);
    expect(r.code).toBe(0);
    expect(existsSync(vb(m))).toBe(false);
  });

  test("chosen again after it was dropped, Board's skill goes in again, even when devbox's note says the agents had it", async () => {
    const m = makeMachine({ userBus: true });

    await upForClaude(m, "t3,board");
    await upForClaude(m, "t3", "board");
    const before = m.calls.length;
    const r = await upForClaude(m, "t3,board");
    expect(r.code).toBe(0);
    expect(skillAdds(m, before).map((argv) => argv.join(" "))).toEqual([
      `${SKILL_ADD} claude-code`,
    ]);
    expect(r.err).toContain("added Board's skill for claude-code");
  });
});
