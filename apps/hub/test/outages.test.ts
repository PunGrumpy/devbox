import { describe, expect, test } from "bun:test";

import { snapshotSchema } from "@/lib/machines";
import type { Outage } from "@/lib/machines";
import { outageLines, outagePanel } from "@/lib/outages";

const local = (...parts: [number, number, number, number, number]) =>
  new Date(...parts).toISOString();

const NOW = new Date(2026, 11, 7, 16, 46).getTime();

const open = {
  machine: "edge-7",
  since: local(2026, 11, 7, 14, 32),
  until: null,
} satisfies Outage;

const ended = {
  machine: "edge-8",
  since: local(2026, 11, 7, 14, 32),
  until: local(2026, 11, 7, 16, 46),
} satisfies Outage;

const overnight = {
  machine: "edge-7",
  since: local(2026, 11, 3, 23, 50),
  until: local(2026, 11, 4, 0, 50),
} satisfies Outage;

const AT_232 = String.raw`Dec 7, 2026, 2:32\sPM`;

describe("what the Outages panel says of each outage", () => {
  test("an open outage is offline since when it began, and has lasted so far", () => {
    const [line] = outageLines([open], NOW);

    expect(line?.machine).toBe("edge-7");
    expect(line?.open).toBe(true);
    expect(line?.sentence).toMatch(
      new RegExp(`^Offline since ${AT_232}$`, "u")
    );
    expect(line?.lasted).toBe("2h so far");
  });

  test("an ended outage runs from when it began to when it ended, and says how long it lasted", () => {
    const [line] = outageLines([ended], NOW);

    expect(line?.machine).toBe("edge-8");
    expect(line?.open).toBe(false);
    expect(line?.sentence).toMatch(
      new RegExp(String.raw`^Offline ${AT_232} to 4:46\sPM$`, "u")
    );
    expect(line?.lasted).toBe("2h");
  });

  test("one that ends on a later day says that day", () => {
    const [line] = outageLines([overnight], NOW);

    expect(line?.sentence).toMatch(
      /^Offline Dec 3, 2026, 11:50\sPM to Dec 4, 2026, 12:50\sAM$/u
    );
    expect(line?.lasted).toBe("1h");
  });

  test("a machine's list holds only its own, whatever the case of its name, in the hub's order", () => {
    expect(
      outageLines([open, ended, overnight], NOW, "EDGE-7").map(
        ({ sentence }) => sentence
      )
    ).toEqual(
      outageLines([open, overnight], NOW).map(({ sentence }) => sentence)
    );
    expect(outageLines([open, ended, overnight], NOW)).toHaveLength(3);
  });
});

const many = (count: number) =>
  Array.from({ length: count }, (_, at) => ({
    ...ended,
    machine: "edge-7",
    since: local(2026, 11, 6, 0, at),
  }));

describe("how many outages the panel shows", () => {
  test("the newest 8 across the fleet, and it says how many more each machine's page holds", () => {
    const panel = outagePanel(many(10), NOW);

    expect(panel.lines).toEqual(outageLines(many(10), NOW).slice(0, 8));
    expect(panel.more).toBe("2 more outages, each on its machine's page.");
    expect(outagePanel(many(9), NOW).more).toBe(
      "1 more outage, on its machine's page."
    );
  });

  test("the newest 20 on a machine's page, and it says how many earlier ones it leaves out", () => {
    const panel = outagePanel(many(23), NOW, "edge-7");

    expect(panel.lines).toEqual(outageLines(many(23), NOW).slice(0, 20));
    expect(panel.more).toBe("3 earlier outages are not shown.");
    expect(outagePanel(many(21), NOW, "edge-7").more).toBe(
      "1 earlier outage is not shown."
    );
  });

  test("all of them when they fit, with nothing more to say", () => {
    expect(outagePanel(many(8), NOW)).toEqual({
      lines: outageLines(many(8), NOW),
      more: null,
    });
    expect(outagePanel(many(20), NOW, "edge-7").more).toBeNull();
    expect(outagePanel([], NOW)).toEqual({ lines: [], more: null });
  });
});

describe("the outages a snapshot holds", () => {
  const shot = {
    generatedAt: "2026-12-07T16:46:00Z",
    history: {
      sampleSeconds: 60,
      startedAt: "2026-12-06T16:46:00Z",
      states: {},
    },
    machines: [],
    tailscale: true,
  };

  test("are read as the hub sends them", () => {
    expect(
      snapshotSchema.parse({ ...shot, outages: [open, ended] }).outages
    ).toEqual([open, ended]);
    expect(snapshotSchema.parse({ ...shot, outages: [] }).outages).toEqual([]);
  });

  test("from a hub too old to keep them are none kept, not an empty log", () => {
    expect(snapshotSchema.parse(shot).outages).toBeUndefined();
  });
});
