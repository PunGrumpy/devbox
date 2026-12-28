import { describe, expect, test } from "bun:test";
import { createECDH } from "node:crypto";

import type { FetchLike } from "@/lib/auth";
import {
  requestBackup,
  requestDeploy,
  requestProject,
  requestProjectLog,
  requestRemoval,
  requestSecret,
  requestSecrets,
} from "@/lib/project-ops";
import type { ProjectSpec } from "@/lib/project-spec";

import { project } from "./support/projects";

const SHOP = project("shop");

const answering = (
  response: Response,
  heard: [string, RequestInit?][] = []
) => {
  const request: FetchLike = (url, init) => {
    heard.push([url, init]);

    return response.clone();
  };

  return request;
};

const timedOut: FetchLike = async () =>
  await Promise.reject(new DOMException("late", "TimeoutError"));

const LOG = {
  cut: false,
  lines: ["Building"],
  log: "deploy",
  release: "2",
};

describe("asking a machine to deploy", () => {
  test("names the project alone, and answers with the release", async () => {
    const heard: [string, RequestInit?][] = [];

    const outcome = await requestDeploy(
      SHOP,
      null,
      answering(
        Response.json({ project: "shop", release: "2" }, { status: 202 }),
        heard
      )
    );

    expect(outcome).toEqual({ ok: true, value: "2" });
    expect(heard[0]?.[0]).toBe("/api/machines/edge-7/deploy");
    expect(heard[0]?.[1]?.body).toBe('{"project":"shop"}');
  });

  test("names the release it goes back to", async () => {
    const heard: [string, RequestInit?][] = [];

    await requestDeploy(
      SHOP,
      "1",
      answering(
        Response.json({ project: "shop", release: "1" }, { status: 202 }),
        heard
      )
    );

    expect(heard[0]?.[1]?.body).toBe('{"project":"shop","release":"1"}');
  });

  test("says the hub's own words when it is refused", async () => {
    const error =
      "edge-7 is already deploying that project. Try again once it ends.";

    expect(
      await requestDeploy(
        SHOP,
        null,
        answering(Response.json({ error }, { status: 409 }))
      )
    ).toEqual({
      message: error,
      ok: false,
      signedOut: false,
      started: "no",
    });
  });

  test("says it may have started when no answer came in time", async () => {
    expect(await requestDeploy(SHOP, null, timedOut)).toEqual({
      message:
        "The hub did not answer in time, and edge-7 may have started the deploy. The project's releases show whether it did.",
      ok: false,
      signedOut: false,
      started: "maybe",
    });
  });

  test("takes an answer that names no release for no answer", async () => {
    expect(
      await requestDeploy(
        SHOP,
        null,
        answering(Response.json({}, { status: 202 }))
      )
    ).toMatchObject({ message: "edge-7 did not start the deploy.", ok: false });
  });
});

describe("reading a project's log", () => {
  test("asks for the lines of one release", async () => {
    const heard: [string, RequestInit?][] = [];

    const outcome = await requestProjectLog(
      SHOP,
      { log: "deploy", release: "2" },
      answering(Response.json(LOG), heard)
    );

    expect(outcome).toEqual({ ok: true, value: LOG });
    expect(heard[0]?.[0]).toBe(
      "/api/machines/edge-7/project-log?log=deploy&lines=200&project=shop&release=2"
    );
  });

  test("names no release for the one that is live", async () => {
    const heard: [string, RequestInit?][] = [];

    await requestProjectLog(
      SHOP,
      { log: "app", release: null },
      answering(Response.json(LOG), heard)
    );

    expect(heard[0]?.[0]).not.toContain("release");
  });

  test("says when the machine gave none", async () => {
    expect(
      await requestProjectLog(
        SHOP,
        { log: "app", release: null },
        answering(new Response("<html>"))
      )
    ).toMatchObject({ message: "edge-7 gave no log for shop.", ok: false });
  });
});

const SPEC = {
  data: [],
  domains: ["shop.example.com"],
  health: "/healthz",
  https: true,
  name: "shop",
  port: 3000,
  source: { image: "ghcr.io/example/shop:1", kind: "image" },
} satisfies ProjectSpec;

describe("setting a project up", () => {
  test("sends the whole project, and answers with the release", async () => {
    const heard: [string, RequestInit?][] = [];

    const outcome = await requestProject(
      "edge-7",
      SPEC,
      answering(
        Response.json({ project: "shop", release: "1" }, { status: 202 }),
        heard
      )
    );

    expect(outcome).toEqual({ ok: true, value: "1" });
    expect(heard).toHaveLength(1);
    expect(heard[0]?.[0]).toBe("/api/machines/edge-7/project");
    expect(heard[0]?.[1]?.body).toBe(JSON.stringify(SPEC));
  });

  test("says what the machine refused it for", async () => {
    const error = "Another project has that domain already.";

    expect(
      await requestProject(
        "edge-7",
        SPEC,
        answering(Response.json({ error }, { status: 409 }))
      )
    ).toEqual({ message: error, ok: false, signedOut: false });
  });
});

describe("removing a project", () => {
  test("names it in the address", async () => {
    const heard: [string, RequestInit?][] = [];

    expect(
      await requestRemoval(
        SHOP,
        answering(Response.json({ removed: "shop" }), heard)
      )
    ).toEqual({ ok: true, value: "shop" });
    expect(heard[0]?.[0]).toBe("/api/machines/edge-7/project?project=shop");
    expect(heard[0]?.[1]?.method).toBe("DELETE");
  });

  test("says it may be gone when no answer came in time", async () => {
    expect(await requestRemoval(SHOP, timedOut)).toEqual({
      message:
        "The hub did not answer in time, and edge-7 may have removed the project. It leaves this page once it is gone.",
      ok: false,
      signedOut: false,
    });
  });
});

const SEAL_TO = createECDH("prime256v1").generateKeys("base64url");
const HOLDER = { machine: "edge-7", name: "shop", sealTo: SEAL_TO };

describe("a project's secrets", () => {
  test("leave the page sealed, and never as they were typed", async () => {
    const heard: [string, RequestInit?][] = [];

    const outcome = await requestSecret(
      HOLDER,
      "API_KEY",
      "made-up-value",
      answering(Response.json({ name: "API_KEY", project: "shop" }), heard)
    );

    expect(outcome).toEqual({ ok: true, value: "API_KEY" });
    expect(heard[0]?.[0]).toBe("/api/machines/edge-7/project-secret");
    expect(heard[0]?.[1]?.body).toMatch(
      /^\{"name":"API_KEY","project":"shop","sealed":"B[A-Za-z0-9_-]{123,}"\}$/u
    );
    expect(JSON.stringify(heard)).not.toContain("made-up-value");
  });

  test("are removed with no value at all", async () => {
    const heard: [string, RequestInit?][] = [];

    await requestSecret(
      HOLDER,
      "API_KEY",
      null,
      answering(Response.json({ name: "API_KEY", project: "shop" }), heard)
    );

    expect(heard[0]?.[1]?.body).toBe(
      JSON.stringify({ name: "API_KEY", project: "shop", sealed: null })
    );
  });

  test("are not sent when the machine's key is none", async () => {
    const heard: [string, RequestInit?][] = [];

    expect(
      await requestSecret(
        { ...HOLDER, sealTo: "none" },
        "API_KEY",
        "made-up-value",
        answering(Response.json({}), heard)
      )
    ).toEqual({
      message: "This page could not seal it to edge-7's key.",
      ok: false,
      signedOut: false,
    });
    expect(heard).toEqual([]);
  });
});

describe("several secrets", () => {
  const SECRETS = ["ONE", "TWO", "THREE"].map((name) => ({
    name,
    value: "made-up-value",
  }));

  test("are written one after another", async () => {
    const heard: [string, RequestInit?][] = [];

    expect(
      await requestSecrets(
        HOLDER,
        SECRETS,
        answering(Response.json({ name: "ONE", project: "shop" }), heard)
      )
    ).toEqual({ lost: [], signedOut: false });
    expect(heard).toHaveLength(SECRETS.length);
  });

  test("are all tried when one is refused, and each refused one is named", async () => {
    let tried = 0;

    const outcome = await requestSecrets(HOLDER, SECRETS, () => {
      tried += 1;

      return tried === 2
        ? Response.json({ name: "TWO", project: "shop" })
        : Response.json({ error: `No ${tried}.` }, { status: 502 });
    });

    expect(tried).toBe(SECRETS.length);
    expect(outcome).toEqual({
      lost: [
        { name: "ONE", why: "No 1." },
        { name: "THREE", why: "No 3." },
      ],
      signedOut: false,
    });
  });

  test("are not sent on once the person is signed out, and all of those are named", async () => {
    const heard: [string, RequestInit?][] = [];

    const { lost, signedOut } = await requestSecrets(
      HOLDER,
      SECRETS,
      answering(Response.json({ error: "Sign in." }, { status: 401 }), heard)
    );

    expect(heard).toHaveLength(1);
    expect(signedOut).toBe(true);
    expect(lost.map(({ name }) => name)).toEqual(["ONE", "TWO", "THREE"]);
  });
});

test("a backup is asked for by the project's name", async () => {
  const heard: [string, RequestInit?][] = [];

  expect(
    await requestBackup(
      HOLDER,
      answering(Response.json({ backingUp: "shop" }, { status: 202 }), heard)
    )
  ).toEqual({ ok: true, value: "shop" });
  expect(heard[0]?.[0]).toBe("/api/machines/edge-7/backup-project");
  expect(heard[0]?.[1]?.body).toBe(JSON.stringify({ project: "shop" }));
});
