import { countText, listed } from "@/lib/count";
import type { Machine } from "@/lib/machines";
import { may } from "@/lib/roles";
import { canChange } from "@/lib/setup";
import type { SkillsAnswer, SkillsList } from "@/lib/skills-list";
import type { SkillsMend } from "@/lib/skills-standing";

type Told = SkillsList["skills"][number];

/** An account of the list, and what a press can do for it. */
export interface LinkLine {
  readonly at: number;
  /** How many skills a press can link for it. */
  readonly count: number;
  /** Its id on the machine, since two can have one name. */
  readonly id: string;
  /** How many skills a press linked for it, which another can take back. */
  readonly linked: number;
  readonly name: string;
}

const isLinkedFor = ({ linkedFor = [] }: Told, at: number) =>
  linkedFor.includes(at);

const canLinkFor = (skill: Told, at: number) =>
  skill.broken === null &&
  skill.canLink === true &&
  !skill.seenBy.includes(at) &&
  !isLinkedFor(skill, at);

const FEW_OWNERS = 2;

const ownWords = (
  { accounts, skills }: SkillsList,
  names: readonly string[],
  isAll: boolean
) => {
  const own = skills.filter(
    ({ broken, canLink, seenBy }) =>
      broken === null &&
      canLink === false &&
      seenBy.length > 0 &&
      seenBy.length < accounts.length
  );

  if (own.length === 0) {
    return null;
  }

  const whose = [...new Set(own.flatMap(({ seenBy }) => seenBy))].map(
    (at) => names[at] ?? ""
  );

  const owned = listed(whose.map((name) => `${name}’s`));
  const theirs = own.length === 1 ? "It is" : "They are";
  const some = `${countText(own.length)} ${own.length === 1 ? "is" : "are"}`;
  const which = isAll ? theirs : some;

  return whose.length > FEW_OWNERS
    ? `${which} only in accounts’ own folders.`
    : `${which} only in ${owned} own ${whose.length === 1 ? "folder" : "folders"}.`;
};

const linesOf = (
  { accounts }: SkillsList,
  names: readonly string[],
  skills: readonly Told[]
) =>
  accounts.flatMap((id, at) => {
    const count = skills.filter((skill) => canLinkFor(skill, at)).length;
    const linked = skills.filter((skill) => isLinkedFor(skill, at)).length;

    return count + linked === 0
      ? []
      : [{ at, count, id, linked, name: names[at] ?? id } satisfies LinkLine];
  });

/**
 * What a press can do on a machine: for which accounts, how many different skills it can link and
 * take back for all of them, and why not every skill that somebody misses is among them. An account
 * keeps its place when a press links its skills or takes them back. `names` are those of the list's
 * accounts, in their order.
 */
export const linkable = (list: SkillsList, names: readonly string[]) => {
  const { skills } = list;

  const lines = linesOf(list, names, skills).toSorted(
    (a, b) => b.count + b.linked - (a.count + a.linked)
  );

  const count = skills.filter((skill) =>
    lines.some(({ at }) => canLinkFor(skill, at))
  ).length;

  return {
    count,
    lines,
    linked: skills.filter(({ linkedFor = [] }) => linkedFor.length > 0).length,
    why: ownWords(list, names, count === 0),
  };
};

export type Linkable = ReturnType<typeof linkable>;

/** The same for one skill of the list, whose accounts are in the order of the list. */
export const skillLinkable = (
  skill: Told,
  list: SkillsList,
  names: readonly string[]
) => linesOf(list, names, [skill]);

/**
 * Whether a person can link skills on a machine from here: `now`, `soon` while the hub reads the
 * list again, or `no`, where `said` says why unless the page does already.
 */
export interface LinkWay {
  readonly can: "no" | "now" | "soon";
  readonly said: { readonly mend: SkillsMend; readonly why: string } | null;
}

const WORKSPACE_OP = "workspace";

/** Of a machine where a press can do nothing, and the page says why elsewhere. */
export const NO_WAY: LinkWay = { can: "no", said: null };

const COMES: ReadonlySet<SkillsAnswer["state"]> = new Set([
  "asking",
  "changing",
  "untold",
]);

const saidWhere = (
  { accounts, skills }: SkillsList,
  mend: SkillsMend,
  why: string
) => {
  const isMissed = skills.some(
    ({ broken, seenBy }) => broken === null && seenBy.length < accounts.length
  );

  return isMissed
    ? ({ can: "no", said: { mend, why } } satisfies LinkWay)
    : NO_WAY;
};

/** {@link LinkWay} for the machine whose skills `answer` has. */
export const linkWayOf = (
  { list, state }: Pick<SkillsAnswer, "list" | "state">,
  machine: Machine
) => {
  const { host, name, role, skills: summary } = machine;
  const isComing = COMES.has(state) && summary !== undefined;
  const isKnown = isComing || state === "current";
  const isMine = canChange(machine) && may(role, "link");

  if (list === null || !isKnown || !isMine) {
    return NO_WAY;
  }

  if (host?.ops?.includes(WORKSPACE_OP) === false) {
    return saidWhere(
      list,
      "let-hub-act",
      `${name} does not let the hub link skills.`
    );
  }

  if (list.skills.some(({ canLink }) => canLink === undefined)) {
    return saidWhere(
      list,
      "update-devbox",
      `${name} runs an older devbox that cannot link skills for the accounts that miss them.`
    );
  }

  return { can: isComing ? "soon" : "now", said: null } satisfies LinkWay;
};
