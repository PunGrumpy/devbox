import { describe, expect, test } from "bun:test";

import { driftOf, lackingWords, missingCount } from "@/lib/drift";
import { takeOffWords } from "@/lib/has";
import type { Machine, Run } from "@/lib/machines";
import type { Spec, Tick } from "@/lib/recipe";

import { machine as machineNamed } from "./support/machine";
import { refOf } from "./support/skills";

type Chosen = NonNullable<Machine["chosen"]> & Spec;

type Installed = NonNullable<Machine["installed"]>;

const NONE = { agents: [], apps: [], tools: [] };

const EMPTY = { ...NONE, skills: [] };

const machine = (
  chosen: Chosen | null,
  installed: Installed | null,
  fields: Partial<Machine> = {}
) => machineNamed("edge-7", { chosen, installed, ...fields });

const run = (id: string, status: string) =>
  ({
    id,
    status,
    endedAt: status === "running" ? null : "2026-12-02T10:21:00Z",
    startedAt: "2026-12-02T10:20:00.000Z",
    tail: [],
    what: "apply",
  }) satisfies Run;

describe("driftOf", () => {
  test("is unknown when the machine does not say what it has, or what it chose", () => {
    expect(driftOf(machine({ ...EMPTY, tools: ["node"] }, null))).toBeNull();
    expect(driftOf(machine(null, { agents: [], tools: [] }))).toBeNull();
    expect(driftOf(machine(null, null))).toBeNull();
  });

  test("is empty when the machine has exactly what it chose", () => {
    const has = machine(
      { agents: ["claude"], apps: ["herdr"], tools: ["go"], skills: [] },
      { agents: ["claude"], tools: ["go"] },
      { apps: [{ id: "herdr", running: false, version: "0.4.1" }] }
    );

    expect(driftOf(has)).toEqual({ extra: NONE, missing: NONE });
  });

  test("leaves T3 Code to the machine's state, chosen or not, answering or not", () => {
    const has = { agents: [], tools: [] };

    for (const fields of [
      { state: "online", t3: null },
      { state: "online" },
    ] satisfies Partial<Machine>[]) {
      expect(driftOf(machine({ ...EMPTY, apps: ["t3"] }, has, fields))).toEqual(
        {
          extra: NONE,
          missing: NONE,
        }
      );
      expect(driftOf(machine(EMPTY, has, fields))).toEqual({
        extra: NONE,
        missing: NONE,
      });
    }
  });

  test("names each agent and tool chosen and not there, in catalog order", () => {
    const lacks = machine(
      {
        agents: ["codex", "claude"],
        apps: [],
        tools: ["rust", "node"],
        skills: [],
      },
      { agents: ["claude"], tools: [] }
    );

    expect(driftOf(lacks)?.missing).toEqual({
      agents: ["codex"],
      apps: [],
      tools: ["node", "rust"],
    });
  });

  test("judges no tool on a machine that installs none, and still judges its agents and apps", () => {
    const noSetup = machine(
      {
        agents: ["claude"],
        apps: ["herdr"],
        tools: ["go", "rust"],
        skills: [],
      },
      { agents: [], tools: null }
    );

    expect(driftOf(noSetup)).toEqual({
      extra: NONE,
      missing: { agents: ["claude"], apps: ["herdr"], tools: [] },
    });
    expect(
      missingCount(
        machine({ ...EMPTY, tools: ["go"] }, { agents: [], tools: null })
      )
    ).toBe(0);
  });

  test("an app is missing when it is not installed, or when devbox keeps it running and it is not", () => {
    const apps = machine(
      { ...EMPTY, apps: ["rex", "herdr", "orca", "board", "agent-browser"] },
      { agents: [], tools: [] },
      {
        apps: [
          { id: "orca", running: false, version: null },
          { id: "board", running: true, version: "0.57.0" },
          { id: "agent-browser", running: false, version: "0.45.0" },
        ],
      }
    );

    expect(driftOf(apps)?.missing.apps).toEqual(["rex", "herdr", "orca"]);
  });

  test("an app the machine could not tell runs or not is not missing, since devbox up could not start it there either", () => {
    const unsure = machine(
      { ...EMPTY, apps: ["rex", "orca"] },
      { agents: [], tools: [] },
      {
        apps: [
          { id: "rex", judged: false, running: false, version: null },
          { id: "orca", judged: false, running: false, version: null },
        ],
      }
    );

    expect(driftOf(unsure)).toEqual({ extra: NONE, missing: NONE });
  });

  test("Rex that answers counts as running, though the spoke lists no app", () => {
    const rex = machine(
      { ...EMPTY, apps: ["rex"] },
      { agents: [], tools: [] },
      {
        rex: {
          dnsName: null,
          sessions: [],
          startedAt: "2026-12-02T01:00:00Z",
          version: "0.9.2",
        },
      }
    );

    expect(driftOf(rex)).toEqual({ extra: NONE, missing: NONE });
  });

  test("lists what is there and no longer chosen as extra, apart from what is missing", () => {
    const dropped = machine(
      { agents: ["claude"], apps: [], tools: ["node"], skills: [] },
      { agents: ["claude", "codex"], tools: ["go", "rust"] },
      { apps: [{ id: "orca", running: false, version: null }] }
    );

    expect(driftOf(dropped)).toEqual({
      extra: { agents: ["codex"], apps: ["orca"], tools: ["go", "rust"] },
      missing: { ...NONE, tools: ["node"] },
    });
  });

  test("an app a newer spoke reports that this page does not know is neither missing nor extra", () => {
    const newer = machine(
      EMPTY,
      { agents: [], tools: [] },
      {
        apps: [{ id: "zed", running: true, version: "1.0.0" }],
      }
    );

    expect(driftOf(newer)).toEqual({ extra: NONE, missing: NONE });
  });
});

const lacking = (runs: readonly Run[] | null) =>
  machine(
    { agents: ["claude"], apps: ["herdr"], tools: [], skills: [] },
    { agents: [], tools: [] },
    { runs: runs === null ? null : [...runs] }
  );

describe("missingCount", () => {
  test("counts what a machine chose and does not have", () => {
    expect(missingCount(lacking(null))).toBe(2);
  });

  test("is 0 while the machine's newest run is still going, and counts again once it ends", () => {
    const older = run("20261202T090000000Z-old000", "failed");

    expect(
      missingCount(
        lacking([run("20261202T102000000Z-new000", "running"), older])
      )
    ).toBe(0);
    expect(
      missingCount(lacking([run("20261202T102000000Z-new000", "ok"), older]))
    ).toBe(2);
  });

  test("counts while the machine installs devbox on another, since that run sets up the other machine", () => {
    const installing = {
      ...run("20261202T102000000Z-new000", "running"),
      what: "install",
    };

    expect(missingCount(lacking([installing]))).toBe(2);
  });

  test("is 0 while the machine says it still sets itself up after its run ended, and counts again once it is done", () => {
    const ended = [run("20261202T102000000Z-new000", "ok")];

    expect(missingCount({ ...lacking(ended), settingUp: true })).toBe(0);
    expect(missingCount({ ...lacking(ended), settingUp: false })).toBe(2);
  });

  test("is 0 for a machine whose spoke is too old to say, and for one with only extra", () => {
    expect(missingCount(machine({ ...EMPTY, tools: ["go"] }, null))).toBe(0);
    expect(missingCount(machine(EMPTY, { agents: ["codex"], tools: [] }))).toBe(
      0
    );
  });
});

const lackingOf = (m: Machine) => {
  const drift = driftOf(m);

  return drift === null ? null : lackingWords(m, drift);
};

describe("lackingWords", () => {
  test("names what the machine chose and lacks, apart from an app installed and not running", () => {
    expect(
      lackingOf(
        machine(
          { agents: [], apps: ["herdr", "orca"], tools: ["node"], skills: [] },
          { agents: [], tools: ["go", "rust"] },
          { apps: [{ id: "orca", running: false, version: null }] }
        )
      )
    ).toBe(
      "edge-7 chose herdr and Node.js but does not have them. Orca is installed but not running."
    );
  });

  test("calls one missing thing it, and says nothing where nothing is missing", () => {
    const none = { agents: [], tools: [] };

    expect(lackingOf(machine({ ...EMPTY, tools: ["node"] }, none))).toBe(
      "edge-7 chose Node.js but does not have it."
    );
    expect(lackingOf(machine(EMPTY, none))).toBeNull();
  });
});

const asked = (tick: Tick, apps: Spec["apps"] = []) =>
  takeOffWords("edge-7", { ...EMPTY, apps }, tick);

describe("takeOffWords", () => {
  test("says that the settings and data stay", () => {
    expect(asked({ id: "go", kind: "tools" })).toBe(
      "Take Go off edge-7? Its settings and data stay."
    );
  });

  test("says that T3 Code ends the machine's agent sessions", () => {
    expect(asked({ id: "t3", kind: "apps" })).toBe(
      "Take T3 Code off edge-7? That ends every agent session on edge-7. Its settings and data stay."
    );
  });

  test("does not promise that Node.js goes, and says which apps keep it", () => {
    const node = { id: "node", kind: "tools" } as const;

    expect(asked(node, ["rex"])).toBe(
      "Take Node.js off edge-7? Node.js comes off unless devbox's own npm runs on it."
    );
    expect(asked(node, ["rex", "board"])).toBe(
      "Take Node.js off edge-7? Node.js stays, since Board runs on it."
    );
    expect(asked(node, ["agent-browser", "board"])).toBe(
      "Take Node.js off edge-7? Node.js stays, since agent-browser and Board run on it."
    );
  });

  test("names a skill with its repo", () => {
    expect(
      asked({ id: refOf("acme/skills@tide-tables"), kind: "skills" })
    ).toBe(
      "Take tide-tables from acme/skills off edge-7? Add can bring it back."
    );
  });
});
