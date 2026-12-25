import { describe, expect, test } from "bun:test";
import {
  chmodSync,
  existsSync,
  lstatSync,
  mkdirSync,
  readFileSync,
  readlinkSync,
  rmSync,
  symlinkSync,
  writeFileSync,
} from "node:fs";
import path from "node:path";

import { absolutePath } from "@devbox/machine/paths.ts";
import { Option } from "effect";

import {
  claudeHomes,
  instructionsPath,
  SHIPPED_INSTRUCTIONS,
} from "../src/machine/instructions.ts";
import { linkInstructions } from "../src/machine/setup.ts";
import { makeMachine } from "./support/host.ts";
import { runWith } from "./support/run.ts";

const SETTINGS = JSON.stringify({
  providerInstances: {
    claudeAgent: { driver: "claudeAgent" },
    claudeAgent_pun: {
      driver: "claudeAgent",
      config: { homePath: "~/.claude-pun" },
    },
    claudeAgent_work: {
      driver: "claudeAgent",
      config: { homePath: "/srv/claude-work" },
    },
    codex: { driver: "codex", config: { homePath: "~/.codex" } },
  },
});

describe("which Claude homes get instructions", () => {
  test("every claudeAgent instance in T3's settings, and no other driver", () => {
    expect(claudeHomes(Option.some(SETTINGS), "/home/me", "/data")).toEqual([
      "/data/.claude",
      "/home/me/.claude-pun",
      "/srv/claude-work",
    ]);
  });

  test("an instance whose homePath is empty lives in $CLAUDE_CONFIG_DIR", () => {
    const settings = JSON.stringify({
      providerInstances: {
        claudeAgent: { driver: "claudeAgent", config: { homePath: "" } },
        claudeAgent_blank: { driver: "claudeAgent", config: { homePath: " " } },
      },
    });

    expect(claudeHomes(Option.some(settings), "/home/me", "/data")).toEqual([
      "/data/.claude",
    ]);
  });

  test("only $CLAUDE_CONFIG_DIR when T3 has no settings yet or they do not parse", () => {
    expect(claudeHomes(Option.none(), "/home/me", "/data")).toEqual([
      "/data/.claude",
    ]);
    expect(claudeHomes(Option.some("not json"), "/home/me", "/data")).toEqual([
      "/data/.claude",
    ]);
    expect(claudeHomes(Option.some("{}"), "/home/me", "/data")).toEqual([
      "/data/.claude",
    ]);
  });
});

const machine = () => {
  const m = makeMachine();
  const baseDir = path.join(m.home, ".t3");
  mkdirSync(path.join(baseDir, "userdata"), { recursive: true });
  writeFileSync(
    path.join(baseDir, "userdata", "settings.json"),
    JSON.stringify({
      providerInstances: {
        claudeAgent: { driver: "claudeAgent" },
        claudeAgent_pun: {
          driver: "claudeAgent",
          config: { homePath: "~/.claude-pun" },
        },
      },
    })
  );
  const shipped = path.join(m.base, "devbox", "instructions", "AGENTS.md");
  mkdirSync(path.dirname(shipped), { recursive: true });
  writeFileSync(shipped, "# Someone else's rules\n");
  const source = instructionsPath(m.home);
  mkdirSync(path.join(source, ".."), { recursive: true });
  writeFileSync(source, "# Rules\n\n- Reply in Thai.\n");

  const run = async () =>
    await runWith(
      m,
      linkInstructions(
        { data: absolutePath(m.home), baseDir: absolutePath(baseDir) },
        m.home,
        shipped
      )
    );

  const file = (home: string) => path.join(m.home, home, "CLAUDE.md");

  const put = (home: string, text: string) => {
    mkdirSync(path.join(m.home, home), { recursive: true });
    writeFileSync(file(home), text);
  };

  return { m, run, file, put, shipped, source };
};

describe("linkInstructions", () => {
  test("a machine whose person wrote no rules gets none, and a home linked before keeps its link", async () => {
    const { m, run, file, shipped, source } = machine();
    rmSync(source);
    mkdirSync(path.join(m.home, ".claude-pun"), { recursive: true });
    symlinkSync(shipped, file(".claude-pun"));
    const r = await run();
    expect(existsSync(file(".claude"))).toBe(false);
    expect(readlinkSync(file(".claude-pun"))).toBe(shipped);
    expect(r.err).not.toContain("instructions:");
  });

  test("moves a home linked to devbox's own copy to the person's rules", async () => {
    const { m, run, file, shipped, source } = machine();
    mkdirSync(path.join(m.home, ".claude"), { recursive: true });
    symlinkSync(shipped, file(".claude"));
    await run();
    expect(readlinkSync(file(".claude"))).toBe(source);
  });

  test("links CLAUDE.md in each home to the one AGENTS.md, then changes nothing", async () => {
    const { run, file, source } = machine();
    const first = await run();
    expect(readlinkSync(file(".claude"))).toBe(source);
    expect(readlinkSync(file(".claude-pun"))).toBe(source);
    expect(readFileSync(file(".claude-pun"), "utf-8")).toBe(
      "# Rules\n\n- Reply in Thai.\n"
    );
    expect(first.err).toContain("instructions: linked CLAUDE.md in");

    const second = await run();
    expect(second.err).toContain("instructions: up to date");
    expect(second.err).not.toContain("linked");
  });

  test("an edit to AGENTS.md shows in every home without another run", async () => {
    const { run, file, source } = machine();
    await run();
    writeFileSync(source, "new rule\n");
    expect(readFileSync(file(".claude"), "utf-8")).toBe("new rule\n");
  });

  test("leaves a CLAUDE.md it cannot read alone, as one sudo wrote", async () => {
    const { run, file, put } = machine();
    put(".claude", "mine\n");
    chmodSync(file(".claude"), 0);
    const { err } = await run();
    chmodSync(file(".claude"), 0o600);
    expect(readFileSync(file(".claude"), "utf-8")).toBe("mine\n");
    expect(err).toContain(`left ${file(".claude")} alone`);
  });

  test("leaves a CLAUDE.md it cannot read alone while the rules are empty too", async () => {
    const { run, file, put, source } = machine();
    writeFileSync(source, "");
    put(".claude", "mine\n");
    chmodSync(file(".claude"), 0);
    await run();
    expect(lstatSync(file(".claude")).isSymbolicLink()).toBe(false);
    chmodSync(file(".claude"), 0o600);
    expect(readFileSync(file(".claude"), "utf-8")).toBe("mine\n");
  });

  test("replaces a regular file that is an exact copy of AGENTS.md", async () => {
    const { run, file, put, source } = machine();
    put(".claude", "# Rules\n\n- Reply in Thai.\n");
    await run();
    expect(readlinkSync(file(".claude"))).toBe(source);
  });

  test("leaves a different CLAUDE.md, says so, and still links the other home", async () => {
    const { run, file, put, source } = machine();
    put(".claude", "# Mine\n");
    const r = await run();
    expect(lstatSync(file(".claude")).isSymbolicLink()).toBe(false);
    expect(readFileSync(file(".claude"), "utf-8")).toBe("# Mine\n");
    expect(r.err).toContain(
      `instructions: left ${file(".claude")} alone, it is not a copy of ${source}`
    );
    expect(readlinkSync(file(".claude-pun"))).toBe(source);
  });

  test("leaves a link that points somewhere else", async () => {
    const { m, run, file } = machine();
    const mine = path.join(m.base, "mine.md");
    writeFileSync(mine, "# Mine\n");
    mkdirSync(path.join(m.home, ".claude"), { recursive: true });
    symlinkSync(mine, file(".claude"));
    await run();
    expect(readlinkSync(file(".claude"))).toBe(mine);
  });

  test("links again a link whose target is gone, as after AGENTS.md moved", async () => {
    const { m, run, file, source } = machine();
    mkdirSync(path.join(m.home, ".claude"), { recursive: true });
    symlinkSync(path.join(m.base, "moved-away", "AGENTS.md"), file(".claude"));
    await run();
    expect(readlinkSync(file(".claude"))).toBe(source);
  });
});

test("the repo still ships the file that homes linked before point at", () => {
  expect(existsSync(SHIPPED_INSTRUCTIONS)).toBe(true);
});
