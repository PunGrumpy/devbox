import path from "node:path";

import { Data } from "effect";

import type { Home } from "./claude-homes-here.ts";
import { defaultClaudeHome } from "./instructions.ts";
import { standingAt } from "./skill-folders.ts";
import { skillsDir } from "./skill-links.ts";
import { sourcesHere } from "./skill-lock.ts";

const CLAUDE = "claude-code";

/** The folder `npx skills` keeps the skills of every agent but Claude Code in. */
export const sharedDir = (home: string) => path.join(home, ".agents", "skills");

/** Whether a skill of a repo is on the machine, and whether it may be put there. */
export type Room = Data.TaggedEnum<{
  /** Each agent has it. */
  Here: {};
  /** `agents` have yet to get it, and adding it for them writes over nothing of a person's. */
  Free: { readonly agents: readonly string[] };
  /** Something else has its name, at `files`: a skill from the repo `from`, or null where nobody can tell. */
  Taken: { readonly files: readonly string[]; readonly from: string | null };
}>;

export const Room = Data.taggedEnum<Room>();

/** A skill of a repo. */
export interface Wanted {
  readonly repo: string;
  /** The name of its folder. */
  readonly folder: string;
  /** Whether devbox wrote down that it put the skill there. It counts where the lock says nothing of it. */
  readonly isPut: boolean;
}

/**
 * Says of a skill whether `agents` have it, by the folders and the lock that the hub's list of skills
 * is read from. A skill is of the repo that the lock names. What the lock does not name is of the repo
 * devbox put it there from, and else a person's. Of what stands where a skill goes, only an empty one
 * may be written over, and only where the lock says it is of that repo. Anything in the two folders of
 * `npx skills` is in the way, for an agent that is not chosen too, since dropping the skill later
 * clears its name in both.
 */
export const skillRooms = (
  {
    data,
    home,
    homes,
  }: {
    readonly data: string;
    readonly home: string;
    readonly homes: readonly Home[];
  },
  agents: readonly string[]
) => {
  const sources = sourcesHere(home);
  const claude = skillsDir(defaultClaudeHome(data));
  const shared = sharedDir(home);

  const claudeAgents = agents.filter((agent) => agent === CLAUDE);
  const otherAgents = agents.filter((agent) => agent !== CLAUDE);

  const places = [
    ...(claudeAgents.length === 0
      ? []
      : [{ agents: claudeAgents, dir: claude }]),
    ...(otherAgents.length === 0 ? [] : [{ agents: otherAgents, dir: shared }]),
  ];

  const own = new Set([claude, shared]);
  const all = new Set([...own, ...homes.map(({ dir }) => skillsDir(dir))]);

  const inTheWay = (folder: string) =>
    [...all].flatMap((dir) => {
      const file = path.join(dir, folder);
      const stands = standingAt(file);

      return stands === "skill" || (own.has(dir) && stands !== "nothing")
        ? [file]
        : [];
    });

  const roomOf = ({ folder, isPut, repo }: Wanted) => {
    const source = sources?.get(folder);
    const isLocked = source === repo.toLowerCase();

    if (!(isLocked || (isPut && source === undefined))) {
      const files = inTheWay(folder);

      return files.length === 0
        ? Room.Free({ agents })
        : Room.Taken({ files, from: source ?? null });
    }

    const lacking = places.flatMap((place) => {
      const file = path.join(place.dir, folder);
      const stands = standingAt(file);

      return stands === "skill" ? [] : [{ agents: place.agents, file, stands }];
    });

    const stuck = lacking.filter(
      ({ stands }) => stands !== "nothing" && !(isLocked && stands === "empty")
    );

    if (stuck.length > 0) {
      return Room.Taken({ files: stuck.map(({ file }) => file), from: null });
    }

    const without = new Set(lacking.flatMap((place) => place.agents));

    return without.size === 0
      ? Room.Here()
      : Room.Free({ agents: agents.filter((agent) => without.has(agent)) });
  };

  return { roomOf, knowsSources: sources !== null };
};
