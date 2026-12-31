import { mkdtempSync, readFileSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import { stripVTControlCharacters } from "node:util";

import { Host } from "@devbox/machine/host.ts";
import { addSourceOf } from "@devbox/machine/skills.ts";
import { Effect, FileSystem, Option, Result, Schema } from "effect";

import { orNull } from "../clean/folder.ts";
import { entriesIn, heldIn } from "./skill-folders.ts";
import { folderOf } from "./skill-lock.ts";

const FIVE_MINUTES = 300_000;

const Lock = Schema.fromJsonString(
  Schema.Struct({ skills: Schema.Record(Schema.String, Schema.Unknown) })
);

/** A skill that a repo holds. */
export interface RepoSkill {
  /** What `npx skills add --skill` takes for it. */
  readonly name: string;
  readonly folder: string;
  /** The hash of its text, as the hub's list has it. */
  readonly hash: string | null;
}

/** Runs `use` in a folder of its own, which goes after. */
export const inBox = <A, E, R>(use: (box: string) => Effect.Effect<A, E, R>) =>
  Effect.acquireUseRelease(
    Effect.sync(() => mkdtempSync(path.join(tmpdir(), "devbox-skills-"))),
    use,
    (box) =>
      Effect.flatMap(FileSystem.FileSystem, (fs) =>
        fs.remove(box, { recursive: true }).pipe(Effect.ignore)
      )
  );

const reasonIn = (output: string) => {
  const lines = stripVTControlCharacters(output)
    .split("\n")
    .map((line) => line.replace(/^[^\p{L}\p{N}[]+/u, "").trim())
    .filter((line) => line !== "");

  return (
    lines
      .find((line) => line.startsWith("[SKILLS_"))
      ?.replace(/^\S+\s*/u, "")
      .replace(/\.$/u, "") ??
    lines.at(-1) ??
    "npx skills says nothing"
  );
};

const namesIn = (box: string) =>
  Option.match(
    Schema.decodeUnknownOption(Lock)(
      orNull(() => readFileSync(path.join(box, "skills-lock.json"), "utf-8"))
    ),
    {
      onNone: () => new Map<string, string>(),
      onSome: ({ skills }) =>
        new Map(
          Object.keys(skills)
            .filter((name) => !name.startsWith("-"))
            .map((name) => [folderOf(name) || name, name])
        ),
    }
  );

/**
 * The skills `repo` holds, or why they cannot be fetched. `npx skills add --list` prints them
 * for a person alone, so this adds the repo to a project of its own, in a folder that goes after, and
 * looks at what came. `--project` keeps it there where the person's own settings say otherwise.
 */
export const skillsInRepo = (
  repo: string,
  env: Readonly<Record<string, string>>
) =>
  inBox((box) =>
    Effect.gen(function* () {
      const host = yield* Host;
      const source = addSourceOf({ repo, refs: [] });

      const ran = yield* host.run(
        [
          "npx",
          "-y",
          "skills",
          "add",
          source.repo,
          "--project",
          "--yes",
          "--copy",
          "--agent",
          "codex",
        ],
        {
          cwd: box,
          env: { ...env, DISABLE_TELEMETRY: "1" },
          timeoutMs: FIVE_MINUTES,
        }
      );

      if (ran.code !== 0) {
        return Result.fail(reasonIn(`${ran.stdout}\n${ran.stderr}`));
      }

      const names = namesIn(box);

      const entries = Result.getOrElse(
        entriesIn(path.join(box, ".agents", "skills")),
        () => []
      );

      const skills = entries.map(({ name: folder }) => ({
        folder,
        name: names.get(folder) ?? folder,
        hash: Result.match(
          heldIn(path.join(box, ".agents", "skills", folder), undefined),
          { onFailure: () => null, onSuccess: ({ hash }) => hash || null }
        ),
      })) satisfies readonly RepoSkill[];

      return Result.succeed(
        skills.toSorted((a, b) => (a.folder < b.folder ? -1 : 1))
      );
    })
  );
