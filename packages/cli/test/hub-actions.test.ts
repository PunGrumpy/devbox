import { afterAll, beforeEach, describe, expect, test } from "bun:test";
import { mkdtempSync, readdirSync, readFileSync, statSync } from "node:fs";
import http from "node:http";
import { tmpdir } from "node:os";
import path from "node:path";

import { MAX_BODY_BYTES as SPOKE_BODY_BYTES } from "@devbox/daemon/spoke.ts";
import { AGENT_IDS } from "@devbox/machine/agent-list.ts";
import { APP_IDS } from "@devbox/machine/app-list.ts";
import { OLD_SKILL_IDS } from "@devbox/machine/old-skill-ids.ts";
import {
  fingerprint,
  handOut,
  newChallenges,
  verifyRequest,
} from "@devbox/machine/signed.ts";
import { TOOL_IDS } from "@devbox/machine/tool-list.ts";
import { Effect, Schema } from "effect";
import { constUndefined } from "effect/Function";

import { MAX_SKILLS_CHARS } from "../src/hub/act.ts";
import { MAX_BODY_BYTES as WORKER_BODY_BYTES } from "../src/hub/api.ts";
import { keyFile } from "../src/hub/secrets.ts";
import { freePort } from "../src/machine/proxy.ts";
import {
  githubSettings,
  SIGN_IN_SECRETS,
  signedInCookie,
} from "./support/github.ts";
import { makeMachine } from "./support/host.ts";
import { readJson } from "./support/json.ts";
import {
  devbox,
  start,
  statusOf,
  textOf,
  untilListening,
} from "./support/run.ts";
import { REFUSED_SKILLS } from "./support/skills.ts";

const SkillsSent = Schema.Struct({ skills: Schema.String });

const ErrorSaid = Schema.Struct({ error: Schema.String });

const longestRefs = (count: number) =>
  Array.from(
    { length: count },
    (_, i) =>
      `${"o".repeat(39)}/${"r".repeat(100)}@${"s".repeat(63)}${i.toString(36)}`
  );

const SPOKE_PORT = "3900";

const VITALS = {
  load: 0.12,
  memory: { used: 5_100_000_000, total: 16_000_000_000 },
  disk: { used: 61, total: 100 },
  cpu: 23.5,
  network: { received: 48_000, sent: 3200 },
};

const node = (name: string, ip: string) => ({
  HostName: name,
  DNSName: `${name}.tail1234.ts.net.`,
  TailscaleIPs: [ip],
  OS: "linux",
  Online: true,
});

const spokeUrl = (ip: string) => `http://${ip}:${SPOKE_PORT}/api/spoke`;
const challengeUrl = (ip: string) => `http://${ip}:${SPOKE_PORT}/api/challenge`;
const challenge = (nonce: string) => JSON.stringify({ nonce });
const edge8 = newChallenges();
const EDGE_8_NONCE = handOut(edge8, 0);

const spokeAnswer = (trusted: readonly string[], kind = "computer") =>
  JSON.stringify({ kind, vitals: VITALS, trusts: trusted });

const Listed = Schema.Struct({
  machines: Schema.Array(
    Schema.Struct({
      name: Schema.String,
      kind: Schema.String,
      spoke: Schema.NullOr(Schema.String),
      vitals: Schema.Unknown,
    })
  ),
});

const Sent = Schema.Struct({ nonce: Schema.optional(Schema.String) });

const PAIRING_LINK =
  "http://edge-8.tail1234.ts.net:3773/pair#token=made-up-pairing-token-0123";

const RUN_FOR_ACTIONS = "20261130T120030000Z-a1b2c3";

const tailnet = async () => {
  const m = makeMachine();

  const made = await devbox({ HOME: m.home }, ["hub", "key"], {
    machine: m,
  });

  const key = made.out.trim();

  m.binaries.add("tailscale");
  m.respond = (argv) =>
    argv[0] === "tailscale"
      ? {
          code: 0,
          stdout: JSON.stringify({
            Self: node("edge-7", "100.64.0.21"),
            Peer: {
              a: node("edge-8", "100.64.0.22"),
              b: node("edge-9", "100.64.0.23"),
              c: node("edge-10", "100.64.0.24"),
            },
          }),
          stderr: "",
        }
      : undefined;

  m.pages.set(spokeUrl("100.64.0.22"), spokeAnswer([fingerprint(key)]));
  m.pages.set(spokeUrl("100.64.0.23"), spokeAnswer(["someone-else"]));
  m.pages.set(spokeUrl("100.64.0.24"), spokeAnswer([fingerprint(key)], "vm"));
  m.pages.set(challengeUrl("100.64.0.22"), challenge(EDGE_8_NONCE));
  m.pages.set(challengeUrl("100.64.0.24"), challenge("edge-10-challenge-0001"));

  return { m, key };
};

const OLD_TOKEN = "made-up-old-login-token-0123456789abcdefghij";

const startHub = async (alsoTrustedAt: readonly string[] = []) => {
  const { m, key } = await tailnet();

  for (const address of alsoTrustedAt) {
    m.pages.set(spokeUrl(address), spokeAnswer([fingerprint(key)]));
    m.pages.set(challengeUrl(address), challenge("edge-7-challenge-0001"));
  }

  const port = await Effect.runPromise(freePort);
  const empty = mkdtempSync(path.join(tmpdir(), "devbox-hub-ui-"));
  const base = `http://127.0.0.1:${port}`;

  const hub = start(
    { HOME: m.home, ...githubSettings(base) },
    ["hub", "--port", String(port), "--spoke-port", SPOKE_PORT, "--ui", empty],
    { machine: m }
  );

  await untilListening(hub);
  const owner = { cookie: await signedInCookie(base) };

  const listed = await textOf(
    fetch(`${base}/api/machines`, { headers: owner })
  );

  return { m, key, hub, base, owner, listed };
};

const running = await startHub();

const refusing = (error: string) => () => ({
  status: 409,
  body: JSON.stringify({ error }),
});

const failing = (cause: string) => {
  throw new Error(cause);
};

describe("devbox hub with spokes", () => {
  const { m, key, hub, base, owner, listed } = running;

  beforeEach(() => {
    m.posts.length = 0;
    m.pages.set(challengeUrl("100.64.0.22"), challenge(EDGE_8_NONCE));
  });

  const snapshot = readJson(
    Schema.Struct({ key: Schema.String, ...Listed.fields }),
    listed
  );

  afterAll(async () => {
    await hub.stop();
  });

  const machine = (name: string) =>
    snapshot.machines.find((x) => x.name === name);

  const ask = async (
    name: string,
    headers: Record<string, string> = {},
    action = "update"
  ) =>
    await fetch(`${base}/api/machines/${encodeURIComponent(name)}/${action}`, {
      method: "POST",
      headers: { ...owner, ...headers },
    });

  test("the key is made once, for this user alone, and no login token is made beside it", () => {
    expect(statSync(keyFile(m.home)).mode & 0o777).toBe(0o600);
    expect(
      readdirSync(path.dirname(keyFile(m.home))).filter((name) =>
        name.includes("token")
      )
    ).toEqual([]);
    expect(readFileSync(keyFile(m.home), "utf-8")).toContain("PRIVATE KEY");
  });

  test("the snapshot carries the public key, and never a sign-in secret or the private key", async () => {
    const text = await textOf(
      fetch(`${base}/api/machines`, { headers: owner })
    );

    expect(snapshot.key).toBe(key);
    expect(text).not.toContain("PRIVATE KEY");

    for (const secret of SIGN_IN_SECRETS) {
      expect(text).not.toContain(secret);
      expect(hub.err()).not.toContain(secret);
    }

    expect(hub.err()).not.toContain(key);
  });

  test("a spoke's answer fills vitals, says whether it trusts this hub, and names its kind", () => {
    expect(machine("edge-7")).toMatchObject({
      vitals: null,
      spoke: null,
      kind: "computer",
    });
    expect(machine("edge-8")).toMatchObject({
      vitals: VITALS,
      spoke: "trusted",
      kind: "computer",
    });
    expect(machine("edge-9")).toMatchObject({
      vitals: VITALS,
      spoke: "untrusted",
    });
    expect(machine("edge-10")).toMatchObject({ kind: "vm", spoke: "trusted" });
  });

  test("this machine's spoke is asked on its Tailscale address, then on loopback", () => {
    expect(m.fetches).toContain(spokeUrl("100.64.0.21"));
    expect(m.fetches).toContain(spokeUrl("127.0.0.1"));
  });

  test("without a session: 401, asking for no bearer", async () => {
    const response = await fetch(`${base}/api/machines/edge-8/update`, {
      method: "POST",
    });

    expect(response.status).toBe(401);
    expect(response.headers.get("www-authenticate")).toBeNull();
    expect(m.posts).toEqual([]);
  });

  test("with a bearer, whatever it holds, which is no login: 401", async () => {
    const statuses = await Promise.all(
      (
        [
          [`Bearer ${OLD_TOKEN}`, "update"],
          ["Bearer x", "update"],
          [OLD_TOKEN, "update"],
          [`Bearer ${OLD_TOKEN}`, "pair"],
        ] as const
      ).map(
        async ([authorization, action]) =>
          await statusOf(
            fetch(`${base}/api/machines/edge-8/${action}`, {
              method: "POST",
              headers: { authorization },
            })
          )
      )
    );

    expect(statuses).toEqual([401, 401, 401, 401]);
    expect(m.posts).toEqual([]);
  });

  test("from a page on another site, even signed in: 403", async () => {
    const response = await ask("edge-8", { origin: "https://example.com" });
    expect(response.status).toBe(403);
    expect(await response.json()).toEqual({
      error: "This request came from a page on another site.",
    });
    expect(await statusOf(ask("edge-8", { origin: "null" }))).toBe(403);
    expect(
      await statusOf(ask("edge-8", { origin: "https://example.com" }, "pair"))
    ).toBe(403);
    expect(m.posts).toEqual([]);
  });

  test("through a proxy, the page is the one the browser asked, which X-Forwarded-Host names", async () => {
    const forwarded = { "x-forwarded-host": "localhost:3790" };

    const posted = async (headers: Record<string, string>) =>
      await fetch(`${base}/api/nope`, {
        method: "POST",
        headers: { ...owner, ...headers },
      });

    expect(
      await statusOf(posted({ origin: "http://localhost:3790", ...forwarded }))
    ).toBe(404);
    expect(
      await statusOf(posted({ origin: "https://example.com", ...forwarded }))
    ).toBe(403);
    expect(await statusOf(posted({ origin: base, ...forwarded }))).toBe(403);
    expect(await statusOf(posted({ origin: "http://localhost:3790" }))).toBe(
      403
    );
  });

  test.each([
    [
      "POST",
      "update",
      "The hub failed on this, and may have done part of it. Its log says where.",
    ],
    [
      "GET",
      `log?run=${RUN_FOR_ACTIONS}&from=0`,
      "The hub failed on this. Its log says where.",
    ],
  ])(
    "a failure of the hub itself on a %s is JSON the page can read, and the log has where it failed without the message",
    async (method, last, error) => {
      const cause = "made-up-cause-0123456789";
      const { answerPost } = m;

      m.answerPost = (posted) =>
        posted.url.endsWith("/api/do") ? failing(cause) : answerPost(posted);

      try {
        const answered = await fetch(`${base}/api/machines/edge-8/${last}`, {
          method,
          headers: owner,
        });

        expect(answered.status).toBe(500);
        expect(answered.headers.get("content-type")).toContain(
          "application/json"
        );
        expect(await answered.json()).toEqual({ error });
      } finally {
        m.answerPost = answerPost;
      }

      const [asked] = last.split("?");

      expect(hub.err()).toContain(
        `the hub failed on ${method} /api/machines/edge-8/${asked}: Error at `
      );
      expect(hub.err()).not.toContain(cause);
      expect(await statusOf(fetch(`${base}/api/login`))).toBe(200);
    }
  );

  test("for a machine the hub does not know: 404", async () => {
    expect(await statusOf(ask("edge-99"))).toBe(404);
    expect(await statusOf(ask("</script><script>alert(1)</script>"))).toBe(404);
    expect(await statusOf(ask("edge-8/../edge-8"))).toBe(404);
    expect(await statusOf(ask("edge-99", {}, "pair"))).toBe(404);

    const broken = await fetch(`${base}/api/machines/%E0%A4%A/update`, {
      method: "POST",
      headers: owner,
    });

    expect(broken.status).toBe(404);
    expect(m.posts).toEqual([]);
  });

  test("for a machine whose spoke does not trust this hub, or that has none: 409", async () => {
    expect(await statusOf(ask("edge-9"))).toBe(409);
    const none = await ask("edge-7");
    expect(none.status).toBe(409);
    expect(await none.json()).toEqual({
      error:
        "The daemon on edge-7 does not answer this hub, so nothing was done. Check that edge-7 is on, then try again. If you code on it, run devbox up there.",
    });
    const pair = await ask("edge-9", {}, "pair");
    expect(pair.status).toBe(409);
    expect(await pair.json()).toEqual({
      error:
        "edge-9 does not trust this hub's key, so nothing was done. Its page on the hub says how to trust it.",
    });
    expect(await statusOf(ask("edge-7", {}, "pair"))).toBe(409);
    expect(m.posts).toEqual([]);
  });

  const nonceSent = (index: number) =>
    readJson(Sent, m.posts[index]?.body ?? "{}").nonce;

  test("a leave goes to the spoke signed, and the page hears the machine left", async () => {
    const { answerPost } = m;

    m.answerPost = (posted) =>
      posted.url.endsWith("/api/do")
        ? JSON.stringify({ asked: true, run: RUN_FOR_ACTIONS })
        : answerPost(posted);

    const response = await ask("edge-8", { origin: base }, "leave");
    m.answerPost = answerPost;

    expect(response.status).toBe(200);
    expect(await response.json()).toEqual({
      left: true,
      run: RUN_FOR_ACTIONS,
    });
    expect(JSON.parse(m.posts.at(-1)?.body ?? "{}")).toMatchObject({
      do: "leave",
    });

    const untrusted = await ask("edge-9", { origin: base }, "leave");
    expect(untrusted.status).toBe(409);
  });

  test("when the spoke takes it: 202, sent signed to answer that spoke's challenge", async () => {
    let fetchedBeforePost: readonly string[] = [];
    const { answerPost } = m;

    m.answerPost = (posted) => {
      fetchedBeforePost = [...m.fetches];

      return posted.url.endsWith("/api/do")
        ? JSON.stringify({ asked: true, run: RUN_FOR_ACTIONS })
        : answerPost(posted);
    };

    const response = await ask("edge-8", { origin: base });
    m.answerPost = answerPost;
    expect(response.status).toBe(202);
    expect(await response.json()).toEqual({
      asked: true,
      run: RUN_FOR_ACTIONS,
    });
    expect(fetchedBeforePost).toContain(challengeUrl("100.64.0.22"));
    expect(m.posts).toHaveLength(1);
    const [sent] = m.posts;
    expect(sent?.url).toBe(`http://100.64.0.22:${SPOKE_PORT}/api/do`);
    expect(sent?.contentType).toBe("application/json");
    expect(sent?.headers?.["x-devbox-key"]).toBe(fingerprint(key));
    expect(nonceSent(0)).toBe(EDGE_8_NONCE);
    expect(JSON.parse(sent?.body ?? "{}")).toMatchObject({ do: "update" });

    const verdict = verifyRequest(
      {
        body: sent?.body ?? "",
        key: sent?.headers?.["x-devbox-key"],
        signature: sent?.headers?.["x-devbox-signature"],
      },
      [key],
      { wall: Date.now(), steady: 0 },
      edge8
    );

    expect(verdict.ok).toBe(true);
    expect(JSON.stringify(sent)).not.toContain(owner.cookie);
  });

  test("each request answers the challenge the spoke handed out for it", async () => {
    m.pages.set(
      challengeUrl("100.64.0.22"),
      challenge("edge-8-challenge-0002")
    );
    expect(await statusOf(ask("edge-8"))).toBe(202);
    expect(nonceSent(m.posts.length - 1)).toBe("edge-8-challenge-0002");
  });

  test("when the spoke gives no challenge: 502, and nothing is posted", async () => {
    const before = m.posts.length;
    m.pages.delete(challengeUrl("100.64.0.24"));
    const response = await ask("edge-10");
    m.pages.set(
      challengeUrl("100.64.0.24"),
      challenge("edge-10-challenge-0001")
    );
    expect(response.status).toBe(502);
    expect(await response.json()).toEqual({
      error: "edge-10 did not take the update.",
    });
    expect(m.posts).toHaveLength(before);
  });

  test("when the spoke refuses: 502", async () => {
    m.answerPost = (posted) =>
      posted.url.includes("100.64.0.24")
        ? { status: 500, body: JSON.stringify({ error: "made-up trouble" }) }
        : undefined;
    const response = await ask("edge-10");
    expect(response.status).toBe(502);
    expect(await response.json()).toEqual({
      error: "edge-10 did not take the update.",
    });
  });

  test("when the spoke does not answer: 502 that says it may have acted", async () => {
    m.answerPost = () => false;
    const response = await ask("edge-10");
    const pairing = await ask("edge-10", {}, "pair");
    m.answerPost = constUndefined;
    expect(response.status).toBe(502);
    expect(await response.json()).toEqual({
      error:
        "edge-10 did not answer, and it may have acted on the request. Activity on its page shows whether a run started.",
    });
    expect(pairing.status).toBe(502);
    expect(await pairing.json()).toEqual({
      error: "edge-10 did not answer. Try again.",
    });
  });

  test("a spoke whose clock is more than a minute off: 502 that says to set the clock", async () => {
    m.answerPost = () => ({
      status: 403,
      body: JSON.stringify({ error: "the request is too old or too new" }),
    });
    const response = await ask("edge-10");
    m.answerPost = constUndefined;
    expect(response.status).toBe(502);
    expect(await response.json()).toEqual({
      error:
        "edge-10's clock and this hub's are more than a minute apart. Set the one that is wrong, then try again.",
    });
  });

  test("a pairing request: 200 with the spoke's link, never stored or logged", async () => {
    const before = m.posts.length;
    m.answerPost = (posted) =>
      posted.url.includes("100.64.0.22")
        ? JSON.stringify({ url: PAIRING_LINK })
        : undefined;
    const response = await ask("edge-8", { origin: base }, "pair");
    m.answerPost = constUndefined;
    expect(response.status).toBe(200);
    expect(response.headers.get("cache-control")).toBe("no-store");
    expect(await response.json()).toEqual({ url: PAIRING_LINK });
    const sent = m.posts[before];
    expect(sent?.url).toBe(`http://100.64.0.22:${SPOKE_PORT}/api/do`);
    expect(JSON.parse(sent?.body ?? "{}")).toMatchObject({ do: "pair" });
    expect(hub.err()).not.toContain("made-up-pairing-token-0123");
    expect(hub.out()).not.toContain("made-up-pairing-token-0123");

    const later = await textOf(
      fetch(`${base}/api/machines`, { headers: owner })
    );

    expect(later).not.toContain("made-up-pairing-token-0123");
  });

  test("a pairing request the spoke refuses, or answers without a link: 502", async () => {
    m.answerPost = () => ({
      status: 502,
      body: JSON.stringify({ error: "devbox pair gave no pairing link" }),
    });
    const refused = await ask("edge-10", {}, "pair");
    expect(refused.status).toBe(502);
    expect(await refused.json()).toEqual({
      error: "edge-10 gave no pairing link.",
    });
    // oxlint-disable-next-line eslint/no-script-url -- the hub must refuse a script link a spoke hands back
    m.answerPost = () => JSON.stringify({ url: "javascript:alert(1)" });
    expect(await statusOf(ask("edge-10", {}, "pair"))).toBe(502);
    m.answerPost = () => "not json";
    expect(await statusOf(ask("edge-10", {}, "pair"))).toBe(502);
    m.answerPost = constUndefined;
  });

  const applyTo = async (
    name: string,
    body: string,
    headers: Record<string, string> = owner
  ) =>
    await fetch(`${base}/api/machines/${encodeURIComponent(name)}/apply`, {
      method: "POST",
      headers: { "content-type": "application/json", ...headers },
      body,
    });

  const CHOICE = JSON.stringify({
    agents: ["codex", "claude"],
    apps: ["t3"],
    tools: ["node"],
  });

  test("an apply: 202, signed for the spoke with each list as ids devbox knows", async () => {
    const before = m.posts.length;
    m.answerPost = (posted) =>
      posted.url.includes("100.64.0.22")
        ? JSON.stringify({ asked: true, run: RUN_FOR_ACTIONS })
        : undefined;

    const response = await applyTo("edge-8", CHOICE, {
      ...owner,
      origin: base,
    });

    m.answerPost = constUndefined;
    expect(response.status).toBe(202);
    expect(await response.json()).toEqual({
      asked: true,
      run: RUN_FOR_ACTIONS,
    });
    const sent = m.posts[before];
    expect(sent?.url).toBe(`http://100.64.0.22:${SPOKE_PORT}/api/do`);
    expect(JSON.parse(sent?.body ?? "{}")).toMatchObject({
      do: "apply",
      agents: "codex,claude",
      apps: "t3",
      tools: "node",
    });
    expect(JSON.parse(sent?.body ?? "{}")).not.toHaveProperty("skills");
  });

  test("an apply that names skills: signed for the spoke with them as ids, and none as none", async () => {
    const before = m.posts.length;
    m.answerPost = (posted) =>
      posted.url.includes("100.64.0.22")
        ? JSON.stringify({ asked: true, run: RUN_FOR_ACTIONS })
        : undefined;

    const named = await applyTo(
      "edge-8",
      JSON.stringify({ ...JSON.parse(CHOICE), skills: ["emil", "tstack"] }),
      { ...owner, origin: base }
    );

    const none = await applyTo(
      "edge-8",
      JSON.stringify({ ...JSON.parse(CHOICE), skills: [] }),
      { ...owner, origin: base }
    );

    m.answerPost = constUndefined;
    expect([named.status, none.status]).toEqual([202, 202]);

    expect(
      m.posts
        .slice(before)
        .filter((post) => post.url.endsWith("/api/do"))
        .map((post) => readJson(SkillsSent, post.body).skills)
    ).toEqual(["emil,tstack", "none"]);
  });

  test("an apply that names refs: signed for the spoke with the words as sent, once each, old ids as ids", async () => {
    const before = m.posts.length;
    m.answerPost = (posted) =>
      posted.url.includes("100.64.0.22")
        ? JSON.stringify({ asked: true, run: RUN_FOR_ACTIONS })
        : undefined;

    const response = await applyTo(
      "edge-8",
      JSON.stringify({
        ...JSON.parse(CHOICE),
        skills: ["acme/skills@two", "grilling", "acme/skills@two"],
      }),
      { ...owner, origin: base }
    );

    m.answerPost = constUndefined;
    expect(response.status).toBe(202);
    expect(readJson(SkillsSent, m.posts.at(-1)?.body ?? "{}").skills).toBe(
      "acme/skills@two,grilling"
    );
    expect(m.posts).toHaveLength(before + 1);
  });

  test("an apply may name every old id and eight refs of full length, or fifty of the usual length, and a longer list is refused before anything is signed", async () => {
    m.answerPost = (posted) =>
      posted.url.includes("100.64.0.22")
        ? JSON.stringify({ asked: true, run: RUN_FOR_ACTIONS })
        : undefined;

    const most = await applyTo(
      "edge-8",
      JSON.stringify({
        ...JSON.parse(CHOICE),
        skills: [...OLD_SKILL_IDS.map(({ id }) => id), ...longestRefs(8)],
      }),
      { ...owner, origin: base }
    );

    const usual = await applyTo(
      "edge-8",
      JSON.stringify({
        ...JSON.parse(CHOICE),
        skills: Array.from(
          { length: 50 },
          (_, i) => `acme/agent-skills@writing-guide-${i}`
        ),
      }),
      { ...owner, origin: base }
    );

    const before = m.posts.length;
    const tooLong = longestRefs(9);

    const refused = await applyTo(
      "edge-8",
      JSON.stringify({ ...JSON.parse(CHOICE), skills: tooLong }),
      { ...owner, origin: base }
    );

    m.answerPost = constUndefined;
    expect(most.status).toBe(202);
    expect(usual.status).toBe(202);
    expect(refused.status).toBe(400);
    expect(readJson(ErrorSaid, await refused.text()).error).toBe(
      `Name fewer skills in one change. These make a list of ${tooLong.join(",").length} characters, and ${MAX_SKILLS_CHARS} fit.`
    );
    expect(m.posts).toHaveLength(before);
  });

  test("an older spoke without a run id still answers update and apply with only asked", async () => {
    m.answerPost = (posted) =>
      posted.url.endsWith("/api/do")
        ? JSON.stringify({ asked: true })
        : undefined;

    const update = await ask("edge-8");

    const apply = await applyTo("edge-8", CHOICE, {
      ...owner,
      origin: base,
    });

    m.answerPost = constUndefined;
    expect(await update.json()).toEqual({ asked: true });
    expect(await apply.json()).toEqual({ asked: true });
  });

  test("an apply whose body names anything but known ids: 400, and nothing is signed", async () => {
    const before = m.posts.length;

    const statuses = await Promise.all(
      [
        "not json",
        JSON.stringify({ agents: ["claude"], apps: [] }),
        JSON.stringify({ agents: ["claude"], apps: ["vim"], tools: [] }),
        JSON.stringify({ agents: ["claude;rm -rf ~"], apps: [], tools: [] }),
        JSON.stringify({ agents: "claude", apps: [], tools: [] }),
        JSON.stringify({ agents: ["pick"], apps: [], tools: [] }),
        JSON.stringify({ agents: [], apps: [], tools: [], run: "id" }),
        JSON.stringify({ agents: [], apps: [], tools: [], skills: ["vim"] }),
        JSON.stringify({ agents: [], apps: [], tools: [], skills: ["pick"] }),
        JSON.stringify({ agents: [], apps: [], tools: [], skills: "emil" }),
        JSON.stringify({ agents: [], apps: [], tools: [], skills: null }),
        ...REFUSED_SKILLS.map((skill) =>
          JSON.stringify({ agents: [], apps: [], tools: [], skills: [skill] })
        ),
      ].map(async (body) => await statusOf(applyTo("edge-8", body)))
    );

    expect(statuses).toEqual(statuses.map(() => 400));
    expect(statuses).toHaveLength(11 + REFUSED_SKILLS.length);

    expect(
      await statusOf(applyTo("edge-8", " ".repeat(WORKER_BODY_BYTES + 1)))
    ).toBe(413);
    expect(m.posts).toHaveLength(before);
  });

  test("an apply naming a skill that is no ref says what a skill is", async () => {
    const response = await applyTo(
      "edge-8",
      JSON.stringify({ agents: [], apps: [], tools: [], skills: ["a b/c"] })
    );

    expect(response.status).toBe(400);
    expect(readJson(ErrorSaid, await response.text()).error).toBe(
      'A skill is owner/repo for every skill in a repo, or owner/repo@skill for one. "a b/c" is neither.'
    );
  });

  test("an apply passes the same admission as an update: 401, 403, 404 and 409", async () => {
    const before = m.posts.length;
    expect(await statusOf(applyTo("edge-8", CHOICE, {}))).toBe(401);
    expect(
      await statusOf(
        applyTo("edge-8", CHOICE, { ...owner, origin: "https://example.com" })
      )
    ).toBe(403);
    expect(await statusOf(applyTo("edge-99", CHOICE))).toBe(404);
    expect(await statusOf(applyTo("edge-9", CHOICE))).toBe(409);
    expect(await statusOf(applyTo("edge-7", CHOICE))).toBe(409);
    expect(m.posts).toHaveLength(before);
  });

  test("a spoke too old to know apply: 409 saying the machine needs a newer devbox", async () => {
    m.answerPost = () => ({
      status: 400,
      body: JSON.stringify({ error: "this spoke does not do that" }),
    });
    const response = await applyTo("edge-10", CHOICE);
    m.answerPost = constUndefined;
    expect(response.status).toBe(409);
    expect(await response.json()).toEqual({
      error: "edge-10 runs an older devbox. Update it, then try again.",
    });
  });

  test("a spoke already running devbox up, or with no record of it: 409 in the hub's words", async () => {
    m.answerPost = refusing("devbox up is already running here");
    const busy = await applyTo("edge-10", CHOICE);
    const busyUpdate = await ask("edge-10");
    m.answerPost = refusing(
      "devbox up has not recorded how it set this machine up"
    );
    const unrecorded = await applyTo("edge-10", CHOICE);
    m.answerPost = constUndefined;

    expect([busy.status, busyUpdate.status, unrecorded.status]).toEqual([
      409, 409, 409,
    ]);

    const alreadyRunning = {
      error:
        "edge-10 is already running something this hub asked for. Activity on its page shows how that run goes.",
    };

    expect(await busy.json()).toEqual(alreadyRunning);
    expect(await busyUpdate.json()).toEqual(alreadyRunning);
    expect(await unrecorded.json()).toEqual({
      error:
        "edge-10 has no record of how devbox up set it up. Run devbox up on edge-10 once, then try again.",
    });
  });

  test("a spoke that refuses the apply for any other reason: 502, without the spoke's words", async () => {
    m.answerPost = () => ({
      status: 409,
      body: JSON.stringify({ error: "<b>something</b> the hub does not know" }),
    });
    const response = await applyTo("edge-10", CHOICE);
    m.answerPost = constUndefined;
    expect(response.status).toBe(502);
    expect(await response.json()).toEqual({
      error: "edge-10 did not take the change.",
    });
  });

  const INSTALL = {
    name: "edge-11",
    user: "pun",
    host: "edge-11.example.com",
    port: 22,
    jump: "ops@bastion.example.com",
    agents: ["codex", "claude"],
    apps: ["t3", "herdr"],
    tools: [],
  };

  const RUN = "20261130T120030000Z-a1b2c3";

  const installOn = async (name: string, body: string) =>
    await fetch(`${base}/api/machines/${encodeURIComponent(name)}/install`, {
      method: "POST",
      headers: { "content-type": "application/json", ...owner },
      body,
    });

  test("an install: 202 with the run, signed for the installing spoke with the target and the ids, and no join code", async () => {
    const before = m.posts.length;
    m.answerPost = (posted) =>
      posted.url.includes("100.64.0.22")
        ? { status: 202, body: JSON.stringify({ asked: true, run: RUN }) }
        : undefined;

    const response = await installOn("edge-8", JSON.stringify(INSTALL));
    m.answerPost = constUndefined;

    expect(response.status).toBe(202);
    expect(await response.json()).toEqual({ run: RUN });
    const sent = readJson(Schema.Unknown, m.posts[before]?.body ?? "{}");

    expect(sent).toMatchObject({
      do: "install",
      name: "edge-11",
      user: "pun",
      host: "edge-11.example.com",
      port: "22",
      jump: "ops@bastion.example.com",
      agents: "codex,claude",
      apps: "t3,herdr",
      tools: "none",
    });
    expect(sent).not.toHaveProperty("join");
    expect(sent).not.toHaveProperty("skills");
  });

  test("an install that names skills: signed for the installing spoke with them as ids", async () => {
    const before = m.posts.length;
    m.answerPost = (posted) =>
      posted.url.includes("100.64.0.22")
        ? { status: 202, body: JSON.stringify({ asked: true, run: RUN }) }
        : undefined;

    const response = await installOn(
      "edge-8",
      JSON.stringify({ ...INSTALL, skills: ["grilling", "craft"] })
    );

    m.answerPost = constUndefined;
    expect(response.status).toBe(202);
    expect(readJson(SkillsSent, m.posts[before]?.body ?? "{}").skills).toBe(
      "grilling,craft"
    );
  });

  test("an install whose host, user or jump carries a shell word or an ssh option: 400, and nothing is signed", async () => {
    const before = m.posts.length;

    const statuses = await Promise.all(
      [
        { host: "-oProxyCommand=sh" },
        { host: "edge-11;id" },
        { user: "-l" },
        { user: "root;id" },
        { jump: "-oProxyCommand=sh" },
        { jump: "bastion.example.com:99999" },
        { port: 70_000 },
        { agents: ["vim"] },
        { skills: ["emil;id"] },
        ...REFUSED_SKILLS.map((skill) => ({ skills: [skill] })),
        { skills: longestRefs(9) },
      ].map(
        async (bad) =>
          await statusOf(
            installOn("edge-8", JSON.stringify({ ...INSTALL, ...bad }))
          )
      )
    );

    expect(statuses).toEqual(statuses.map(() => 400));
    expect(statuses).toHaveLength(10 + REFUSED_SKILLS.length);
    expect(m.posts).toHaveLength(before);
  });

  test("the longest install the page lets a person ask for is taken, not refused as too long", async () => {
    const hop = `${"u".repeat(32)}@${"b".repeat(253)}:65535`;

    const longest = {
      name: "n".repeat(63),
      user: "u".repeat(32),
      host: "h".repeat(253),
      port: 65_535,
      jump: [hop, hop, hop, hop].join(","),
      agents: AGENT_IDS,
      apps: APP_IDS,
      tools: TOOL_IDS,
      skills: [...OLD_SKILL_IDS.map(({ id }) => id), ...longestRefs(8)],
    };

    const before = m.posts.length;
    m.answerPost = (posted) =>
      posted.url.includes("100.64.0.22")
        ? { status: 202, body: JSON.stringify({ asked: true, run: RUN }) }
        : undefined;

    const response = await installOn("edge-8", JSON.stringify(longest));
    m.answerPost = constUndefined;

    const longestJoin = `,"join":"${"j".repeat(128)}"`;

    expect(response.status).toBe(202);
    expect(
      Buffer.byteLength(`${m.posts[before]?.body ?? ""}${longestJoin}`)
    ).toBeLessThanOrEqual(SPOKE_BODY_BYTES);
    expect(Buffer.byteLength(JSON.stringify(longest))).toBeLessThanOrEqual(
      WORKER_BODY_BYTES
    );
  });

  test("an install from a spoke too old to know it: 409 saying the machine needs a newer devbox", async () => {
    m.answerPost = () => ({
      status: 400,
      body: JSON.stringify({ error: "this spoke does not do that" }),
    });
    const response = await installOn("edge-10", JSON.stringify(INSTALL));
    m.answerPost = constUndefined;
    expect(response.status).toBe(409);
    expect(await response.json()).toEqual({
      error: "edge-10 runs an older devbox. Update it, then try again.",
    });
  });

  test("a log read: GET only, signed with the run and the byte, and the lines come back", async () => {
    const chunk = {
      from: 0,
      next: 31,
      lines: ["devbox: installing unzip"],
      live: "downloading unzip 40%",
      more: false,
      status: "running",
      endedAt: null,
      code: null,
    };

    const before = m.posts.length;
    m.answerPost = () => JSON.stringify(chunk);

    const response = await fetch(
      `${base}/api/machines/edge-8/log?run=${RUN}&from=0`,
      { headers: owner }
    );

    m.answerPost = constUndefined;
    expect(response.status).toBe(200);
    expect(await response.json()).toEqual(chunk);
    expect(JSON.parse(m.posts[before]?.body ?? "{}")).toMatchObject({
      do: "log",
      run: RUN,
      from: "0",
    });
    expect(
      await statusOf(
        fetch(`${base}/api/machines/edge-8/log?run=${RUN}&from=0`, {
          method: "POST",
          headers: owner,
        })
      )
    ).toBe(405);
    expect(
      await statusOf(
        fetch(`${base}/api/machines/edge-8/log?run=../x&from=0`, {
          headers: owner,
        })
      )
    ).toBe(400);
    expect(
      await statusOf(fetch(`${base}/api/machines/edge-8/log?run=${RUN}&from=0`))
    ).toBe(401);
  });

  test("the log of a run the machine no longer keeps: 404 that says so", async () => {
    m.answerPost = () => ({
      status: 404,
      body: JSON.stringify({
        error: "this spoke recorded no run with that id",
      }),
    });

    const response = await fetch(
      `${base}/api/machines/edge-8/log?run=${RUN}&from=0`,
      { headers: owner }
    );

    m.answerPost = constUndefined;
    expect(response.status).toBe(404);
    expect(await response.json()).toEqual({
      error: "edge-8 no longer keeps the log of that run.",
    });
  });

  test("a Board read: GET only, signed with nothing else, and what the board shows comes back", async () => {
    const read = {
      v: 1,
      board: "read",
      threads: [
        {
          channel: "dev",
          id: "3",
          text: "tests pass on main",
          by: "pun/codex",
          at: "2026-12-05T09:00:00.000Z",
          replies: 0,
          last: null,
        },
      ],
      tasks: [
        {
          channel: "work",
          id: "12",
          text: "fix the flaky test",
          state: "claimed",
          claimedBy: "pun/claude",
        },
      ],
    };

    const before = m.posts.length;
    m.answerPost = () => JSON.stringify(read);

    const response = await fetch(`${base}/api/machines/edge-8/board`, {
      headers: owner,
    });

    m.answerPost = constUndefined;
    expect(response.status).toBe(200);
    expect(await response.json()).toEqual(read);

    const signed = readJson(
      Schema.Record(Schema.String, Schema.String),
      m.posts[before]?.body ?? "{}"
    );

    expect(Object.keys(signed).toSorted()).toEqual(["at", "do", "nonce"]);
    expect(signed.do).toBe("board");
    expect(
      await statusOf(
        fetch(`${base}/api/machines/edge-8/board`, {
          method: "POST",
          headers: owner,
        })
      )
    ).toBe(405);
    expect(await statusOf(fetch(`${base}/api/machines/edge-8/board`))).toBe(
      401
    );
  });

  test("a Board read the hub cannot read is its 502, and one from an older spoke a 409", async () => {
    m.answerPost = () => JSON.stringify({ v: 2, board: "read", rows: [] });

    const unknown = await fetch(`${base}/api/machines/edge-8/board`, {
      headers: owner,
    });

    m.answerPost = () => ({
      status: 400,
      body: JSON.stringify({ error: "this spoke does not do that" }),
    });

    const older = await fetch(`${base}/api/machines/edge-8/board`, {
      headers: owner,
    });

    m.answerPost = constUndefined;
    expect(unknown.status).toBe(502);
    expect(await unknown.json()).toEqual({
      error: "edge-8 gave no Board this hub can read.",
    });
    expect(older.status).toBe(409);
    expect(await older.json()).toEqual({
      error: "edge-8 runs an older devbox. Update it, then try again.",
    });
  });

  test("machine paths take only POST, and every other path stays GET only", async () => {
    expect(await statusOf(fetch(`${base}/api/machines/edge-8/update`))).toBe(
      401
    );
    expect(
      await statusOf(
        fetch(`${base}/api/machines/edge-8/update`, { headers: owner })
      )
    ).toBe(405);
    expect(
      await statusOf(
        fetch(`${base}/api/machines/edge-8/pair`, { headers: owner })
      )
    ).toBe(405);

    const posted = await fetch(`${base}/api/machines`, {
      method: "POST",
      headers: owner,
    });

    expect(posted.status).toBe(405);
    expect(await statusOf(fetch(`${base}/`, { method: "POST" }))).toBe(405);
  });

  test("a large body is not read, and the hub still answers", async () => {
    const before = m.posts.length;

    const answered = Promise.withResolvers<number>();

    const req = http.request(
      `${base}/api/machines/edge-8/update`,
      { method: "POST", headers: { authorization: "Bearer wrong" } },
      (response) => {
        response.resume();
        answered.resolve(response.statusCode ?? 0);
      }
    );

    req.on("error", answered.reject);
    req.end("x".repeat(256 * 1024));
    const status = await answered.promise;

    expect(status).toBe(401);
    expect(m.posts).toHaveLength(before);
    expect(
      await statusOf(fetch(`${base}/api/machines`, { headers: owner }))
    ).toBe(200);
  });
});

test("a machine that answers at two addresses is asked at one, though its answer is lost", async () => {
  const { m, base, hub, owner } = await startHub(["100.64.0.21", "127.0.0.1"]);
  m.answerPost = () => false;

  const status = await statusOf(
    fetch(`${base}/api/machines/edge-7/update`, {
      method: "POST",
      headers: owner,
    })
  );

  await hub.stop();
  expect(status).toBe(502);
  expect(m.posts.map(({ url }) => url)).toEqual([
    `http://100.64.0.21:${SPOKE_PORT}/api/do`,
  ]);
});

test("devbox machines has no hub key, so it says nothing about trust", async () => {
  const { m } = await tailnet();

  const r = await devbox(
    { HOME: m.home },
    ["machines", "--json", "--spoke-port", SPOKE_PORT],
    {
      machine: m,
    }
  );

  const json = readJson(Listed, r.out);
  expect(json.machines.map((x) => x.spoke)).toEqual([null, null, null, null]);
  expect(json.machines.find((x) => x.name === "edge-8")?.vitals).toEqual(
    VITALS
  );
});

test("two hubs that start at once on a new machine have one key between them", async () => {
  const m = makeMachine();

  const key = async () =>
    await devbox({ HOME: m.home }, ["hub", "key"], { machine: m });

  const [one, other] = await Promise.all([key(), key()]);

  expect([one.code, other.code]).toEqual([0, 0]);
  expect(one.out).toBe(other.out);
  expect(readFileSync(keyFile(m.home), "utf-8")).toContain("PRIVATE KEY");
});
