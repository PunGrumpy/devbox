import type { Http } from "@devbox/machine/http.ts";
import { Effect, Option } from "effect";

import { SPOKE_ACTIONS } from "./act.ts";
import { tellSpoke } from "./ask.ts";
import { tell } from "./relay.ts";
import type { Calls, Line, Signer } from "./relay.ts";
import type { HubSecrets } from "./secrets.ts";
import type { GivingHub } from "./setup-give.ts";

const { timeoutMs } = SPOKE_ACTIONS.copy;

/** Sends a machine a copy over the socket it holds to the hub, or nothing for a hub without a key. */
export const overSocket = (
  calls: () => Calls,
  linesOf: (name: string) => readonly Line[],
  signer: Signer | null,
  now: () => number
) =>
  (({ name }, fields, isStill) =>
    signer === null
      ? Effect.succeed({ sent: false, answered: Option.none() })
      : Effect.map(
          Effect.promise(
            async () =>
              await tell(
                calls(),
                linesOf,
                { fields, isStill, name, signer, timeoutMs, action: "copy" },
                now
              )
          ),
          (told) =>
            told.kind === "answered"
              ? { sent: true, answered: told.answer }
              : { sent: told.sent, answered: Option.none() }
        )) satisfies GivingHub<never>["send"];

/** Sends a machine a copy over HTTP, to where its spoke listens. */
export const toSpoke = (secrets: HubSecrets, spokePort: number) =>
  ((machine, fields, isStill) =>
    tellSpoke(
      machine,
      "copy",
      fields,
      secrets,
      spokePort,
      timeoutMs,
      isStill
    )) satisfies GivingHub<Http>["send"];
