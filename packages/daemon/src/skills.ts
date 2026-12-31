import type { Host } from "@devbox/machine/host.ts";
import type { Output } from "@devbox/machine/output.ts";
import type { AsideAsk, AsideTold } from "@devbox/machine/skill-aside.ts";
import type { LinkAsk, LinkTold } from "@devbox/machine/skill-link.ts";
import type { SkillsAsk, SkillsPage } from "@devbox/machine/skills-list.ts";
import type { SkillsHere } from "@devbox/machine/vitals.ts";
import type { Effect, FileSystem, Option, Result } from "effect";

/**
 * Why no link was made or taken back: a place that is not in the list, a list that is not the newest,
 * another process that links now, or the file of such links, which cannot be read or written.
 */
export type NotLinked =
  | "no-place"
  | "changed"
  | "busy"
  | "unreadable"
  | "unwritten";

/**
 * Why no skill moved, beyond what also stops a link: something else has its name there now, the disk
 * said no, or it said no halfway, so that some is still to be undone.
 */
export type NotMoved = NotLinked | "taken" | "failed" | "halfway";

/**
 * Reads the folders this machine's agents take their skills from. `link` changes them only by links,
 * and `aside`, `settle` and `forget` only for a skill that a press takes off or puts back. It is the command line's, since that is what knows every Claude home. One reader serves
 * one process: it keeps what it read, so that the next read opens only what changed.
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
  /** Links the skills for the accounts that miss them, or takes back links a press made. */
  readonly link: (
    home: string,
    asked: LinkAsk
  ) => Effect.Effect<
    Result.Result<LinkTold, NotLinked>,
    never,
    FileSystem.FileSystem | Output
  >;
  /** Takes one skill off, or puts one back. */
  readonly aside: (
    home: string,
    asked: AsideAsk
  ) => Effect.Effect<
    Result.Result<AsideTold, NotMoved>,
    never,
    FileSystem.FileSystem | Output
  >;
  /** Finishes a press that was cut off, and once a day deletes what was taken off 30 days ago. */
  readonly settle: (
    home: string
  ) => Effect.Effect<void, never, FileSystem.FileSystem | Output>;
  /** Has `npx skills` forget what was taken off, which takes a while, and says whether it did. */
  readonly forget: (
    home: string
  ) => Effect.Effect<boolean, never, FileSystem.FileSystem | Host | Output>;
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
