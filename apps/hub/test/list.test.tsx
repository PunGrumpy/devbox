import { describe, expect, test } from "bun:test";

import { renderToStaticMarkup } from "react-dom/server";

import {
  ColumnHead,
  FlushTable,
  TabRow,
  ToolButton,
  Toolbar,
  ToolSearch,
} from "@/components/list";
import type { Tab } from "@/components/list";

const TABS = [
  { count: 9, href: "#/machines", icon: "machines", key: "all", label: "All" },
  {
    count: 2,
    href: "#/machines?state=offline",
    icon: "offline",
    key: "offline",
    label: "Offline",
  },
] satisfies Tab[];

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

describe("a list page's toolbar and table", () => {
  test("names its search, its buttons and its table by their words", () => {
    const html = renderToStaticMarkup(
      <>
        <Toolbar end="Live">
          <ToolSearch
            label="Search machines"
            onChange={() => {
              throw new Error("nothing is typed in this test");
            }}
            value=""
          />
          <ToolButton icon="sort">Sort</ToolButton>
        </Toolbar>
        <FlushTable label="Machines">
          <thead>
            <tr>
              <th>
                <ColumnHead icon="cpu">CPU</ColumnHead>
              </th>
            </tr>
          </thead>
        </FlushTable>
      </>
    );

    expect(elementsOf(html, "label").map(({ text }) => text)).toEqual([
      "Search machines",
    ]);
    expect(elementsOf(html, "button").map(({ text }) => text)).toEqual([
      "Sort",
    ]);
    expect(
      elementsOf(html, "table").map(({ attributes }) =>
        attributes.get("aria-label")
      )
    ).toEqual(["Machines"]);
    expect(elementsOf(html, "th").map(({ text }) => text)).toEqual(["CPU"]);
  });
});
