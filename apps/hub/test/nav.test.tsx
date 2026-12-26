import { describe, expect, test } from "bun:test";

import { renderToStaticMarkup } from "react-dom/server";

import { Crumb } from "@/components/hub";
import { Menu } from "@/components/menu";
import { MachineList, NoSuchMachine } from "@/components/pages";
import { Nav, Sidebar } from "@/components/sidebar";
import type { Item } from "@/lib/attention";
import type { SignedIn } from "@/lib/auth";
import type { Machine } from "@/lib/machines";
import type { MachineFilter, Route } from "@/lib/route";
import type { Offers } from "@/lib/search";
import { DEFAULT_SORT, tableRows } from "@/lib/table";
import type { Row, Sort } from "@/lib/table";

import { machine } from "./support/live-page";
import { elementsOf, textOf } from "./support/markup";
import { project, release } from "./support/projects";

const NOW = Date.parse("2026-12-02T10:00:00Z");

const nav = (route: Route) =>
  renderToStaticMarkup(<Nav cloudflare={null} machines={[]} route={route} />);

const made = (offers: Offers) =>
  elementsOf(
    renderToStaticMarkup(
      <Nav
        cloudflare={null}
        machines={[]}
        offers={offers}
        projects={[]}
        route={{ kind: "overview" }}
      />
    ),
    "a[aria-label]"
  ).map(({ attributes }) => [
    attributes.get("aria-label"),
    attributes.get("href"),
  ]);

const shell = {
  cloudflare: null,
  failing: false,
  machines: [],
  now: 0,
  onJump: () => null,
  onRefresh: () => null,
  onSignOut: () => null,
  route: { kind: "overview" },
  signedInAs: null,
  status: "Checked 2s ago",
} as const;

const head = (signedInAs: SignedIn | null) =>
  elementsOf(
    renderToStaticMarkup(
      <Sidebar {...shell} shortcut="Ctrl K" signedInAs={signedInAs} />
    ),
    "aside > div:first-child button[aria-description]"
  ).map(({ attributes, text }) => [text, attributes.get("aria-description")]);

const logosBeside = (image: string | null) =>
  elementsOf(
    renderToStaticMarkup(
      <Sidebar
        {...shell}
        shortcut="Ctrl K"
        signedInAs={{ image, id: "4242", login: "jo", name: "Jo" }}
      />
    ),
    "aside > div:first-child button[aria-description] svg"
  ).length;

const current = (html: string) =>
  elementsOf(html, "a")
    .filter(({ attributes }) => attributes.get("aria-current") === "page")
    .map(({ attributes }) => attributes.get("href"));

const links = (html: string) =>
  elementsOf(html, "a").map(({ attributes }) => attributes.get("href"));

const countedLook = (urgent: number) =>
  elementsOf(
    renderToStaticMarkup(
      <Nav
        cloudflare={null}
        machines={[]}
        route={{ kind: "overview" }}
        urgent={urgent}
      />
    ),
    'a[href="#/look"]'
  ).map(({ text }) => text);

describe("the sidebar", () => {
  test("lists the pages every hub has, first those with no group", () => {
    const html = nav({ kind: "overview" });

    expect(
      elementsOf(html, "nav").map(({ attributes }) =>
        attributes.get("aria-label")
      )
    ).toEqual(["Pages"]);
    expect(elementsOf(html, "a").map(({ text }) => text)).toEqual([
      "Home",
      "Needs a look",
      "Agents",
      "Activity",
      "All machines",
      "Topology",
      "All integrations",
    ]);
    expect(elementsOf(html, "nav button").map(({ text }) => text)).toEqual([
      "Machines",
      "Integrations",
    ]);
  });

  test("lists Projects on a hub that has them, and marks the group on a project it does not list", () => {
    const html = renderToStaticMarkup(
      <Nav
        cloudflare={null}
        machines={[]}
        offers={new Set(["projects"])}
        route={{
          kind: "project",
          machine: "edge-7",
          name: "shop",
          tab: "overview",
        }}
      />
    );

    expect(links(html)).toContain("#/projects");
    expect(current(html)).toEqual([]);
    expect(links(nav({ kind: "overview" }))).not.toContain("#/projects");
  });

  test("lists an integration under Integrations once the hub is connected to it", () => {
    const html = renderToStaticMarkup(
      <Nav
        cloudflare={{ kind: "token", zone: "example.com" }}
        machines={[]}
        route={{ integration: "cloudflare", kind: "integrations" }}
      />
    );

    expect(links(html).at(-1)).toBe("#/integrations/cloudflare");
    expect(current(html)).toEqual(["#/integrations/cloudflare"]);
  });

  test("lists the projects and machines there are, each with how it stands", () => {
    const html = renderToStaticMarkup(
      <Nav
        cloudflare={null}
        machines={[machine("edge-7"), machine("edge-9", { state: "offline" })]}
        offers={new Set(["projects"])}
        projects={[
          project("shop"),
          project("api", {
            deployment: { kept: null, live: null, next: null },
            releases: [release("1", { outcome: "failed", step: "build" })],
          }),
        ]}
        route={{ kind: "machine", name: "edge-7", tab: "logs" }}
      />
    );

    expect(
      elementsOf(
        html,
        'a[href^="#/projects/"]:not([href$="/new"]), a[href^="#/machines/"]'
      ).map(({ attributes, text }) => [attributes.get("href"), text])
    ).toEqual([
      ["#/projects/edge-7/api", "api, its last deploy failedFailed"],
      ["#/projects/edge-7/shop", "shop, live"],
      ["#/machines/edge-7", "edge-7, online"],
      ["#/machines/edge-9", "edge-9, offlineOffline"],
    ]);
    expect(current(html)).toEqual(["#/machines/edge-7"]);
  });

  test("makes a project or a machine from its group, on a hub that can", () => {
    expect(made(new Set(["projects", "provision"]))).toEqual([
      ["New project", "#/projects/new"],
      ["New machine", "#/new"],
    ]);
    expect(made(new Set())).toEqual([]);
  });

  test("counts what needs the person now beside Needs a look, and nothing when nothing does", () => {
    expect(countedLook(3)).toEqual(["Needs a look3 waiting"]);
    expect(countedLook(0)).toEqual(["Needs a look"]);
  });

  test("offers to fold itself away, by a button that names the key for it", () => {
    const html = renderToStaticMarkup(<Sidebar {...shell} shortcut="Ctrl K" />);

    expect(
      elementsOf(html, "aside button[aria-keyshortcuts]").map(
        ({ attributes }) => [
          attributes.get("aria-label"),
          attributes.get("aria-keyshortcuts"),
        ]
      )
    ).toEqual([["Hide sidebar", "["]]);
  });

  test("the phone menu shows the same entries in the same order", () => {
    const menu = renderToStaticMarkup(<Menu {...shell} />);

    const sidebar = renderToStaticMarkup(
      <Sidebar {...shell} shortcut="Ctrl K" />
    );

    expect(links(menu)).toEqual(links(sidebar));
    expect(links(menu)).toEqual(links(nav({ kind: "overview" })));
    expect(menu).toContain("Checked 2s ago");
  });

  test("the head names who is signed in by their GitHub name, their login without one, and the hub when the hub does not say", () => {
    const user = { id: "4242", image: null, login: "made-up-user" };

    expect(head({ ...user, name: "Made Up" })).toEqual([
      ["Made Up", "Checked 2s ago"],
    ]);
    expect(head({ ...user, name: "" })).toEqual([
      ["made-up-user", "Checked 2s ago"],
    ]);
    expect(head(null)).toEqual([["devbox hub", "Checked 2s ago"]]);
  });

  test("the head shows the hub's logo until a picture of who is signed in loads", () => {
    expect(logosBeside("https://avatars.example.test/u/4242")).toBe(
      logosBeside(null)
    );
  });

  test("the phone menu's foot names who is signed in over when the hub last answered", () => {
    const html = renderToStaticMarkup(
      <Menu
        {...shell}
        signedInAs={{
          id: "4242",
          image: null,
          login: "made-up-user",
          name: "Made Up",
        }}
      />
    );

    expect(textOf(html)).toContain("Made UpChecked 2s ago");
  });

  test("Machines is the current page on every machine list, and the section a machine's page is in", () => {
    expect(current(nav({ kind: "machines", state: null }))).toEqual([
      "#/machines",
    ]);
    expect(current(nav({ kind: "machines", state: "offline" }))).toEqual([
      "#/machines",
    ]);

    const onMachine = nav({
      kind: "machine",
      name: "edge-7",
      tab: "workspace",
    });

    expect(current(onMachine)).toEqual([]);
    expect(
      elementsOf(onMachine, 'a[aria-current="true"]').map(({ attributes }) =>
        attributes.get("href")
      )
    ).toEqual(["#/machines"]);
    expect(current(nav({ kind: "integrations" }))).toEqual(["#/integrations"]);
  });

  test("Topology is the current page at its own address, and only there", () => {
    expect(current(nav({ kind: "topology" }))).toEqual(["#/topology"]);
    expect(current(nav({ kind: "machines", state: null }))).not.toContain(
      "#/topology"
    );
  });
});

const fleet = [
  machine("edge-7", { state: "online" }),
  machine("edge-9", { state: "online" }),
  machine("edge-12"),
  machine("edge-15", { state: "offline" }),
];

const ROWS = tableRows({ machines: fleet }, NOW);

const UNTRUSTED = {
  at: null,
  kind: "untrusted",
  machine: "edge-9",
  severity: "info",
} satisfies Item;

const MARKS = new Map<string, Item>([["edge-9", UNTRUSTED]]);

const list = (
  state: MachineFilter | null,
  rows: readonly Row[] = ROWS,
  marks: ReadonlyMap<string, Item> = MARKS,
  sort: Sort = DEFAULT_SORT
) =>
  renderToStaticMarkup(
    <MachineList
      marks={marks}
      now={NOW}
      reach={{ cloudflare: null, latest: null }}
      onSort={() => {
        throw new Error("nothing sorts in this test");
      }}
      rows={rows}
      sort={sort}
      state={state}
    />
  );

const filters = (html: string) =>
  elementsOf(html, 'nav[aria-label="State"] a').map(({ attributes, text }) => [
    text,
    attributes.get("href"),
    attributes.get("aria-current") ?? null,
  ]);

const named = (html: string) => {
  const id = elementsOf(html, "section[aria-labelledby]")[0]?.attributes.get(
    "aria-labelledby"
  );

  return elementsOf(html, "[id]")
    .filter(({ attributes }) => attributes.get("id") === id)
    .map(({ attributes, text }) => [text, attributes.get("class")]);
};

const rowNames = (html: string) =>
  elementsOf(html, "a[data-row]").map(({ attributes }) =>
    attributes.get("href")?.replace("#/machines/", "")
  );

describe("the Machines page", () => {
  test("filters by state, and to the machines that need a look, with links that count each, every machine first", () => {
    expect(filters(list(null))).toEqual([
      ["All 4", "#/machines", "true"],
      ["Online 3", "#/machines?state=online", null],
      ["Offline 1", "#/machines?state=offline", null],
      ["Needs a look 1", "#/machines?state=look", null],
    ]);
  });

  test("is one table with a link for each machine, and no other view to choose", () => {
    const html = list(null);

    expect(elementsOf(html, "table")).toHaveLength(1);
    expect(rowNames(html)).toEqual(["edge-7", "edge-9", "edge-12", "edge-15"]);
    expect(elementsOf(html, "ul > li")).toEqual([]);
    expect(elementsOf(html, '[role="radiogroup"], fieldset')).toEqual([]);
  });

  test("keeps the sort chosen, whatever needs you", () => {
    const html = list(null, ROWS, MARKS, {
      direction: "descending",
      key: "name",
    });

    expect(rowNames(html)).toEqual(["edge-15", "edge-12", "edge-9", "edge-7"]);
  });

  test("pins each machine's name, so a phone scrolls the rest of the row past it", () => {
    const html = list(null);

    expect(elementsOf(html, "tbody th.sticky.left-0")).toHaveLength(
      fleet.length
    );
    expect(elementsOf(html, "thead th.sticky.left-0")).toHaveLength(1);
  });

  test("a filtered address opens with its tab chosen and only its machines", () => {
    const html = list("offline");

    expect(filters(html).filter((filter) => filter[2] === "true")).toEqual([
      ["Offline 1", "#/machines?state=offline", "true"],
    ]);
    expect(rowNames(html)).toEqual(["edge-15"]);
    expect(rowNames(list("look"))).toEqual(["edge-9"]);
  });

  test("offers a search by name and a sort that names the sort it has", () => {
    const html = list(null);

    expect(
      elementsOf(html, "input[type=search]").map(({ attributes }) =>
        attributes.get("placeholder")
      )
    ).toEqual(["Search machines"]);
    expect(
      elementsOf(html, "button[aria-haspopup]").map(({ text }) => text)
    ).toEqual(["Sort machines by Name"]);
  });

  test("a filter with no machine in it says so in the filter's own words, and links back to every machine", () => {
    const html = list("look", ROWS, new Map());

    expect(textOf(html)).toContain("No machine needs a look right now.");
    expect(elementsOf(html, "table")).toEqual([]);
    expect(
      elementsOf(html, "a")
        .filter(({ text }) => text === "See all machines")
        .map(({ attributes }) => attributes.get("href"))
    ).toEqual(["#/machines"]);
  });

  test("has no title of its own whatever it filters, since the top bar names it", () => {
    expect(elementsOf(list(null), "h1")).toEqual([]);
    expect(elementsOf(list("online"), "h1")).toEqual([]);
  });

  test("names its list for assistive tech by what it shows, without showing a second title", () => {
    expect(named(list(null))).toEqual([["All machines", "sr-only"]]);
    expect(named(list("offline"))).toEqual([["Offline machines", "sr-only"]]);
    expect(named(list("look"))).toEqual([
      ["Machines that need a look", "sr-only"],
    ]);
  });

  test("with no machines at all shows no tabs or search, only that there are none and how to add one", () => {
    const html = list(null, []);

    expect(filters(html)).toEqual([]);
    expect(elementsOf(html, "input")).toEqual([]);
    expect(textOf(html)).toContain("No machines yet.");
    expect(elementsOf(html, "button").map(({ text }) => text)).toContain(
      "Add a machine"
    );
  });
});

describe("an address that names no machine", () => {
  test("says the hub knows no machine by that name, and links back to every machine", () => {
    const html = renderToStaticMarkup(<NoSuchMachine name="ghost" />);

    expect(elementsOf(html, "h1").map(({ text }) => text)).toEqual([
      "No such machine",
    ]);
    expect(textOf(html)).toContain("The hub knows no machine named ghost.");
    expect(links(html)).toEqual(["#/machines"]);
  });
});

const FLEET = [machine("edge-7"), machine("build-2", { state: "offline" })];

const crumb = (route: Route, viewing: Machine | null = null) =>
  renderToStaticMarkup(<Crumb route={route} viewing={viewing} />);

const steps = (html: string) =>
  elementsOf(html, 'nav[aria-label="Breadcrumb"] ol > li').map(
    ({ text }) => text
  );

const here = (html: string) =>
  elementsOf(html, '[aria-current="page"]').map(({ text }) => text);

describe("the crumb in the top bar", () => {
  test.each([
    [{ kind: "overview" }, ["devbox", "Home"]],
    [{ kind: "machines", state: null }, ["devbox", "Machines"]],
    [{ kind: "machines", state: "offline" }, ["devbox", "Machines"]],
    [{ kind: "activity", status: "failed" }, ["devbox", "Activity"]],
    [{ kind: "agents", machine: null }, ["devbox", "Agents"]],
  ] as const satisfies readonly (readonly [Route, readonly string[]])[])(
    "on %o reads %o, the page's name its one title and the page that shows",
    (route, text) => {
      const html = crumb(route);

      expect(steps(html)).toEqual([...text]);
      expect(elementsOf(html, "h1").map((each) => each.text)).toEqual([
        text[1],
      ]);
      expect(here(html)).toEqual([text[1]]);
      expect(links(html)).toEqual(["#/"]);
    }
  );

  test("on Integrations adds no title, since the page has its own", () => {
    const html = crumb({ kind: "integrations" });

    expect(steps(html)).toEqual(["devbox", "Integrations"]);
    expect(elementsOf(html, "h1")).toEqual([]);
    expect(here(html)).toEqual(["Integrations"]);
    expect(links(html)).toEqual(["#/"]);
  });

  test("on an integration names it after Integrations, which links to them all, and adds no title", () => {
    const html = crumb({ integration: "mcp", kind: "integrations" });

    expect(steps(html)).toEqual(["devbox", "Integrations", "MCP"]);
    expect(elementsOf(html, "h1")).toEqual([]);
    expect(here(html)).toEqual(["MCP"]);
    expect(links(html)).toEqual(["#/", "#/integrations"]);
  });

  test("on a machine names it after Machines, which links to the list, and adds no title", () => {
    const [edge] = FLEET;

    const html = crumb(
      { kind: "machine", name: "edge-7", tab: "workspace" },
      edge
    );

    expect(steps(html)).toEqual(["devbox", "Machines", "edge-7"]);
    expect(here(html)).toEqual(["edge-7"]);
    expect(links(html)).toEqual(["#/", "#/machines"]);
    expect(elementsOf(html, "h1")).toEqual([]);
  });

  test("names a machine the hub does not know as the address writes it", () => {
    const html = crumb({ kind: "machine", name: "ghost", tab: "overview" });

    expect(steps(html)).toEqual(["devbox", "Machines", "ghost"]);
    expect(here(html)).toEqual(["ghost"]);
  });

  test("on agents of one machine names the machine, and Agents leads back to every machine's", () => {
    const [edge] = FLEET;
    const html = crumb({ kind: "agents", machine: "EDGE-7" }, edge);

    expect(steps(html)).toEqual(["devbox", "Agents", "edge-7"]);
    expect(elementsOf(html, "h1").map(({ text }) => text)).toEqual(["Agents"]);
    expect(links(html)).toEqual(["#/", "#/agents"]);
    expect(here(html)).toEqual(["edge-7"]);
  });
});
