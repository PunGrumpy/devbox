import { describe, expect, test } from "bun:test";

import { renderToStaticMarkup } from "react-dom/server";

import {
  FlushHead,
  FlushTable,
  ListBar,
  NoneShown,
  TabRow,
  ToolSearch,
} from "@/components/list";
import type { Tab } from "@/components/list";

import { elementsOf } from "./support/markup";

const showNothing = () => {
  throw new Error("every row of this table is drawn");
};

const TABS = [
  { count: 9, href: "#/machines", key: "all", label: "All" },
  {
    count: 2,
    href: "#/machines?state=offline",
    key: "offline",
    label: "Offline",
  },
] satisfies Tab[];

describe("a list that holds nothing searched for", () => {
  test("breaks a word wider than the page and keeps the way out in view", () => {
    const html = renderToStaticMarkup(
      <NoneShown
        onClear={() => {}}
        query={"x".repeat(5000)}
        searched="machine’s name"
      />
    );

    expect(elementsOf(html, "div")[0]?.attributes.get("class")).toContain(
      "wrap-anywhere"
    );
    expect(elementsOf(html, "button").map(({ text }) => text)).toEqual([
      "Clear the search",
    ]);
    expect(html.length).toBeLessThan(1000);
  });
});

describe("a tab row", () => {
  test("of filters is a named nav of links, the current one marked, each with its count", () => {
    const html = renderToStaticMarkup(
      <TabRow current="offline" label="State" tabs={TABS} />
    );

    expect(
      elementsOf(html, 'nav[aria-label="State"] a').map(
        ({ attributes, text }) => [
          text,
          attributes.get("href"),
          attributes.get("aria-current") ?? null,
        ]
      )
    ).toEqual([
      ["All 9", "#/machines", null],
      ["Offline 2", "#/machines?state=offline", "true"],
    ]);
    expect(html).not.toContain('role="tab');
  });

  test("of a page's panels is a tab list, the chosen tab alone in the Tab order", () => {
    const html = renderToStaticMarkup(
      <TabRow
        current="all"
        label="edge-7"
        onKeyDown={() => {
          throw new Error("nothing is pressed in this test");
        }}
        tabs={TABS.map((tab) => ({
          ...tab,
          controls: `${tab.key}-panel`,
          id: `${tab.key}-tab`,
        }))}
      />
    );

    expect(elementsOf(html, "nav")).toEqual([]);
    expect(
      elementsOf(html, '[role="tablist"][aria-label="edge-7"]')
    ).toHaveLength(1);
    expect(
      elementsOf(html, '[role="tab"]').map(({ attributes }) => [
        attributes.get("aria-selected"),
        attributes.get("tabindex"),
        attributes.get("aria-controls"),
      ])
    ).toEqual([
      ["true", "0", "all-panel"],
      ["false", "-1", "offline-panel"],
    ]);
  });
});

describe("a list page's bar and table", () => {
  test("names its search and its table by their words", () => {
    const html = renderToStaticMarkup(
      <>
        <ListBar said="9 machines">
          <ToolSearch
            label="Search machines"
            onChange={() => {
              throw new Error("nothing is typed in this test");
            }}
            value=""
          />
        </ListBar>
        <FlushTable label="Machines" show={showNothing}>
          <FlushHead heads={["CPU"]} />
        </FlushTable>
      </>
    );

    expect(elementsOf(html, "p").map(({ text }) => text)).toEqual([
      "9 machines",
    ]);
    expect(elementsOf(html, "label").map(({ text }) => text)).toEqual([
      "Search machines",
    ]);
    expect(
      elementsOf(html, "table").map(({ attributes }) =>
        attributes.get("aria-label")
      )
    ).toEqual(["Machines"]);
    expect(elementsOf(html, "th").map(({ text }) => text)).toEqual(["CPU"]);
  });
});
