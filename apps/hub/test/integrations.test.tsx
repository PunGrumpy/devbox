import { describe, expect, test } from "bun:test";
import { readFileSync } from "node:fs";
import path from "node:path";

import { renderToStaticMarkup } from "react-dom/server";

import { Integrations } from "@/components/integrations";
import { HOSTED_BOXES, mcpCommand } from "@/lib/integrations";

const doc = (name: string) =>
  readFileSync(
    path.join(import.meta.dir, "..", "..", "..", "docs", name),
    "utf-8"
  );

describe("the Integrations page", () => {
  test("lists where machines come from, what publishes them, and what reads the hub", () => {
    const html = renderToStaticMarkup(<Integrations cloudflare={null} />);

    const headings = [...html.matchAll(/<h2[^>]*>(?<title>[^<]+)<\/h2>/gu)].map(
      (match) => match.groups?.title
    );

    expect(headings).toEqual([
      "Hosted boxes",
      "Cloudflare",
      "Agents and scripts",
    ]);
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
