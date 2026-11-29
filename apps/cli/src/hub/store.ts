import path from "node:path";

import { Context, Effect, FileSystem, Layer, Schema } from "effect";
import type { Option } from "effect";

import { Locations } from "../migrate/locations.ts";

/** What the hub saves: its Cloudflare login, the tunnels it made, and its history. */
export type HubDocument = "cloudflare" | "tunnels" | "hub";

/** A document could not be written or deleted. The message names it and holds nothing from it. */
export class HubStoreFailed extends Schema.TaggedError<HubStoreFailed>()(
  "HubStoreFailed",
  { message: Schema.String }
) {}

const OWNER_MODE = 0o600;

const OWNER_ONLY: Readonly<Record<HubDocument, boolean>> = {
  cloudflare: true,
  tunnels: false,
  hub: false,
};

export class HubStore extends Context.Service<
  HubStore,
  {
    /** The document, or none when there is none or it cannot be read. */
    readonly get: (key: HubDocument) => Effect.Effect<Option.Option<string>>;
    /** Replaces the document whole, so no reader ever sees half of one. */
    readonly put: (
      key: HubDocument,
      text: string
    ) => Effect.Effect<void, HubStoreFailed>;
    /** Deletes the document. Whether there was one to delete. */
    readonly remove: (
      key: HubDocument
    ) => Effect.Effect<boolean, HubStoreFailed>;
  }
>()("devbox/hub/HubStore") {
  /** Each document as a JSON file under ~/.local/state/devbox. */
  static readonly layer = Layer.effect(
    HubStore,
    Effect.gen(function* () {
      const fs = yield* FileSystem.FileSystem;
      const { home } = yield* Locations;
      const dir = path.join(home, ".local", "state", "devbox");
      const fileOf = (key: HubDocument) => path.join(dir, `${key}.json`);

      return {
        get: (key) => fs.readFileString(fileOf(key)).pipe(Effect.option),
        put: (key, text) => {
          const file = fileOf(key);
          const temporary = `${file}.tmp`;
          const owned = OWNER_ONLY[key];

          return Effect.gen(function* () {
            yield* fs.makeDirectory(dir, { recursive: true });
            yield* fs.remove(temporary, { force: true });
            yield* fs.writeFileString(
              temporary,
              text,
              owned ? { flag: "wx", mode: OWNER_MODE } : { flag: "wx" }
            );

            if (owned) {
              yield* fs.chmod(temporary, OWNER_MODE);
            }

            yield* fs.rename(temporary, file);
          }).pipe(
            Effect.mapError(
              () => new HubStoreFailed({ message: `cannot write ${file}` })
            )
          );
        },
        remove: (key) => {
          const file = fileOf(key);

          return Effect.gen(function* () {
            if (
              !(yield* fs.exists(file).pipe(Effect.orElseSucceed(() => false)))
            ) {
              return false;
            }

            yield* fs
              .remove(file)
              .pipe(
                Effect.mapError(
                  () => new HubStoreFailed({ message: `cannot delete ${file}` })
                )
              );

            return true;
          });
        },
      };
    })
  );
}
