import { countText, listed } from "@/lib/count";
import type { Storage } from "@/lib/machines";
import { isLineOn, tickedOf } from "@/lib/storage";
import type { Choices, Line, WholeList } from "@/lib/storage";
import {
  CACHES,
  lowered,
  some,
  upper,
  wholeName,
  WORKTREES,
} from "@/lib/storage-brief";
import type { Group, Without } from "@/lib/storage-brief";
import { kindName } from "@/lib/storage-fill";

const MOST_REASONS = 6;

/** What the page says while a machine has not looked at what it can clear. */
export const FIRST_LOOK =
  "The first look takes about a minute. It reads and changes nothing.";

type Phrase = readonly [one: string, many: string];

const REASONS: ReadonlyMap<string, Phrase> = new Map([
  ["unsure", ["could not be checked", "could not be checked"]],
  ["recent", ["was used in the last day", "were used in the last day"]],
  ["changed", ["has changes not committed", "have changes not committed"]],
  ["stashed", ["has work in a stash", "have work in a stash"]],
  [
    "own-files",
    [
      "has files of its own, such as .env",
      "have files of their own, such as .env",
    ],
  ],
  [
    "unmerged",
    [
      "holds work that is not in the default branch",
      "hold work that is not in the default branch",
    ],
  ],
  ["unbranched", ["has commits on no branch", "have commits on no branch"]],
  [
    "no-default-branch",
    [
      "is of a repo with no default branch",
      "are of a repo with no default branch",
    ],
  ],
  ["in-use", ["is in use", "are in use"]],
  ["thread-open", ["has an open thread", "have an open thread"]],
  ["locked", ["is locked", "are locked"]],
  [
    "mid-merge",
    [
      "is in the middle of a merge or a rebase",
      "are in the middle of a merge or a rebase",
    ],
  ],
  ["submodules", ["has submodules", "have submodules"]],
  ["mounted", ["has a mount in it", "have a mount in them"]],
  [
    "misplaced",
    ["is not where its repo says", "are not where their repo says"],
  ],
  ["not-yours", ["belongs to another user", "belong to another user"]],
  ["replaced", ["is another folder now", "are other folders now"]],
  ["gone", ["is gone already", "are gone already"]],
] as const);

const ALL_ALIKE: ReadonlyMap<string, string> = new Map([
  ["nobody-knows", "devbox does not know who made them"],
  ["needed", "Projects use them"],
  ["not-yet", "devbox does not clear these yet"],
]);

const KEPT: ReadonlyMap<string, string> = new Map([
  ["browsers", "devbox cannot tell which ones a project uses"],
  ["sessions", "Their threads, memory and logins"],
  ["docker", "devbox does not clear its images yet. Its volumes always stay."],
]);

type Stays = Storage["stays"][number];

type Because = Stays["reasons"][number];

const unknown = (why: string) => `says “${why}”, which this page does not know`;

const phrase = ({ count, why }: Because) => {
  const [one, many] = REASONS.get(why) ?? [unknown(why), unknown(why)];

  return count === 1 ? one : many;
};

const manyReasons = (reasons: readonly Because[]) => {
  const said = reasons
    .slice(0, MOST_REASONS)
    .map((each) => `${countText(each.count)} ${phrase(each)}`);

  const left = reasons.length - said.length;

  return listed(left === 0 ? said : [...said, some(left, "more reason")]);
};

/** Why something stays, as the page says it under its name, or null when its machine gives no reason. */
export const whyStays = ({ count, kind, reasons }: Stays) => {
  const own = KEPT.get(kind);
  const known = reasons.filter(({ count: held }) => held > 0);
  const [first] = known;

  if (own !== undefined) {
    return own;
  }

  if (first === undefined) {
    return null;
  }

  const whole = known.length === 1 ? ALL_ALIKE.get(first.why) : undefined;

  if (whole !== undefined) {
    return whole;
  }

  return known.length === 1 && first.count >= count
    ? upper(phrase(first))
    : manyReasons(known);
};

const isCache = (kind: string) => CACHES.some((each) => each === kind);

/** What stays, as the page names it: worktrees by how many, and a cache by its owner, as a part where the rest of it is in `goes`. */
export const staysName = (
  { count, kind }: Pick<Stays, "count" | "kind">,
  goes: Storage["goes"]
) => {
  if (kind === WORKTREES) {
    return some(count, "worktree");
  }

  return isCache(kind) && goes.some((each) => each.kind === kind)
    ? `Part of ${kindName(kind)}`
    : kindName(kind);
};

const AFTER: ReadonlyMap<string, string> = new Map([
  ["recent", "It was used after the list was made."],
  ["in-use", "It came into use after the list was made."],
  ["gone", "It was gone already."],
]);

/** Why one thing that was to go stayed, as a sentence of its own. */
export const whyStayed = (why: string) =>
  AFTER.get(why) ?? `It ${phrase({ count: 1, why })}.`;

/** How much of a group is ticked, where a person chose a part of it by its lines. */
export interface Part {
  readonly of: number;
  readonly ticked: number;
}

/** What a group is called: `63 finished worktrees`, or `62 of 63` of them. */
export const groupName = (group: Group, part: Part | null = null) =>
  part === null
    ? wholeName(group)
    : `${countText(part.ticked)} of ${wholeName(group)}`;

const GROUP = {
  caches: {
    name: "Package caches",
    after: "Installs take longer once. Nothing in a project changes.",
    before: "The next install downloads what it needs",
  },
  worktrees: {
    name: "Finished worktrees",
    after:
      "Each branch stays. When a thread goes on, T3 Code makes its folder again.",
    before:
      "Every commit is in the default branch, and nothing else is in them",
  },
} as const;

/** What a group is called where nobody can say how many go, why it may, and what its going changes. */
export const groupWords = ({ id }: Pick<Group, "id">) => GROUP[id];

/** How much of a group is ticked, or null where all or nothing of it is, or its lines are not read yet. */
export const partOf = (
  group: Group,
  choices: Choices,
  whole: WholeList | null
) => {
  const kinds = group.goes.map(({ kind }) => kind);

  if (
    group.id === "caches" ||
    whole === null ||
    tickedOf(choices, kinds) !== "mixed"
  ) {
    return null;
  }

  const lines = whole.lines.filter(({ kind }) => kind === WORKTREES);

  return {
    of: lines.length,
    ticked: lines.filter((line) => isLineOn(choices, line)).length,
  } satisfies Part;
};

/** What goes of a group by what is ticked, for a page with no boxes to see it by, or null when nothing does. */
export const tickedWords = (
  group: Group,
  choices: Choices,
  whole: WholeList | null
) => {
  const on = group.goes.filter(
    ({ kind }) => tickedOf(choices, [kind]) !== false
  );

  if (on.length === 0) {
    return null;
  }

  if (group.id === "caches" && on.length < group.goes.length) {
    return `Caches of ${listed(on.map(({ kind }) => kindName(kind)))}`;
  }

  const part = partOf(group, choices, whole);
  const isPart = tickedOf(choices, [WORKTREES]) === "mixed";

  return group.id === "worktrees" && isPart && part === null
    ? `Part of ${groupName(group)}`
    : groupName(group, part);
};

const MOST_KEPT = 4;

/** What stays on a machine, in a sentence under what goes from it. */
export const keptWords = ({ goes, stays }: Pick<Storage, "goes" | "stays">) => {
  const names = stays.map((each) => lowered(staysName(each, goes)));
  const left = names.length - MOST_KEPT;

  const said =
    left > 0
      ? [...names.slice(0, MOST_KEPT), some(left, "other thing")]
      : names;

  const never = "Projects, databases and backups are never on this list.";

  return said.length === 0
    ? never
    : `${upper(listed(said))} ${stays.length === 1 && stays[0]?.count === 1 ? "stays" : "stay"}. ${never}`;
};

/** What the page says of a clear that ended with no word of what went. */
export const endedWords = (name: string, ok: boolean) =>
  ok
    ? `The clear ended, and ${name} has not said what went.`
    : `The clear on ${name} stopped before its end.`;

const MERGED: ReadonlyMap<string, string> = new Map([
  ["ancestor", "merged"],
  ["no-commits", "no commits of its own"],
  ["rebased", "rebased"],
  ["same", "changes nothing the default branch lacks"],
  ["squashed", "squashed"],
]);

/** What the page says of a line under its name: its repo, and how its work is in the default branch. */
export const lineWords = ({
  merged,
  pull,
  repo,
}: Pick<Line, "merged" | "pull" | "repo">) => {
  const how = merged === null ? null : (MERGED.get(merged) ?? null);

  return [repo, pull === null || how === null ? how : `${how} as #${pull}`]
    .filter((each) => each !== null)
    .join(", ");
};

const WITHOUT = {
  away: {
    state: "Offline",
    why: "It is looked at again when it is back. Nothing goes while it is away.",
  },
  mac: {
    state: "A Mac",
    why: "devbox cannot look at a Mac yet.",
  },
  "not-allowed": {
    state: "Does not let the hub act",
    why: "This machine does not let the hub clear it. Run devbox clean there, or let the hub act.",
  },
  old: {
    state: "Runs an older devbox",
    why: "This devbox cannot say what may go yet. Update it, and it looks right after.",
  },
  untrusted: {
    state: "Does not let the hub act",
    why: "This machine does not let the hub clear it. Run devbox clean there, or let the hub act.",
  },
} as const satisfies Record<Without, { state: string; why: string }>;

/** What the page says of a machine it has no list of. */
export const withoutWords = (without: Without) => WITHOUT[without];
