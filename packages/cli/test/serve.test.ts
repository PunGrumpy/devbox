import { describe, expect, test } from "bun:test";
import {
  chmodSync,
  existsSync,
  mkdirSync,
  readFileSync,
  writeFileSync,
} from "node:fs";
import path from "node:path";

import { makeMachine } from "./support/host.ts";
import type { FakeMachine } from "./support/host.ts";
import { start } from "./support/run.ts";

const untilExists = async (file: string, attempts = 100) => {
  if (attempts === 0 || existsSync(file)) {
    return;
  }

  await Bun.sleep(50);
  await untilExists(file, attempts - 1);
};

const t3Env = async (m: FakeMachine) => {
  const dump = path.join(m.home, "t3-env");
  const t3 = path.join(m.home, ".local/bin/t3");
  mkdirSync(path.dirname(t3), { recursive: true });
  writeFileSync(
    t3,
    `#!/bin/sh\nenv > '${dump}.new' && mv '${dump}.new' '${dump}'\n`
  );
  chmodSync(t3, 0o755);

  const running = start({ HOME: m.home }, ["serve", "--no-setup"], {
    machine: m,
  });

  await untilExists(dump);

  await running.stop();

  return readFileSync(dump, "utf-8").split("\n");
};

describe("devbox serve", () => {
  test("where user namespaces are blocked, T3 and the agents it starts run Chrome with --no-sandbox", async () => {
    const env = await t3Env(makeMachine());
    expect(env).toContain("T3CODE_SERVER_BROWSER_SANDBOX=0");
    expect(env).toContain("AGENT_BROWSER_ARGS=--no-sandbox");
  });

  test("where they work, Chrome keeps its sandbox", async () => {
    const m = makeMachine();
    m.respond = (argv) =>
      argv[0] === "unshare" ? { code: 0, stdout: "", stderr: "" } : undefined;

    const env = await t3Env(m);
    expect(env).toContain("T3CODE_SERVER_BROWSER_SANDBOX=1");
    expect(env.some((line) => line.startsWith("AGENT_BROWSER_ARGS="))).toBe(
      false
    );
  });
});
