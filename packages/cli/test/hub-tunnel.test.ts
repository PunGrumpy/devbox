import { describe, expect, test } from "bun:test";
import { readFileSync } from "node:fs";
import path from "node:path";

import type { Fields } from "@devbox/machine/signed.ts";
import { Effect, Schema } from "effect";
import { constUndefined } from "effect/Function";

import { saveCloudflare } from "../src/hub/cloudflare-auth.ts";
import type { Reply } from "../src/hub/login.ts";
import {
  expressionFor,
  hostnameOf,
  loadTunnels,
  publish,
  RECORD_COMMENT,
  unpublish,
} from "../src/hub/tunnel.ts";
import type { TunnelJob } from "../src/hub/tunnel.ts";
import {
  ACCOUNT,
  CLOUDFLARE_TOKEN,
  makeCloudflare,
  stateOf,
  TUNNEL_TOKEN,
  ZONE,
} from "./support/cloudflare.ts";
import type { Call, FakeCloudflare } from "./support/cloudflare.ts";
import { makeMachine } from "./support/host.ts";
import type { FakeMachine } from "./support/host.ts";
import { readJson } from "./support/json.ts";
import { runWith, statusOf } from "./support/run.ts";

const HOSTNAME = "t3-edge-7.example.com";

const tunnelsFile = (home: string) =>
  path.join(home, ".local", "state", "devbox", "tunnels.json");

interface Spoke {
  took: boolean;
  told: { readonly action: string; readonly fields: Fields }[];
}

const setUp = async (cf: FakeCloudflare = makeCloudflare()) => {
  const m = makeMachine();
  m.answer = (url, request) => cf.answer(url, request);
  await runWith(
    m,
    saveCloudflare({
      login: { kind: "token", token: CLOUDFLARE_TOKEN },
      accountId: ACCOUNT.id,
      zoneId: ZONE.id,
      zone: ZONE.name,
    })
  );
  const spoke: Spoke = { took: true, told: [] };

  return { m, cf, spoke };
};

const jobFor = (
  spoke: Spoke,
  name = "edge-7",
  others: readonly string[] = []
) =>
  ({
    name,
    others,
    service: "http://100.64.0.22:3773",
    tell: (action, fields) =>
      Effect.sync(() => {
        spoke.told.push({ action, fields });

        return spoke.took ? "yes" : "no";
      }),
  }) satisfies TunnelJob;

const publishing = async (
  m: FakeMachine,
  spoke: Spoke,
  name?: string,
  others?: readonly string[]
) => {
  const { value } = await runWith(m, publish(jobFor(spoke, name, others)));

  return value;
};

const unpublishing = async (m: FakeMachine, spoke: Spoke, name?: string) => {
  const { value } = await runWith(m, unpublish(jobFor(spoke, name)));

  return value;
};

const made = async (m: FakeMachine) => {
  const { value } = await runWith(m, loadTunnels);

  return value;
};

const bodyOf = (reply: Reply) =>
  readJson(Schema.Record(Schema.String, Schema.String), String(reply.body));

const RULE_MADE = (c: Call) =>
  c.method === "POST" &&
  (c.path.endsWith("/rulesets") || c.path.endsWith("/rules"));

const RECORD_MADE = (c: Call) =>
  c.method === "POST" && c.path.endsWith("/dns_records");

const RULE_OFF = `The WAF rule that blocks /mcp on ${HOSTNAME} is turned off at Cloudflare. Turn it on there, or delete it and publish again, and devbox makes a new one.`;

type Rules = NonNullable<FakeCloudflare["ruleset"]>["rules"];

const PUBLISHED = {
  rules: [
    {
      ref: "devbox-t3-edge-7",
      expression: expressionFor(HOSTNAME),
      action: "block",
    },
  ],
  tunnels: [{ name: "devbox-edge-7", config_src: "cloudflare" }],
  ingress: [
    {
      ingress: [
        { hostname: HOSTNAME, service: "http://100.64.0.22:3773" },
        { service: "http_status:404" },
      ],
    },
  ],
  records: [
    {
      type: "CNAME",
      name: HOSTNAME,
      comment: RECORD_COMMENT,
      proxied: true,
      pointsAtTunnel: true,
    },
  ],
};

describe("the hostname", () => {
  test("is t3-<slug> in the zone, the slug the name in lower case with anything else a dash", () => {
    expect(hostnameOf("edge-7", "example.com")).toBe(HOSTNAME);
    expect(hostnameOf("Edge.7", "example.com")).toBe(HOSTNAME);
    expect(hostnameOf("evil.com/x", "example.com")).toBe(
      "t3-evil-com-x.example.com"
    );
  });

  test("the WAF expression is the docs', in lower case", () => {
    expect(expressionFor(HOSTNAME)).toBe(
      `(http.host eq "${HOSTNAME}" and (starts_with(lower(http.request.uri.path), "/mcp") or starts_with(lower(http.request.uri.path), "/oauth/mcp")))`
    );
  });
});

describe("publishing", () => {
  test("makes the rule, the tunnel, its ingress and the record, then hands the token to the spoke", async () => {
    const { m, cf, spoke } = await setUp();
    const reply = await publishing(m, spoke);
    expect(reply.status).toBe(202);
    expect(bodyOf(reply)).toEqual({ url: `https://${HOSTNAME}` });
    expect(stateOf(cf)).toEqual(PUBLISHED);
    expect(spoke.told).toEqual([
      {
        action: "tunnel",
        fields: { token: TUNNEL_TOKEN, url: `https://${HOSTNAME}` },
      },
    ]);
    expect(await made(m)).toEqual({
      "edge-7": {
        hostname: HOSTNAME,
        accountId: ACCOUNT.id,
        zoneId: ZONE.id,
        published: true,
      },
    });
  });

  test("twice leaves one rule, one tunnel and one record", async () => {
    const { m, cf, spoke } = await setUp();
    expect(await statusOf(publishing(m, spoke))).toBe(202);
    expect(await statusOf(publishing(m, spoke))).toBe(202);
    expect(stateOf(cf)).toEqual(PUBLISHED);
  });

  test("the WAF rule is made before the DNS record", async () => {
    const { m, cf, spoke } = await setUp();
    await publishing(m, spoke);
    const rule = cf.calls.findIndex(RULE_MADE);
    const record = cf.calls.findIndex(RECORD_MADE);
    expect(rule).toBeGreaterThanOrEqual(0);
    expect(record).toBeGreaterThan(rule);
    expect(cf.guarded).toEqual([true]);
  });

  test("into a zone that already has custom rules, adds one and leaves the others", async () => {
    const theirs = {
      id: "rule-theirs",
      ref: "rule-theirs",
      expression: 'http.host eq "www.example.com"',
      action: "block",
      description: "the owner's",
    };

    const { m, cf, spoke } = await setUp(
      makeCloudflare({ ruleset: { id: "rs-theirs", rules: [theirs] } })
    );

    await publishing(m, spoke);
    await unpublishing(m, spoke);
    expect(cf.ruleset?.rules).toEqual([theirs]);
  });

  const STEPS: readonly (readonly [string, (c: Call) => boolean])[] = [
    [
      "check the hostname",
      (c) => c.method === "GET" && c.path.endsWith("/dns_records"),
    ],
    ["add the WAF rule", (c) => c.path.includes("/rulesets")],
    [
      "create the tunnel",
      (c) => c.method === "POST" && c.path.endsWith("/cfd_tunnel"),
    ],
    ["route the tunnel", (c) => c.path.endsWith("/configurations")],
    ["point DNS at the tunnel", RECORD_MADE],
    ["get the tunnel token", (c) => c.path.endsWith("/token")],
  ];

  for (const [step, refused] of STEPS) {
    test(`stopped where Cloudflare refuses to ${step}, and finished by asking again`, async () => {
      const { m, cf, spoke } = await setUp();
      cf.refuse = (c) =>
        refused(c) ? `no, said Cloudflare (${CLOUDFLARE_TOKEN})` : undefined;
      const stopped = await publishing(m, spoke);
      expect(stopped.status).toBe(502);
      expect(bodyOf(stopped)).toEqual({
        error: `Publishing edge-7 stopped when devbox tried to ${step}: no, said Cloudflare (<token>)`,
        step,
      });
      expect(stopped.body).not.toContain(CLOUDFLARE_TOKEN);
      expect(stopped.body).not.toContain(TUNNEL_TOKEN);
      expect(spoke.told).toEqual([]);
      expect(cf.guarded.every(Boolean)).toBe(true);
      cf.refuse = constUndefined;
      expect(await statusOf(publishing(m, spoke))).toBe(202);
      expect(stateOf(cf)).toEqual(PUBLISHED);
      expect(cf.guarded).toEqual([true]);
    });
  }

  test("stopped where the spoke does not take the token, and finished by asking again", async () => {
    const { m, cf, spoke } = await setUp();
    spoke.took = false;
    const stopped = await publishing(m, spoke);
    expect(stopped.status).toBe(502);
    expect(bodyOf(stopped)).toEqual({
      error:
        "Publishing edge-7 stopped when devbox tried to hand the tunnel to the machine: edge-7 did not take it",
      step: "hand the tunnel to the machine",
    });
    expect(stopped.body).not.toContain(TUNNEL_TOKEN);
    expect(await made(m)).toMatchObject({
      "edge-7": { published: false },
    });
    spoke.took = true;
    expect(await statusOf(publishing(m, spoke))).toBe(202);
    expect(stateOf(cf)).toEqual(PUBLISHED);
  });

  test("a public machine that does not take the token again still shows as public", async () => {
    const { m, spoke } = await setUp();
    await publishing(m, spoke);
    spoke.took = false;
    expect(await statusOf(publishing(m, spoke))).toBe(502);
    expect(await made(m)).toMatchObject({ "edge-7": { published: true } });
  });

  test("an answer that is not Cloudflare's JSON, or too large to read: 502 that says so", async () => {
    const { m, cf, spoke } = await setUp();
    cf.override = (c) =>
      c.path.endsWith("/cfd_tunnel")
        ? { status: 200, body: "<html>oops</html>" }
        : undefined;
    const html = bodyOf(await publishing(m, spoke));
    expect(html.error).toBe(
      "Publishing edge-7 stopped when devbox tried to create the tunnel: Cloudflare answered 200 with something that is not its JSON"
    );
    const { answer } = m;
    m.answer = (url, request) =>
      url.includes("/configurations") ? undefined : answer(url, request);
    cf.override = constUndefined;
    const lost = bodyOf(await publishing(m, spoke));
    expect(lost.error).toBe(
      "Publishing edge-7 stopped when devbox tried to route the tunnel: Cloudflare did not answer, or its answer was too large"
    );
  });

  test("a hostname that already has a DNS record devbox did not make: 409, and nothing is made", async () => {
    const theirs = {
      id: "rec-theirs",
      type: "A",
      name: HOSTNAME,
      content: "192.0.2.1",
      comment: null,
      proxied: false,
    };

    const { m, cf, spoke } = await setUp(
      makeCloudflare({ records: [{ ...theirs }] })
    );

    const reply = await publishing(m, spoke);
    expect(reply.status).toBe(409);
    expect(bodyOf(reply).error).toBe(
      `${HOSTNAME} already has a DNS record that devbox did not make.`
    );
    expect(cf.records).toEqual([theirs]);
    expect(cf.calls.filter((c) => c.method !== "GET")).toEqual([]);
    expect(await statusOf(unpublishing(m, spoke))).toBe(204);
    expect(cf.records).toEqual([theirs]);
  });

  test("a CNAME the owner made for the hostname is not taken over", async () => {
    const theirs = {
      id: "rec-theirs",
      type: "CNAME",
      name: HOSTNAME,
      content: "elsewhere.example.net",
      comment: "mine",
      proxied: true,
    };

    const { m, cf, spoke } = await setUp(
      makeCloudflare({ records: [{ ...theirs }] })
    );

    expect(await statusOf(publishing(m, spoke))).toBe(409);
    expect(cf.records).toEqual([theirs]);
  });

  test("a tunnel of the same name that is managed locally is not devbox's, and is left alone", async () => {
    const { m, cf, spoke } = await setUp(
      makeCloudflare({
        tunnels: [
          {
            id: "tun-theirs",
            name: "devbox-edge-7",
            config_src: "local",
            deleted: false,
            connections: 1,
          },
        ],
      })
    );

    expect(await statusOf(publishing(m, spoke))).toBe(202);
    expect(await statusOf(unpublishing(m, spoke))).toBe(204);
    expect(cf.tunnels.find((t) => t.id === "tun-theirs")).toMatchObject({
      deleted: false,
    });
    expect(cf.ingress.has("tun-theirs")).toBe(false);
  });

  for (const name of ["edge_", "x".repeat(61), "-"]) {
    test(`a name that makes no hostname in the zone (${name}): 409, and Cloudflare is not asked`, async () => {
      const { m, cf, spoke } = await setUp();
      const reply = await publishing(m, spoke, name);
      expect(reply.status).toBe(409);
      expect(bodyOf(reply).error).toBe(
        `devbox cannot make a hostname in example.com from the name ${name}.`
      );
      expect(cf.calls).toEqual([]);
    });
  }

  test("two names that make the same hostname: the second is refused", async () => {
    const { m, cf, spoke } = await setUp();
    expect(await statusOf(publishing(m, spoke, "edge-7"))).toBe(202);
    const reply = await publishing(m, spoke, "Edge.7");
    expect(reply.status).toBe(409);
    expect(bodyOf(reply).error).toBe(
      `Edge.7 and edge-7 would share ${HOSTNAME}. Rename one of them.`
    );
    expect(stateOf(cf)).toEqual(PUBLISHED);
  });

  test("a name that makes the hostname of another machine the hub knows: 409, even before either is published", async () => {
    const { m, cf, spoke } = await setUp();
    const reply = await publishing(m, spoke, "Edge.7", ["edge-7", "edge-8"]);
    expect(reply.status).toBe(409);
    expect(bodyOf(reply).error).toBe(
      `Edge.7 and edge-7 would share ${HOSTNAME}. Rename one of them.`
    );
    expect(cf.calls).toEqual([]);
  });

  test("with devbox's WAF rule turned off at Cloudflare: 409 that says so, and nothing is made", async () => {
    const { m, cf, spoke } = await setUp();

    const off = {
      id: "rule-off",
      ref: "devbox-t3-edge-7",
      description: "devbox: no MCP",
      expression: expressionFor(HOSTNAME),
      action: "block",
      enabled: false,
    };

    cf.ruleset = { id: "ruleset-1", rules: [off] };

    const refused = await publishing(m, spoke);
    expect(refused.status).toBe(409);
    expect(bodyOf(refused).error).toBe(RULE_OFF);
    expect(cf.ruleset.rules).toEqual([off]);
    expect(stateOf(cf)).toMatchObject({ tunnels: [], records: [] });
    expect(spoke.told).toEqual([]);
    expect(await made(m)).toEqual({});
  });

  for (const [what, mend] of [
    [
      "turned on",
      (rules: Rules) => rules.map((r) => ({ ...r, enabled: true })),
    ],
    ["deleted", () => []],
  ] satisfies [string, (rules: Rules) => Rules][]) {
    test(`a public machine again with its WAF rule turned off: 409 until the rule is ${what}, and it still shows as public`, async () => {
      const { m, cf, spoke } = await setUp();
      await publishing(m, spoke);
      const { rules = [] } = cf.ruleset ?? {};
      const id = cf.ruleset?.id ?? "";
      const off = rules.map((r) => ({ ...r, enabled: false }));
      cf.ruleset = { id, rules: off };

      const refused = await publishing(m, spoke);
      expect(refused.status).toBe(409);
      expect(bodyOf(refused).error).toBe(RULE_OFF);
      expect(spoke.told).toHaveLength(1);
      expect(await made(m)).toMatchObject({ "edge-7": { published: true } });

      cf.ruleset = { id, rules: mend(off) };
      const again = await publishing(m, spoke);
      expect(again.status).toBe(202);
      expect(cf.ruleset.rules.map((r) => r.enabled)).toEqual([true]);
      expect(stateOf(cf)).toEqual(PUBLISHED);
    });
  }

  test("without a saved login: 409", async () => {
    const m = makeMachine();
    const reply = await publishing(m, { took: true, told: [] });
    expect(reply.status).toBe(409);
  });
});

describe("unpublishing", () => {
  test("the spoke stops the tunnel, then the record, the tunnel and the rule go, in that order", async () => {
    const { m, cf, spoke } = await setUp();
    await publishing(m, spoke);
    const from = cf.calls.length;
    const reply = await unpublishing(m, spoke);
    expect(reply.status).toBe(204);
    expect(spoke.told.at(-1)).toEqual({ action: "untunnel", fields: {} });

    const deletes = cf.calls
      .slice(from)
      .filter((c) => c.method === "DELETE")
      .map((c) => c.path.split("/")[3]);

    expect(deletes).toEqual([
      "dns_records",
      "cfd_tunnel",
      "cfd_tunnel",
      "rulesets",
    ]);
    expect(stateOf(cf)).toEqual({
      rules: [],
      tunnels: [],
      ingress: [],
      records: [],
    });
    expect(readFileSync(tunnelsFile(m.home), "utf-8").trim()).toBe("{}");
  });

  test("when the spoke does not take it: 502, and nothing in Cloudflare is deleted", async () => {
    const { m, cf, spoke } = await setUp();
    await publishing(m, spoke);
    spoke.took = false;
    const reply = await unpublishing(m, spoke);
    expect(reply.status).toBe(502);
    expect(bodyOf(reply).step).toBe("take the tunnel from the machine");
    expect(stateOf(cf)).toEqual(PUBLISHED);
  });

  for (const [step, refused] of [
    [
      "delete the DNS record",
      (c: Call) => c.method === "DELETE" && c.path.includes("/dns_records/"),
    ],
    [
      "delete the tunnel",
      (c: Call) => c.method === "DELETE" && c.path.includes("/cfd_tunnel/"),
    ],
    [
      "delete the WAF rule",
      (c: Call) => c.method === "DELETE" && c.path.includes("/rules/"),
    ],
  ] as const) {
    test(`stopped where Cloudflare refuses to ${step}, and finished by asking again`, async () => {
      const { m, cf, spoke } = await setUp();
      await publishing(m, spoke);
      cf.refuse = (c) => (refused(c) ? "no" : undefined);
      const stopped = await unpublishing(m, spoke);
      expect(stopped.status).toBe(502);
      expect(bodyOf(stopped).step).toBe(step);
      cf.refuse = constUndefined;
      expect(await statusOf(unpublishing(m, spoke))).toBe(204);
      expect(stateOf(cf)).toEqual({
        rules: [],
        tunnels: [],
        ingress: [],
        records: [],
      });
    });
  }

  test("a WAF rule turned off at Cloudflare is deleted like any other", async () => {
    const { m, cf, spoke } = await setUp();
    await publishing(m, spoke);

    cf.ruleset = {
      id: cf.ruleset?.id ?? "",
      rules: (cf.ruleset?.rules ?? []).map((r) => ({ ...r, enabled: false })),
    };

    const gone = await unpublishing(m, spoke);
    expect(gone.status).toBe(204);
    expect(cf.ruleset.rules).toEqual([]);
  });

  test("with nothing published: 204", async () => {
    const { m, cf, spoke } = await setUp();
    expect(await statusOf(unpublishing(m, spoke))).toBe(204);
    expect(cf.calls.filter((c) => c.method !== "GET")).toEqual([]);
  });

  test("a machine whose name makes the hostname of a public one: 409, and the public one stays up", async () => {
    const { m, cf, spoke } = await setUp();
    await publishing(m, spoke, "edge-7");
    spoke.told = [];
    const reply = await unpublishing(m, spoke, "Edge.7");
    expect(stateOf(cf)).toEqual(PUBLISHED);
    expect(spoke.told).toEqual([]);
    expect(reply.status).toBe(409);
    expect(bodyOf(reply).error).toBe(
      `${HOSTNAME} belongs to edge-7. Unpublish edge-7 to take it down.`
    );
    expect(await made(m)).toMatchObject({ "edge-7": { published: true } });
  });
});
