import { describe, expect, test } from "bun:test";

import { renderToStaticMarkup } from "react-dom/server";

import { Crumb } from "@/components/hub";
import { MachineList, NoSuchMachine } from "@/components/pages";
import { Nav } from "@/components/sidebar";
import { countStates } from "@/lib/machines";
import type { Machine, MachineState } from "@/lib/machines";
import { parseRoute } from "@/lib/route";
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

const HISTORY = {
  latency: {},
  vitals: {},
  sampleSeconds: 60,
  startedAt: "2026-12-01T10:00:00Z",
  states: {},
};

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

const nav = (route: Route, size: "menu" | "side" = "side") =>
  renderToStaticMarkup(<Nav machines={[]} route={route} size={size} />);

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
    expect(links(nav({ kind: "overview" }, "menu"))).toEqual(
      links(nav({ kind: "overview" }))
    );
  });

  test("Machines is the current page on every machine list and on a machine", () => {
    expect(current(nav({ kind: "machines", state: null }))).toEqual([
      "#/machines",
    ]);
    expect(current(nav({ kind: "machines", state: "offline" }))).toEqual([
      "#/machines",
    ]);
    expect(
      current(nav({ kind: "machine", name: "edge-7", tab: "setup" }))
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
      rows={tableRows(shown, HISTORY)}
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

const crumb = (
  route: Route,
  {
    machines = FLEET,
    viewing = null,
  }: Partial<{
    machines: readonly Machine[];
    viewing: string | null;
  }> = {}
) =>
  renderToStaticMarkup(
    <Crumb machines={machines} route={route} viewing={viewing} />
  );

const shown = (html: string) =>
  textOf(
    new HTMLRewriter()
      .on("[data-slot=select-label], [role=listbox], textarea", {
        element: (element) => {
          element.remove();
        },
      })
      .on("[role=combobox]", {
        element: (element) => {
          element.prepend("[");
          element.append("]");
        },
      })
      .transform(html)
  ).replaceAll(/\s+/gu, " ");

const offered = (html: string) =>
  elementsOf(html, "[role=option]").map(
    ({ attributes, text }) =>
      `${attributes.get("aria-selected") === "true" ? "* " : ""}${text}`
  );

describe("the crumb in the top bar", () => {
  test.each([
    [{ kind: "machines", state: null }],
    [{ kind: "machines", state: "offline" }],
    [parseRoute("#/machines?state=online")],
  ] as const satisfies readonly (readonly [Route])[])(
    "names the list Machines after the machine switch whatever it filters, on %o",
    (route) => {
      const html = crumb(route);

      expect(shown(html)).toBe("[All machines] / Machines");
      expect(elementsOf(html, "h1").map(({ text }) => text)).toEqual([
        "Machines",
      ]);
      expect(links(html)).toEqual([]);
    }
  );

  test.each([
    [{ kind: "overview" }, "Overview"],
    [{ kind: "activity", status: "failed" }, "Activity"],
    [{ kind: "agents", machine: "edge-7" }, "Agents"],
    [{ kind: "api" }, "API"],
    [{ kind: "settings" }, "Settings"],
  ] as const satisfies readonly (readonly [Route, string])[])(
    "makes the page's name on %o its one title, %s",
    (route, title) => {
      expect(elementsOf(crumb(route), "h1").map(({ text }) => text)).toEqual([
        title,
      ]);
    }
  );

  test("adds no title on a machine's page, known or not, which has its own", () => {
    expect(
      elementsOf(
        crumb(
          { kind: "machine", name: "edge-7", tab: "overview" },
          { viewing: "edge-7" }
        ),
        "h1"
      )
    ).toEqual([]);
    expect(
      elementsOf(
        crumb({ kind: "machine", name: "ghost", tab: "overview" }),
        "h1"
      )
    ).toEqual([]);
  });

  test("with no machines, names the list once rather than as its own section", () => {
    const html = crumb({ kind: "machines", state: null }, { machines: [] });

    expect(shown(html)).toBe("Machines");
    expect(elementsOf(html, "h1").map(({ text }) => text)).toEqual([
      "Machines",
    ]);
  });

  test.each([
    [{ kind: "overview" }, "[All machines] / Overview"],
    [{ kind: "activity", status: "failed" }, "[All machines] / Activity"],
    [{ kind: "agents", machine: null }, "[All machines] / Agents"],
    [{ kind: "agents", machine: "edge-7" }, "[edge-7] / Agents"],
    [{ kind: "agents", machine: "edge-99" }, "[edge-99] / Agents"],
    [{ kind: "api" }, "Hub / API"],
    [{ kind: "settings" }, "Hub / Settings"],
  ] as const satisfies readonly (readonly [Route, string])[])(
    "on %o reads %s",
    (route, text) => {
      expect(shown(crumb(route))).toBe(text);
    }
  );

  test("names a machine the hub knows in the switch alone, as the tabs below say which page", () => {
    const html = crumb(
      { kind: "machine", name: "edge-7", tab: "setup" },
      { viewing: "edge-7" }
    );

    expect(shown(html)).toBe("[edge-7]");
    expect(offered(html)).toEqual(["All machines", "* edge-7", "build-2"]);
    expect(links(html)).toEqual([]);
  });

  test.each([
    [{ kind: "machine", name: "ghost", tab: "overview" }, "[ghost]"],
    [{ kind: "agents", machine: "ghost" }, "[ghost] / Agents"],
  ] as const satisfies readonly (readonly [Route, string])[])(
    "chooses a machine the hub does not know in the switch, after All machines and before the ones it knows, on %o",
    (route, text) => {
      const html = crumb(route);

      expect(shown(html)).toBe(text);
      expect(offered(html)).toEqual([
        "All machines",
        "* ghost",
        "edge-7",
        "build-2",
      ]);
    }
  );

  test("offers All machines, then every machine the hub knows", () => {
    expect(offered(crumb({ kind: "overview" }))).toEqual([
      "* All machines",
      "edge-7",
      "build-2",
    ]);
  });

  test("names its switch Machine", () => {
    const html = crumb({ kind: "overview" });
    const [trigger] = elementsOf(html, "[role=combobox]");
    const label = trigger?.attributes.get("aria-labelledby") ?? "";

    expect(elementsOf(html, `[id="${label}"]`).map(({ text }) => text)).toEqual(
      ["Machine"]
    );
  });

  test("with no machines, says Machines in words, as there is nothing to switch between", () => {
    for (const [route, text] of [
      [{ kind: "machines", state: null }, "Machines"],
      [{ kind: "overview" }, "Machines / Overview"],
      [{ kind: "machine", name: "ghost", tab: "overview" }, "Machines / ghost"],
    ] as const) {
      const html = crumb(route, { machines: [] });

      expect(shown(html)).toBe(text);
      expect(html).not.toContain('role="combobox"');
      expect(links(html)).toEqual([]);
    }
  });
});
