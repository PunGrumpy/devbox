import { describe, expect, test } from "bun:test";
import {
  chmodSync,
  existsSync,
  mkdirSync,
  readFileSync,
  writeFileSync,
} from "node:fs";
import path from "node:path";

import { Host } from "@devbox/machine/host.ts";
import { lockFile } from "@devbox/machine/lock.ts";
import { absolutePath } from "@devbox/machine/paths.ts";
import { claimSetup, setupMarker } from "@devbox/machine/setting-up.ts";
import { normalizeRefs } from "@devbox/machine/skill-refs.ts";
import { normalizeTools } from "@devbox/machine/tools.ts";
import { SpokeAnswer } from "@devbox/machine/vitals.ts";
import { BunServices } from "@effect/platform-bun";
import { Effect, Layer, Option, Schema } from "effect";
import { constVoid } from "effect/Function";

import { freePort } from "../src/machine/proxy.ts";
import {
  installSkills,
  installTools,
  removeDroppedTools,
} from "../src/machine/setup.ts";
import { launch } from "./search/process.ts";
import { makeMachine, SELF } from "./support/host.ts";
import type { FakeMachine } from "./support/host.ts";
import { devbox, machineLayer, poll, runWith, start } from "./support/run.ts";

const Marker = Schema.Struct({
  pid: Schema.Number,
  argv: Schema.Array(Schema.String),
});

const dataOf = (m: FakeMachine) => path.join(m.base, "data");

const SERVE = [...SELF, "serve"];

const put = (file: string, text = "") => {
  mkdirSync(path.dirname(file), { recursive: true });
  writeFileSync(file, text);
};

const recorded = (m: FakeMachine) => {
  put(
    path.join(m.home, ".config/devbox/machine.json"),
    JSON.stringify({
      name: "edge-7",
      port: 3773,
      data: dataOf(m),
      baseDir: path.join(dataOf(m), ".t3"),
      t3: path.join(dataOf(m), ".local/bin/t3"),
      up: ["--data", dataOf(m)],
    })
  );
};

const noteBy = (data: string, pid: number, argv: readonly string[]) => {
  put(setupMarker(data), JSON.stringify({ pid, argv }));
};

const endedOk = (m: FakeMachine) => {
  const runs = path.join(dataOf(m), ".devbox-logs/runs");
  const id = "20261202T100000000Z-a1b2c3";
  put(
    path.join(runs, `${id}.json`),
    JSON.stringify({ what: "apply", startedAt: "2026-12-02T10:00:00.000Z" })
  );
  put(path.join(runs, `${id}.log`), "T3 Code answers\n");
  put(
    path.join(runs, `${id}.exit`),
    JSON.stringify({ code: 0, endedAt: "2026-12-02T10:01:00Z" })
  );
};

const answerOf = async (m: FakeMachine) => {
  const port = await Effect.runPromise(freePort);

  const spoke = start({ HOME: m.home }, ["spoke", "--port", String(port)], {
    machine: m,
  });

  try {
    await poll(
      () => (spoke.err().includes("spoke:") ? true : undefined),
      100,
      20
    );
    const response = await fetch(`http://127.0.0.1:${port}/api/spoke`);

    return Schema.decodeUnknownSync(SpokeAnswer)(await response.text());
  } finally {
    await spoke.stop();
  }
};

describe("a machine setting itself up", () => {
  test("after a run ended ok, the setup it left running keeps the machine setting itself up until that process is gone", async () => {
    const m = makeMachine({ userBus: true });
    recorded(m);
    endedOk(m);
    noteBy(dataOf(m), 5555, SERVE);
    m.processes.push({ pid: 5555, argv: SERVE });

    const busy = await answerOf(m);
    expect(busy.runs?.map(({ status }) => status)).toEqual(["ok"]);
    expect(busy.settingUp).toBe(true);

    m.processes = [];
    const done = await answerOf(m);
    expect(done.settingUp).toBe(false);
  });

  test("a note whose process id another program took since says nothing", async () => {
    const m = makeMachine({ userBus: true });
    recorded(m);
    noteBy(dataOf(m), 5555, SERVE);
    m.processes.push({ pid: 5555, argv: ["/usr/bin/vim", "notes.txt"] });

    const answer = await answerOf(m);
    expect(answer.settingUp).toBe(false);
  });

  test("serve notes itself from its start, keeps the note while its setup installs the tools, and takes it away when done", async () => {
    const m = makeMachine({ userBus: true });
    const argv = [...SERVE, "--data", m.home];
    m.processes.push({ pid: m.pid, argv });
    put(path.join(m.home, ".local/bin/mise"));
    const t3 = path.join(m.home, ".local/bin/t3");
    put(t3, "#!/bin/sh\nexit 0\n");
    chmodSync(t3, 0o755);

    const seen: string[] = [];

    m.respond = (ran) => {
      if (ran[0]?.endsWith("/mise") === true && ran[1] === "use") {
        seen.push(readFileSync(setupMarker(m.home), "utf-8"));
      }
    };

    const serve = start({ HOME: m.home }, ["serve", "--data", m.home], {
      machine: m,
    });

    try {
      await poll(
        () =>
          serve.err().includes("setup: done") &&
          !existsSync(setupMarker(m.home))
            ? true
            : undefined,
        100,
        50
      );
      expect(
        [...new Set(seen)].map((text) =>
          Schema.decodeUnknownSync(Marker)(JSON.parse(text))
        )
      ).toEqual([{ pid: m.pid, argv }]);
      expect(existsSync(setupMarker(m.home))).toBe(false);
    } finally {
      await serve.stop();
    }
  });

  test("a serve that starts while another process sets the machine up notes itself once it takes over", async () => {
    const m = makeMachine({
      userBus: true,
      binaries: new Set(["apt-get", "gh", "zsh"]),
    });

    const argv = [...SERVE, "--data", m.home];
    m.processes.push({ argv, pid: m.pid }, { pid: 5555, argv: SERVE });
    noteBy(m.home, 5555, SERVE);
    put(path.join(m.home, ".local/bin/mise"));
    const t3 = path.join(m.home, ".local/bin/t3");
    put(t3, "#!/bin/sh\nexit 0\n");
    chmodSync(t3, 0o755);
    const seen: string[] = [];

    m.respond = (ran) => {
      if (ran[0] === "dpkg") {
        m.processes = m.processes.filter(({ pid }) => pid !== 5555);
      } else if (ran[0]?.endsWith("/mise") === true && ran[1] === "use") {
        seen.push(readFileSync(setupMarker(m.home), "utf-8"));
      }
    };

    const serve = start({ HOME: m.home }, ["serve", "--data", m.home], {
      machine: m,
    });

    try {
      await poll(
        () => (serve.err().includes("setup: done") ? true : undefined),
        100,
        50
      );
      expect(
        new Set(
          seen.map(
            (text) => Schema.decodeUnknownSync(Marker)(JSON.parse(text)).pid
          )
        )
      ).toEqual(new Set([m.pid]));
    } finally {
      await serve.stop();
    }
  });

  test("a setup that only gets to add skills after another process is done notes itself while it adds them", async () => {
    const m = makeMachine({ userBus: true });
    m.processes.push({ pid: m.pid, argv: SERVE });
    noteBy(m.home, 5555, SERVE);
    const seen: string[] = [];

    m.respond = (ran) => {
      if (ran[0] === "npx") {
        seen.push(readFileSync(setupMarker(m.home), "utf-8"));
      }
    };

    const refs = normalizeRefs([
      { repo: "mattpocock/skills", skill: "grilling" },
    ]);

    await runWith(m, installSkills(m.home, {}, ["claude-code"], refs));

    expect(
      seen.map((text) => Schema.decodeUnknownSync(Marker)(JSON.parse(text)).pid)
    ).toEqual([m.pid]);
  });

  test("a tool chosen while another process sets the machine up is left to that process, so two `mise use` never run at once", async () => {
    const m = makeMachine({ userBus: true });
    put(path.join(m.home, ".local/bin/mise"));
    const env = { HOME: m.home, PATH: "/usr/bin:/bin" };
    await devbox(env, ["up", "--agents", "none", "--tools", "go"], {
      machine: m,
    });

    noteBy(m.home, 5555, SERVE);
    m.processes.push({ pid: 5555, argv: SERVE });
    const before = m.calls.length;

    const busy = await devbox(env, ["up", "--tools", "go,python"], {
      machine: m,
    });

    expect(busy.code).toBe(0);
    expect(busy.err).toContain(
      "skipped installing tools: process 5555 is still setting this machine up"
    );
    expect(m.calls.slice(before).some((ran) => ran[1] === "use")).toBe(false);

    m.processes = m.processes.filter(({ pid }) => pid !== 5555);
    const after = await devbox(env, ["up"], { machine: m });
    expect(after.err).toContain("tools: Python, Go");
    expect(m.mise.has("python@latest")).toBe(true);
  });

  test.each([
    ["no note", constVoid],
    [
      "the note a killed run left",
      (m: FakeMachine) => {
        noteBy(m.home, 5555, SERVE);
      },
    ],
  ])(
    "of three processes that start to install tools at the same moment, with %s there, one does",
    async (_, before) => {
      const m = makeMachine({ userBus: true });
      const pids = [5001, 5002, 5003];
      put(path.join(m.home, ".local/bin/mise"));
      m.processes.push(...pids.map((pid) => ({ pid, argv: SERVE })));
      before(m);

      const { value, err } = await runWith(
        m,
        Effect.forEach(
          pids,
          (pid) =>
            installTools(m.home, m.home, {}, normalizeTools(["go"])).pipe(
              Effect.provideService(Host, { ...m.host, pid })
            ),
          { concurrency: "unbounded" }
        )
      );

      const installs = m.calls.filter(
        (ran) => ran[1] === "use" && ran.at(-1) === "go@latest"
      );

      expect(installs).toHaveLength(1);
      expect(value.filter(Boolean)).toHaveLength(1);
      expect(
        err.split(
          `process ${pids[value.indexOf(true)]} is still setting this machine up`
        )
      ).toHaveLength(3);
    }
  );

  test("a process that hangs while it writes its note holds another up for 10 s and no longer", async () => {
    const m = makeMachine({ userBus: true });
    m.processes.push({ pid: m.pid, argv: SERVE });
    const clock = { ms: 0 };

    const hung = await Effect.runPromise(
      lockFile(`${setupMarker(m.home)}.lock`)
    );

    try {
      const busy = await launch(
        { machine: m, clock },
        claimSetup(m.home),
        Layer.mergeAll(machineLayer(m), BunServices.layer)
      ).end();

      expect(busy).toEqual(Option.none());
      expect(clock.ms).toBe(10_000);
      expect(
        Schema.decodeUnknownSync(Marker)(
          JSON.parse(readFileSync(setupMarker(m.home), "utf-8"))
        ).pid
      ).toBe(m.pid);
    } finally {
      hung.close();
    }
  });

  test("a skill chosen while another process sets the machine up waits for the next run, so two `skills add` never run at once", async () => {
    const m = makeMachine({ userBus: true });
    const env = { HOME: m.home, PATH: "/usr/bin:/bin" };
    const base = ["up", "--agents", "claude", "--tools", "none"];
    await devbox(env, [...base, "--skills", "grilling"], { machine: m });

    noteBy(m.home, 5555, SERVE);
    m.processes.push({ pid: 5555, argv: SERVE });
    const before = m.calls.length;

    const busy = await devbox(env, [...base, "--skills", "grilling,craft"], {
      machine: m,
    });

    expect(busy.code).toBe(0);
    expect(busy.err).toContain(
      "skipped adding skills: process 5555 is still setting this machine up"
    );
    expect(
      m.calls.slice(before).some((ran) => ran[0] === "npx" && ran[3] === "add")
    ).toBe(false);

    m.processes = m.processes.filter(({ pid }) => pid !== 5555);
    await devbox(env, base, { machine: m });
    expect(m.skills.has("craft-design-engineering")).toBe(true);
  });

  test("a tool dropped while another process still installs it comes off once that process is done", async () => {
    const m = makeMachine({ userBus: true });
    put(path.join(m.home, ".local/bin/mise"));
    const env = { HOME: m.home, PATH: "/usr/bin:/bin" };
    const base = ["up", "--agents", "none"];
    await devbox(env, [...base, "--tools", "node,go"], { machine: m });
    noteBy(m.home, 5555, SERVE);
    m.processes.push({ pid: 5555, argv: SERVE });

    const busy = await devbox(
      env,
      [...base, "--tools", "node", "--remove", "go"],
      {
        machine: m,
      }
    );

    m.processes = m.processes.filter(({ pid }) => pid !== 5555);
    await runWith(
      m,
      installTools(m.home, m.home, env, normalizeTools(["node", "go"]))
    );
    await devbox(env, base, { machine: m });

    expect([...m.mise].filter((spec) => /^(?:go|node)@/u.test(spec))).toEqual([
      "node@lts",
    ]);
    expect(busy.code).toBe(0);
    expect(busy.err).toMatch(
      /Go is not removed\. The next devbox up tries again.*process 5555 is still setting this machine up/u
    );
  });

  test("a skill dropped while another process still adds it comes off once that process is done", async () => {
    const m = makeMachine({ userBus: true });
    const env = { HOME: m.home, PATH: "/usr/bin:/bin" };
    const base = ["up", "--agents", "claude", "--tools", "none"];

    const refs = normalizeRefs([
      { repo: "mattpocock/skills", skill: "grilling" },
    ]);

    await devbox(env, [...base, "--skills", "grilling"], { machine: m });
    noteBy(m.home, 5555, SERVE);
    m.processes.push({ pid: 5555, argv: SERVE });

    const busy = await devbox(
      env,
      [...base, "--skills", "none", "--remove", "mattpocock/skills@grilling"],
      {
        machine: m,
      }
    );

    m.processes = m.processes.filter(({ pid }) => pid !== 5555);
    await runWith(m, installSkills(m.home, env, ["claude-code"], refs));
    await devbox(env, base, { machine: m });

    expect(m.skills.has("grilling")).toBe(false);
    expect(busy.code).toBe(0);
    expect(busy.err).toMatch(
      /grilling is not removed\. The next devbox up tries again.*process 5555 is still setting this machine up/u
    );
  });

  test("the note a killed run left under the id and command line this run has now does not keep a dropped tool on", async () => {
    const m = makeMachine({ userBus: true });
    put(path.join(m.home, ".local/bin/mise"));
    const env = { HOME: m.home, PATH: "/usr/bin:/bin" };
    const base = ["up", "--agents", "none"];
    await devbox(env, [...base, "--tools", "node,go"], { machine: m });
    m.processes.push({ pid: m.pid, argv: [...SELF, "up"] });
    noteBy(m.home, m.pid, [...SELF, "up"]);

    const config = { data: absolutePath(m.home), setup: true };

    await runWith(
      m,
      removeDroppedTools(
        config,
        m.home,
        {
          chosen: normalizeTools(["node"]),
          before: normalizeTools(["node", "go"]),
        },
        new Map(),
        false
      )
    );

    expect([...m.mise]).not.toContain("go@latest");
  });
});
