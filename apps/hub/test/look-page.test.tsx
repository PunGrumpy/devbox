import { describe, expect, test } from "bun:test";

import { renderToStaticMarkup } from "react-dom/server";

import { HubPage } from "@/components/hub";
import { SEVERITY_LABEL } from "@/lib/attention";
import type { Machine } from "@/lib/machines";
import type { Project } from "@/lib/projects";
import { parseRoute } from "@/lib/route";

import { machine } from "./support/machine";
import { elementsOf } from "./support/markup";
import { project, release } from "./support/projects";

const FAILED = project("shop", {
  releases: [
    release("2", { outcome: "failed", step: "check", why: "no answer" }),
    release("1"),
  ],
});

const at = (
  address: string,
  projects: readonly Project[],
  machines: readonly Machine[] = [machine("edge-7")]
) =>
  renderToStaticMarkup(
    <HubPage
      projects={{ phase: "ready", projects }}
      route={parseRoute(address)}
      snapshot={{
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
        key: null,
        latest: { t3: null, t3os: null },
        looping: {},
        machines: [...machines],
        tailscale: true,
      }}
      status="signed-in"
    />
  );

const textsOf = (html: string, selector: string) =>
  elementsOf(html, selector).map(({ text }) => text);

const OFFLINE = machine("edge-9", { state: "offline" });

const LABELS = [
  SEVERITY_LABEL.urgent,
  SEVERITY_LABEL.warning,
  SEVERITY_LABEL.info,
];

const TWICE = machine("lab-3", {
  spoke: "untrusted",
  vitals: {
    cpu: 10,
    disk: { total: 100, used: 97 },
    load: 0.1,
    memory: { total: 100, used: 10 },
    network: { received: 0, sent: 0 },
  },
});

describe("the page of what needs a look", () => {
  test("counts nothing while there is no machine to look at", () => {
    const link = 'aside a[href="#/look"]';

    expect(textsOf(at("#/", [FAILED], [machine("edge-7")]), link)).toEqual([
      "Needs a look1 waiting",
    ]);
    expect(textsOf(at("#/", [FAILED], []), link)).toEqual(["Needs a look"]);
  });

  test("names each thing by how soon it wants the person, and leads to it", () => {
    const html = at("#/look", [FAILED], [machine("edge-7"), OFFLINE]);

    expect(textsOf(html, "main h2")).toEqual([
      "Needs you now1",
      "When you have a moment1",
    ]);
    expect(
      elementsOf(html, "main [data-line] a.line-lead").map(({ attributes }) =>
        attributes.get("href")
      )
    ).toEqual(["#/projects/edge-7/shop", "#/machines/edge-9"]);
  });

  test("says what would show there when nothing does", () => {
    expect(textsOf(at("#/look", []), "main").join("")).toContain(
      "Nothing needs a look."
    );
  });
});

const all = (html: string) => textsOf(html, 'main section a[href="#/look"]');

describe("Home", () => {
  test("shows a project that failed though every machine is well", () => {
    const html = at("#/", [FAILED]);

    expect(textsOf(html, "main h2")).toEqual([
      "Needs a look1",
      "Nothing needs a look1",
    ]);
    expect(textsOf(html, "main li").join("")).toContain(
      "Release 2 failed at check."
    );
  });

  test("puts what needs you now over what can wait, whichever kind of thing it is", () => {
    const waits = project("blog", {
      deployKey: "ssh-ed25519 made-up",
      deployment: { kept: null, live: null, next: null },
      releases: [
        release("1", {
          outcome: "failed",
          step: "build",
          why: "git could not read it. Add the project's deploy key to the repo",
        }),
      ],
      source: {
        branch: "main",
        kind: "repo",
        url: "git@github.com:example/blog",
      },
    });

    const html = at("#/", [waits], [machine("edge-7"), OFFLINE, TWICE]);

    const said = textsOf(html, "main section:first-of-type li")
      .map((row) => LABELS.findIndex((label) => row.includes(`${label}: `)))
      .filter((rank) => rank !== -1);

    expect(new Set(said).size).toBeGreaterThan(1);
    expect(said).toEqual(said.toSorted((a, b) => a - b));
  });

  test("leads to the page of them all only when that holds more", () => {
    expect(all(at("#/", [FAILED]))).toEqual([]);
    expect(all(at("#/", [FAILED], [TWICE]))).toEqual(["See all"]);
  });

  test("the sidebar, Home and the page say one number, the sum of what Home's rows hold", () => {
    const machines = [machine("edge-7"), TWICE, OFFLINE];
    const home = at("#/", [FAILED], machines);
    const page = at("#/look", [FAILED], machines);
    const rows = textsOf(home, "main section:first-of-type li");

    const held = rows.map(
      (row) =>
        1 + Number(/ and (?<more>\d+) more/u.exec(row)?.groups?.more ?? 0)
    );

    expect(textsOf(home, 'aside a[href="#/look"]')).toEqual([
      "Needs a look4 waiting",
    ]);
    expect(textsOf(home, "main h2")[0]).toBe("Needs a look4");
    expect(textsOf(page, "main section li")).toHaveLength(4);
    expect(held.reduce((sum, each) => sum + each, 0)).toBe(4);
  });
});
