import { describe, expect, test } from "bun:test";
import { readFileSync } from "node:fs";
import path from "node:path";

import { renderToStaticMarkup } from "react-dom/server";

import { Integrations } from "@/components/integrations";
import {
  CLOUDFLARE,
  HOSTED_BOXES,
  MACHINE_LIST,
  MCP,
  mcpCommand,
} from "@/lib/integrations";

const doc = (name: string) =>
  readFileSync(
    path.join(import.meta.dir, "..", "..", "..", "docs", name),
    "utf-8"
  );

describe("the Integrations page", () => {
  test("has a row for each thing the hub works with, all shut, each with its page in the docs", () => {
    const html = renderToStaticMarkup(<Integrations cloudflare={null} />);

    const names = [...html.matchAll(/<h2[^>]*>(?<name>[^<]+)<\/h2>/gu)].map(
      (match) => match.groups?.name
    );

    expect(names).toEqual([
      "Cloudflare",
      "Upstash Box",
      "instabox",
      "MCP",
      "Machine list",
    ]);
    expect(html).not.toContain("<pre");
    expect(html).not.toContain("<input");

    for (const { href } of [CLOUDFLARE, ...HOSTED_BOXES, MCP, MACHINE_LIST]) {
      expect(html).toContain(`href="${href}"`);
    }
  });

  test("links only to pages and headings the docs have", () => {
    for (const { href } of [CLOUDFLARE, ...HOSTED_BOXES, MCP, MACHINE_LIST]) {
      const [file = "", heading] = (href.split("/docs/")[1] ?? "").split("#");

      const headings = [...doc(file).matchAll(/^#+ (?<title>.+)$/gmu)].map(
        (match) =>
          (match.groups?.title ?? "").toLowerCase().replaceAll(" ", "-")
      );

      if (heading !== undefined) {
        expect(headings).toContain(heading);
      }
    }
  });

  test("gives each hosted box the command its docs give", () => {
    const page = doc("hosted-boxes.md");

    for (const { command } of HOSTED_BOXES) {
      expect(page).toContain(`\n${command}\n`);
    }
  });

  test("gives an agent the hub's own address and the name of the token, as the docs do", () => {
    expect(doc("hub.md")).toContain(
      `\n${mcpCommand("https://hub.example.com")}\n`
    );
  });
});
