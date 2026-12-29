import { describe, expect, test } from "bun:test";

import { renderToStaticMarkup } from "react-dom/server";
import type { z } from "zod";

import { HubPage } from "@/components/hub";
import { requestAction } from "@/lib/actions";
import type { Machine } from "@/lib/machines";
import { snapshotSchema } from "@/lib/machines";
import { RoleContext } from "@/lib/my-role";
import type { Role } from "@/lib/roles";
import { parseRoute } from "@/lib/route";

import { Market } from "./support/market";

const HOSTNAME = "t3-edge-7.example.com";
const URL_OF_EDGE_7 = `https://${HOSTNAME}`;
const MADE = [{ name: "edge-7", url: URL_OF_EDGE_7 }];
const PUBLIC = { tunnel: { url: URL_OF_EDGE_7 } };
const LOGIN = { kind: "token", zone: "example.com" };

const machine = (name: string, over: Partial<Machine> = {}) => ({
  apps: [],
  here: false,
  kind: "vm",
  spoke: "trusted",
  state: "online",
  t3: null,
  tailscale: null,
  name,
  ...over,
});

type Machines = readonly ReturnType<typeof machine>[];

type Over = Pick<z.input<typeof snapshotSchema>, "cloudflare" | "tunnels">;

const snapshotOf = (machines: Machines, over: Over) =>
  snapshotSchema.parse({
    cloudflare: LOGIN,
    enroll: true,
    generatedAt: "2026-12-02T10:00:00Z",
    history: {
      sampleSeconds: 60,
      startedAt: "2026-12-02T10:00:00Z",
      states: {},
    },
    machines,
    tailscale: true,
    tunnels: MADE,
    ...over,
  });

const page = (
  address: string,
  machines: Machines,
  over: Over = {},
  role: Role = "owner"
) =>
  renderToStaticMarkup(
    <RoleContext value={role}>
      <HubPage
        route={parseRoute(address)}
        snapshot={snapshotOf(machines, over)}
        status="signed-in"
      />
    </RoleContext>
  );

const cloudflarePage = (
  machines: Machines,
  over: Over = {},
  role: Role = "owner"
) =>
  renderToStaticMarkup(
    <Market
      role={role}
      route={{ entry: "cloudflare", kind: "marketplace" }}
      snapshot={snapshotOf(machines, over)}
    />
  );

const CLOUDFLARE = "#/marketplace/cloudflare";
const TAKE_DOWN = "Unpublish at Cloudflare only";
const NOTICE = `${HOSTNAME} may still answer on the internet`;

const HIDDEN = [
  ["the hub forgot its machine", [machine("edge-1")]],
  ["its machine has another name now", [machine("edge-9")]],
  ["its machine's publish stopped half way", [machine("edge-7")]],
] as const;

describe("a hostname the hub made", () => {
  for (const [why, machines] of HIDDEN) {
    test(`is named on every page when ${why}, with the way to take it down`, () => {
      for (const address of ["", "#/machines", "#/activity"]) {
        const html = page(address, machines);

        expect(html).toContain(NOTICE);
        expect(html).toContain(`href="${CLOUDFLARE}"`);
        expect(html).toContain("Take it down");
      }

      const html = cloudflarePage(machines);

      expect(html).toContain(HOSTNAME);
      expect(html).toContain(TAKE_DOWN);
    });
  }

  test("is named on every page while the hub has no Cloudflare login, since no machine can be unpublished then", () => {
    const html = page("", [machine("edge-7", PUBLIC)], { cloudflare: null });

    expect(html).toContain(NOTICE);
  });

  test("needs no notice while its machine shows as public, whatever the case of its name", () => {
    for (const name of ["edge-7", "Edge-7"]) {
      expect(page("", [machine(name, PUBLIC)])).not.toContain(NOTICE);
    }
  });

  test("can still be taken down at Cloudflare when its machine does not take the unpublish", () => {
    expect(cloudflarePage([machine("edge-7", PUBLIC)])).toContain(TAKE_DOWN);
  });

  test.each(["viewer", "member"] as const)(
    "is named to a %s too, who is not offered to take it down",
    (role) => {
      const machines = [machine("edge-1")];
      const overview = page("", machines, {}, role);
      const cloudflare = cloudflarePage(machines, {}, role);

      expect(overview).toContain(NOTICE);
      expect(overview).not.toContain("Take it down");
      expect(cloudflare).toContain(HOSTNAME);
      expect(cloudflare).not.toContain(TAKE_DOWN);
    }
  );

  test("is not listed once it is gone, nor by a hub too old to say", () => {
    for (const tunnels of [[], undefined]) {
      const html = cloudflarePage([machine("edge-7")], { tunnels });

      expect(html).not.toContain(NOTICE);
      expect(html).not.toContain(TAKE_DOWN);
    }
  });

  test("is taken down by name at Cloudflare, and says what the hub said when that fails", async () => {
    const sent: string[] = [];

    const outcomes = [
      new Response(null, { status: 204 }),
      Response.json(
        {
          error:
            "Unpublishing edge-7 stopped when devbox tried to delete the tunnel: no",
          step: "delete the tunnel",
        },
        { status: 502 }
      ),
      Response.json(
        { error: "The hub has no Cloudflare login." },
        { status: 409 }
      ),
    ].map(
      async (response) =>
        await requestAction("take-down", "edge 7", async (url, init) => {
          sent.push(`${init?.method} ${url}`);

          return await Promise.resolve(response);
        })
    );

    const said = await Promise.all(outcomes);

    expect(new Set(sent)).toEqual(
      new Set(["DELETE /api/cloudflare/tunnels/edge%207"])
    );
    expect(said.map(({ ok, message }) => [ok, message])).toEqual([
      [true, "edge 7's address is off the internet."],
      [
        false,
        "Unpublishing edge-7 stopped when devbox tried to delete the tunnel: no.",
      ],
      [false, "The hub has no Cloudflare login."],
    ]);
  });
});
