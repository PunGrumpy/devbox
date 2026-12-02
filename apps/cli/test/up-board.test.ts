import { describe, expect, test } from "bun:test";
import { existsSync, readFileSync } from "node:fs";
import path from "node:path";

import { makeMachine } from "./support/host.ts";
import type { FakeMachine } from "./support/host.ts";
import { devbox } from "./support/run.ts";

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

const unit = (m: FakeMachine) => readFileSync(unitPath(m), "utf-8");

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

const SKILL_ADD =
  "npx -y skills add vercel/board --skill board --global --yes --copy --agent";

const skillAdds = (m: FakeMachine, from = 0) =>
  m.calls.slice(from).filter((argv) => argv.join(" ").startsWith(SKILL_ADD));

describe("Board", () => {
  test("installs @vercel/board under <data>/.local without sudo, keeps vb serve running on loopback, and a later run changes nothing", async () => {
    const m = makeMachine({ userBus: true });
    const r = await up(m, ["--apps", "board"]);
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
    const r = await up(m, ["--apps", "board", "--data", data]);
    expect(r.code).toBe(0);
    expect(existsSync(path.join(data, ".local/bin/vb"))).toBe(true);
    expect(execStart(m)).toBe(
      `ExecStart=${path.join(data, ".local/bin/vb")} serve --no-open --port 4100 --dir ${path.join(data, ".local/share/board")}`
    );
  });

  test("gives T3 Code's agents BOARD_URL for the board on this machine, and drops it with the app", async () => {
    const m = makeMachine({ userBus: true });
    await up(m, ["--apps", "board"]);
    expect(t3DropIn(m)).toContain(`Environment=BOARD_URL=${BOARD_URL}`);

    await up(m, ["--apps", "none"]);
    expect(t3DropIn(m)).not.toContain("BOARD_URL");
  });

  test("puts BOARD_URL in devbox's own unit for T3, and in the login profile", async () => {
    const m = makeMachine({ systemd: true, sudo: true });
    const r = await up(m, ["--apps", "board"]);
    expect(r.code).toBe(0);
    expect(
      readFileSync(path.join(m.etc, "systemd/system/devbox.service"), "utf-8")
    ).toContain(`Environment=BOARD_URL=${BOARD_URL}`);
    expect(
      readFileSync(path.join(m.etc, "profile.d/devbox.sh"), "utf-8")
    ).toContain(`export BOARD_URL='${BOARD_URL}'`);
  });

  test("a machine without Board has no BOARD_URL anywhere", async () => {
    const m = makeMachine({ systemd: true, sudo: true });
    await up(m, ["--apps", "herdr"]);
    expect(
      readFileSync(path.join(m.etc, "systemd/system/devbox.service"), "utf-8")
    ).not.toContain("BOARD_URL");
    expect(
      readFileSync(path.join(m.etc, "profile.d/devbox.sh"), "utf-8")
    ).not.toContain("BOARD_URL");
  });

  test("adds the board skill for the chosen agents that take skills, once", async () => {
    const m = makeMachine({ userBus: true });

    const run = async () =>
      await devbox(
        { HOME: m.home, PATH: "/usr/bin:/bin" },
        ["up", "--agents", "claude", "--apps", "board"],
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
    const r = await up(m, ["--apps", "board", "--tools", "go,rust"]);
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

  test("no node at all is the same failed check", async () => {
    const m = makeMachine({ userBus: true, node: null });
    const r = await up(m, ["--apps", "board", "--tools", "none"]);
    expect(r.code).toBe(0);
    expect(r.err).toContain(
      "Board needs Node.js 22.18 or later, and there is no node on PATH: add the node tool: devbox up --tools node"
    );
  });

  test("a newer Board on npm is installed and the board restarts on it", async () => {
    const m = makeMachine({ userBus: true });
    await up(m, ["--apps", "board"]);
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

  test("npm not answering keeps the installed Board, and with none installed is a failed check", async () => {
    const m = makeMachine({ userBus: true });
    await up(m, ["--apps", "board"]);
    m.boardLatest = null;
    const kept = await up(m, []);
    expect(kept.code).toBe(0);
    expect(kept.err).toContain(
      "skipped updating Board: npm gave no version, keeping 0.57.0"
    );

    const fresh = makeMachine({ userBus: true, boardLatest: null });
    const r = await up(fresh, ["--apps", "board"]);
    expect(r.code).toBe(0);
    expect(r.err).toContain(
      "Board is not set up. The next devbox up tries again"
    );
  });

  test.each(['"0.58.0"', "npm warn config json\n0.58.0"])(
    "npm printing %j keeps the installed Board and still starts a stopped one",
    async (printed) => {
      const m = makeMachine({ userBus: true });
      await up(m, ["--apps", "board"]);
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
    const r = await up(m, ["--apps", "board"]);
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

  test("a stopped board is started again", async () => {
    const m = makeMachine({ userBus: true });
    await up(m, ["--apps", "board"]);
    m.units.set("user:devbox-board.service", { active: false, enabled: true });
    const before = m.calls.length;
    const r = await up(m, []);
    expect(r.code).toBe(0);
    expect(restarts(m, before)).toHaveLength(1);
    expect(m.units.get("user:devbox-board.service")?.active).toBe(true);
  });

  test("without a systemd user manager it installs Board and says how to run it", async () => {
    const m = makeMachine();
    const r = await up(m, ["--apps", "board", "--supervisor", "detached"]);
    expect(r.code).toBe(0);
    expect(existsSync(vb(m))).toBe(true);
    expect(r.err).toContain(
      `skipped keeping Board running: no systemd user manager answers here. Run \`${vb(m)} serve --no-open --port 4100 --dir ${path.join(m.home, ".local/share/board")}\` yourself, and agents reach it with BOARD_URL=${BOARD_URL}`
    );
    expect(existsSync(unitPath(m))).toBe(false);
  });

  test("dropped, it stays installed and running, and up says how to stop and remove it", async () => {
    const m = makeMachine({ userBus: true });
    await up(m, ["--apps", "board"]);
    const r = await up(m, ["--apps", "none"]);
    expect(r.err).toContain(
      `skipped Board: no longer chosen, left installed. \`systemctl --user disable --now devbox-board.service\` stops it, \`npm rm -g --prefix ${path.join(m.home, ".local")} @vercel/board\` removes it, and deleting ${path.join(m.home, ".local/share/board")} removes its messages`
    );
    expect(existsSync(vb(m))).toBe(true);
    expect(m.units.get("user:devbox-board.service")?.active).toBe(true);
  });
});
