import { describe, expect, test } from "bun:test";

import { isValidElement } from "react";
import type { ReactElement, ReactNode } from "react";
import { renderToStaticMarkup } from "react-dom/server";

import { HubPage } from "@/components/hub";
import { TopRefresh } from "@/components/pages";
import type { Snapshot } from "@/lib/machines";
import { parseRoute } from "@/lib/route";
import type { HubStatus } from "@/lib/store";

import { machine } from "./support/machine";
import { elementsOf } from "./support/markup";

const SNAPSHOT = {
  cloudflare: null,
  enroll: false,
  generatedAt: "2026-12-02T10:00:00Z",
  history: {
    latency: {},
    vitals: {},
    sampleSeconds: 60,
    startedAt: "2026-12-02T10:00:00Z",
    states: {},
  },
  key: null,
  latest: { t3: null, t3os: null },
  looping: {},
  machines: [machine("edge-7")],
  tailscale: true,
} satisfies Snapshot;

const at = (address: string, status: HubStatus = "signed-in") =>
  renderToStaticMarkup(
    <HubPage route={parseRoute(address)} snapshot={SNAPSHOT} status={status} />
  );

const textsOf = (html: string, selector: string) =>
  elementsOf(html, selector).map(({ text }) => text);

const headings = (html: string) => textsOf(html, "h1");

describe("a machine's address", () => {
  test("that names no machine the hub knows says so", () => {
    const html = at("#/machines/ghost");

    expect(headings(html)).toContain("No such machine");
    expect(html).toContain("The hub knows no machine named ghost.");
  });

  test("that names a machine the hub knows shows that machine", () => {
    const html = at("#/machines/edge-7");

    expect(headings(html)).not.toContain("No such machine");
    expect(headings(html)).toContain("edge-7");
  });

  test("finds its machine whatever case the name is written in, as the hub does", () => {
    const html = at("#/machines/Edge-7");

    expect(headings(html)).not.toContain("No such machine");
    expect(headings(html)).toContain("edge-7");
  });
});

describe("an old Activity address that names a machine", () => {
  test("opens that machine's Activity, with the machine in the top bar", () => {
    const html = at("#/activity?machine=edge-7&status=failed");

    expect(headings(html)).toContain("edge-7");
    expect(
      textsOf(html, '[data-level="places"] [aria-current="page"]')
    ).toEqual(["Activity"]);
    expect(
      textsOf(html, 'nav[aria-label="Breadcrumb"] [aria-current="page"]')
    ).toEqual(["edge-7"]);
  });
});

describe("every page", () => {
  test.each([
    ["#/", "Home"],
    ["#/machines", "Machines"],
    ["#/machines?state=offline", "Machines"],
    ["#/activity", "Activity"],
    ["#/activity/record", "Activity"],
    ["#/agents", "Factory"],
    ["#/marketplace", "Marketplace"],
    ["#/settings", "Profile"],
    ["#/settings/people", "People"],
    ["#/topology", "Topology"],
    ["#/setups", "Setups"],
    ["#/machines/edge-7", "edge-7"],
    ["#/machines/ghost", "No such machine"],
    ["#/new", "New machine"],
    ["#/projects", "Projects"],
    ["#/projects/edge-7/shop", "shop"],
    ["#/projects/new", "New project"],
  ])("at %s has one title, %s", (address, title) => {
    expect(headings(at(address))).toEqual([title]);
  });

  test.each([
    "#/",
    "#/machines",
    "#/agents",
    "#/marketplace",
    "#/topology",
    "#/setups",
    "#/machines/edge-7",
  ])(
    "at %s offers one Refresh, in the top bar, that says when the hub last answered",
    (address) => {
      const html = at(address);

      const found =
        html.match(/<button[^>]*aria-label="Refresh"[^>]*>/gu) ?? [];

      const described = /aria-describedby="(?<id>[^"]+)"/u.exec(found[0] ?? "")
        ?.groups?.id;

      expect(found).toHaveLength(1);
      expect(textsOf(html, `[id="${described}"]`).join("")).toMatch(
        /^Checked \d+s ago$/u
      );
      expect(html.indexOf(found[0] ?? "")).toBeGreaterThan(
        html.indexOf('aria-label="Breadcrumb"')
      );
    }
  );

  test("at a machine puts Open T3 Code in the top bar, after Refresh", () => {
    const html = renderToStaticMarkup(
      <HubPage
        route={parseRoute("#/machines/edge-7")}
        snapshot={{
          ...SNAPSHOT,
          machines: [
            {
              ...machine("edge-7"),
              t3: {
                environmentId: "env-1",
                label: "T3 Code",
                latencyMs: 40,
                link: null,
                url: "https://edge-7.tail1234.ts.net:3773",
                version: null,
              },
            },
          ],
        }}
        status="signed-in"
      />
    );

    const bar = html.slice(
      html.indexOf('aria-label="Breadcrumb"'),
      html.indexOf("page-top")
    );

    expect(bar.indexOf('aria-label="Refresh"')).toBeGreaterThan(-1);
    expect(bar.indexOf("Open<span")).toBeGreaterThan(
      bar.indexOf('aria-label="Refresh"')
    );
  });

  test.each([
    "#/",
    "#/look",
    "#/machines",
    "#/machines?state=offline",
    "#/agents",
    "#/activity",
    "#/marketplace",
    "#/topology",
    "#/setups",
    "#/machines/edge-7",
    "#/machines/edge-7/services",
  ])("at %s has one button that makes something, in the top bar", (address) => {
    expect(
      elementsOf(at(address), 'main button[aria-keyshortcuts="C"]').map(
        ({ text }) => text
      )
    ).toEqual(["New"]);
  });
});

describe("a hub that stops answering", () => {
  test.each([
    "#/",
    "#/machines",
    "#/machines/edge-7",
    "#/machines/edge-7/logs",
  ])(
    "at %s says so under the page, with a way to try again, and moves nothing above it",
    (address) => {
      const html = at(address, "not-answering");

      expect(textsOf(html, "main").join("")).toMatch(
        /The hub stopped answering\. What you see is from .+ ago\.Try again$/u
      );
      expect(textsOf(html, "output button")).toEqual(["Try again"]);
      expect(at(address)).not.toContain("The hub stopped answering");
    }
  );
});

describe("a hub with no machines", () => {
  test.each([
    ["#/topology", "Topology"],
    ["#/agents", "Factory"],
  ])("at %s offers to add one, as Home does", (address, title) => {
    const html = renderToStaticMarkup(
      <HubPage
        route={parseRoute(address)}
        snapshot={{ ...SNAPSHOT, machines: [] }}
        status="signed-in"
      />
    );

    expect(headings(html)).toEqual([title]);
    expect(html).toContain("No machines yet.");
    expect(textsOf(html, "main section a")).toContain("New machine");
  });
});

type Pressable = ReactElement<{ children?: ReactNode; onClick?: () => void }>;

const pressOf = (root: ReactNode) => {
  const nodes: ReactNode[] = [root];
  const buttons: Pressable[] = [];

  for (const node of nodes) {
    if (isValidElement<Pressable["props"]>(node)) {
      if (node.type === "button") {
        buttons.push(node);
      }

      nodes.push(...[node.props.children].flat());
    }
  }

  return buttons[0]?.props.onClick;
};

describe("Refresh in the top bar", () => {
  test("asks the hub once when pressed", async () => {
    let asked = 0;
    let pressed: (() => void) | undefined;

    const Probe = () => {
      const shown = TopRefresh({
        checkedAt: "2026-12-02T10:00:00Z",
        failing: false,
        onRefresh: async () => {
          asked += 1;
          await Promise.resolve();
        },
      });

      pressed = pressOf(shown);

      return shown;
    };

    renderToStaticMarkup(<Probe />);
    pressed?.();
    await Promise.resolve();

    expect(pressed).toBeDefined();
    expect(asked).toBe(1);
  });
});

describe("New machine's address", () => {
  test("opens the way it names", () => {
    const [way = "", maker] = textsOf(
      at("#/new/provider"),
      '[role="radio"][aria-checked="true"]'
    );

    expect(way).toStartWith("Make one at a provider");
    expect(maker).toBe("Your own account");
  });

  test.each([
    ["upstash", "scripts/upstash-start.sh"],
    ["instabox", "scripts/instabox-setup.sh"],
  ])("the old one of %s opens that box", (box, script) => {
    expect(at(`#/integrations/${box}`)).toContain(script);
    expect(at("#/new/provider")).not.toContain(script);
  });
});
