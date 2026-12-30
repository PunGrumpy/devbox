import type { Output } from "@devbox/machine/output.ts";
import type { SkillsAsk, SkillsPage } from "@devbox/machine/skills-list.ts";
import type { SkillsHere } from "@devbox/machine/vitals.ts";
import type { Effect, FileSystem, Option } from "effect";

/**
 * Reads the folders this machine's agents take their skills from, and changes none of them. It is the
 * command line's, since that is what knows every Claude home. One reader serves one process: it keeps
 * what it read, so that the next read opens only what changed.
 */
export interface SkillsReader {
  readonly now: (
    home: string
  ) => Effect.Effect<SkillsHere, never, FileSystem.FileSystem | Output>;
  /** The skills by name, or none where they are not those of the list the request goes on with. */
  readonly page: (
    home: string,
    asked: SkillsAsk
  ) => Effect.Effect<
    Option.Option<SkillsPage>,
    never,
    FileSystem.FileSystem | Output
  >;
}

/** The most bytes of a report that say which skills there are. */
export const SKILLS_BYTES = 1000;

/**
 * What a machine says of its skills in at most `most` bytes. The accounts that miss the fewest are
 * left out first, and counted. Every other field is a number or a date, so those always stay.
 */
export const fitSkills = (
  { unlisted, unseen, ...skills }: SkillsHere,
  most: number,
  sizeOf: (json: string) => number
) => {
  const accounts = Object.entries(unseen).toSorted(([, a], [, b]) => b - a);

  const naming = (count: number) =>
    ({
      ...skills,
      unseen: Object.fromEntries(accounts.slice(0, count)),
      unlisted: unlisted + accounts.length - count,
    }) satisfies SkillsHere;

  const count = accounts.findLastIndex(
    (_, at) => sizeOf(JSON.stringify(naming(at + 1))) <= most
  );

  return naming(count + 1);
};
