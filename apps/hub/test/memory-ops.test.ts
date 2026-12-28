import { describe, expect, test } from "bun:test";

import { z } from "zod";

import { EMPTY_PLACE, placeFor } from "@/lib/backup-place";
import {
  requestMemoryRestore,
  requestMemoryBackup,
  requestTurnOff,
  requestTurnOn,
} from "@/lib/memory-ops";

import { hub, late } from "./support/asks";

const WORDS = "made-up words";

const PLACE = placeFor(
  {
    ...EMPTY_PLACE,
    account: "0123456789abcdef0123456789abcdef",
    bucket: "agent-backup",
    keyId: "made-up-id",
    secret: "made-up-secret",
  },
  WORDS,
  "edge-7"
);

const pairOf = async () => {
  const pair = await crypto.subtle.generateKey(
    { name: "ECDH", namedCurve: "P-256" },
    true,
    ["deriveBits"]
  );

  return new Uint8Array(
    await crypto.subtle.exportKey("raw", pair.publicKey)
  ).toBase64({ alphabet: "base64url", omitPadding: true });
};

const accepted = (run: string) =>
  Response.json({ run, asked: true }, { status: 202 });

const AT = "/api/machines/edge-7/backup-memory";

const sentSchema = z.tuple([z.string(), z.string(), z.string()]);

describe("turning backups on", () => {
  test("seals where they go, so that nothing sent says any of it", async () => {
    const { asked, request } = hub(accepted("r-1"));

    const outcome = await requestTurnOn(
      { name: "edge-7", sealTo: await pairOf() },
      PLACE,
      request
    );

    const [method, url, body] = sentSchema.parse(asked[0]);

    expect(outcome).toEqual({ ok: true, value: "r-1" });
    expect(asked).toHaveLength(1);
    expect([method, url]).toEqual(["POST", AT]);
    expect(body).toMatch(
      /^\{"act":"turn-on","settings":"B[A-Za-z0-9_-]{123,2699}"\}$/u
    );

    for (const value of Object.values(PLACE)) {
      expect(`${url}${body}`).not.toContain(
        value === "edge-7" ? '"edge-7"' : value
      );
    }
  });

  test("again, where the settings are kept, sends none", async () => {
    const { asked, request } = hub(accepted("r-2"));

    await requestTurnOn({ name: "edge-7" }, null, request);

    expect(asked).toEqual([["POST", AT, '{"act":"turn-on"}']]);
  });

  test.each([undefined, "not-a-key"])(
    "asks nothing where the machine's key is %s",
    async (sealTo) => {
      const { asked, request } = hub(accepted("r-3"));

      const outcome = await requestTurnOn(
        { name: "edge-7", sealTo },
        PLACE,
        request
      );

      expect(outcome.ok).toBe(false);
      expect(asked).toEqual([]);
    }
  );
});

describe("the other asks", () => {
  test("each send what they name and nothing more", async () => {
    const { asked, request } = hub(accepted("r-4"));
    const off = hub(Response.json({ asked: true }));

    expect([
      await requestMemoryBackup("edge-7", request),
      await requestMemoryRestore("edge-7", "1a2b3c4d", request),
      await requestTurnOff("edge-7", off.request),
    ]).toEqual([
      { ok: true, value: "edge-7" },
      { ok: true, value: "r-4" },
      { ok: true, value: "edge-7" },
    ]);
    expect([...asked, ...off.asked]).toEqual([
      ["POST", AT, '{"act":"run"}'],
      ["POST", AT, '{"act":"restore","snapshot":"1a2b3c4d"}'],
      ["POST", AT, '{"act":"turn-off"}'],
    ]);
  });

  test("say the hub's own words when it refuses, and what may have been done when none came", async () => {
    const { request } = hub(
      Response.json({ error: "edge-7 has no backups set up." }, { status: 409 })
    );

    expect(await requestTurnOff("edge-7", request)).toEqual({
      message: "edge-7 has no backups set up.",
      ok: false,
      signedOut: false,
    });

    const waited = await requestTurnOn({ name: "edge-7" }, null, late);

    expect(waited.ok ? "" : waited.message).toContain(
      "edge-7 may have started"
    );
  });
});
