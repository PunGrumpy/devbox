import { afterEach, describe, expect, test } from "bun:test";

import { renderToStaticMarkup } from "react-dom/server";

import { Activity, FleetActivity } from "@/components/activity";
import { openTails, runKey } from "@/lib/activity";
import type { ActivityFilter } from "@/lib/activity";
import type { Machine, Run } from "@/lib/machines";

const NOW = new Date(2026, 11, 2, 0, 10).getTime();

const local = (...parts: [number, number, number, number, number, number?]) =>
  new Date(...parts).toISOString();

const run = (id: string, fields: Partial<Run> = {}) =>
  ({
    endedAt: null,
    id,
    startedAt: local(2026, 11, 2, 0, 5),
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

const EVERY: ActivityFilter = { machine: null, status: "all" };

const page = (machines: readonly Machine[], filter = EVERY, now = NOW) =>
  renderToStaticMarkup(
    <FleetActivity filter={filter} machines={machines} now={now} />
  );

const rowOf = (html: string, text: string) =>
  html.split("<li").find((row) => row.includes(text)) ?? "";

const OPEN = /<button[^>]*aria-expanded="true"/u;

const UNFOLDED = /<details[^>]* open=""/u;

const LOG = 'role="log"';

const failing = run("r2", {
  endedAt: local(2026, 11, 2, 0, 3, 48),
  startedAt: local(2026, 11, 2, 0, 2),
  status: "failed",
  tail: ["==> rust: rustup 1.27.1", "error: no space left on device"],
  what: "apply",
});

const fleet = [
  machine("edge-7", {
    runs: [
      run("r3", {
        startedAt: local(2026, 11, 2, 0, 8),
        status: "running",
        tail: ["==> installing uv"],
        what: "apply",
      }),
      run("r1", {
        endedAt: local(2026, 11, 1, 23, 59, 41),
        startedAt: local(2026, 11, 1, 23, 59),
        what: "tunnel",
      }),
    ],
  }),
  machine("edge-9", { runs: [failing] }),
  machine("edge-3", { runs: null, spoke: null, state: "offline" }),
  machine("mac-3", { runs: null, spoke: null }),
];

afterEach(() => {
  for (const key of openTails.getOpen()) {
    openTails.setOpen(key, false);
  }
});

describe("the Activity page", () => {
  test("says in one line that it holds each machine's newest runs, then starts the list", () => {
    const html = page(fleet);
    const intro = "The newest runs each machine reports, up to 5 from each.";

    expect(html).toContain("<h1");
    expect(html).toContain(`<p>${intro}</p>`);
    expect(html.slice(html.indexOf("</h1>"), html.indexOf("<ol"))).not.toMatch(
      /offline|spoke|No runs from/u
    );
  });

  test("names the machines that report no runs in one line under the list, with the reasons inside", () => {
    const html = page(fleet);
    const line = html.lastIndexOf("<details");

    expect(line).toBeGreaterThan(html.lastIndexOf("</ol>"));
    expect(html.slice(line)).toMatch(
      /^<details[^>]*><summary[^>]*>No runs from edge-3 and mac-3<\/summary>/u
    );
    expect(html.slice(line)).toContain(
      "edge-3 is offline, and the hub has no runs for a machine it cannot reach."
    );
    expect(html.slice(line)).toContain(
      "The hub has heard from no devbox spoke on mac-3, so it has none of its runs."
    );
    expect(html.slice(line)).not.toMatch(UNFOLDED);
  });

  test("groups runs by the day they started in local time, newest first, across midnight", () => {
    const html = page(fleet);

    const order = [
      ">Today</h2>",
      "Changed agents, apps and tools",
      "no space left on device",
      ">Yesterday</h2>",
      "Published",
    ].map((text) => html.indexOf(text));

    expect(order.every((at) => at >= 0)).toBe(true);
    expect(order).toEqual(order.toSorted((a, b) => a - b));
  });

  test("each row says what ran, where, how it went, when and for how long", () => {
    const html = page(fleet);
    const published = rowOf(html, "Published");

    expect(published).toContain('href="#/machines/edge-7/activity">edge-7</a>');
    expect(published).toContain("Done</span>");
    expect(published).toContain(
      `<time dateTime="${local(2026, 11, 1, 23, 59)}"`
    );
    expect(published).toContain("11m ago");
    expect(published).toContain("took 41s");
    expect(published).toMatch(/title="Dec 1, 2026, 11:59\s?PM"/u);
    expect(published).toMatch(
      /<span class="sr-only">, Dec 1, 2026, 11:59\s?PM<\/span>/u
    );
    const applying = rowOf(html, "Changed agents, apps and tools");

    expect(applying).toMatch(
      /<time dateTime="[^"]+" title="Started Dec 2, 2026, 12:08\s?AM">running for 2m<span class="sr-only">, started Dec 2, 2026, 12:08\s?AM<\/span><\/time><\/p>/u
    );
    expect(applying).not.toContain("ago");
    expect(applying).toContain("Running</span>");
    expect(applying).not.toContain(LOG);
  });

  test("a run stamped after now, by a clock that runs ahead, sits under Today and claims no length", () => {
    const html = page([
      machine("edge-7", {
        runs: [
          run("r9", {
            startedAt: local(2026, 11, 2, 0, 13),
            status: "running",
            what: "apply",
          }),
          run("r8", {
            endedAt: local(2026, 11, 2, 0, 1),
            startedAt: local(2026, 11, 2, 0, 4),
            what: "tunnel",
          }),
        ],
      }),
    ]);

    const ahead = rowOf(html, "Changed agents, apps and tools");
    const backwards = rowOf(html, "Published");

    expect(html.match(/<h2/gu)).toHaveLength(1);
    expect(html).toContain(">Today</h2>");
    expect(ahead).toContain(">0s ago<");
    expect(ahead).not.toContain("running for");
    expect(backwards).toContain(">6m ago<");
    expect(backwards).not.toMatch(/took|· /u);
  });

  test("a failed run shows its last line without opening anything", () => {
    const row = rowOf(page(fleet), "no space left on device");

    expect(row).toContain("Failed</span>");
    expect(row).toContain("took 1m 48s");
    expect(row).toContain("error: no space left on device");
    expect(row).toContain('aria-expanded="false"');
    expect(row).not.toContain(LOG);
  });

  test("with no runs anywhere, says how runs get here", () => {
    const html = page([machine("edge-7")]);

    expect(html).toContain(
      "No runs yet. Each time this hub updates, publishes or changes a machine, the run shows here."
    );
    expect(html).not.toContain("<ol");
    expect(html).not.toContain("Show every run");
  });

  test("a filter that matches nothing says so and offers every run", () => {
    const html = page(fleet, { machine: "edge-9", status: "running" });

    expect(html).toContain("Nothing is running on edge-9.");
    expect(html).toContain('href="#/activity">Show every run</a>');
    expect(html).not.toContain("<ol");
  });

  test("a status filter that matches nothing says so plainly", () => {
    const ok = run("r1", { status: "ok" });
    const runs = [machine("edge-7", { runs: [ok] })];

    expect(page(runs, { machine: null, status: "running" })).toContain(
      "Nothing is running."
    );
    expect(page(runs, { machine: null, status: "failed" })).toContain(
      "No run failed."
    );
    expect(
      page([machine("edge-7", { runs: [{ ...ok, status: "failed" }] })], {
        machine: null,
        status: "ok",
      })
    ).toContain("No run succeeded.");
  });

  test("a machine filter shows only that machine's runs, and counts its runs by status", () => {
    const html = page(fleet, { machine: "edge-7", status: "all" });

    expect(html).toContain("Published");
    expect(html).not.toContain("no space left on device");
    expect(html).toContain(
      '<option value="edge-7" selected="">edge-7</option>'
    );
    expect(html).not.toContain('aria-current="page"');
    expect(html.match(/aria-current="true"/gu)).toHaveLength(1);
    expect(html).toMatch(
      /aria-current="true"[^>]*href="#\/activity\?machine=edge-7">All /u
    );
    expect(html).toMatch(
      /href="#\/activity\?machine=edge-7&amp;status=running">Running <span[^>]*>1<\/span>/u
    );
    expect(html).toMatch(
      /href="#\/activity\?machine=edge-7&amp;status=failed">Failed <span[^>]*>0<\/span>/u
    );
  });

  test("an offline machine chosen in the filter says why it shows nothing", () => {
    const html = page(fleet, { machine: "edge-3", status: "all" });

    expect(html).toContain(
      '<p class="max-w-(--measure)">edge-3 is offline, and the hub has no runs for a machine it cannot reach.</p>'
    );
    expect(html).not.toContain("No runs from");
    expect(html).not.toContain("spoke on mac-3");
  });

  test("a machine the hub does not know shows every machine and says so", () => {
    const html = page(fleet, { machine: "edge-99", status: "all" });

    expect(html).toContain(
      "The hub knows no machine called “edge-99”, so this shows every machine."
    );
    expect(html).toContain("Published");
    expect(html).toContain("no space left on device");
    expect(html).toContain(
      '<option value="" selected="">All machines</option>'
    );
  });

  test("a run's log opened on one page is open on both, and closed on one is closed on both", () => {
    const going = fleet[0]?.runs?.[0] ?? run("r3");
    const key = runKey("edge-7", going);

    const shown = () => [
      rowOf(page(fleet), "running for 2m"),
      renderToStaticMarkup(<Activity name="edge-7" now={NOW} runs={[going]} />),
    ];

    expect(shown().map((html) => OPEN.test(html))).toEqual([false, false]);
    expect(shown().every((html) => !html.includes(LOG))).toBe(true);

    openTails.showOnly([key], [key]);

    expect(shown().map((html) => OPEN.test(html))).toEqual([true, true]);
    expect(shown().every((html) => html.includes(LOG))).toBe(true);
    expect(shown().every((html) => html.includes("==&gt; installing uv"))).toBe(
      true
    );

    openTails.showOnly([key], []);

    expect(shown().map((html) => OPEN.test(html))).toEqual([false, false]);
  });

  test("a running run without a tail offers a log, while a finished one without a tail does not", () => {
    const running = run("r5", { status: "running" });
    const finished = run("r4");
    const html = page([machine("edge-7", { runs: [running, finished] })]);

    const runningRow = rowOf(html, "Running</span>");
    const finishedRow = rowOf(html, "Done</span>");

    expect(runningRow).toContain('aria-expanded="false"');
    expect(runningRow).not.toContain(LOG);
    expect(finishedRow).toContain("Updated T3 Code");
    expect(finishedRow).not.toContain("<button");
  });

  test("an open log tail stays open when the next poll brings new runs and new lines", () => {
    openTails.setOpen(runKey("edge-7", run("r3")), true);

    const before = rowOf(page(fleet), "running for 2m");

    const after = page(
      [
        machine("edge-7", {
          runs: [
            run("r4", { startedAt: local(2026, 11, 2, 0, 9), tail: ["new"] }),
            run("r3", {
              startedAt: local(2026, 11, 2, 0, 8),
              status: "running",
              tail: ["==> installing uv", "==> installing rust"],
              what: "apply",
            }),
          ],
        }),
      ],
      EVERY,
      NOW + 15_000
    );

    expect(before).toMatch(OPEN);
    expect(rowOf(after, "installing rust")).toMatch(OPEN);
    const closed = rowOf(after, "Updated T3 Code");
    expect(closed).toContain('aria-expanded="false"');
    expect(closed).not.toContain(LOG);
  });
});
