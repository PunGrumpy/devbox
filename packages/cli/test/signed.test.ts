import { describe, expect, test } from "bun:test";
import { generateKeyPairSync, sign } from "node:crypto";

import {
  fingerprint,
  handOut,
  KEY_HEADER,
  SIGNATURE_HEADER,
  newChallenges,
  PublicKey,
  publicKeyOf,
  signRequest,
  verifyRequest,
  WINDOW_MS,
} from "@devbox/machine/signed.ts";
import type { Challenges } from "@devbox/machine/signed.ts";
import { Schema } from "effect";

const hub = generateKeyPairSync("ed25519").privateKey;
const other = generateKeyPairSync("ed25519").privateKey;
const KEY = publicKeyOf(hub);
const NOW = Date.parse("2026-11-27T12:00:00.000Z");
const challenges = newChallenges();
const NONCE = handOut(challenges, NOW);

const moment = (wall: number, steady = wall) => ({ wall, steady });

const request = (
  signed = signRequest(hub, new Date(NOW), NONCE, "update")
) => ({
  body: signed.body,
  key: signed.headers["x-devbox-key"],
  signature: signed.headers["x-devbox-signature"],
});

interface Request {
  body: string;
  key?: string;
  signature?: string;
}

interface BadBodyRest {
  do?: string | number;
}

const isValidPublicKey = (text: string) => Schema.is(PublicKey)(text);

const verdict = (
  r: Request,
  asked: Challenges = challenges,
  now = moment(NOW)
) =>
  verifyRequest(
    { body: r.body, key: r.key, signature: r.signature },
    [KEY],
    now,
    asked
  );

describe("a signed request", () => {
  test("names the key by the base64url SHA-256 of its raw bytes", () => {
    const r = request();
    expect(r.body).toBe(
      `{"at":"2026-11-27T12:00:00.000Z","nonce":"${NONCE}","do":"update"}`
    );
    expect(r.key).toBe(fingerprint(KEY));
    expect(r.key).toBe(
      new Bun.CryptoHasher("sha256")
        .update(Buffer.from(KEY, "base64url"))
        .digest("base64url")
    );
    expect(KEY).toHaveLength(43);
  });

  test("is taken once when its nonce is one the spoke handed out, and says what it asks for", () => {
    const first = verdict(request());
    expect(first.ok).toBe(true);

    if (!first.ok) {
      return;
    }

    expect(first.do).toBe("update");
    expect(verdict(request(), first.challenges)).toEqual({
      ok: false,
      why: "this spoke did not hand out that nonce, or already took it",
    });
  });

  test("is refused, though signed by a trusted hub, when this spoke never handed out its nonce", () => {
    expect(verdict(request(), newChallenges())).toEqual({
      ok: false,
      why: "this spoke did not hand out that nonce, or already took it",
    });

    const madeUp = signRequest(
      hub,
      new Date(NOW),
      "nonce-0123456789abcdef",
      "update"
    );

    expect(verdict(request(madeUp)).ok).toBe(false);
  });

  test("is refused when the spoke handed out its nonce longer ago than the window", () => {
    expect(
      verdict(request(), challenges, moment(NOW, NOW + WINDOW_MS + 1))
    ).toEqual({
      ok: false,
      why: "the challenge is too old",
    });
    expect(
      verdict(request(), challenges, moment(NOW, NOW + WINDOW_MS)).ok
    ).toBe(true);
  });

  test("is taken at the edge of the window, on either side", () => {
    expect(
      verdict(request(), challenges, moment(NOW + WINDOW_MS, NOW)).ok
    ).toBe(true);
    expect(
      verdict(request(), challenges, moment(NOW - WINDOW_MS, NOW)).ok
    ).toBe(true);
  });

  test("is refused when signed by a key the spoke does not trust", () => {
    expect(
      verdict(request(signRequest(other, new Date(NOW), NONCE, "update")))
    ).toEqual({
      ok: false,
      why: "this spoke does not trust that key",
    });
  });

  test("is refused when another key's signature is sent under the trusted key's name", () => {
    const forged = {
      ...request(signRequest(other, new Date(NOW), NONCE, "update")),
      key: fingerprint(KEY),
    };

    expect(verdict(forged)).toEqual({
      ok: false,
      why: "the signature does not match",
    });
  });

  test("is refused when its body was changed after signing", () => {
    const r = request();
    expect(
      verdict({ ...r, body: r.body.replace("12:00:00", "12:00:01") })
    ).toEqual({
      ok: false,
      why: "the signature does not match",
    });
    expect(verdict({ ...r, body: `${r.body} ` }).ok).toBe(false);
  });

  test("signed for an update, cannot be sent as a pairing request, because the action is signed", () => {
    const r = request();

    const asPair = {
      ...r,
      body: r.body.replace('"do":"update"', '"do":"pair"'),
    };

    expect(asPair.body).toContain('"do":"pair"');
    expect(verdict(asPair)).toEqual({
      ok: false,
      why: "the signature does not match",
    });
  });

  test("says what it asks for, a name the spoke has yet to look up", () => {
    const pair = verdict(
      request(signRequest(hub, new Date(NOW), NONCE, "pair"))
    );

    expect(pair.ok && pair.do).toBe("pair");
  });

  test("is refused without a signature, or with one that is not base64url", () => {
    const r = request();
    expect(verdict({ body: r.body, key: r.key }).ok).toBe(false);
    expect(verdict({ ...r, signature: "!!!" }).ok).toBe(false);
    expect(verdict({ body: r.body, signature: r.signature }).ok).toBe(false);
  });

  test("is refused once it is older or newer than the window", () => {
    const stale = {
      ok: false,
      why: "the request is too old or too new",
    } as const;

    expect(
      verdict(request(), challenges, moment(NOW + WINDOW_MS + 1, NOW))
    ).toEqual(stale);
    expect(
      verdict(request(), challenges, moment(NOW - WINDOW_MS - 1, NOW))
    ).toEqual(stale);
  });

  test("is refused when it names no time, a nonce that is too short, or nothing to do", () => {
    const bad = (at: string, nonce: string, rest?: BadBodyRest) => {
      const signed = signRequest(hub, new Date(NOW), NONCE, "update");
      const body = JSON.stringify({ at, nonce, ...(rest ?? { do: "update" }) });
      const signature = sign(null, Buffer.from(body), hub);

      return verdict({
        body,
        key: signed.headers["x-devbox-key"],
        signature: signature.toString("base64url"),
      });
    };

    expect(bad("yesterday", NONCE)).toEqual({
      ok: false,
      why: "the request is too old or too new",
    });

    const malformed = {
      ok: false,
      why: "the body is not a signed request",
    } as const;

    expect(bad(new Date(NOW).toISOString(), "short")).toEqual(malformed);
    expect(bad(new Date(NOW).toISOString(), NONCE, {})).toEqual(malformed);
    expect(bad(new Date(NOW).toISOString(), NONCE, { do: 7 })).toEqual(
      malformed
    );
  });
});

const answering = (nonce: string, now: number) =>
  request(signRequest(hub, new Date(now), nonce, "update"));

describe("the challenges a spoke hands out", () => {
  test("are each taken while a minute has not passed, however many were handed out since", () => {
    for (let n = 0; n < 1000; n += 1) {
      handOut(challenges, NOW);
    }

    expect(verdict(request()).ok).toBe(true);
  });

  test("a request taken once is refused after the clock is set ahead and back", () => {
    const first = verdict(request());

    if (!first.ok) {
      throw new Error(first.why);
    }

    const ahead = NOW + 10 * WINDOW_MS;

    const second = verdict(
      answering(handOut(challenges, NOW + 1), ahead),
      first.challenges,
      moment(ahead, NOW + 1)
    );

    if (!second.ok) {
      throw new Error(second.why);
    }

    expect(verdict(request(), second.challenges, moment(NOW, NOW + 2)).ok).toBe(
      false
    );
  });

  test("that were taken are forgotten once they are too old to be taken again", () => {
    const first = verdict(request());

    if (!first.ok) {
      throw new Error(first.why);
    }

    const later = NOW + WINDOW_MS + 1;
    const nonce = handOut(challenges, later);

    const second = verdict(
      answering(nonce, later),
      first.challenges,
      moment(later)
    );

    expect(second.ok && [...second.challenges.taken.keys()]).toEqual([nonce]);
  });
});

describe("a hub key on the command line", () => {
  test("is the 32 raw bytes of an Ed25519 key in base64url", () => {
    expect(isValidPublicKey(KEY)).toBe(true);
    expect(isValidPublicKey(`${KEY}=`)).toBe(false);
    expect(isValidPublicKey(KEY.slice(1))).toBe(false);
    expect(isValidPublicKey(Buffer.alloc(32).toString("base64"))).toBe(false);
    expect(isValidPublicKey("--hub")).toBe(false);
  });
});

describe("a signed action", () => {
  test("carries the fields an action needs inside the signed bytes", () => {
    const signed = signRequest(hub, new Date(NOW), NONCE, "tunnel", {
      token: "run-token",
      url: "https://t3-edge-7.example.com",
    });

    const taken = verifyRequest(
      {
        body: signed.body,
        key: signed.headers[KEY_HEADER],
        signature: signed.headers[SIGNATURE_HEADER],
      },
      [KEY],
      moment(NOW),
      challenges
    );

    expect(taken).toMatchObject({
      ok: true,
      do: "tunnel",
      fields: { token: "run-token", url: "https://t3-edge-7.example.com" },
    });

    const changed = verifyRequest(
      {
        body: signed.body.replace("t3-edge-7", "t3-edge-8"),
        key: signed.headers[KEY_HEADER],
        signature: signed.headers[SIGNATURE_HEADER],
      },
      [KEY],
      moment(NOW),
      challenges
    );

    expect(changed).toEqual({ ok: false, why: "the signature does not match" });
  });
});
