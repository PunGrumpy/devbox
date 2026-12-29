import { BunServices } from "@effect/platform-bun";
import { Effect } from "effect";

import { hubSecrets } from "../../src/hub/secrets.ts";

const APART_MS = 10;

const [at = "0", ...homes] = Bun.argv.slice(2);

const waitUntil = (ms: number) => {
  while (performance.timeOrigin + performance.now() < ms) {
    // WARNING: a sleep wakes at a time of its own, and the others would have the key by then.
  }
};

const takeKeys = Effect.forEach(homes, (home, i) =>
  Effect.sync(() => {
    waitUntil(Number(at) + i * APART_MS);
  }).pipe(
    Effect.andThen(hubSecrets(home)),
    Effect.match({
      onFailure: ({ message }) => message,
      onSuccess: ({ key }) => key,
    })
  )
);

process.stdout.write(
  JSON.stringify(
    await Effect.runPromise(takeKeys.pipe(Effect.provide(BunServices.layer)))
  )
);
