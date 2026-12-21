import { describe, expect, test } from "bun:test";
import { readFileSync } from "node:fs";
import path from "node:path";

import { renderToStaticMarkup } from "react-dom/server";

import { IntegrationPage, Integrations } from "@/components/integrations";
import {
  HOSTED_BOXES,
  INTEGRATION_IDS,
  integrationGroups,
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

const groups = (cloudflare: Cloudflare | null) =>
  integrationGroups(cloudflare).map(({ ids, title }) => [title, ids]);

describe("the Integrations page", () => {
  test("groups what the hub works with by what it is for", () => {
    expect(groups(null)).toEqual([
      ["Hosted boxes", ["upstash", "instabox"]],
      ["This hub", ["cloudflare", "mcp", "machine-list"]],
    ]);
  });

  test("puts what is connected first, and lists it once", () => {
    expect(groups(CLOUDFLARE)).toEqual([
      ["Connected", ["cloudflare"]],
      ["Hosted boxes", ["upstash", "instabox"]],
      ["This hub", ["mcp", "machine-list"]],
    ]);
  });

  test("says which domain Cloudflare is connected to", () => {
    expect(
      renderToStaticMarkup(<Integrations cloudflare={CLOUDFLARE} />)
    ).toContain("example.com");
  });

  test("leads each card to a page of its own, and holds no form or command", () => {
    const html = renderToStaticMarkup(<Integrations cloudflare={null} />);

    for (const id of INTEGRATION_IDS) {
      expect(html).toContain(`href="#/integrations/${id}"`);
    }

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

      if (heading !== undefined) {
        expect(headings).toContain(heading);
      }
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
});
