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

const EVERY: ActivityFilter = { status: "all" };

const page = (machines: readonly Machine[], filter = EVERY, now = NOW) =>
  renderToStaticMarkup(
    <FleetActivity filter={filter} machines={machines} now={now} />
  );

const rowOf = (html: string, text: string) =>
  html.split("<tr").find((row) => row.includes(text)) ?? "";

const logOf = (html: string, text: string) => {
  const id = /aria-controls="(?<id>[^"]+)"/u.exec(rowOf(html, text))?.groups
    ?.id;

  return id === undefined
    ? ""
    : (html.split(`id="${id}"`)[1]?.split("</tr>")[0] ?? "");
};

const textsOf = (html: string, selector: string) => {
  const texts: string[][] = [];

  new HTMLRewriter()
    .on(selector, {
      element: (element) => {
        const current = element.getAttribute("aria-current") === "true";

        texts.push([
          element.getAttribute("href") ?? "",
          current ? " (current) " : " ",
        ]);
      },
      text: ({ text }) => {
        texts.at(-1)?.push(text);
      },
    })
    .transform(html);

  return texts.map((parts) => parts.join("").trim());
};

const tabsOf = (html: string) => textsOf(html, 'nav a[href^="#/activity"]');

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
  test("starts with its tabs, then its search, then the table, and says below it that it holds each machine's newest runs", () => {
    const html = page(fleet);
    const foot = "The newest runs each machine reports, up to 5 from each.";

    const order = [
      '<nav aria-label="Status"',
      'placeholder="Search runs"',
      '<table aria-label="Runs"',
    ].map((text) => html.indexOf(text));

    expect(html).not.toContain("<h1");
    expect(order.every((at) => at >= 0)).toBe(true);
    expect(order).toEqual(order.toSorted((a, b) => a - b));
    expect(html.indexOf(foot)).toBeGreaterThan(html.lastIndexOf("</details>"));
    expect(html.endsWith(`>${foot}</p>`)).toBe(true);
  });

  test("names the machines that report no runs in one line under the list, with the reasons inside", () => {
    const html = page(fleet);
    const line = html.lastIndexOf("<details");

    expect(line).toBeGreaterThan(html.lastIndexOf("</table>"));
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

  test("groups runs under a row for the day they started in local time, newest first, across midnight", () => {
    const html = page(fleet);

    const order = [
      'scope="rowgroup">Today',
      "Changed agents, apps, tools and skills",
      "no space left on device",
      'scope="rowgroup">Yesterday',
      "Published",
    ].map((text) => html.indexOf(text));

    expect(order.every((at) => at >= 0)).toBe(true);
    expect(order).toEqual(order.toSorted((a, b) => a - b));
    expect(html).toMatch(/scope="rowgroup">Today<span[^>]*> · 2 runs<\/span>/u);
    expect(html).toMatch(
      /scope="rowgroup">Yesterday<span[^>]*> · 1 run<\/span>/u
    );
  });

  test("heads its columns When, What, Machine, Took and State", () => {
    expect(textsOf(page(fleet), 'th[scope="col"]')).toEqual([
      "When",
      "What",
      "Machine",
      "Took",
      "State",
    ]);
  });

  test("each row says what ran, where, how it went, when and for how long", () => {
    const html = page(fleet);
    const published = rowOf(html, "Published");

    expect(published).toContain('href="#/machines/edge-7/activity">edge-7</a>');
    expect(published).toContain("Done</span>");
    expect(published).toContain(`dateTime="${local(2026, 11, 1, 23, 59)}"`);
    expect(published).toContain('<span aria-hidden="true">23:59</span>');
    expect(published).toContain(">41s</td>");
    expect(published).toContain(">11m ago</span>");
    expect(published).toMatch(/title="Dec 1, 2026, 11:59\s?PM"/u);
    expect(published).toMatch(
      /<span class="sr-only">Dec 1, 2026, 11:59\s?PM<\/span>/u
    );
    const applying = rowOf(html, "Changed agents, apps, tools and skills");

    expect(applying).toContain('<span aria-hidden="true">00:08</span>');
    expect(applying).toContain(">running for 2m</td>");
    expect(applying).toContain(">2m ago</span>");
    expect(applying).toContain("Running</span>");
    expect(logOf(html, "running for 2m")).not.toContain(LOG);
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

    const ahead = rowOf(html, "Changed agents, apps, tools and skills");
    const backwards = rowOf(html, "Published");

    expect(html.match(/scope="rowgroup"/gu)).toHaveLength(1);
    expect(html).toContain('scope="rowgroup">Today');
    expect(ahead).toContain('<span aria-hidden="true">00:10</span>');
    expect(ahead).not.toContain("running for");
    expect(backwards).toContain('<span aria-hidden="true">00:04</span>');
    expect(backwards).toMatch(/<span class="sr-only">Unknown<\/span><\/td>/u);
  });

  test("a failed run shows its last line without opening anything", () => {
    const row = rowOf(page(fleet), "no space left on device");

    expect(row).toContain("Failed</span>");
    expect(row).toContain(">1m 48s</td>");
    expect(row).toContain("error: no space left on device");
    expect(row).toContain('aria-expanded="false"');
    expect(logOf(page(fleet), "no space left on device")).toBe("");
  });

  test("with no runs anywhere, says how runs get here", () => {
    const html = page([machine("edge-7")]);

    expect(html).toContain(
      "No runs yet. Each time this hub updates, publishes or changes a machine, the run shows here."
    );
    expect(html).not.toContain("<table");
    expect(html).not.toContain("Search runs");
    expect(html).not.toContain('aria-label="Status"');
    expect(html).not.toContain("Show every run");
  });

  test("a filter that matches nothing says so and offers every run", () => {
    const html = page([machine("edge-9", { runs: [failing] })], {
      status: "running",
    });

    expect(html).toContain("Nothing is running.");
    expect(html).toContain('href="#/activity">Show every run</a>');
    expect(html).not.toContain("<table");
  });

  test("a status filter that matches nothing says so plainly", () => {
    const ok = run("r1", { status: "ok" });
    const runs = [machine("edge-7", { runs: [ok] })];

    expect(page(runs, { status: "running" })).toContain("Nothing is running.");
    expect(page(runs, { status: "failed" })).toContain("No run failed.");
    expect(
      page([machine("edge-7", { runs: [{ ...ok, status: "failed" }] })], {
        status: "ok",
      })
    ).toContain("No run succeeded.");
  });

  test("counts every machine's runs by status, each status at its own address, and offers no machine filter", () => {
    const html = page(fleet, { status: "failed" });

    expect(html).toContain("no space left on device");
    expect(html).not.toContain("Published");
    expect(html).not.toContain('role="combobox"');
    expect(tabsOf(html)).toEqual([
      "#/activity All 3",
      "#/activity?status=running Running 1",
      "#/activity?status=failed (current) Failed 1",
      "#/activity?status=ok Done 1",
    ]);
  });

  test("a run's log opened on one page is open on both, and closed on one is closed on both", () => {
    const going = fleet[0]?.runs?.[0] ?? run("r3");
    const key = runKey("edge-7", going);

    const shown = () => {
      const html = page(fleet);

      return [
        rowOf(html, "running for 2m") + logOf(html, "running for 2m"),
        renderToStaticMarkup(
          <Activity name="edge-7" now={NOW} runs={[going]} />
        ),
      ];
    };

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
    expect(html).not.toContain(LOG);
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
    expect(rowOf(after, "running for 2m")).toMatch(OPEN);
    expect(logOf(after, "running for 2m")).toContain("installing rust");
    expect(rowOf(after, "Updated T3 Code")).toContain('aria-expanded="false"');
    expect(after.match(/role="log"/gu)).toHaveLength(1);
  });
});
