import { describe, expect, test } from "bun:test";

import { Effect } from "effect";

import { Host } from "../src/machine/host.ts";

const answers = async (port: number, address: string) =>
  await Effect.runPromise(
    Effect.gen(function* () {
      const host = yield* Host;

      return yield* host.answers(port, address);
    }).pipe(Effect.provide(Host.layer))
  );

const listen = (hostname: string) => {
  try {
    return Bun.serve({ hostname, port: 0, fetch: () => new Response("ok") });
  } catch {
    return null;
  }
};

describe("Host.answers", () => {
  test("probes the address it is given, not loopback", async () => {
    const server = listen("127.0.0.1");

    if (server === null || server.port === undefined) {
      throw new Error("expected server listening on 127.0.0.1");
    }

    const { port } = server;

    try {
      expect(await answers(port, "127.0.0.1")).toBe(true);
      expect(await answers(port, "127.0.0.2")).toBe(false);
    } finally {
      await server.stop(true);
    }
  });

  test("puts an IPv6 address in brackets", async () => {
    const server = listen("::1");

    if (server === null) {
      return;
    }

    const { port } = server;

    if (port === undefined) {
      throw new Error("expected listening port on ::1");
    }

    try {
      expect(await answers(port, "::1")).toBe(true);
    } finally {
      await server.stop(true);
    }
  });
});

const host = async <A>(use: (h: Host["Service"]) => Effect.Effect<A>) =>
  await Effect.runPromise(
    Effect.gen(function* () {
      return yield* use(yield* Host);
    }).pipe(Effect.provide(Host.layer))
  );

describe("Host.vitals", () => {
  test("reads this machine", async () => {
    const v = await host((h) => h.vitals("/"));
    expect(v.load).toBeGreaterThanOrEqual(0);
    expect(v.memory.used).toBeLessThanOrEqual(v.memory.total);
    expect(v.memory.total).toBeGreaterThan(0);
    expect(v.disk.used).toBeLessThanOrEqual(v.disk.total);
    expect(v.disk.total).toBeGreaterThan(0);
  });
});
