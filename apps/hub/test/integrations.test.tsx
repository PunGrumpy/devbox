import { describe, expect, test } from "bun:test";
import { readFileSync } from "node:fs";
import path from "node:path";

import { renderToStaticMarkup } from "react-dom/server";

import { IntegrationPage, Integrations } from "@/components/integrations";
import {
  HOSTED_BOXES,
  HOSTED_STANDINGS,
  INTEGRATION_IDS,
  INTEGRATIONS,
  mcpCommand,
  standingsOf,
} from "@/lib/integrations";
import type { Connections } from "@/lib/integrations";
import type { Cloudflare } from "@/lib/machines";
import { RoleContext } from "@/lib/my-role";
import type { Role } from "@/lib/roles";

import { textOf } from "./support/markup";
import { brokenPlace, placeOf } from "./support/places";

const CLOUDFLARE = { kind: "token", zone: "example.com" } satisfies Cloudflare;

const doc = (name: string) =>
  readFileSync(
    path.join(import.meta.dir, "..", "..", "..", "docs", name),
    "utf-8"
  );

const NOTHING = {
  agents: 0,
  cloudflare: null,
  places: [],
  settings: {
    notices: null,
    tokens: { deploy: false, read: false },
  },
} satisfies Connections;

const listed = (over: Partial<Connections> = {}, role: Role = "owner") =>
  renderToStaticMarkup(
    <RoleContext value={role}>
      <Integrations standings={standingsOf({ ...NOTHING, ...over })} />
    </RoleContext>
  );

const rowsOf = (html: string) =>
  html
    .split("<li")
    .slice(1)
    .map((row) => [
      /href="#\/integrations\/(?<id>[^"]+)"/u.exec(row)?.groups?.id,
      textOf(`<li${row}`),
    ]);

const GONE =
  "Slack does not take notices at this address (404). Make a new webhook there and put its address here.";

describe("the Integrations page", () => {
  test("lists what can be connected, each with where its row leads, and one line for what is", () => {
    const html = listed();

    expect(rowsOf(html).map(([id]) => id)).toEqual([
      "slack",
      "discord",
      "ntfy",
      "webhook",
      "cloudflare",
      "mcp",
      "upstash",
      "instabox",
    ]);
    expect(rowsOf(html)[0]?.[1]).toEndWith("Connect");
    expect(html).toContain("Nothing yet. Pick one below to connect it.");
  });

  test("lists every integration once", () => {
    expect(
      [...standingsOf(NOTHING), ...HOSTED_STANDINGS]
        .map(({ id }) => id)
        .toSorted()
    ).toEqual([...INTEGRATION_IDS].toSorted());
  });

  test("puts a broken one before the other connected ones, with why and Review", () => {
    const rows = rowsOf(
      listed({
        agents: 2,
        cloudflare: CLOUDFLARE,
        places: [
          placeOf("1", { name: "Phone", service: "ntfy" }),
          brokenPlace("2", GONE),
          placeOf("3", { name: "Ops" }),
        ],
      })
    );

    expect(rows.map(([id]) => id).slice(0, 4)).toEqual([
      "slack",
      "ntfy",
      "cloudflare",
      "mcp",
    ]);
    expect(rows[0]?.[1]).toContain(
      "Team chat: Slack does not take notices at this address (404)."
    );
    expect(rows[0]?.[1]).not.toContain("Make a new webhook");
    expect(rows[0]?.[1]).toEndWith("Review");
    expect(rows[1]?.[1]).toContain("Sends to Phone. Last sent ");
    expect(rows[1]?.[1]).toEndWith("Manage");
    expect(rows[2]?.[1]).toContain("example.com");
    expect(rows[3]?.[1]).toContain("2 agents");
  });

  test("counts the places of a service once more than one is broken", () => {
    const rows = rowsOf(
      listed({
        places: [
          brokenPlace("1", GONE),
          brokenPlace("2", GONE, { name: "Ops" }),
          placeOf("3", { name: "Quiet" }),
        ],
      })
    );

    expect(rows[0]?.[1]).toContain(
      "Notices do not arrive at 2 of its 3 places."
    );
  });

  test("shows the webhook of the hub's settings under the service at its host", () => {
    const rows = rowsOf(
      listed({
        settings: {
          notices: { host: "ntfy.sh", programs: true, signed: false },
          tokens: { deploy: false, read: true },
        },
      })
    );

    expect(rows[0]).toEqual([
      "ntfy",
      expect.stringContaining("Sends to the webhook in the hub’s settings."),
    ]);
    expect(rows[1]?.[0]).toBe("mcp");
  });

  test("claims nothing about notices the hub did not tell of", () => {
    expect(
      standingsOf({ ...NOTHING, places: null }).map(({ id }) => id)
    ).toEqual(["cloudflare", "mcp"]);
  });

  test("only offers to view what the person's role cannot change", () => {
    const rows = rowsOf(listed({}, "viewer"));

    expect(rows[0]?.[1]).toEndWith("View");
    expect(rows[4]?.[1]).toEndWith("View");
  });

  test("has its name as its one title, and no button, form or command", () => {
    const html = listed();

    expect(
      [...html.matchAll(/<h1[^>]*>(?<title>[^<]+)</gu)].map(
        (match) => match.groups?.title
      )
    ).toEqual(["Integrations"]);

    for (const tag of ["<button", "<input", "<pre"]) {
      expect(html).not.toContain(tag);
    }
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
