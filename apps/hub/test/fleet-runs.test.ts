import { describe, expect, test } from "bun:test";

import {
  createOpenTails,
  fleetActivity,
  fleetRuns,
  runClock,
  runCount,
  runDays,
  runKey,
  runLength,
  runsFound,
  silentSentences,
  whyNoRuns,
} from "@/lib/activity";
import type { FleetRun, RunFilter } from "@/lib/activity";
import type { Machine, Run } from "@/lib/machines";

const run = (id: string, startedAt: string, fields: Partial<Run> = {}) =>
  ({
    endedAt: null,
    id,
    startedAt,
    status: "ok",
    tail: [],
    what: "update",
    ...fields,
  }) satisfies Run;

const machine = (name: string, over: Partial<Machine> = {}) =>
  ({
    apps: [],
    chosen: null,
    devbox: null,
    here: false,
    installed: null,
    kind: "vm",
    name,
    rex: null,
    runs: [],
    spoke: "trusted",
    state: "online",
    t3: null,
    tailscale: null,
    tunnel: null,
    units: null,
    vitals: null,
    ...over,
  }) satisfies Machine;

const order = (runs: readonly FleetRun[]) =>
  runs.map(({ machine: name, run: { id } }) => `${name} ${id}`);

describe("the fleet's runs", () => {
  test("every machine's runs in one list, newest first by when each started", () => {
    const machines = [
      machine("edge-7", {
        runs: [
          run("b", "2026-12-02T09:00:00Z"),
          run("a", "2026-12-01T09:00:00Z"),
        ],
      }),
      machine("edge-9", { runs: [run("c", "2026-12-02T10:00:00Z")] }),
    ];

    expect(order(fleetRuns({ machines }))).toEqual([
      "edge-9 c",
      "edge-7 b",
      "edge-7 a",
    ]);
  });

  test("goes by when a run started, not by the order a machine sent them", () => {
    const machines = [
      machine("edge-7", {
        runs: [
          run("x", "2026-12-01T09:00:00Z"),
          run("y", "2026-12-02T09:00:00Z"),
        ],
      }),
    ];

    expect(order(fleetRuns({ machines }))).toEqual(["edge-7 y", "edge-7 x"]);
  });

  test("runs that started at the same moment go newest id first, then by machine name", () => {
    const at = "2026-12-02T09:00:00Z";

    const machines = [
      machine("edge-10", { runs: [run("r1", at)] }),
      machine("edge-9", { runs: [run("r1", at), run("r2", at)] }),
    ];

    expect(order(fleetRuns({ machines }))).toEqual([
      "edge-9 r2",
      "edge-9 r1",
      "edge-10 r1",
    ]);
  });

  test("the same moment written two ways is still the same moment", () => {
    const machines = [
      machine("edge-7", { runs: [run("a", "2026-12-02T09:00:00Z")] }),
      machine("edge-9", { runs: [run("b", "2026-12-02T16:00:00+07:00")] }),
    ];

    expect(order(fleetRuns({ machines }))).toEqual(["edge-9 b", "edge-7 a"]);
  });

  test("a machine that reports no runs, or an empty list, adds none", () => {
    const machines = [
      machine("edge-3", { runs: null }),
      machine("edge-4", { runs: [] }),
      machine("edge-7", { runs: [run("a", "2026-12-02T09:00:00Z")] }),
    ];

    expect(order(fleetRuns({ machines }))).toEqual(["edge-7 a"]);
    expect(fleetRuns({ machines: [] })).toEqual([]);
  });

  test("a run whose start is not a time goes last, and a kind or status the page does not know is kept", () => {
    const machines = [
      machine("edge-7", {
        runs: [
          run("a", "soon", { status: "paused", what: "drift" }),
          run("b", "2026-12-02T09:00:00Z", { what: "drift" }),
        ],
      }),
    ];

    const runs = fleetRuns({ machines });

    expect(order(runs)).toEqual(["edge-7 b", "edge-7 a"]);
    expect(runs.at(-1)?.run).toMatchObject({ status: "paused", what: "drift" });
  });
});

const filtered = [
  machine("edge-7", {
    runs: [
      run("a", "2026-12-02T09:00:00Z", { status: "running" }),
      run("b", "2026-12-02T08:00:00Z", { status: "failed" }),
      run("c", "2026-12-02T07:00:00Z", { status: "paused" }),
    ],
  }),
  machine("edge-9", {
    runs: [run("d", "2026-12-02T06:00:00Z", { status: "ok" })],
  }),
  machine("edge-3", { runs: null, state: "offline" }),
];

const shown = (status: RunFilter) =>
  order(fleetActivity({ machines: filtered }, { status }).runs);

describe("what the Activity page shows", () => {
  const machines = filtered;

  test("each status filter keeps only its runs, and All keeps a status the page does not know", () => {
    expect(shown("all")).toEqual([
      "edge-7 a",
      "edge-7 b",
      "edge-7 c",
      "edge-9 d",
    ]);
    expect(shown("running")).toEqual(["edge-7 a"]);
    expect(shown("failed")).toEqual(["edge-7 b"]);
    expect(shown("ok")).toEqual(["edge-9 d"]);
  });

  test("counts each status among every machine's runs, whichever status it shows", () => {
    expect(fleetActivity({ machines }, { status: "ok" }).counts).toEqual({
      all: 4,
      failed: 1,
      ok: 1,
      running: 1,
    });
  });

  test("names the machines that report no runs", () => {
    expect(
      fleetActivity({ machines }, { status: "all" }).silent.map(
        ({ name }) => name
      )
    ).toEqual(["edge-3"]);
  });
});

const VITALS = {
  cpu: null,
  disk: { total: 100, used: 40 },
  load: 0.2,
  memory: { total: 100, used: 30 },
  network: null,
} satisfies Machine["vitals"];

const OFFLINE =
  "edge-7 is offline, and the hub has no runs for a machine it cannot reach.";

const NO_SPOKE =
  "The hub has heard from no devbox spoke on edge-7, so it has none of its runs.";

const OLD_SPOKE = "edge-7 runs an older devbox that reports no runs.";

describe("why a machine reports no runs", () => {
  const answers = [
    { spoke: "trusted", vitals: VITALS },
    { spoke: "untrusted", vitals: VITALS },
    { spoke: null, vitals: VITALS },
    { spoke: null, vitals: null },
  ] satisfies Partial<Machine>[];

  const reported = [[], [run("a", "2026-12-02T09:00:00Z")]];

  test("a machine that reports runs, even none, needs no reason", () => {
    for (const state of ["online", "offline"] as const) {
      for (const answer of answers) {
        for (const runs of reported) {
          expect(
            whyNoRuns(machine("edge-7", { ...answer, runs, state }))
          ).toBeNull();
        }
      }
    }
  });

  test("a machine the hub cannot reach is offline, and nothing more is claimed", () => {
    expect(
      whyNoRuns(
        machine("edge-7", {
          runs: null,
          spoke: null,
          state: "offline",
          vitals: null,
        })
      )
    ).toBe(OFFLINE);
  });

  test("a machine whose spoke answered without runs runs an older devbox, trusted or not, and with or without a hub key", () => {
    for (const state of ["online"] as const) {
      for (const answer of answers.slice(0, 3)) {
        expect(
          whyNoRuns(machine("edge-7", { ...answer, runs: null, state }))
        ).toBe(OLD_SPOKE);
      }
    }
  });

  test("a reachable machine no spoke answered for says only that the hub has heard from none", () => {
    for (const state of ["online"] as const) {
      expect(
        whyNoRuns(
          machine("edge-7", { state, runs: null, spoke: null, vitals: null })
        )
      ).toBe(NO_SPOKE);
    }
  });

  test("one sentence to each reason, naming every machine it holds", () => {
    expect(
      silentSentences([
        machine("edge-3", { runs: null, spoke: null, state: "offline" }),
        machine("edge-4", { runs: null, spoke: null, state: "offline" }),
        machine("mac-3", { runs: null, spoke: null }),
        machine("edge-5", { runs: null, spoke: "untrusted" }),
        machine("edge-6", { runs: null, spoke: null, vitals: VITALS }),
      ])
    ).toEqual([
      "edge-3 and edge-4 are offline, and the hub has no runs for machines it cannot reach.",
      "The hub has heard from no devbox spoke on mac-3, so it has none of its runs.",
      "edge-5 and edge-6 run an older devbox that reports no runs.",
    ]);
  });

  test("says nothing when every machine reports", () => {
    expect(silentSentences([])).toEqual([]);
  });
});

const local = (...parts: [number, number, number, number, number]) =>
  new Date(...parts).toISOString();

describe("runs by day", () => {
  const NOW = new Date(2026, 11, 2, 0, 10).getTime();

  const days = (startedAt: readonly string[]) =>
    runDays(
      startedAt.map((at, index) => ({
        machine: "edge-7",
        run: run(`r${index}`, at),
      })),
      NOW
    ).map(({ label, runs }) => `${label}: ${runs.length}`);

  test("a run just after midnight is Today, and one just before is Yesterday, in local time", () => {
    expect(
      days([
        local(2026, 11, 2, 0, 1),
        local(2026, 11, 1, 23, 59),
        local(2026, 11, 1, 0, 0),
      ])
    ).toEqual(["Today: 1", "Yesterday: 2"]);
  });

  test("an older day shows its date, with the year once it is another year", () => {
    expect(
      days([local(2026, 10, 29, 11, 42), local(2025, 11, 31, 9, 0)])
    ).toEqual(["Nov 29: 1", "Dec 31, 2025: 1"]);
  });

  test("a run stamped after now, by a clock that runs ahead, sits under Today", () => {
    const late = new Date(2026, 11, 2, 23, 58).getTime();

    expect(
      runDays(
        [
          { machine: "edge-7", run: run("b", local(2026, 11, 3, 0, 2)) },
          { machine: "edge-9", run: run("a", local(2026, 11, 2, 23, 50)) },
        ],
        late
      ).map(({ label, runs }) => `${label}: ${runs.length}`)
    ).toEqual(["Today: 2"]);
  });

  test("a run whose start is not a time sits under When unknown", () => {
    expect(days(["soon"])).toEqual(["When unknown: 1"]);
  });

  test("a day keeps its key as its label moves from Today to Yesterday", () => {
    const runs = [
      { machine: "edge-7", run: run("a", local(2026, 11, 2, 9, 0)) },
    ];

    const [today] = runDays(runs, NOW);
    const [later] = runDays(runs, NOW + 24 * 3_600_000);

    expect([today?.label, later?.label]).toEqual(["Today", "Yesterday"]);
    expect(later?.key).toBe(today?.key ?? "");
  });
});

describe("a run's row", () => {
  const NOW = new Date(2026, 11, 2, 21, 30).getTime();

  test("says when it started on a 24-hour clock, in local time", () => {
    expect(
      [local(2026, 11, 2, 21, 20), local(2026, 11, 2, 0, 8)].map((at) =>
        runClock(run("a", at), NOW)
      )
    ).toEqual(["21:20", "00:08"]);
  });

  test("a start after now, by a clock that runs ahead, reads as now, and one that is not a time as none", () => {
    expect(runClock(run("a", local(2026, 11, 2, 21, 34)), NOW)).toBe("21:30");
    expect(runClock(run("a", "soon"), NOW)).toBeNull();
  });

  test("its day says how many runs it holds", () => {
    const one = { machine: "edge-7", run: run("a", local(2026, 11, 2, 9, 0)) };
    const two = { machine: "edge-9", run: run("b", local(2026, 11, 2, 8, 0)) };

    expect(
      [[one], [one, two]].map((runs) => {
        const [day] = runDays(runs, NOW);

        return day === undefined ? null : runCount(day);
      })
    ).toEqual(["1 run", "2 runs"]);
  });
});

const found = (query: string) =>
  runsFound(
    fleetRuns({
      machines: [
        machine("edge-7", {
          runs: [
            run("a", "2026-12-02T09:00:00Z", { what: "update" }),
            run("b", "2026-12-02T08:00:00Z", { what: "tunnel" }),
          ],
        }),
        machine("mac-3", {
          runs: [run("c", "2026-12-02T07:00:00Z", { what: "apply" })],
        }),
      ],
    }),
    query
  ).map(({ machine: name, run: { id } }) => `${name} ${id}`);

describe("a search of the runs", () => {
  test("finds runs by what they did or the machine they ran on, whatever the case", () => {
    expect(found(" PUBLISHED ")).toEqual(["edge-7 b"]);
    expect(found("mac")).toEqual(["mac-3 c"]);
    expect(found("")).toEqual(["edge-7 a", "edge-7 b", "mac-3 c"]);
    expect(found("backup")).toEqual([]);
  });
});

describe("how long a run took", () => {
  const NOW = Date.parse("2026-12-02T10:00:00Z");
  const started = "2026-12-02T09:50:00Z";

  test("from its start to its end, to the second", () => {
    expect(
      [
        "2026-12-02T09:50:41Z",
        "2026-12-02T09:51:48Z",
        "2026-12-02T09:52:00Z",
        "2026-12-02T11:05:00Z",
      ].map((endedAt) => runLength(run("a", started, { endedAt }), NOW))
    ).toEqual(["41s", "1m 48s", "2m", "1h 15m"]);
  });

  test("a run still going says how long it has run", () => {
    expect(runLength(run("a", started, { status: "running" }), NOW)).toBe(
      "running for 10m"
    );
  });

  test("a run still going that started after now, by its clock, claims no length", () => {
    expect(
      runLength(run("a", "2026-12-02T10:03:00Z", { status: "running" }), NOW)
    ).toBeNull();
  });

  test("invents no length when the run gives none", () => {
    expect(runLength(run("a", started), NOW)).toBeNull();
    expect(
      runLength(run("a", started, { endedAt: "2026-12-02T09:00:00Z" }), NOW)
    ).toBeNull();
    expect(runLength(run("a", started, { status: "failed" }), NOW)).toBe(
      "ended without saying how"
    );
  });
});

describe("open log tails", () => {
  test("a tail stays open until it is closed, and each machine's run is its own", () => {
    const tails = createOpenTails();
    let heard = 0;

    tails.subscribe(() => {
      heard += 1;
    });

    const one = runKey("edge-7", run("a", "2026-12-02T09:00:00Z"));
    const other = runKey("edge-9", run("a", "2026-12-02T09:00:00Z"));

    tails.setOpen(one, true);
    tails.setOpen(one, true);

    expect(tails.getOpen().has(one)).toBe(true);
    expect(tails.getOpen().has(other)).toBe(false);
    expect(heard).toBe(1);

    tails.setOpen(one, false);

    expect(tails.getOpen().has(one)).toBe(false);
    expect(heard).toBe(2);
  });

  test("a list leaves open the runs it shows open, closes its others, and leaves every other list's alone", () => {
    const tails = createOpenTails();
    let heard = 0;

    tails.subscribe(() => {
      heard += 1;
    });

    const first = runKey("edge-7", run("a", "2026-12-02T09:00:00Z"));
    const second = runKey("edge-7", run("b", "2026-12-02T09:00:00Z"));
    const elsewhere = runKey("edge-9", run("a", "2026-12-02T09:00:00Z"));

    tails.setOpen(first, true);
    tails.setOpen(elsewhere, true);
    tails.showOnly([first, second], [second]);

    expect([...tails.getOpen()].toSorted()).toEqual(
      [second, elsewhere].toSorted()
    );
    expect(heard).toBe(3);

    tails.showOnly([first, second], [second]);

    expect(heard).toBe(3);
  });
});
