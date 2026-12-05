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
  machine("edge-7", { state: "t3" }),
  machine("edge-9", { state: "t3" }),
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
      onRefresh={async () => {
        await Promise.resolve();
      }}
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
      ["T3 Code ready 2", "#/machines?state=t3", null],
      ["T3 Code not ready 1", "#/machines?state=online", null],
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
        onRefresh={async () => {
          await Promise.resolve();
        }}
        onSort={() => {
          throw new Error("nothing sorts in this test");
        }}
        rows={[]}
        sort={DEFAULT_SORT}
        state="online"
      />
    );

    expect(textOf(html)).toContain(
      "No machine is online with T3 Code not ready right now."
    );
  });

  test("keeps its title whatever it filters", () => {
    expect(elementsOf(list("t3"), "h1").map(({ text }) => text)).toEqual([
      "Machines",
    ]);
  });

  test("names its list for assistive tech by what it shows, without showing a second title", () => {
    expect(named(list(null))).toEqual([["All machines", "sr-only"]]);
    expect(named(list("offline"))).toEqual([["Offline machines", "sr-only"]]);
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

const crumb = (route: Route, viewing: string | null = null) =>
  renderToStaticMarkup(<Crumb route={route} viewing={viewing} />);

describe("the crumb in the top bar", () => {
  test("says only Machines on the whole list, which the page's title already names", () => {
    const html = crumb({ kind: "machines", state: null });

    expect(textOf(html)).toBe("Machines");
    expect(links(html)).toEqual([]);
  });

  test("names a filtered list after Machines, which links back to every machine", () => {
    const html = crumb({ kind: "machines", state: "offline" });

    expect(textOf(html)).toBe("Machines / Offline");
    expect(links(html)).toEqual(["#/machines"]);
  });

  test("names the list of machines online without T3 Code by the address it has always had", () => {
    const route = parseRoute("#/machines?state=online");

    expect(route).toEqual({ kind: "machines", state: "online" });
    expect(textOf(crumb(route))).toBe("Machines / T3 Code not ready");
  });

  test("names a machine after Machines, the same way", () => {
    const html = crumb(
      { kind: "machine", name: "edge-7", tab: "overview" },
      "edge-7"
    );

    expect(textOf(html)).toBe("Machines / edge-7");
    expect(links(html)).toEqual(["#/machines"]);
  });
});
