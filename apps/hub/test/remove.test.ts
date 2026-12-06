import { describe, expect, test } from "bun:test";

import {
  eligibleActions,
  leaveCommand,
  removalOf,
  removalSentence,
  requestAction,
} from "@/lib/actions";
import type { Machine } from "@/lib/machines";

const KEY = "made-up-hub-key-0123456789abcdefghijklmnopq";

const base: Machine = {
  apps: [],
  devbox: null,
  here: false,
  rex: null,
  kind: "computer",
  name: "edge-7",
  spoke: "trusted",
  state: "online",
  t3: null,
  tailscale: null,
  chosen: null,
  installed: null,
  runs: null,
  tunnel: null,
  units: null,
  vitals: null,
};

const machineWith = (over: Partial<Machine>) => ({ ...base, ...over });

describe("how a machine comes off the hub", () => {
  test("a machine that trusts the hub and is not public can be removed", () => {
    expect(removalOf(base, false)).toBe("remove");
    expect(removalOf(base, true)).toBe("remove");
  });

  test("a public machine must be unpublished first", () => {
    const published = machineWith({
      tunnel: { url: "https://t3-edge-7.example.com" },
    });

    expect(removalOf(published, true)).toBe("unpublish");
    expect(removalSentence("unpublish", "edge-7")).toBe(
      "edge-7 is public. Unpublish it first, then remove it."
    );
  });

  test("a hub on Cloudflare forgets a machine that does not take its requests", () => {
    expect(removalOf(machineWith({ spoke: "untrusted" }), true)).toBe("forget");
    expect(removalOf(machineWith({ spoke: null }), true)).toBe("forget");
  });

  test("a hub on a machine says what to run on one with no spoke, and offers nothing for one that does not trust it", () => {
    expect(removalOf(machineWith({ spoke: null }), false)).toBe("command");
    expect(removalOf(machineWith({ spoke: "untrusted" }), false)).toBeNull();
  });

  test("removing is never offered beside update, pair or publish", () => {
    expect(eligibleActions(base, null, null)).not.toContain("remove");
    expect(eligibleActions(base, null, null)).not.toContain("forget");
  });

  test("the command names the key, and the hub's address when it is on Cloudflare", () => {
    expect(leaveCommand(KEY, null)).toBe(`devbox leave --trust=${KEY}`);
    expect(leaveCommand(KEY, "https://hub.example.com")).toBe(
      `devbox leave --trust=${KEY} --hub-url https://hub.example.com`
    );
  });
});

const answering = (status: number, error: string) => () =>
  Response.json({ error }, { status });

describe("asking the hub", () => {
  test("remove posts a leave and says the machine left", async () => {
    let seen = "";
    let method: string | undefined;

    const result = await requestAction("remove", "edge-7", (url, init) => {
      seen = url;
      ({ method } = init ?? {});

      return Response.json({ left: true, run: null }, { status: 200 });
    });

    expect(seen).toBe("/api/machines/edge-7/leave");
    expect(method).toBe("POST");
    expect(result).toMatchObject({
      ok: true,
      message: "edge-7 left this hub.",
    });
  });

  test("a leave the machine does not take says why, in the hub's words", async () => {
    expect(
      await requestAction(
        "remove",
        "edge-7",
        answering(
          409,
          "edge-7 is public at https://t3-edge-7.example.com. Unpublish it first, then remove it."
        )
      )
    ).toMatchObject({
      ok: false,
      message:
        "edge-7 is public at https://t3-edge-7.example.com. Unpublish it first, then remove it.",
    });
    expect(
      await requestAction(
        "remove",
        "edge-7",
        answering(504, "edge-7 did not answer in time. Try again.")
      )
    ).toMatchObject({
      ok: false,
      message: "edge-7 did not answer in time. Try again.",
    });
  });

  test("forget deletes the machine on the hub and says so", async () => {
    let seen = "";
    let method: string | undefined;

    const result = await requestAction("forget", "edge-7", (url, init) => {
      seen = url;
      ({ method } = init ?? {});

      return new Response(null, { status: 204 });
    });

    expect(seen).toBe("/api/machines/edge-7");
    expect(method).toBe("DELETE");
    expect(result).toMatchObject({
      ok: true,
      message: "The hub forgot edge-7.",
    });
  });
});
