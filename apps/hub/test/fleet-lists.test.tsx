import { describe, expect, test } from "bun:test";

import { renderToStaticMarkup } from "react-dom/server";

import { FleetBackups } from "@/components/backups";
import { FleetDomains } from "@/components/domains";
import { FleetReleases } from "@/components/releases";
import type { Machine, Snapshot } from "@/lib/machines";
import type { Project } from "@/lib/projects";
import type { ProjectsState } from "@/lib/projects-store";
import type { ReleaseFilter } from "@/lib/route";

import { machine } from "./support/machine";
import { elementsOf, textOf } from "./support/markup";
import { project, release } from "./support/projects";

const NOW = Date.parse("2026-12-02T10:00:00Z");

const rows = (html: string) =>
  html
    .split("</table>", 1)
    .join("")
    .split("<tr")
    .slice(2)
    .map((row) => textOf(`<tr${row}`));

const hrefs = (html: string) =>
  elementsOf(html, "tbody a").map(({ attributes }) => attributes.get("href"));

const SHOP = project("shop", {
  deployment: { kept: "1", live: "2", next: null },
  releases: [
    release("3", {
      askedAt: "2026-12-02T09:30:00Z",
      askedBy: "agent Codex",
      outcome: "failed",
      step: "check",
    }),
    release("2", { askedAt: "2026-12-01T09:00:00Z" }),
  ],
});

const API = project("api", {
  releases: [release("1", { askedAt: "2026-12-02T08:00:00Z" })],
});

const releases = (
  projects: readonly Project[],
  state: ReleaseFilter | null = null,
  machines: readonly Machine[] = [machine("edge-7")]
) =>
  renderToStaticMarkup(
    <FleetReleases
      machines={machines}
      now={NOW}
      projects={projects}
      state={state}
    />
  );

describe("the Releases page", () => {
  test("lists every project's releases together, newest first, with who asked", () => {
    const [first, second, third] = rows(releases([API, SHOP]));

    expect(first).toContain("shopRelease 3 on edge-7Failed at check");
    expect(first).toContain("agent Codex");
    expect(second).toContain("apiRelease 1");
    expect(third).toContain("shopRelease 2");
  });

  test("counts each tab, and lists only what the address asks for", () => {
    const html = releases([API, SHOP], "failed");

    expect(
      elementsOf(html, 'nav[aria-label="State"] a').map(({ text }) => text)
    ).toEqual(["All 3", "Live 2", "Failed 1"]);
    expect(rows(html)).toHaveLength(1);
  });

  test("says that a machine is away in place of what its project runs, and keeps what failed", () => {
    const [failed, live] = rows(releases([{ ...SHOP, online: false }]));

    expect(failed).toContain("Failed at check");
    expect(live).toContain("Offline");
    expect(live).not.toContain("Live");
  });

  test("draws the newest hundred of many, and says how many there are", () => {
    const many = project("shop", {
      releases: Array.from({ length: 130 }, (_, at) => release(String(at + 1))),
    });

    const html = releases([many]);

    expect(rows(html)).toHaveLength(100);
    expect(textOf(html)).toContain("The newest 100 of 130.");
  });

  test("leads to the project's releases where its machine does not let the hub read the log", () => {
    expect(hrefs(releases([API]))).toEqual(["#/projects/edge-7/api/releases"]);
  });

  test("says what would be here when nothing was deployed", () => {
    expect(textOf(releases([]))).toContain("No releases yet.");
  });
});

const domains = (
  projects: readonly Project[],
  over: Partial<Pick<Snapshot, "cloudflare" | "machines" | "tunnels">> = {}
) =>
  renderToStaticMarkup(
    <FleetDomains
      projects={projects}
      snapshot={{ cloudflare: null, machines: [machine("edge-7")], ...over }}
    />
  );

describe("the Domains page", () => {
  test("puts the domain that waits for its certificate first, then goes by name", () => {
    const html = domains([
      project("shop", {
        domains: [
          { certificate: "valid", name: "shop.example.com" },
          { certificate: "waiting", name: "www.shop.example.com" },
        ],
      }),
      API,
    ]);

    expect(rows(html)).toEqual([
      "www.shop.example.comshopWaiting for a certificateedge-7",
      "api.example.comapiCertificate validedge-7",
      "shop.example.comshopCertificate validedge-7",
    ]);
  });

  test("says that a machine is away, not how a certificate stood before", () => {
    const [row] = rows(domains([{ ...API, online: false }]));

    expect(row).toBe("api.example.comapiOfflineedge-7");
  });

  test("opens a domain where something answers, and not one with no release live", () => {
    const html = domains([
      API,
      project("new", { deployment: { kept: null, live: null, next: null } }),
    ]);

    expect(hrefs(html)).toEqual([
      "#/projects/edge-7/api",
      "https://api.example.com",
      "#/projects/edge-7/new",
    ]);
  });

  test("lists the machines published at Cloudflare, and warns of one that no machine answers for", () => {
    const html = domains([], {
      cloudflare: { kind: "token", zone: "example.com" },
      machines: [
        machine("edge-7", { tunnel: { url: "https://edge-7.example.com" } }),
      ],
      tunnels: [
        { name: "edge-7", url: "https://edge-7.example.com" },
        { name: "gone-1", url: "https://gone-1.example.com" },
      ],
    });

    expect(rows(html)).toEqual([
      "gone-1.example.comT3 CodeMay still answergone-1",
      "edge-7.example.comT3 CodeAt Cloudflareedge-7",
    ]);
    expect(hrefs(html)).toEqual([
      "#/integrations/cloudflare",
      "https://gone-1.example.com",
      "#/machines/edge-7",
      "https://edge-7.example.com",
    ]);
  });
});

const FOLDER = { path: "/data", volume: "devbox-shop-data" };

const backups = (
  projects: readonly Project[],
  over: Partial<
    Pick<Snapshot, "backupTroubles" | "machines" | "projectTroubles">
  > = {},
  phase: ProjectsState["phase"] = "ready"
) =>
  renderToStaticMarkup(
    <FleetBackups
      now={NOW}
      onRetry={() => {}}
      projects={{ phase, projects: phase === "failed" ? null : projects }}
      snapshot={{ machines: [], ...over }}
    />
  );

describe("the Backups page", () => {
  test("lists each project that keeps folders and each machine, what failed first", () => {
    const html = backups(
      [
        API,
        project("shop", {
          backup: {
            last: { at: "2026-12-02T03:00:00Z", last: "ok" },
            running: false,
          },
          data: [FOLDER],
        }),
        project("forum", {
          backup: {
            last: {
              at: "2026-12-02T03:00:00Z",
              last: "failed",
              workedAt: "2026-12-01T03:00:00Z",
            },
            running: false,
          },
          data: [FOLDER, { path: "/more", volume: "devbox-forum-more" }],
        }),
      ],
      {
        machines: [
          machine("build-2", {
            backup: { at: "2026-12-02T04:00:00Z", last: "ok" },
          }),
          machine("edge-7"),
          machine("lab-3", { state: "offline" }),
        ],
      }
    );

    expect(rows(html)).toEqual([
      "forum2 folders, on edge-7The last one failedLet the hub act31h ago",
      "build-2Agent memoryBacked up6h ago",
      "edge-7Agent memoryNot set upNone",
      "lab-3Agent memoryOfflineNone",
      "shop1 folder, on edge-7Backed up7h ago",
    ]);
  });

  test("says that no backup of a machine worked for too long by the hub's word", () => {
    const html = backups([], {
      backupTroubles: { "edge-7": "stale" },
      machines: [
        machine("edge-7", {
          backup: { at: "2026-11-20T03:00:00Z", last: "ok" },
        }),
      ],
    });

    expect(rows(html)).toEqual(["edge-7Agent memoryNone for too long12d ago"]);
  });

  test("counts the folders the Data tab lists, with one the next release adds and one it drops", () => {
    const shop = project("shop", {
      data: [FOLDER, { path: "/old", volume: "devbox-shop-old" }],
    });

    const [row] = rows(
      backups([{ ...shop, spec: { ...shop.spec, data: ["/data", "/new"] } }])
    );

    expect(row).toContain("3 folders");
  });

  test("says so when the hub did not say what it deploys, and still lists the machines", () => {
    const html = backups(
      [],
      {
        machines: [
          machine("edge-7", {
            backup: { at: "2026-12-02T04:00:00Z", last: "ok" },
          }),
        ],
      },
      "failed"
    );

    expect(textOf(html)).toContain("The hub did not say what it deploys");
    expect(textOf(html)).toContain("Try again");
    expect(rows(html)).toHaveLength(1);
  });

  test("leads to a project's Data tab", () => {
    expect(hrefs(backups([project("shop", { data: [FOLDER] })]))).toEqual([
      "#/projects/edge-7/shop/data",
    ]);
  });
});
