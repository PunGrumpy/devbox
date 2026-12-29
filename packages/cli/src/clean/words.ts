import { inWords, plural } from "@devbox/machine/output.ts";
import type { Cleared, Merged, Reason } from "@devbox/machine/storage.ts";

import type { Mended } from "./clear.ts";
import { cutTo } from "./list.ts";
import type { Line, Stay } from "./list.ts";

/** One sentence for each reason to stay, about one thing. */
export const WHY = {
  unsure: "devbox could not tell whether it is safe to clear",
  recent: "It was used in the last day",
  changed: "It has changes that are only there",
  stashed: "There is a stash on its branch",
  "own-files": "It has files of its own that Git ignores, such as an .env",
  unmerged: "Its work is not in the default branch",
  unbranched: "It has commits that are on no branch",
  "no-default-branch": "Its repo has no default branch on a remote",
  "in-use": "Something is at work in it",
  "thread-open": "Its thread in T3 Code is open",
  locked: "It is locked with git worktree lock",
  "mid-merge": "It is in the middle of a merge or a rebase",
  submodules: "It has a submodule with files in it",
  mounted: "A folder from elsewhere is mounted in it",
  misplaced: "Its repo and its folder do not name each other",
  "not-yours": "Another user has files in it",
  replaced: "It is not the folder that was on the list",
  gone: "It is not there anymore",
  "nobody-knows": "devbox does not know who made it",
  needed: "Projects use it",
  "not-yet": "devbox does not clear it yet",
} as const satisfies Record<Reason, string>;

const COUNTED = {
  unsure: ["could not be checked", "could not be checked"],
  recent: ["was used in the last day", "were used in the last day"],
  changed: ["has changes", "have changes"],
  stashed: ["has a stash", "have a stash"],
  "own-files": ["holds files Git ignores", "hold files Git ignores"],
  unmerged: [
    "holds work that is not in the default branch",
    "hold work that is not in the default branch",
  ],
  unbranched: ["has commits on no branch", "have commits on no branch"],
  "no-default-branch": [
    "has no default branch on a remote",
    "have no default branch on a remote",
  ],
  "in-use": ["is in use", "are in use"],
  "thread-open": ["has an open thread", "have an open thread"],
  locked: ["is locked", "are locked"],
  "mid-merge": ["is in the middle of a merge", "are in the middle of a merge"],
  submodules: ["has a submodule", "have a submodule"],
  mounted: ["has a mount in it", "have a mount in them"],
  misplaced: ["is not where its repo says", "are not where their repo says"],
  "not-yours": ["has files of another user", "have files of another user"],
  replaced: ["is another folder now", "are other folders now"],
  gone: ["is gone", "are gone"],
  "nobody-knows": ["has no known owner", "have no known owner"],
  needed: ["is needed", "are needed"],
  "not-yet": ["is not cleared yet", "are not cleared yet"],
} as const satisfies Record<Reason, readonly [string, string]>;

/** How a finished worktree's work is in the default branch, for the list. */
export const MERGED_AS = {
  "no-commits": "no commit of its own",
  ancestor: "merged",
  rebased: "each commit is in it",
  squashed: "squashed",
  same: "nothing left to merge",
} as const satisfies Record<Merged, string>;

/** What each cache is called. */
export const CACHE_NAMES = {
  bun: "bun's packages",
  pnpm: "pnpm's store",
  npm: "npm's cache",
  uv: "uv's cache",
  pip: "pip's cache",
  go: "Go's builds",
} as const satisfies Record<Exclude<Cleared, "worktrees">, string>;

/** A thing by its repo and its own name, which is a branch or a folder and never a path. */
export const named = ({
  name,
  repo,
}: {
  readonly name: string;
  readonly repo: string | null;
}) =>
  [repo ?? "", name]
    .map((part) => cutTo(part))
    .join(" ")
    .trim();

/** What a line of the list is called: a worktree by its repo and branch, a cache by its owner. */
export const calledOf = (line: Line) =>
  line.kind === "worktrees" ? named(line) : CACHE_NAMES[line.kind];

/** What became of a thing that a run which was stopped had begun with. */
export const MENDED = {
  stayed: "is back in its place",
  cleared: "is cleared now",
  left: "could not be put back or cleared, and the next run tries again",
} as const satisfies Record<Mended["now"], string>;

const counted = (stays: readonly Stay[]) => {
  const counts = new Map<Reason, number>();

  for (const { count, why } of stays) {
    for (const reason of why) {
      counts.set(reason, (counts.get(reason) ?? 0) + count);
    }
  }

  return [...counts]
    .toSorted(([, a], [, b]) => b - a)
    .map(([why, count]) => `${count} ${COUNTED[why][count === 1 ? 0 : 1]}`)
    .join(", ");
};

const OTHERS = {
  "cache-folders": [
    "Folders in ~/.cache",
    "devbox does not know who made them",
  ],
  sessions: ["Sessions of agents", "Their threads, memory and logins"],
  browsers: [
    "Playwright's browsers",
    "devbox cannot tell which ones a project uses",
  ],
  docker: ["Docker", "devbox does not clear it yet"],
  apt: ["Packages apt downloaded", "devbox does not clear them yet"],
  journal: ["The system's journal", "devbox does not clear it yet"],
} as const;

const ofCache = (
  kind: Exclude<Cleared, "worktrees">,
  stays: readonly Stay[]
) => {
  const why = new Set(stays.flatMap((stay) => stay.why));
  const name = CACHE_NAMES[kind];

  if (why.has("needed")) {
    return [
      name,
      "Projects share these files, so clearing them frees nothing",
    ] as const;
  }

  return why.has("in-use")
    ? ([name, `${kind} is running`] as const)
    : ([
        name,
        `devbox could not tell where ${kind} keeps it, or whether it is in use`,
      ] as const);
};

const isOther = (kind: Stay["kind"]): kind is keyof typeof OTHERS =>
  kind in OTHERS;

/** What a kind that stays is called, and why it does, in one line. */
export const stayInWords = (kind: Stay["kind"], stays: readonly Stay[]) => {
  if (kind === "worktrees") {
    const count = stays.reduce((sum, stay) => sum + stay.count, 0);

    return [plural(count, "worktree"), counted(stays)] as const;
  }

  return isOther(kind) ? OTHERS[kind] : ofCache(kind, stays);
};

/** Each reason one thing stays, in one line. */
export const reasonsInWords = (why: readonly Reason[]) =>
  inWords(why.map((reason) => WHY[reason]));
