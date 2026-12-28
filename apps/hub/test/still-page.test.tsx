import { afterAll, describe, expect, test } from "bun:test";

import { GlobalRegistrator } from "@happy-dom/global-registrator";

import { MachineTable } from "@/components/table";
import { createHubStore } from "@/lib/store";
import { DEFAULT_SORT, tableRows } from "@/lib/table";
import type { Row } from "@/lib/table";

import { machine } from "./support/machine";
import { step } from "./support/step";

GlobalRegistrator.register({ url: "https://hub.example.com/" });

Object.assign(globalThis, { IS_REACT_ACT_ENVIRONMENT: true });

const { createRoot } = await import("react-dom/client");

afterAll(async () => {
  await GlobalRegistrator.unregister();
});

const NOW = Date.parse("2026-12-02T10:00:00Z");
const NAMES = ["edge-7", "edge-9", "edge-12"];

const answer = (changed: string | null, over = {}) => ({
  cloudflare: null,
  enroll: false,
  generatedAt: "2026-12-02T10:00:00Z",
  history: {
    latency: {},
    sampleSeconds: 60,
    startedAt: "2026-12-02T10:00:00Z",
    states: {},
    vitals: {},
  },
  key: "pub-key-123",
  latest: { t3: null, t3os: null },
  looping: {},
  machines: NAMES.map((name) =>
    machine(name, name === changed ? { state: "offline" } : {})
  ),
  tailscale: true,
  ...over,
});

const pageOf = (...answers: readonly ReturnType<typeof answer>[]) => {
  const left = [...answers];

  return createHubStore(async () => {
    const next = left.shift();

    return await Promise.resolve(
      next === undefined ? Response.error() : Response.json(next)
    );
  });
};

const snapshotAfter = async (store: ReturnType<typeof pageOf>) => {
  const { snapshot } = await store.refresh();

  if (snapshot === null) {
    throw new Error("the page has no answer");
  }

  return snapshot;
};

describe("a poll", () => {
  test("that brings nothing new leaves every machine and row the very one it was", async () => {
    const store = pageOf(answer(null), answer(null));
    const before = await snapshotAfter(store);
    const after = await snapshotAfter(store);

    const rows = tableRows(before, NOW);

    expect(
      after.machines.map((each, at) => each === before.machines[at])
    ).toEqual([true, true, true]);
    expect(tableRows(after, NOW).map((row, at) => row === rows[at])).toEqual([
      true,
      true,
      true,
    ]);
  });

  test("that brings one machine that changed makes that one row again", async () => {
    const store = pageOf(answer(null), answer("edge-9"));
    const before = tableRows(await snapshotAfter(store), NOW);
    const after = tableRows(await snapshotAfter(store), NOW);

    const isKept = Object.fromEntries(
      after.map((row) => [row.machine.name, before.includes(row)])
    );

    expect(isKept).toEqual({
      "edge-7": true,
      "edge-9": false,
      "edge-12": true,
    });
  });
});

const counted = (rows: readonly Row[], drawn: string[]) =>
  rows.map((row) => {
    const { month } = row;

    return Object.defineProperty({ ...row }, "month", {
      get: () => {
        drawn.push(row.machine.name);

        return month;
      },
    });
  });

test("a second that passes draws no machine's row again, and a changed machine only its own", async () => {
  const drawn: string[] = [];
  const machines = NAMES.map((name) => machine(name));
  const rows = counted(tableRows({ machines }, NOW), drawn);
  const host = document.createElement("div");
  const root = createRoot(host);
  const marks = new Map();
  const reach = { cloudflare: null, latest: null };

  const show = async (shown: readonly Row[], now: number) => {
    drawn.length = 0;
    await step(() => {
      root.render(
        <MachineTable
          marks={marks}
          now={now}
          onSort={() => {}}
          reach={reach}
          rows={shown}
          sort={DEFAULT_SORT}
        />
      );
    });

    return new Set(drawn);
  };

  expect(await show(rows, NOW)).toEqual(new Set(NAMES));
  expect(await show(rows, NOW + 1000)).toEqual(new Set());

  const [, changed] = rows;

  const next = rows.map((row) =>
    row === changed ? (counted([row], drawn)[0] ?? row) : row
  );

  expect(await show(next, NOW + 2000)).toEqual(
    new Set([changed?.machine.name ?? ""])
  );

  await step(() => {
    root.unmount();
  });
});
