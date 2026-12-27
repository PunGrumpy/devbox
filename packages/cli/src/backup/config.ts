import path from "node:path";

import { backupPaths, parseEnv } from "@devbox/machine/backup.ts";
import type { AbsolutePath } from "@devbox/machine/paths.ts";
import { Effect, FileSystem } from "effect";

export const DEFAULT_SOURCES = `# <name> <path>. One line per agent. ~ is $HOME, $DATA is devbox up --data. Missing paths are skipped.
# Any other Claude home T3 Code uses is found at each run and needs no line.
claude       $DATA/.claude
claude-json  ~/.claude.json
t3           $DATA/.t3/userdata
codex        ~/.codex
gemini       ~/.gemini
grok         ~/.grok
cursor       ~/.cursor
opencode     ~/.local/share/opencode
opencode-cfg ~/.config/opencode
agents       $DATA/.agents
`;

export const DEFAULT_EXCLUDES = `$DEVBOX_DATA/.t3/userdata/logs
$DEVBOX_DATA/.t3/userdata/server-browser
$DEVBOX_DATA/.t3/userdata/antigravity-tmp
$DEVBOX_DATA/.claude/plugins/.trash
$DEVBOX_DATA/.claude/plugins/cache
$HOME/.codex/logs_*.sqlite*
node_modules
.cache
`;

export const envTemplate = (home: string) => `RESTIC_REPOSITORY=
RESTIC_PASSWORD_FILE=${path.join(home, ".config", "devbox", "backup", "restic-password")}
AWS_ACCESS_KEY_ID=
AWS_SECRET_ACCESS_KEY=
AWS_DEFAULT_REGION=auto
`;

export const resticRepositoryOf = (text: string) => {
  const { values, invalid } = parseEnv(text);
  const repository = values.RESTIC_REPOSITORY;

  return invalid.length === 0 && repository !== undefined && repository !== ""
    ? repository
    : undefined;
};

export const ensureConfig = (home: AbsolutePath) =>
  Effect.gen(function* () {
    const fs = yield* FileSystem.FileSystem;
    const paths = backupPaths(home);
    yield* fs.makeDirectory(paths.dir, { recursive: true });

    const create = (file: string, content: string, mode: number) =>
      fs.writeFileString(file, content, { flag: "wx", mode }).pipe(
        Effect.as(true),
        Effect.catchIf(
          (error) => error.reason._tag === "AlreadyExists",
          () => Effect.succeed(false)
        )
      );

    const created = yield* Effect.forEach(
      [
        [paths.sources, DEFAULT_SOURCES, 0o644],
        [paths.excludes, DEFAULT_EXCLUDES, 0o644],
        [paths.env, envTemplate(home), 0o600],
      ] as const,
      ([file, content, mode]) =>
        Effect.map(create(file, content, mode), (made) => (made ? [file] : []))
    );

    return created.flat();
  });
