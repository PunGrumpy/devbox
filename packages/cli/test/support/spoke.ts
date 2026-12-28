import { publicKeyOf, signRequest } from "@devbox/machine/signed.ts";
import type { Do, Fields, Signed } from "@devbox/machine/signed.ts";
import { SpokeAnswer } from "@devbox/machine/vitals.ts";
import { Effect, Schema } from "effect";

import { freePort } from "../../src/machine/proxy.ts";
import type { FakeMachine } from "./host.ts";
import { readJson } from "./json.ts";
import { dashedHubKey } from "./keys.ts";
import { start, waitForSpoke } from "./run.ts";

/** The private key of the hub that signs what `ask` asks. */
export const hubKey = dashedHubKey();

export const KEY = publicKeyOf(hubKey);

/** Starts `devbox spoke` with `flags` on a free port, and waits until it takes requests. */
export const startSpoke = async (
  m: FakeMachine,
  ...flags: readonly string[]
) => {
  const port = await Effect.runPromise(freePort);

  const spoke = start(
    { HOME: m.home },
    ["spoke", "--port", String(port), ...flags],
    { machine: m }
  );

  await waitForSpoke(spoke);

  return { spoke, base: `http://127.0.0.1:${port}` };
};

/** Starts a spoke that trusts the hub `ask` signs for. */
export const running = async (m: FakeMachine, ...flags: readonly string[]) =>
  await startSpoke(m, `--trust=${KEY}`, ...flags);

export const challenge = async (base: string) => {
  const response = await fetch(`${base}/api/challenge`);

  return readJson(
    Schema.Struct({ nonce: Schema.String }),
    await response.text()
  ).nonce;
};

export const signedFor = async (
  base: string,
  action: Do,
  fields: Fields = {}
) => signRequest(hubKey, new Date(), await challenge(base), action, fields);

export const send = async (base: string, signed: Signed) =>
  await fetch(`${base}/api/do`, {
    method: "POST",
    headers: { "content-type": "application/json", ...signed.headers },
    body: signed.body,
  });

/** Asks the spoke at `base` for `action`, as the hub it trusts does. */
export const ask = async (base: string, action: Do, fields: Fields = {}) =>
  await send(base, await signedFor(base, action, fields));

export const readAnswer = async (base: string) => {
  const response = await fetch(`${base}/api/spoke`);

  return Schema.decodeUnknownSync(SpokeAnswer)(await response.text());
};

/** What a spoke on `m` says of the machine. It runs for this one question. */
export const answerOf = async (m: FakeMachine) => {
  const { spoke, base } = await startSpoke(m);

  try {
    return await readAnswer(base);
  } finally {
    await spoke.stop();
  }
};
