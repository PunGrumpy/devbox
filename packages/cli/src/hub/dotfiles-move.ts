import { readManifest } from "@devbox/machine/dotfiles.ts";
import type { DotLists } from "@devbox/machine/dotfiles.ts";
import { Effect, Option } from "effect";

import { versionName } from "./dotfiles-store.ts";
import type { Dotfiles } from "./dotfiles-store.ts";

export const NO_LISTS: DotLists = { agents: [], skills: [], tools: [] };

const listsOf = (dotfiles: Dotfiles, id: string, n: number) =>
  Effect.gen(function* () {
    const sealed = yield* Effect.try(() => dotfiles.manifest(id, n));

    if (Option.isNone(dotfiles.sealer) || Option.isNone(sealed)) {
      return null;
    }

    const { open } = dotfiles.sealer.value;

    const text = yield* Effect.promise(
      async () => await open(versionName(id, n), sealed.value)
    );

    return Option.getOrNull(Option.map(text, readManifest));
  });

/**
 * Puts the agents, skills and tools of each set's newest version in the list of its setup, once, since
 * a version holds files alone from then on. A set this hub cannot open now keeps its own until it can.
 * Everything that reads or writes a set or a setup asks for this first.
 */
export const movedLists = (dotfiles: Dotfiles) =>
  Effect.gen(function* () {
    for (const id of yield* Effect.try(dotfiles.unmoved)) {
      const newest = yield* Effect.try(() => dotfiles.newest(id));

      if (Option.isSome(newest)) {
        const { at, by, n } = newest.value;
        const lists = yield* listsOf(dotfiles, id, n);

        if (lists !== null) {
          yield* Effect.try(() => {
            dotfiles.move(id, lists, { at, by });
          });
        }
      }
    }
  });
