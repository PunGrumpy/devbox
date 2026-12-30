import { describe, expect, test } from "bun:test";

import { renderToStaticMarkup } from "react-dom/server";

import { HubPage } from "@/components/hub";
import type { Machine } from "@/lib/machines";
import { PROJECT_HEADS } from "@/lib/projects";
import type { Project } from "@/lib/projects";
import type { ProjectsState } from "@/lib/projects-store";
import { parseRoute } from "@/lib/route";

import { machine } from "./support/machine";
import { elementsOf } from "./support/markup";
import { project, release } from "./support/projects";

const SHOP = project("shop", {
  deployment: { kept: "2", live: "3", next: null },
  domains: [
    { certificate: "valid", name: "shop.example.com" },
    { certificate: "waiting", name: "www.shop.example.com" },
  ],
  releases: [
    release("4", {
      askedAt: "2026-12-02T09:30:00Z",
      outcome: "failed",
      step: "check",
      why: "/healthz answered 503 for 60 seconds",
    }),
    release("3", { of: "a".repeat(40) }),
    release("2"),
  ],
  secrets: ["DATABASE_URL"],
});

const listing = (...projects: Project[]) =>
  ({ phase: "ready", projects }) satisfies ProjectsState;

const READY = listing(SHOP);

const MIXED = listing(
  SHOP,
  project("docs", {
    deployment: { kept: null, live: "1", next: null },
    releases: [release("1")],
  }),
  project("cart", { online: false })
);

const FLEET = [machine("edge-7")];

const at = (
  address: string,
  projects: ProjectsState,
  machines: readonly Machine[] = [machine("edge-7")]
) =>
  renderToStaticMarkup(
    <HubPage
      projects={projects}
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

const mainLinksTo = (html: string, href: string) =>
  elementsOf(html, `main a[href="${href}"]`).length;

const mainOf = (html: string) => textsOf(html, "main").join("");

const headOf = (projects: ProjectsState) =>
  textsOf(at("#/projects/edge-7/shop", projects), "main header")[0];

const linksTo = (html: string, href: string) =>
  elementsOf(html, `a[href="${href}"]`).length;

describe("a hub that has no projects", () => {
  test("offers no way to them", () => {
    expect(
      linksTo(at("#/", { phase: "absent", projects: null }), "#/projects")
    ).toBe(0);
  });

  test("says so at their address, and draws no table", () => {
    const html = at("#/projects", { phase: "absent", projects: null });

    expect(mainOf(html)).toContain("Only a hub on Cloudflare deploys projects");
    expect(html).not.toContain("<table");
  });
});

const edgeWith = (t3os?: string) =>
  machine("edge-7", {
    host: {
      disks: [],
      os: { t3os, id: "ubuntu", name: "Ubuntu", version: "26.04" },
      ports: [],
      processes: [],
      receivedAt: "2026-12-02T09:59:30Z",
      root: true,
      services: [],
      swap: null,
      updates: null,
    },
  });

const shopOn = (projects: ProjectsState, on: Machine) =>
  mainOf(at("#/projects/edge-7/shop", projects, [on]));

describe("a domain that waits for its certificate", () => {
  const PORTS = "t3os keeps ports 80 and 443 shut";

  const waiting = project("shop", {
    domains: [{ certificate: "waiting", name: "shop.example.com" }],
  });

  test("says what to open on a machine with t3os, and nothing on another", () => {
    expect(shopOn(listing(waiting), edgeWith("0.0.5"))).toContain(PORTS);
    expect(shopOn(listing(waiting), edgeWith())).not.toContain(PORTS);
  });

  test("says nothing of the ports once one of the domains has got through them", () => {
    expect(shopOn(READY, edgeWith("0.0.5"))).not.toContain(PORTS);
  });
});

describe("the list of projects", () => {
  test.each([
    ["has said what it deploys", READY],
    ["did not say", { phase: "failed", projects: null }],
  ] as const satisfies readonly (readonly [string, ProjectsState])[])(
    "is in the sidebar of a hub that %s",
    (_, state) => {
      expect(linksTo(at("#/", state), "#/projects")).toBeGreaterThan(0);
    }
  );

  test("names what visitors get beside a deploy that failed", () => {
    const html = at("#/projects", READY);

    expect(textsOf(html, "thead th")).toEqual([...PROJECT_HEADS, "Actions"]);

    const row = textsOf(html, "tbody tr").join("");

    expect(row).toContain("Deploy failed");
    expect(row).toContain("Release 3");
    expect(row).toContain("aaaaaaa");
    expect(row).toContain("Waiting for a certificate");
    expect(mainLinksTo(html, "#/projects/edge-7/shop")).toBe(1);
  });

  test.each([
    ["#/projects", ["cart", "docs", "shop"]],
    ["#/projects?state=live", ["docs"]],
    ["#/projects?state=offline", ["cart"]],
    ["#/projects?state=look", ["shop"]],
  ])("at %s lists only what its tab says", (address, names) => {
    const html = at(address, MIXED, FLEET);

    expect(textsOf(html, "main tbody tr td:first-child a")).toEqual(names);
    expect(textsOf(html, 'main nav[aria-label="State"] a')).toEqual([
      "All 3",
      "Live 1",
      "Offline 1",
      "Needs a look 1",
    ]);
    expect(
      textsOf(html, 'main nav[aria-label="State"] a[aria-current]')
    ).toHaveLength(1);
    expect(
      textsOf(html, 'nav[aria-label="Pages"] a[aria-current="page"]')
    ).toContain("Projects");
  });

  test("leads back to every project from a tab that holds none", () => {
    const html = at("#/projects?state=offline", READY);

    expect(mainOf(html)).toContain(
      "No project is on an offline machine right now."
    );
    expect(textsOf(html, "main a")).toContain("See all projects");
  });

  test("says what a project is when there is none", () => {
    const html = at("#/projects", listing());

    expect(mainOf(html)).toContain("No projects yet.");
    expect(html).not.toContain("<table");
  });

  test("says it is busy, and with what, while the hub is asked", () => {
    const html = at("#/projects", { phase: "asking", projects: null });

    expect(textsOf(html, 'main [aria-busy="true"] output')).toEqual([
      "Asking the hub for its projects.",
    ]);
  });

  test("offers to ask again when the hub does not say", () => {
    const never = at("#/projects", { phase: "failed", projects: null });
    const stale = at("#/projects", { phase: "failed", projects: [SHOP] });

    expect(mainOf(never)).toContain("The hub did not say what it deploys.");
    expect(textsOf(never, "main button")).toContain("Try again");
    expect(mainOf(stale)).toContain("This is what it last said.");
    expect(textsOf(stale, "tbody tr")).toHaveLength(1);
  });
});

describe("a project's own page", () => {
  test("has its machine, source, domains and releases", () => {
    const html = at("#/projects/edge-7/shop", READY);
    const main = mainOf(html);

    expect(textsOf(html, "h1")).toEqual(["shop"]);
    expect(textsOf(html, "h2")).toEqual([
      "What visitors get",
      "Release 4 failed",
      "Newest releases",
      "Releases3",
      "Setup",
      "Secrets",
    ]);
    expect(linksTo(html, "#/machines/edge-7")).toBeGreaterThan(0);
    expect(main).toContain("github.com/example/shop");
    expect(textsOf(html, "dl > div")).toContain("Branchmain");
    expect(main).toContain("Certificate valid");
    expect(main).toContain("Waiting for a certificate");
    expect(main).toContain("Failed at check");
    expect(main).toContain("/healthz answered 503 for 60 seconds");
    expect(main).toContain("Kept for a rollback");
    expect(main).toContain("DATABASE_URL");
    expect(main).toContain("/etc/devbox/projects/shop.env");
  });

  test("says when its machine is offline, or no longer on the hub", () => {
    expect(
      mainOf(at("#/projects/edge-7/shop", listing({ ...SHOP, online: false })))
    ).toContain("Offline");

    expect(mainOf(at("#/projects/edge-7/shop", READY, []))).toContain(
      "Not on this hub"
    );
  });

  test("says when the hub knows no project by that name", () => {
    const html = at("#/projects/edge-7/ghost", READY);

    expect(mainOf(html)).toContain(
      "The hub knows no project named ghost on edge-7."
    );
    expect(textsOf(html, "main a")).toContain("See all projects");
    expect(textsOf(html, "h1")).toEqual(["No such project"]);
  });

  test("says how it stands beside its name, as the list does", () => {
    expect(headOf(READY)).toBe("shopDeploy failed");
    expect(headOf(listing({ ...SHOP, online: false }))).toBe("shopOffline");
  });

  test.each([
    ["did not say", { phase: "failed", projects: null }],
    ["has none", { phase: "absent", projects: null }],
  ] as const satisfies readonly (readonly [string, ProjectsState])[])(
    "keeps its name for a title while the hub %s",
    (_, state) => {
      expect(textsOf(at("#/projects/edge-7/shop", state), "h1")).toEqual([
        "shop",
      ]);
    }
  );

  test("has its name in the bar while the hub is still being asked", () => {
    const html = at("#/projects/edge-7/shop", {
      phase: "asking",
      projects: null,
    });

    expect(
      textsOf(html, 'nav[aria-label="Breadcrumb"] [aria-current]')
    ).toEqual(["shop"]);
  });

  test("leads to the site only once a release is live", () => {
    const never = listing({
      ...SHOP,
      deployment: { kept: null, live: null, next: null },
    });

    expect(textsOf(at("#/projects/edge-7/shop", READY), "main a")).toContain(
      "Visit"
    );
    expect(
      textsOf(at("#/projects/edge-7/shop", never), "main a")
    ).not.toContain("Visit");
  });

  test("says when the live release's container is not running", () => {
    expect(
      mainOf(at("#/projects/edge-7/shop", listing({ ...SHOP, running: false })))
    ).toContain("Its container is not running, so visitors get an error.");
  });

  test("is of the project on the machine the address names", () => {
    const both = listing(SHOP, project("shop", { machine: "core-4" }));

    expect(mainOf(at("#/projects/core-4/shop", both))).not.toContain(
      "DATABASE_URL"
    );
  });
});
