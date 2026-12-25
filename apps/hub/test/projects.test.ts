import { describe, expect, test } from "bun:test";

import {
  addressOf,
  certificateText,
  hasRelease,
  openDomain,
  projectRows,
  projectsFound,
  roleOf,
  shortOf,
  sourceText,
  standingOf,
  visitorsGet,
  whyText,
} from "@/lib/projects";
import type { Domain, Project, Release } from "@/lib/projects";

import { machine } from "./support/live-page";
import { project, release } from "./support/projects";

const deploying = (step: string | null, live: string | null = "1") =>
  project("shop", {
    deployment: { live, kept: null, next: "2" },
    releases: [
      release("2", { endedAt: null, outcome: "deploying", step }),
      ...(live === null ? [] : [release(live)]),
    ],
  });

const failed = (over: Partial<Project> = {}) =>
  project("shop", {
    releases: [
      release("2", {
        askedAt: "2026-12-02T10:00:00Z",
        outcome: "failed",
        step: "check",
      }),
      release("1"),
    ],
    ...over,
  });

describe("what a release was built from", () => {
  test("is cut the way git and docker cut it, and left whole when it is neither", () => {
    expect(shortOf({ of: `32a7ef3${"0".repeat(33)}` })).toBe("32a7ef3");
    expect(shortOf({ of: `sha256:${"b".repeat(64)}` })).toBe(
      "sha256:bbbbbbbbbbbb"
    );
    expect(
      shortOf({ of: `registry.example.com/shop@sha256:${"b".repeat(64)}` })
    ).toBe("sha256:bbbbbbbbbbbb");
    expect(shortOf({ of: "v2.4.0" })).toBe("v2.4.0");
    expect(shortOf({ of: null })).toBeNull();
  });

  test.each([
    [
      { branch: "main", kind: "repo", url: "https://github.com/example/a.git" },
      "github.com/example/a, main",
    ],
    [
      { image: "registry.example.com/a:2", kind: "image" },
      "registry.example.com/a:2",
    ],
    [{ kind: "archive" }, "archive"],
  ] satisfies [Project["source"], string][])("%o reads %s", (source, text) => {
    expect(sourceText(project("shop", { source }))).toBe(text);
  });
});

describe("how a project stands", () => {
  test("a release on its way comes before all else", () => {
    expect(standingOf({ ...deploying("start"), running: false })).toEqual({
      id: "2",
      kind: "deploying",
    });
  });

  test("a container that stopped comes before a deploy that failed", () => {
    const stopped = failed({ running: false });

    expect(standingOf(stopped)).toEqual({ id: "1", kind: "down" });
    expect(visitorsGet(stopped)).toBe(
      "Visitors get an error. The container of release 1 is not running."
    );
  });

  test("the deploy asked for last failed, and the live release stays", () => {
    expect(standingOf(failed()).kind).toBe("failed");
    expect(visitorsGet(failed())).toBe(
      "Visitors still get release 1, as before."
    );
  });

  test("a rollback that failed is a failed release like any other", () => {
    const back = release("3", { back: "1", outcome: "failed", step: "start" });

    const rolled = project("shop", {
      deployment: { kept: "1", live: "2", next: null },
      releases: [back, release("2"), release("1")],
    });

    expect(standingOf(rolled)).toEqual({ kind: "failed", release: back });
    expect(visitorsGet(rolled)).toBe(
      "Visitors still get release 2, as before."
    );
  });

  test("an older failure is past once a newer release is live", () => {
    expect(
      standingOf(
        project("shop", {
          deployment: { kept: null, live: "3", next: null },
          releases: [
            release("3", { askedAt: "2026-12-02T11:00:00Z" }),
            release("2", { outcome: "failed" }),
          ],
        })
      )
    ).toEqual({ id: "3", kind: "live" });
  });
});

describe("what visitors get while a deploy runs", () => {
  test.each([
    [null, "Visitors still get release 1, until the switch."],
    ["build", "Visitors still get release 1, until the switch."],
    ["start", "Visitors still get release 1, until the switch."],
    ["check", "Visitors still get release 1, until the switch."],
    ["switch", "Visitors are moving to release 2 now."],
    ["settle", "Visitors get release 2 now. It is still being checked."],
    ["warm", "The deploy is at warm, a step this page does not know."],
  ])("at %s: %s", (step, sentence) => {
    expect(visitorsGet(deploying(step))).toBe(sentence);
  });

  test("is nothing when the first release is on its way, or failed", () => {
    expect(visitorsGet(deploying("build", null))).toBe(
      "Visitors get nothing yet. This is the first release."
    );
    expect(
      visitorsGet(
        failed({ deployment: { kept: null, live: null, next: null } })
      )
    ).toBe("Visitors get nothing, as before. No release is live yet.");
  });
});

describe("a project's releases", () => {
  test("are found in a list only on the project that has them", () => {
    const listed = [project("shop"), project("shop", { machine: "core-4" })];

    expect(hasRelease({ machine: "edge-7", name: "shop" }, "1")(listed)).toBe(
      true
    );
    expect(hasRelease({ machine: "edge-7", name: "shop" }, "2")(listed)).toBe(
      false
    );
    expect(hasRelease({ machine: "edge-9", name: "shop" }, "1")(listed)).toBe(
      false
    );
  });

  test("say why they failed in a sentence", () => {
    expect(whyText("the build stopped with code 1")).toBe(
      "The build stopped with code 1."
    );
    expect(whyText("/healthz answered 503.")).toBe("/healthz answered 503.");
  });

  test("each say what they are to the project now", () => {
    const shop = project("shop", {
      deployment: { kept: "3", live: "4", next: "6" },
    });

    const roles = [
      release("6", { outcome: "deploying", step: "build" }),
      release("5", { outcome: "failed", step: "check" }),
      release("4"),
      release("3"),
      release("2"),
      release("1", { outcome: "failed" }),
    ].map((each: Release) => roleOf(each, shop));

    expect(roles).toEqual([
      "On its way",
      "Failed at check",
      "Live",
      "Kept for a rollback",
      "Replaced",
      "Failed",
    ]);
  });
});

const rows = projectRows(
  [
    project("shop"),
    project("docs", { machine: "ghost" }),
    project("shop", { machine: "core-4" }),
  ],
  [machine("edge-7")]
);

const found = (query: string) =>
  projectsFound(rows, query).map(
    (row) => `${row.project.name} on ${row.project.machine}`
  );

const domainsOf = (...states: string[]) =>
  states.map(
    (certificate) => ({ certificate, name: "example.com" }) satisfies Domain
  );

describe("the list of projects", () => {
  test("goes by name and then by machine, and knows which machine the hub no longer lists", () => {
    expect(
      rows.map((row) => [
        row.project.name,
        row.project.machine,
        row.machine?.name ?? null,
      ])
    ).toEqual([
      ["docs", "ghost", null],
      ["shop", "core-4", null],
      ["shop", "edge-7", "edge-7"],
    ]);
  });

  test("finds by name, machine, source and domain, in any case", () => {
    expect(found("DOCS.example.com")).toEqual(["docs on ghost"]);
    expect(found("ghost")).toEqual(["docs on ghost"]);
    expect(found("github.com/example/docs")).toEqual(["docs on ghost"]);
    expect(found("  ")).toHaveLength(3);
    expect(found("nothing")).toEqual([]);
  });
});

describe("a domain", () => {
  test("needs a look until its certificate is there, unless HTTPS is off", () => {
    expect(openDomain(domainsOf("valid", "off"))).toBeNull();
    expect(openDomain(domainsOf("valid", "waiting"))?.certificate).toBe(
      "waiting"
    );
  });

  test("shows a certificate state the page does not know as its machine says it", () => {
    expect(domainsOf("valid", "off", "revoked").map(certificateText)).toEqual([
      "Certificate valid",
      "No HTTPS",
      "revoked",
    ]);
  });

  test("opens over HTTP only when HTTPS is off", () => {
    expect(domainsOf("waiting", "off").map(addressOf)).toEqual([
      "https://example.com",
      "http://example.com",
    ]);
  });
});
