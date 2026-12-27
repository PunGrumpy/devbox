import { describe, expect, test } from "bun:test";

import { z } from "zod";

import type { FetchLike } from "@/lib/auth";
import {
  requestConnect,
  requestDatabase,
  requestDatabaseRemoval,
  requestDisconnect,
  requestDump,
  requestRestore,
  requestUpdate,
} from "@/lib/database-ops";

const bodySchema = z.record(z.string(), z.unknown());

const DATABASE = { machine: "edge 7", name: "shop-db" };

const hubAnswering = (status: number, body: { error?: string } = {}) => {
  const heard: { address: string; body: string }[] = [];

  const request: FetchLike = async (url, init) => {
    const asked = new Request(`https://hub.example.com${url}`, init);

    heard.push({
      address: `${asked.method} ${url}`,
      body: await asked.text(),
    });

    return Response.json(body, { status });
  };

  return { heard, request };
};

const askedFor = ([first]: ReturnType<typeof hubAnswering>["heard"]) => ({
  address: first?.address,
  body: bodySchema.parse(JSON.parse(first?.body ?? "{}")),
});

describe("what the hub is asked to do to a database", () => {
  test("is to make an empty one", async () => {
    const { heard, request } = hubAnswering(202);

    expect(await requestDatabase(DATABASE, "18", request)).toEqual({
      ok: true,
      value: "shop-db",
    });
    expect(askedFor(heard)).toEqual({
      address: "POST /api/machines/edge%207/database",
      body: {
        act: "make",
        database: "shop-db",
        engine: "postgresql",
        version: "18",
      },
    });
  });

  test("is to connect a project under a name, and to replace a value only when told", async () => {
    const { heard, request } = hubAnswering(200);

    await requestConnect(
      DATABASE,
      { env: "DATABASE_URL", project: "shop", replace: false },
      request
    );

    expect(askedFor(heard).body).toEqual({
      act: "connect",
      database: "shop-db",
      env: "DATABASE_URL",
      project: "shop",
      replace: false,
    });
  });

  test("is to restore a dump into a new one, naming the projects to leave out only when there are any", async () => {
    const all = hubAnswering(202);
    const some = hubAnswering(202);
    const dump = { dump: "a1b2", from: "api-db", version: "19" } as const;

    await requestRestore(DATABASE, { ...dump, without: [] }, all.request);
    await requestRestore(
      DATABASE,
      { ...dump, without: ["docs"] },
      some.request
    );

    const body = {
      ...dump,
      act: "restore",
      database: "shop-db",
      engine: "postgresql",
    };

    expect(askedFor(all.heard)).toEqual({
      body,
      address: "POST /api/machines/edge%207/backup-database",
    });
    expect(askedFor(some.heard).body).toEqual({ ...body, without: ["docs"] });
  });

  test("is to remove one by its name in the address", async () => {
    const { heard, request } = hubAnswering(200);

    const { ok } = await requestDatabaseRemoval(DATABASE, request);

    expect(ok).toBe(true);
    expect(heard.map(({ address }) => address)).toEqual([
      "DELETE /api/machines/edge%207/database?database=shop-db",
    ]);
  });

  test("goes to the op that may do it", async () => {
    const { heard, request } = hubAnswering(202);

    await requestUpdate(DATABASE, request);
    await requestDisconnect(DATABASE, "shop", request);
    await requestDump(DATABASE, request);

    expect(heard.map(({ address }) => address)).toEqual([
      "POST /api/machines/edge%207/database",
      "POST /api/machines/edge%207/database",
      "POST /api/machines/edge%207/backup-database",
    ]);
  });
});

test("a machine that refuses is quoted", async () => {
  const error = "shop-db is on its way already.";
  const { request } = hubAnswering(409, { error });

  expect(await requestUpdate(DATABASE, request)).toEqual({
    message: error,
    ok: false,
    signedOut: false,
  });
});
