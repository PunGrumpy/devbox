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
import { DEFAULT_SORT, tableRows } from "@/lib/table";
import type { Row, Sort } from "@/lib/table";

const NOW = Date.parse("2026-12-02T10:00:00Z");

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
    runs: null,
    spoke: "trusted",
    state: "online",
    t3: null,
    tailscale: null,
    tunnel: null,
    units: null,
    vitals: null,
    ...over,
  }) satisfies Machine;

const textOf = (html: string) =>
  html
    .split(/[<>]/u)
    .filter((_, i) => i % 2 === 0)
    .join("");

const elementsOf = (html: string, selector: string) => {
  const found: { attributes: Map<string, string>; text: string }[] = [];

  new HTMLRewriter()
    .on(selector, {
      element: (element) => {
        found.push({ attributes: new Map(element.attributes), text: "" });
      },
      text: ({ text }) => {
        const last = found.at(-1);

        if (last !== undefined) {
          last.text += text;
        }
      },
    })
    .transform(html);

  return found;
};

const nav = (route: Route) =>
  renderToStaticMarkup(<Nav machines={[]} route={route} />);

const shell = {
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

const current = (html: string) =>
  elementsOf(html, "a")
    .filter(({ attributes }) => attributes.get("aria-current") === "page")
    .map(({ attributes }) => attributes.get("href"));

const links = (html: string) =>
  elementsOf(html, "a").map(({ attributes }) => attributes.get("href"));

describe("the sidebar", () => {
  test("lists the pages with the keys that open each, then the hub's own, and no machine state", () => {
    const html = nav({ kind: "overview" });

    expect(
      elementsOf(html, "nav").map(({ attributes }) =>
        attributes.get("aria-label")
      )
    ).toEqual(["Pages", "Hub"]);
    expect(elementsOf(html, "a").map(({ text }) => text)).toEqual([
      "HomeGH",
      "Machines0GM",
      "TopologyGT",
      "AgentsGA",
      "ActivityGV",
      "API",
      "SettingsGS",
    ]);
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
    expect(current(nav({ kind: "settings" }))).toEqual(["#/settings"]);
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
    [{ kind: "api" }, ["devbox", "API"]],
    [{ kind: "settings" }, ["devbox", "Settings"]],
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

const sideNav = (route: Route, machines: readonly Machine[]) =>
  renderToStaticMarkup(<Nav machines={machines} route={route} />);

const nested = (html: string) =>
  elementsOf(html, 'nav[aria-label="Quick access"] a').map(
    ({ attributes, text }) => [
      text,
      attributes.get("href"),
      attributes.get("aria-current") ?? null,
    ]
  );

describe("the machine shortcuts in the sidebar", () => {
  test("keep the main pages and hub links ahead of machine shortcuts", () => {
    const route = { kind: "overview" } as const;
    const pages = links(nav(route));

    expect(links(sideNav(route, FLEET)).slice(0, pages.length)).toEqual(pages);
  });

  test("say which machine needs a look, and not of one that is offline or has only news", () => {
    const failed = {
      at: null,
      kind: "unit",
      machine: "edge-7",
      severity: "urgent",
      unit: "nginx.service",
    } satisfies Item;

    const marks = new Map<string, Item>([
      ["edge-7", failed],
      ["build-2", { ...failed, machine: "build-2" }],
    ]);

    const html = renderToStaticMarkup(
      <Nav machines={FLEET} marks={marks} route={{ kind: "overview" }} />
    );

    expect(nested(html).map(([text]) => text)).toEqual([
      "edge-7, Needs you now",
      "build-2, offline",
    ]);
    expect(
      nested(
        renderToStaticMarkup(
          <Nav
            machines={FLEET}
            marks={new Map([["edge-7", { ...UNTRUSTED, machine: "edge-7" }]])}
            route={{ kind: "overview" }}
          />
        )
      ).map(([text]) => text)
    ).toEqual(["edge-7", "build-2, offline"]);
  });

  test("open each machine's Overview from a page that is not a machine's", () => {
    expect(nested(sideNav({ kind: "overview" }, FLEET))).toEqual([
      ["edge-7", "#/machines/edge-7", null],
      ["build-2, offline", "#/machines/build-2", null],
    ]);
  });

  test("on a machine, mark it as the page and open the same tab for another, as a switch would", () => {
    const html = sideNav(
      { kind: "machine", name: "edge-7", tab: "workspace" },
      FLEET
    );

    expect(nested(html)).toEqual([
      ["edge-7", "#/machines/edge-7/workspace", "page"],
      ["build-2, offline", "#/machines/build-2/workspace", null],
    ]);
  });

  test("stop at eight, keep the machine that shows among them, and link to all of them", () => {
    const many = Array.from({ length: 11 }, (_, index) =>
      machine(`node-${index + 1}`)
    );

    const html = sideNav(
      { kind: "machine", name: "node-10", tab: "overview" },
      many
    );

    expect(nested(html).map(([text]) => text)).toEqual([
      "node-1",
      "node-2",
      "node-3",
      "node-4",
      "node-5",
      "node-6",
      "node-7",
      "node-10",
      "All 11 machines",
    ]);
    expect(nested(html).at(-1)?.[1]).toBe("#/machines");
  });

  test("list none and link to none when the hub knows no machine", () => {
    expect(nested(sideNav({ kind: "overview" }, []))).toEqual([]);
  });
});
