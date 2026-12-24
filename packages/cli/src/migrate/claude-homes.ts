import path from "node:path";

import { Locations } from "@devbox/machine/locations.ts";
import { absolutePath } from "@devbox/machine/paths.ts";
import type { AbsolutePath } from "@devbox/machine/paths.ts";
import {
  Context,
  Effect,
  FileSystem,
  Layer,
  Option,
  Predicate,
  Schema,
} from "effect";

export interface ClaudeHome {
  readonly instances: readonly string[];
  readonly enabled: boolean;
  readonly path: AbsolutePath;
}

export class SettingsUnreadable extends Schema.TaggedError<SettingsUnreadable>()(
  "SettingsUnreadable",
  {
    file: Schema.String,
    reason: Schema.String,
  }
) {
  override get message() {
    return `cannot read ${this.file}: ${this.reason}`;
  }
  get hint() {
    return "fix it first; nothing was changed. The Claude homes come from this file";
  }
}

export const CLAUDE_DRIVER = "claudeAgent";

const Settings = Schema.fromJsonString(
  Schema.Struct({
    providerInstances: Schema.optional(
      Schema.Record(Schema.String, Schema.Unknown)
    ),
  })
);

const ClaudeInstance = Schema.Struct({
  driver: Schema.Literal(CLAUDE_DRIVER),
  enabled: Schema.optional(Schema.Unknown),
  config: Schema.optional(Schema.Unknown),
});

export class ClaudeHomes extends Context.Service<
  ClaudeHomes,
  {
    readonly list: Effect.Effect<readonly ClaudeHome[], SettingsUnreadable>;
    readonly defaultHome: AbsolutePath;
    readonly configDirElsewhere: Option.Option<AbsolutePath>;
  }
>()("devbox/migrate/ClaudeHomes") {
  static readonly layer = (override: Option.Option<string>) =>
    Layer.effect(
      ClaudeHomes,
      Effect.gen(function* () {
        const { home, settingsFile, claudeConfigDir } = yield* Locations;
        const fs = yield* FileSystem.FileSystem;

        const defaultHome = Option.match(override, {
          onNone: () => absolutePath(path.join(home, ".claude")),
          onSome: (dir) => absolutePath(dir),
        });

        const expandHome = (value: string) => {
          if (value === "~") {
            return home;
          }

          if (/^~[\\/]/u.test(value)) {
            return path.join(home, value.slice(2));
          }

          return value;
        };

        const realOrSelf = (dir: AbsolutePath) =>
          fs.realPath(dir).pipe(Effect.orElseSucceed(() => dir));

        const list = Effect.gen(function* () {
          const written = yield* fs
            .exists(settingsFile)
            .pipe(Effect.orElseSucceed(() => false));

          const settings = yield* (
            written ? fs.readFileString(settingsFile) : Effect.succeed("{}")
          ).pipe(
            Effect.flatMap(Schema.decodeUnknownEffect(Settings)),
            Effect.mapError(
              (error) =>
                new SettingsUnreadable({
                  file: settingsFile,
                  reason: error.message,
                })
            )
          );

          // WARNING: T3 Code runs this instance even when settings.json does not name it.
          const instances = {
            [CLAUDE_DRIVER]: { driver: CLAUDE_DRIVER },
            ...settings.providerInstances,
          };

          const homes = new Map<
            string,
            { instances: string[]; enabled: boolean; path: AbsolutePath }
          >();

          for (const [id, raw] of Object.entries(instances)) {
            const instance = Schema.decodeUnknownOption(ClaudeInstance)(raw);

            if (Option.isNone(instance)) {
              continue;
            }

            const { config, enabled } = instance.value;

            const configured =
              Predicate.hasProperty(config, "homePath") &&
              Predicate.isString(config.homePath)
                ? config.homePath.trim()
                : "";

            const dir = configured
              ? absolutePath(expandHome(configured))
              : defaultHome;

            const key = yield* realOrSelf(dir);
            const known = homes.get(key);

            if (known) {
              known.instances.push(id);
              known.enabled ||= enabled !== false;
            } else {
              homes.set(key, {
                instances: [id],
                enabled: enabled !== false,
                path: dir,
              });
            }
          }

          return [...homes.values()];
        });

        return {
          list,
          defaultHome,
          configDirElsewhere: Option.filter(
            claudeConfigDir,
            (dir) => dir !== defaultHome
          ),
        };
      })
    );
}
