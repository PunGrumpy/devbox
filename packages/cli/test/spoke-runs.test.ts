import { describe, expect, test } from "bun:test";
import { mkdirSync, readdirSync, readFileSync, writeFileSync } from "node:fs";
import path from "node:path";

import { fitRuns } from "@devbox/daemon/report.ts";
import { beginRun } from "@devbox/daemon/runs.ts";
import { Report } from "@devbox/machine/fleet.ts";
import { recordingExit } from "@devbox/machine/host.ts";
import { publicKeyOf, signRequest } from "@devbox/machine/signed.ts";
import type { Do } from "@devbox/machine/signed.ts";
import { SpokeAnswer } from "@devbox/machine/vitals.ts";
import type { Run } from "@devbox/machine/vitals.ts";
import {
  keepable,
  MAX_ATTACHMENT_BYTES,
  MAX_FRAME_BYTES,
  storedBytes,
} from "@devbox/machine/wire.ts";
import { BunServices } from "@effect/platform-bun";
import { Effect, Layer, Schema } from "effect";

import { heard } from "../src/hub/api.ts";
import { freePort } from "../src/machine/proxy.ts";
import { endRun, makeMachine, REX_LOGIN } from "./support/host.ts";
import type { FakeMachine } from "./support/host.ts";
import { readJson } from "./support/json.ts";
import { dashedHubKey } from "./support/keys.ts";
import { machineLayer, start, waitForSpoke } from "./support/run.ts";

const ChallengeSchema = Schema.Struct({ nonce: Schema.String });

const hubKey = dashedHubKey();
const KEY = publicKeyOf(hubKey);

const dataOf = (m: FakeMachine) => path.join(m.base, "data");

const runsDirOf = (m: FakeMachine) =>
  path.join(dataOf(m), ".devbox-logs", "runs");

const setUpMachine = () => {
  const m = makeMachine();
  m.respond = (argv) =>
    argv[0] === "systemd-detect-virt"
      ? { code: 0, stdout: "kvm\n", stderr: "" }
      : undefined;

  mkdirSync(path.join(m.home, ".config", "devbox"), { recursive: true });
  writeFileSync(
    path.join(m.home, ".config", "devbox", "machine.json"),
    JSON.stringify({
      name: "edge-7",
      port: 3773,
      data: dataOf(m),
      baseDir: path.join(dataOf(m), ".t3"),
      t3: path.join(dataOf(m), ".local", "bin", "t3"),
      up: ["--spoke", "--name", "edge-7"],
    })
  );

  return m;
};

const running = async (m: FakeMachine) => {
  const port = await Effect.runPromise(freePort);

  const spoke = start(
    { HOME: m.home },
    ["spoke", "--port", String(port), `--trust=${KEY}`],
    { machine: m }
  );

  await waitForSpoke(spoke);

  return { spoke, base: `http://127.0.0.1:${port}` };
};

const CHOICES = { agents: "claude", apps: "none", tools: "none" };

const ask = async (base: string, action: Do = "update") => {
  const challenge = await fetch(`${base}/api/challenge`);
  const { nonce } = readJson(ChallengeSchema, await challenge.text());

  const signed = signRequest(
    hubKey,
    new Date(),
    nonce,
    action,
    action === "apply" ? CHOICES : {}
  );

  const response = await fetch(`${base}/api/do`, {
    method: "POST",
    headers: { "content-type": "application/json", ...signed.headers },
    body: signed.body,
  });

  return response.status;
};

const runsOf = async (base: string) => {
  const response = await fetch(`${base}/api/spoke`);

  return Schema.decodeUnknownSync(SpokeAnswer)(await response.text()).runs;
};

const withSpoke = async (
  check: (m: FakeMachine, base: string) => Promise<void>
) => {
  const m = setUpMachine();
  const { spoke, base } = await running(m);

  try {
    await check(m, base);
  } finally {
    await spoke.stop();
  }
};

const byText = (a: string, b: string) => a.localeCompare(b);

const pastRecord = (dir: string, id: string) => {
  mkdirSync(dir, { recursive: true });
  writeFileSync(
    path.join(dir, `${id}.json`),
    JSON.stringify({ what: "update", startedAt: "2026-12-02T09:00:00.000Z" })
  );
  writeFileSync(path.join(dir, `${id}.log`), "done\n");
};

const runEach: (
  m: FakeMachine,
  base: string,
  count: number,
  ids?: readonly string[]
) => Promise<readonly string[]> = async (m, base, count, ids = []) => {
  if (ids.length === count) {
    return ids;
  }

  expect(await ask(base, "update")).toBe(202);
  const [newest] = (await runsOf(base)) ?? [];
  endRun(m, 0, `run ${ids.length}\n`);

  return await runEach(m, base, count, [...ids, newest?.id ?? ""]);
};

const begin = async (m: FakeMachine) =>
  await Effect.runPromise(
    beginRun(dataOf(m), "update").pipe(
      Effect.provide(Layer.merge(machineLayer(m), BunServices.layer))
    )
  );

describe("the runs a spoke reports", () => {
  test("none before a hub asks for one", async () => {
    await withSpoke(async (_, base) => {
      expect(await runsOf(base)).toEqual([]);
    });
  });

  test("a run that ends with 0 is ok, with when it ended and what it printed last", async () => {
    await withSpoke(async (m, base) => {
      expect(await ask(base, "update")).toBe(202);

      const [started] = (await runsOf(base)) ?? [];
      expect(started?.what).toBe("update");
      expect(started?.status).toBe("running");
      expect(started?.endedAt).toBeNull();
      expect(Date.parse(started?.startedAt ?? "")).not.toBeNaN();

      endRun(m, 0, "checking T3 Code\nT3 Code is up to date\n");

      expect(await runsOf(base)).toEqual([
        {
          id: started?.id ?? "",
          what: "update",
          startedAt: started?.startedAt ?? "",
          endedAt: "2026-12-02T10:20:00Z",
          status: "ok",
          tail: ["checking T3 Code", "T3 Code is up to date"],
        },
      ]);
    });
  });

  test("a run that ends with another code failed, and the next run is listed first", async () => {
    await withSpoke(async (m, base) => {
      expect(await ask(base, "update")).toBe(202);
      endRun(m, 1, "error: npm install t3 failed\n");
      expect(await ask(base, "untunnel")).toBe(202);

      const runs = (await runsOf(base)) ?? [];
      expect(runs.map((r) => [r.what, r.status])).toEqual([
        ["untunnel", "running"],
        ["update", "failed"],
      ]);
      expect(runs[1]?.endedAt).toBe("2026-12-02T10:20:00Z");
      expect(runs[1]?.tail).toEqual(["error: npm install t3 failed"]);
    });
  });

  test("a run whose process is gone without an exit record failed, ended without saying how, and does not block the next", async () => {
    await withSpoke(async (m, base) => {
      expect(await ask(base, "update")).toBe(202);
      m.processes = [];

      const [gone] = (await runsOf(base)) ?? [];
      expect(gone?.status).toBe("failed");
      expect(gone?.endedAt).toBeNull();

      expect(await ask(base, "update")).toBe(202);
    });
  });

  test("a spoke restarted mid-run still reports it running and still refuses a second run", async () => {
    const m = setUpMachine();
    const first = await running(m);

    try {
      expect(await ask(first.base, "update")).toBe(202);
    } finally {
      await first.spoke.stop();
    }

    const second = await running(m);

    try {
      const runs = await runsOf(second.base);
      expect(runs?.map((r) => r.status)).toEqual(["running"]);
      expect(await ask(second.base, "update")).toBe(409);
      expect(m.detached).toHaveLength(1);

      endRun(m, 0);
      expect(await ask(second.base, "update")).toBe(202);
    } finally {
      await second.spoke.stop();
    }
  });

  test("a run still going refuses a second, though five newer ids sit beside it and its record no longer parses", async () => {
    await withSpoke(async (m, base) => {
      expect(await ask(base, "update")).toBe(202);

      for (const n of [1, 2, 3, 4, 5]) {
        pastRecord(runsDirOf(m), `20991231T00000${n}000Z-later${n}`);
      }

      expect(await ask(base, "update")).toBe(409);

      const [live] = m.detached;
      writeFileSync((live?.exit ?? "").replace(/\.exit$/u, ".json"), "{");

      expect(await ask(base, "update")).toBe(409);
      expect(m.detached).toHaveLength(1);

      endRun(m, 0);
      expect(await ask(base, "update")).toBe(202);
    });
  });

  test("never prunes the files of a run whose process is alive", async () => {
    const m = setUpMachine();
    const dir = runsDirOf(m);
    const live = "20010101T000000000Z-live00";
    pastRecord(dir, live);
    m.processes = [
      {
        pid: 7,
        argv: recordingExit(["devbox", "up"], path.join(dir, `${live}.exit`)),
      },
    ];

    const older = Array.from(
      { length: 20 },
      (_, n) => `20020101T0000${String(n).padStart(2, "0")}000Z-old000`
    );

    for (const id of older) {
      pastRecord(dir, id);
    }

    await begin(m);

    const onDisk = new Set(readdirSync(dir).map((name) => name.split(".")[0]));

    expect(onDisk.has(live)).toBe(true);
    expect(readdirSync(dir)).toContain(`${live}.log`);
    expect(onDisk.has(older[0] ?? "")).toBe(false);
    expect(onDisk.size).toBe(21);
  });

  test("keeps the record of the run it begins after the clock went back", async () => {
    const m = setUpMachine();
    const dir = runsDirOf(m);

    const ahead = Array.from(
      { length: 20 },
      (_, n) => `20991231T0000${String(n).padStart(2, "0")}000Z-ahead0`
    );

    for (const id of ahead) {
      pastRecord(dir, id);
    }

    const { record } = await begin(m);
    const onDisk = readdirSync(dir);

    expect(onDisk).toContain(path.basename(record));
    expect(ahead.every((id) => onDisk.includes(`${id}.json`))).toBe(true);
  });

  test("counts no run that was never recorded among the newest 20", async () => {
    const older = Array.from(
      { length: 19 },
      (_, n) => `20020101T0000${String(n).padStart(2, "0")}000Z-old000`
    );

    const m = setUpMachine();
    const dir = runsDirOf(m);

    for (const id of older) {
      pastRecord(dir, id);
    }

    writeFileSync(
      path.join(dir, "20030101T000000000Z-killed.json.tmp"),
      '{"what":'
    );
    await begin(m);
    const onDisk = readdirSync(dir);

    expect(older.every((id) => onDisk.includes(`${id}.json`))).toBe(true);
    expect(onDisk.filter((name) => name.endsWith(".tmp"))).toEqual([]);
  });

  test("keeps the newest 20 runs on disk and reports the newest 5", async () => {
    await withSpoke(async (m, base) => {
      const ids = await runEach(m, base, 21);

      const onDisk = new Set(
        readdirSync(runsDirOf(m)).map((name) => name.split(".")[0] ?? name)
      );

      expect([...onDisk].toSorted(byText)).toEqual(
        ids.slice(1).toSorted(byText)
      );

      const runs = (await runsOf(base)) ?? [];
      expect(runs.map((r) => r.id)).toEqual(ids.slice(-5).toReversed());
      expect(runs[0]?.tail).toEqual(["run 20"]);
    });
  });

  test("a tail comes from the end of a log far longer than a report reads, without the line the read cut into", async () => {
    await withSpoke(async (m, base) => {
      expect(await ask(base, "update")).toBe(202);

      const printed = Array.from(
        { length: 40_000 },
        (_, i) => `line ${String(i).padStart(5, "0")} ${"z".repeat(40)}`
      ).join("\n");

      endRun(m, 0, `${printed}\n`);

      const [run] = (await runsOf(base)) ?? [];

      expect(run?.tail).toHaveLength(20);
      expect(run?.tail[0]?.startsWith("line 39980 ")).toBe(true);
      expect(run?.tail.at(-1)?.startsWith("line 39999 ")).toBe(true);
    });
  });

  test("a log shorter than a report reads keeps its first line", async () => {
    await withSpoke(async (m, base) => {
      expect(await ask(base, "update")).toBe(202);
      endRun(m, 0, "only line");

      const [run] = (await runsOf(base)) ?? [];

      expect(run?.tail).toEqual(["only line"]);
    });
  });

  test("a tail leaves out one-time sign-in and pairing links, which stay in the log on the machine", async () => {
    await withSpoke(async (m, base) => {
      expect(await ask(base, "apply")).toBe(202);

      const printed = [
        `sign Rex Server in to Tailscale at ${REX_LOGIN}`,
        "sign Rex Server in to Tailscale at https://hs.example.com/register/made-up-node",
        "To authenticate, visit: https://login.tailscale.com/a/made-up-other",
        "pair at https://t3.example.com/pair#token=made-up-pair-token",
        "open https://app.example.com/device?user_code=MADE-UP&lang=en",
        "fetched https://registry.npmjs.org/t3",
      ];

      endRun(m, 0, `${printed.join("\n")}\n`);

      const [run] = (await runsOf(base)) ?? [];
      const kept = "[link kept in the log on the machine]";

      expect(run?.tail).toEqual([
        `sign Rex Server in to Tailscale at ${kept}`,
        `sign Rex Server in to Tailscale at ${kept}`,
        `To authenticate, visit: ${kept}`,
        `pair at https://t3.example.com/pair#token=${kept}`,
        `open https://app.example.com/device?user_code=${kept}&lang=en`,
        "fetched https://registry.npmjs.org/t3",
      ]);
      expect(readFileSync(m.detached[0]?.log ?? "", "utf-8")).toContain(
        REX_LOGIN
      );
    });
  });

  test("a tail is the last 20 lines with something in them, each at most 200 characters, without terminal codes", async () => {
    await withSpoke(async (m, base) => {
      expect(await ask(base, "apply")).toBe(202);

      const printed = Array.from(
        { length: 50 },
        (_, i) =>
          `\u001B[32m${String(i).padStart(3, "0")}\u001B[0m ${"x".repeat(300)}\n\n`
      ).join("");

      endRun(m, 0, `${printed}fetching 10%\rfetching 100%\n`);

      const [run] = (await runsOf(base)) ?? [];
      const tail = run?.tail ?? [];

      expect(tail).toHaveLength(20);
      expect(tail.at(-1)).toBe("fetching 100%");
      expect(tail[0]?.startsWith("031 xxx")).toBe(true);
      expect(tail.every((line) => line.length <= 200)).toBe(true);
      expect(tail.join("")).not.toContain("\u001B");
    });
  });
});

const run = (id: string, lines: number) =>
  ({
    id,
    what: "apply",
    startedAt: "2026-12-02T10:00:00.000Z",
    endedAt: null,
    status: "failed",
    tail: Array.from(
      { length: lines },
      (_, i) => `${id} ${i} ${"y".repeat(190)}`
    ),
  }) satisfies Run;

const bytes = (kept: readonly Run[]) => Buffer.byteLength(JSON.stringify(kept));

describe("a run on the wire", () => {
  test("a status this hub does not know still decodes, and so does the rest of the answer", () => {
    const answer = Schema.decodeUnknownSync(SpokeAnswer)(
      JSON.stringify({
        kind: "vm",
        vitals: {
          load: 0,
          memory: { used: 1, total: 2 },
          disk: { used: 1, total: 2 },
          cpu: null,
          network: null,
        },
        trusts: [],
        runs: [{ ...run("a", 1), status: "paused" }],
      })
    );

    expect(answer.kind).toBe("vm");
    expect(answer.runs?.map((r) => r.status)).toEqual(["paused"]);
  });
});

const within = (room: number) => (kept: readonly Run[]) => bytes(kept) <= room;

describe("the runs a report to the hub carries", () => {
  const runs = ["e", "d", "c", "b", "a"].map((id) => run(id, 20));

  test("all of them when they fit", () => {
    expect(fitRuns(runs, within(bytes(runs)))).toEqual(runs);
  });

  test("drops the oldest lines of the oldest runs first, and keeps the newest run whole", () => {
    const room = 8 * 1024;
    const kept = fitRuns(runs, within(room));

    expect(bytes(kept)).toBeLessThanOrEqual(room);
    expect(kept.map((r) => r.id)).toEqual(["e", "d", "c", "b", "a"]);
    expect(kept[0]).toEqual(runs[0]);
    expect(kept[4]?.tail).toEqual([]);

    for (const [i, { tail }] of kept.entries()) {
      expect(runs[i]?.tail.slice(20 - tail.length)).toEqual(tail);
    }
  });

  test("drops the oldest runs when even their ids do not fit", () => {
    const kept = fitRuns(runs, within(bytes([run("e", 0)]) + 10));

    expect(kept.map((r) => r.id)).toEqual(["e"]);
    expect(kept[0]?.tail).toEqual([]);
  });
});

const REPORT = {
  name: "edge-7",
  kind: "vm",
  vitals: {
    load: 0,
    memory: { used: 1, total: 2 },
    disk: { used: 1, total: 2 },
    cpu: null,
    network: null,
  },
  trusts: [],
  t3: null,
  platform: "linux",
  links: [],
  tailnet: null,
} satisfies Report;

const ticked = (id: string) =>
  ({
    ...run(id, 0),
    tail: Array.from(
      { length: 20 },
      (_, i) => `\u2714 ${id} ${i} ${"x".repeat(190)}`
    ),
  }) satisfies Run;

const kept = (frame: string) => {
  const meant = heard({ name: "edge-7", latest: null }, frame, 0);

  return meant.kind === "report" ? meant.attachment : null;
};

const frameOf = (fitted: readonly Run[]) =>
  Schema.encodeSync(Report)({ ...REPORT, runs: fitted });

const forty = <A>(make: (index: number) => A) =>
  Array.from({ length: 40 }, (_, index) => make(index));

test.each([
  ["lists", forty(() => []), 207],
  ["objects", forty(() => ({})), 127],
  ["yes and no", forty((index) => index % 2 === 0), 47],
  ["nothing", forty(() => null), 47],
  ["numbers", forty((index) => index + 0.5), 367],
  ["wide text", "\u2714".repeat(40), 84],
])(
  "a report of %s is taken for no less than V8 stores it in",
  (_what, held, stored) => {
    expect(storedBytes(JSON.stringify(held))).toBeGreaterThanOrEqual(stored);
  }
);

describe("a report whose run lines hold \u2714", () => {
  const runs = ["e", "d", "c", "b", "a"].map(ticked);

  test("fits what the Worker stores on the socket, not only the frame", () => {
    const attachment = kept(
      frameOf(fitRuns(runs, (k) => keepable(frameOf(k))))
    );

    expect(attachment?.latest?.report.runs?.[0]).toEqual(runs[0]);
    expect(storedBytes(JSON.stringify(attachment))).toBeLessThanOrEqual(
      MAX_ATTACHMENT_BYTES
    );
  });

  test("would not have fitted with the frame's 12 KiB alone", () => {
    const byFrame = fitRuns(
      runs,
      (k) => Buffer.byteLength(frameOf(k)) <= MAX_FRAME_BYTES
    );

    expect(storedBytes(JSON.stringify(kept(frameOf(byFrame))))).toBeGreaterThan(
      MAX_ATTACHMENT_BYTES
    );
  });
});
