import { describe, expect, test } from "bun:test";

import { renderToStaticMarkup } from "react-dom/server";

import { Crumb } from "@/components/hub";
import { Menu } from "@/components/menu";
import { MachineList, NoSuchMachine } from "@/components/pages";
import { Nav, Sidebar } from "@/components/sidebar";
import { countStates } from "@/lib/machines";
import type { Machine, MachineState } from "@/lib/machines";
import type { Route } from "@/lib/route";
import { DEFAULT_SORT, tableRows } from "@/lib/table";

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

const current = (html: string) =>
  elementsOf(html, "a")
    .filter(({ attributes }) => attributes.get("aria-current") === "page")
    .map(({ attributes }) => attributes.get("href"));

const links = (html: string) =>
  elementsOf(html, "a").map(({ attributes }) => attributes.get("href"));

describe("the sidebar", () => {
  test("lists the pages, then the hub's own, and no machine state", () => {
    const html = nav({ kind: "overview" });

    expect(
      elementsOf(html, "nav").map(({ attributes }) =>
        attributes.get("aria-label")
      )
    ).toEqual(["Pages", "Hub"]);
    expect(elementsOf(html, "a").map(({ text }) => text)).toEqual([
      "Overview",
      "Machines0",
      "Agents",
      "Activity",
      "API",
      "Settings",
    ]);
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
});

const fleet = [
  machine("edge-7", { state: "online" }),
  machine("edge-9", { state: "online" }),
  machine("edge-12"),
  machine("edge-15", { state: "offline" }),
];

const list = (state: MachineState | null) => {
  const shown = fleet.filter((each) => state === null || each.state === state);

  return renderToStaticMarkup(
    <MachineList
      cloudflare={null}
      counts={countStates(fleet)}
      days={new Map()}
      hubKey={null}
      latest={null}
      marks={new Map()}
      now={NOW}
      onSort={() => {
        throw new Error("nothing sorts in this test");
      }}
      rows={tableRows({ machines: shown }, NOW)}
      sort={DEFAULT_SORT}
      state={state}
    />
  );
};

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

describe("the Machines page", () => {
  test("filters by state with links that count each, every machine first", () => {
    expect(filters(list(null))).toEqual([
      ["All 4", "#/machines", "true"],
      ["Online 3", "#/machines?state=online", null],
      ["Offline 1", "#/machines?state=offline", null],
    ]);
  });

  test("a filtered address opens with its state chosen and only its machines", () => {
    const html = list("offline");

    expect(filters(html).filter((filter) => filter[2] === "true")).toEqual([
      ["Offline 1", "#/machines?state=offline", "true"],
    ]);
    expect(textOf(html)).toContain("edge-15");
    expect(textOf(html)).not.toContain("edge-7");
  });

  test("a filter with no machine in it says so in the filter's own words", () => {
    const html = renderToStaticMarkup(
      <MachineList
        cloudflare={null}
        counts={countStates([])}
        days={new Map()}
        hubKey={null}
        latest={null}
        marks={new Map()}
        now={NOW}
        onSort={() => {
          throw new Error("nothing sorts in this test");
        }}
        rows={[]}
        sort={DEFAULT_SORT}
        state="online"
      />
    );

    expect(textOf(html)).toContain("No machine is online right now.");
  });

  test("has no title of its own whatever it filters, since the top bar names it", () => {
    expect(elementsOf(list(null), "h1")).toEqual([]);
    expect(elementsOf(list("online"), "h1")).toEqual([]);
  });

  test("names its list for assistive tech by what it shows, without showing a second title", () => {
    expect(named(list(null))).toEqual([["All machines", "sr-only"]]);
    expect(named(list("offline"))).toEqual([["Offline machines", "sr-only"]]);
  });

  test("shows no title of its own with no machines at all, only that there are none", () => {
    const html = renderToStaticMarkup(
      <MachineList
        cloudflare={null}
        counts={countStates([])}
        days={new Map()}
        hubKey={null}
        latest={null}
        marks={new Map()}
        now={NOW}
        onSort={() => {
          throw new Error("nothing sorts in this test");
        }}
        rows={[]}
        sort={DEFAULT_SORT}
        state={null}
      />
    );

    expect(named(html)).toEqual([["All machines", "sr-only"]]);
    expect(textOf(html)).toBe("All machinesNo machines yet.");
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
    [{ kind: "overview" }, ["devbox", "Overview"]],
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
  elementsOf(html, 'nav[aria-label="Pages"] ul a').map(
    ({ attributes, text }) => [
      text,
      attributes.get("href"),
      attributes.get("aria-current") ?? null,
    ]
  );

describe("the machines under Machines in the sidebar", () => {
  test("open each machine's Overview from a page that is not a machine's", () => {
    expect(nested(sideNav({ kind: "overview" }, FLEET))).toEqual([
      ["edge-7", "#/machines/edge-7", null],
      ["build-2", "#/machines/build-2", null],
    ]);
  });

  test("on a machine, mark it as the page and open the same tab for another, as a switch would", () => {
    const html = sideNav(
      { kind: "machine", name: "edge-7", tab: "workspace" },
      FLEET
    );

    expect(nested(html)).toEqual([
      ["edge-7", "#/machines/edge-7/workspace", "page"],
      ["build-2", "#/machines/build-2/workspace", null],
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
