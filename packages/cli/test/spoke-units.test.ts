import { describe, expect, test } from "bun:test";

import { fleetSnapshot, Report, ReportFields } from "@devbox/machine/fleet.ts";
import { SpokeAnswer } from "@devbox/machine/vitals.ts";
import { DateTime, Effect, Schema } from "effect";

import { freePort } from "../src/machine/proxy.ts";
import { makeMachine } from "./support/host.ts";
import type { FakeMachine } from "./support/host.ts";
import { poll, start } from "./support/run.ts";

const NOW = DateTime.makeUnsafe("2026-12-06T12:00:00.000Z");

const unitsOf = async (m: FakeMachine) => {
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

    return Schema.decodeUnknownSync(SpokeAnswer)(await response.text()).units;
  } finally {
    await spoke.stop();
  }
};

const running = (restarts: number) => ({
  restarts,
  active: true,
  enabled: true,
});

describe("the units a spoke reports", () => {
  test("lists each unit devbox keeps running, in either scope, with how often systemd restarted it", async () => {
    const m = makeMachine({ systemd: true, userBus: true });
    m.units.set("system:devbox-spoke.service", running(2));
    m.units.set("user:t3code.service", running(4));
    m.units.set("user:rex.service", running(0));
    m.units.set("user:orca-serve.service", { active: false, enabled: false });
    m.units.set("user:capy-dock.service", running(3));
    m.units.set("system:nginx.service", running(9));

    expect(await unitsOf(m)).toEqual([
      { unit: "devbox-spoke.service", active: "active", restarts: 2 },
      { unit: "t3code.service", active: "active", restarts: 4 },
      { unit: "rex.service", active: "active", restarts: 0 },
      { unit: "capy-dock.service", active: "active", restarts: 3 },
    ]);
  });

  test("a user manager that does not answer leaves out only the user units", async () => {
    const m = makeMachine({ systemd: true, userBus: false });
    m.units.set("system:devbox.service", running(1));
    m.units.set("user:t3code.service", running(4));

    expect(await unitsOf(m)).toEqual([
      { unit: "devbox.service", active: "active", restarts: 1 },
    ]);
  });

  test("a machine without systemd reports none", async () => {
    const m = makeMachine({ systemd: false, userBus: true });
    m.units.set("user:t3code.service", running(4));

    expect(await unitsOf(m)).toEqual([]);
  });
});

const FIELDS = {
  name: "edge-7",
  kind: "computer",
  vitals: {
    load: 0.1,
    memory: { used: 1, total: 2 },
    disk: { used: 1, total: 2 },
  },
  trusts: [],
  t3: null,
  platform: "linux",
  links: [],
  tailnet: null,
};

const machineFrom = (text: string) =>
  fleetSnapshot(
    [{ report: Schema.decodeUnknownSync(Report)(text), receivedAt: NOW }],
    NOW
  ).machines[0];

describe("units on the wire", () => {
  test("pass through to the machine, and a spoke too old to report them reads as not reported", () => {
    const units = [{ unit: "t3code.service", active: "active", restarts: 3 }];

    expect(machineFrom(JSON.stringify({ ...FIELDS, units }))?.units).toEqual(
      units
    );
    expect(machineFrom(JSON.stringify(FIELDS))?.units).toBeNull();
  });

  test("a state or a field this hub does not know keeps the rest of the report", () => {
    const units = [
      {
        unit: "t3code.service",
        active: "refreshing",
        restarts: 3,
        since: "later",
      },
    ];

    expect(machineFrom(JSON.stringify({ ...FIELDS, units }))?.units).toEqual([
      { unit: "t3code.service", active: "refreshing", restarts: 3 },
    ]);
  });

  test("a hub too old to know units still reads the rest of the report", () => {
    const older = Schema.fromJsonString(
      Schema.Struct(
        Object.fromEntries(
          Object.entries(ReportFields.fields).filter(([key]) => key !== "units")
        )
      )
    );

    const units = [{ unit: "t3code.service", active: "active", restarts: 3 }];

    expect(
      Schema.decodeUnknownSync(older)(JSON.stringify({ ...FIELDS, units }))
    ).toMatchObject({ name: "edge-7", vitals: FIELDS.vitals });
  });
});
