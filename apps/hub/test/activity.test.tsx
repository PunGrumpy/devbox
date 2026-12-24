import { describe, expect, test } from "bun:test";

import { renderToStaticMarkup } from "react-dom/server";

import { Activity } from "@/components/activity";
import { AgentMark, RunMark } from "@/components/mark";
import { runDetail, runTitle, runWhen } from "@/lib/activity";
import type { Run } from "@/lib/machines";

const NOW = Date.parse("2026-12-02T10:30:00Z");

const run = (fields: Partial<Run> = {}) =>
  ({
    endedAt: "2026-12-02T10:22:00Z",
    id: "20261202T102000000Z-a1b2c3",
    startedAt: "2026-12-02T10:20:00.000Z",
    status: "ok",
    tail: [],
    what: "update",
    ...fields,
  }) satisfies Run;

const render = (runs: readonly Run[]) =>
  renderToStaticMarkup(<Activity name="edge-7" now={NOW} runs={runs} />);

const STATUS_MARK =
  /(?<mark><span aria-hidden="true"[^>]*>(?:<span[^>]*><\/span>)*<\/span>)(?<word>[^<]*)<\/span>/u;

describe("a run in words", () => {
  test("says what the hub asked for", () => {
    expect(
      ["apply", "update", "tunnel", "untunnel", "drift"].map((what) =>
        runTitle(run({ what }))
      )
    ).toEqual([
      "Changed agents, apps, tools and skills",
      "Updated devbox",
      "Published",
      "Taken off the internet",
      "Ran devbox up",
    ]);
  });

  test("an install says where it went, by name and ssh target, and what it put there, its skills as recorded", () => {
    const install = run({
      install: {
        agents: ["claude", "codex"],
        apps: [],
        host: "edge-8.example.com",
        jump: null,
        name: "edge-8",
        port: 2222,
        skills: ["vercel/turborepo", "emil"],
        tools: ["node"],
        user: "pun",
      },
      what: "install",
    });

    expect(runTitle(install)).toBe(
      "Installed devbox on edge-8 at pun@edge-8.example.com:2222"
    );
    expect(runDetail(install)).toBe(
      "Claude Code, Codex · Node.js · vercel/turborepo, emil"
    );
    expect(render([install])).toContain(
      "Claude Code, Codex · Node.js · vercel/turborepo, emil"
    );
    expect(runTitle(run({ what: "install" }))).toBe(
      "Installed devbox on another machine"
    );
    expect(runDetail(run())).toBeNull();
  });

  test("says when it started, and that a failed run with no end ended without saying how", () => {
    expect(runWhen(run(), NOW)).toBe("10m ago");
    expect(runWhen(run({ endedAt: null, status: "failed" }), NOW)).toBe(
      "10m ago, ended without saying how"
    );
  });
});

describe("Activity", () => {
  test("with no runs, says so in one sentence", () => {
    const html = render([]);

    expect(html).toContain("No runs yet.");
    expect(html).not.toContain("<ol");
  });

  test("lists each run newest first, with its status in words beside the mark", () => {
    const html = render([
      run({ endedAt: null, id: "c", status: "running", what: "apply" }),
      run({ id: "b", status: "failed", what: "tunnel" }),
      run({ id: "a", status: "ok", what: "update" }),
    ]);

    const order = ["Changed agents", "Published", "Updated devbox"].map((t) =>
      html.indexOf(t)
    );

    expect(order.every((at) => at >= 0)).toBe(true);
    expect(order).toEqual(order.toSorted((x, y) => x - y));
    expect(html).toContain("Running</span>");
    expect(html).toContain("Failed</span>");
    expect(html).toContain("Done</span>");
    expect(html.match(new RegExp(STATUS_MARK, "gu"))).toHaveLength(3);
  });

  test("a status this page does not know is quoted as the machine sent it, neither done nor failed", () => {
    const html = render([run({ status: "paused" })]);

    expect(html).toContain("Reported “paused”</span>");
    expect(html).not.toContain("Done</span>");
    expect(html).not.toContain("Failed</span>");
    expect(html).toContain(renderToStaticMarkup(<RunMark status="paused" />));
    expect(renderToStaticMarkup(<RunMark status="paused" />)).not.toContain(
      "rounded-full"
    );
  });

  test("a failed run wears the dot a failed agent wears, a running one Rex's three dots, and a done one nothing, all hidden from assistive tech beside the word", () => {
    const marks = ["failed", "running", "ok"].map((status) => {
      const { mark = "", word = "" } =
        STATUS_MARK.exec(render([run({ status })]))?.groups ?? {};

      return { mark, word };
    });

    expect(marks.map(({ word }) => word)).toEqual([
      "Failed",
      "Running",
      "Done",
    ]);
    expect(marks[0]?.mark).toBe(
      renderToStaticMarkup(<AgentMark status="failed" />)
    );
    expect(
      marks[1]?.mark.match(/motion-safe:animate-\[working/gu)
    ).toHaveLength(3);
    expect(marks[1]?.mark.match(/animation-delay:\d+ms/gu)).toEqual([
      "animation-delay:0ms",
      "animation-delay:200ms",
      "animation-delay:400ms",
    ]);
    expect(marks[2]?.mark).not.toContain("rounded-full");
  });

  test("a run with a log is a row to press, with the log away until it is pressed", () => {
    const html = render([
      run({
        status: "failed",
        tail: ["checking herdr", "herdr: install <failed>"],
      }),
    ]);

    expect(html).toMatch(
      /<h3[^>]*>(?:<span[^>]*>)?<button[^>]*aria-expanded="false"[^>]*>.*?Updated devbox<\/span><\/button>(?:<\/span>)?<\/h3>/u
    );
    expect(html).not.toContain('role="log"');
    expect(html).not.toContain("checking herdr");
  });

  test("a failed run says why with its last line, and a done one leaves its own in the log", () => {
    const why = "Rust was not installed, so nothing changed";
    const tail = ["Installing Rust", why];

    expect(render([run({ status: "failed", tail })])).toContain(why);
    expect(render([run({ status: "ok", tail })])).not.toContain(why);
  });

  test("a run that printed nothing has nothing to press", () => {
    const html = render([run()]);

    expect(html).toMatch(/<h3[^>]*>Updated devbox<\/h3>/u);
    expect(html).not.toContain("<button");
  });

  test("a running run without a tail offers a log", () => {
    const html = render([run({ status: "running" })]);

    expect(html).toContain('aria-expanded="false"');
    expect(html).not.toContain('role="log"');
  });
});
