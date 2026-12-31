import { Effect } from "effect";

import type { Giver } from "../../src/hub/setup-give.ts";

/** Gives no machine anything, for a hub whose setups a test leaves alone. */
export const NO_GIVER = {
  look: () => Effect.succeed({ kind: "nothing" }),
  lacks: () => [],
} as const satisfies Giver<never>;
