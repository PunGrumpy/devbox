import path from "node:path";

import { heard } from "../../../../packages/cli/src/hub/api.ts";
import { enroll, take } from "../../../../packages/cli/src/hub/enroll.ts";
import { keepHalf, served } from "../../../../packages/cli/src/hub/sample.ts";
import {
  running,
  writeSession,
} from "../../../../packages/cli/test/support/agents.ts";
import { makeMachine } from "../../../../packages/cli/test/support/host.ts";
import { reporting } from "../../../../packages/cli/test/support/hubs.ts";
import { memoryKv } from "../../../../packages/cli/test/support/kv.ts";
import {
  halfLineOf,
  signedInCache,
  signedOutCache,
  T3_AT,
  writeT3,
} from "../../../../packages/cli/test/support/t3.ts";
import { agentLine } from "../../../../packages/machine/src/workspace.ts";

const m = makeMachine();

m.pages.set(
  "http://127.0.0.1:3773/.well-known/t3/environment",
  JSON.stringify({
    environmentId: "env-7",
    label: "edge-7",
    platform: { os: "linux" },
    serverVersion: "0.1.19",
  })
);

writeT3(path.join(m.home, ".t3"), {
  projects: { p1: { title: "acme-corp/billing" } },
  threads: [
    {
      id: "thread:asks/1",
      title: "Choose how invites expire",
      requests: ["pending"],
      runs: [{ status: "running" }],
      payload: {
        modelSelection: { instanceId: "claude_work", model: "claude-opus-5-6" },
        pullRequests: [{ number: 214, snapshot: { state: "open" } }],
      },
    },
    {
      id: "works",
      title: "Review the page",
      runs: [{ status: "running" }],
      payload: {
        modelSelection: { instanceId: "codex", model: "gpt-5.5" },
        launchedFrom: { threadId: "thread:asks/1" },
      },
    },
    { id: "broke", title: "Move the site", runs: [{ status: "failed" }] },
    ...Array.from({ length: 58 }, (_, i) => ({
      id: `rests-${i}`,
      title: `Rests ${i}`,
    })),
    { id: "over", payload: { settledOverride: "settled" } },
  ],
  settings: {
    providerInstances: {
      claude_work: { driver: "claudeAgent", displayName: "Work" },
      claude_home: { driver: "claudeAgent", displayName: "Home" },
    },
  },
  caches: {
    claude_work: signedInCache("claudeAgent"),
    claude_home: signedOutCache("claudeAgent"),
    codex: signedInCache("codex", { displayName: "Codex" }),
  },
});

running(
  m,
  { name: "herdr", pid: 600, terminal: 0 },
  { folder: "/srv/work/shop", name: "claude", parent: 600, pid: 700 },
  { folder: "/srv/work/infra", name: "codex", pid: 800 }
);

writeSession(m, 700, { cwd: "/srv/work/shop", status: "waiting" });

const line = await halfLineOf(m);
const relayed = agentLine(line);

if (relayed.kind !== "half") {
  throw new Error(`devboxd reads the half as ${relayed.kind}`);
}

const now = Date.parse(T3_AT);
const kv = memoryKv();

take(kv, enroll(kv, "edge-7", now).code, now);

const meant = heard({ name: "edge-7", latest: null }, relayed.frame, now);

if (meant.kind !== "half") {
  throw new Error(`the hub reads the half as ${meant.kind}`);
}

keepHalf(kv, "edge-7", meant.half, meant.receivedAt);

const { latest, ...socket } = reporting(now, "edge-7");

const fromDevboxd = {
  ...socket,
  latest: {
    ...latest,
    report: {
      ...latest.report,
      daemon: { version: "0.2.0" },
      workspace: { user: "dev", heardAt: T3_AT, missing: null },
    },
  },
};

console.log(JSON.stringify(served(kv, [fromDevboxd], now)));
