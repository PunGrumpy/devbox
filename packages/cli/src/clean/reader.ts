import type { CleanReader } from "@devbox/daemon/clean.ts";
import { Host } from "@devbox/machine/host.ts";
import { Effect, Option, Result } from "effect";

import { linesAsked, pageOf } from "./list.ts";
import { savedList, storageNow } from "./look.ts";
import { ownIn } from "./places.ts";

export const cleanReader: CleanReader = {
  now: (home) =>
    Effect.gen(function* () {
      const { platform } = yield* Host;

      return platform === "linux"
        ? Option.some(yield* storageNow(yield* ownIn(home)))
        : Option.none();
    }),
  page: (home, from) =>
    Effect.map(ownIn(home), (own) =>
      Option.map(Option.fromNullOr(savedList(own)), (list) =>
        pageOf(list, from)
      )
    ),
  unfit: (home, named) =>
    Effect.map(ownIn(home), (own) =>
      Result.getFailure(linesAsked(savedList(own), named))
    ),
};
