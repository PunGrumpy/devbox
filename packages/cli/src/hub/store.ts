import path from "node:path";

import { Locations } from "@devbox/machine/locations.ts";
import { Context, Effect, FileSystem, Layer, Option, Schema } from "effect";

import type { Kv } from "./enroll.ts";
import { NO_STORE_KEY } from "./sealed.ts";
import type { Sealer } from "./sealed.ts";

/** What the hub saves: its Cloudflare login, the tunnels it made, and its history. */
export type HubDocument = "cloudflare" | "tunnels" | "hub";

/** A document could not be written or deleted. The message names it and holds nothing from it. */
export class HubStoreFailed extends Schema.TaggedError<HubStoreFailed>()(
  "HubStoreFailed",
  { message: Schema.String }
) {}

const OWNER_MODE = 0o600;

const keyOf = (name: HubDocument) => `store:${name}`;

const SECRET: Readonly<Record<HubDocument, boolean>> = {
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
          const owned = SECRET[key];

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

  /**
   * Each document under `store:<name>` in a Durable Object's storage, a secret one sealed with
   * `sealer`. Without a sealer a secret document is never written, and reads as none.
   */
  static readonly inKv = (kv: Kv, sealer: Option.Option<Sealer>) =>
    Layer.succeed(HubStore, {
      get: (name) => {
        const text = Option.fromUndefinedOr(kv.get(keyOf(name)));

        if (!SECRET[name] || Option.isNone(text)) {
          return Effect.succeed(text);
        }

        return Option.match(sealer, {
          onNone: () => Effect.succeed(Option.none<string>()),
          onSome: (s) =>
            Effect.promise(async () => await s.open(name, text.value)),
        });
      },
      put: (name, text) => {
        if (!SECRET[name]) {
          return Effect.sync(() => {
            kv.put(keyOf(name), text);
          });
        }

        return Option.match(sealer, {
          onNone: () =>
            Effect.fail(new HubStoreFailed({ message: NO_STORE_KEY })),
          onSome: (s) =>
            Effect.promise(async () => await s.seal(name, text)).pipe(
              Effect.map((sealed) => {
                kv.put(keyOf(name), sealed);
              })
            ),
        });
      },
      remove: (name) =>
        Effect.sync(() => {
          const had = kv.get(keyOf(name)) !== undefined;
          kv.delete(keyOf(name));

          return had;
        }),
    });
}
