import { describe, expect, test } from "bun:test";
import { readFileSync } from "node:fs";
import path from "node:path";

import { renderToStaticMarkup } from "react-dom/server";

import { IntegrationPage, Integrations } from "@/components/integrations";
import {
  HOSTED_BOXES,
  INTEGRATION_GROUPS,
  INTEGRATION_IDS,
  INTEGRATIONS,
  mcpCommand,
} from "@/lib/integrations";
import type { Cloudflare } from "@/lib/machines";

const CLOUDFLARE = { kind: "token", zone: "example.com" } satisfies Cloudflare;

const doc = (name: string) =>
  readFileSync(
    path.join(import.meta.dir, "..", "..", "..", "docs", name),
    "utf-8"
  );

const rows = (cloudflare: Cloudflare | null) => {
  const html = renderToStaticMarkup(<Integrations cloudflare={cloudflare} />);

  return [
    ...html.matchAll(
      /aria-label="(?<label>[^"]+)"[^>]*href="#\/integrations\/(?<id>[^"]+)"/gu
    ),
  ].map((match) => [match.groups?.label, match.groups?.id]);
};

describe("the Integrations page", () => {
  test("says what each one's button does, and leads to its own page", () => {
    expect(rows(null)).toEqual([
      ["Connect Cloudflare", "cloudflare"],
      ["Set up MCP", "mcp"],
      ["View Machine list", "machine-list"],
      ["Set up Upstash Box", "upstash"],
      ["Set up instabox", "instabox"],
    ]);
  });

  test("lists every integration once", () => {
    expect(
      INTEGRATION_GROUPS.flatMap(({ ids }) => [...ids]).toSorted()
    ).toEqual([...INTEGRATION_IDS].toSorted());
  });

  test("says what Cloudflare is connected to, and offers to manage it", () => {
    const html = renderToStaticMarkup(<Integrations cloudflare={CLOUDFLARE} />);

    expect(rows(CLOUDFLARE)[0]).toEqual(["Manage Cloudflare", "cloudflare"]);
    expect(html).toContain("Connected");
    expect(html).toContain("example.com");
    expect(rows(null).flat()).not.toContain("Manage Cloudflare");
  });

  test("has its name as its one title, and holds no form or command", () => {
    const html = renderToStaticMarkup(<Integrations cloudflare={null} />);

    expect(
      [...html.matchAll(/<h1[^>]*>(?<title>[^<]+)</gu)].map(
        (match) => match.groups?.title
      )
    ).toEqual(["Integrations"]);

    expect(html).not.toContain("<input");
    expect(html).not.toContain("<pre");
  });
});

describe("an integration's page", () => {
  test.each([...INTEGRATION_IDS])(
    "%s has its name as the title and a link to a docs page and heading that exist",
    (id) => {
      const { doc: href, name } = INTEGRATIONS[id];

      const html = renderToStaticMarkup(
        <IntegrationPage cloudflare={null} id={id} />
      );

      expect(html).toMatch(new RegExp(`<h1[^>]*>${name}</h1>`, "u"));
      expect(html).toContain(`href="${href}"`);

      const [file = "", heading] = (href.split("/docs/")[1] ?? "").split("#");

      const headings = [...doc(file).matchAll(/^#+ (?<title>.+)$/gmu)].map(
        (match) =>
          (match.groups?.title ?? "").toLowerCase().replaceAll(" ", "-")
      );

      expect(headings.length).toBeGreaterThan(0);
      expect([undefined, ...headings]).toContain(heading);
    }
  );

  test("gives each hosted box the command its docs give", () => {
    const page = doc("hosted-boxes.md");

    for (const { command } of Object.values(HOSTED_BOXES)) {
      expect(page).toContain(`\n${command}\n`);
    }
  });

  test("gives an agent the hub's own address and the name of the token, as the docs do", () => {
    expect(doc("hub.md")).toContain(
      `\n${mcpCommand("https://hub.example.com")}\n`
    );
  });

  test("says where the agent's token goes before the command that reads it", () => {
    const html = renderToStaticMarkup(
      <IntegrationPage cloudflare={null} id="mcp" />
    );

    const steps = html.slice(0, html.indexOf("<pre"));

    expect(steps).toContain(
      "Make the agent a token of its own, or set HUB_READ_TOKEN on the hub."
    );
    expect(steps).toContain(
      "Put the token in DEVBOX_HUB_READ_TOKEN in the environment Claude Code starts with"
    );
  });
});
