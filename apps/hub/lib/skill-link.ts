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
 * Whether a person can do an act with the skills of a machine from here: `now`, `soon` while the hub
 * reads the list again, or `no`, where `said` says why unless the page does already.
 */
export interface SkillWay {
  readonly can: "no" | "now" | "soon";
  readonly said: { readonly mend: SkillsMend; readonly why: string } | null;
}

const WORKSPACE_OP = "workspace";

const NO_WAY: SkillWay = { can: "no", said: null };

const COMES: ReadonlySet<SkillsAnswer["state"]> = new Set([
  "asking",
  "changing",
  "untold",
]);

const isMissed = ({ accounts, skills }: SkillsList) =>
  skills.some(
    ({ broken, seenBy }) => broken === null && seenBy.length < accounts.length
  );

const noWay = (mend: SkillsMend, why: string) =>
  ({ can: "no", said: { mend, why } }) satisfies SkillWay;

type Listed = Pick<SkillsAnswer, "list" | "state">;

const knownFor = (
  act: "aside" | "link",
  { list, state }: Listed,
  machine: Machine
) => {
  const isComing = COMES.has(state) && machine.skills !== undefined;
  const isKnown = isComing || state === "current";
  const isMine = canChange(machine) && may(machine.role, act);

  return list === null || !isKnown || !isMine
    ? null
    : {
        list,
        can: isComing ? ("soon" as const) : ("now" as const),
        isRead: machine.host?.ops?.includes(WORKSPACE_OP) === false,
      };
};

/** {@link SkillWay} to link the skills of the machine whose skills `answer` has. */
export const linkWayOf = (answer: Listed, machine: Machine) => {
  const known = knownFor("link", answer, machine);

  if (known === null) {
    return NO_WAY;
  }

  const { can, isRead, list } = known;
  const { name } = machine;

  if (isRead) {
    return isMissed(list)
      ? noWay("let-hub-act", `${name} does not let the hub link skills.`)
      : NO_WAY;
  }

  if (list.skills.some(({ canLink }) => canLink === undefined)) {
    return isMissed(list)
      ? noWay(
          "update-devbox",
          `${name} runs an older devbox that cannot link skills for the accounts that miss them.`
        )
      : NO_WAY;
  }

  return { can, said: null } satisfies SkillWay;
};

/** {@link SkillWay} to take a skill off that machine, and to put one back. */
export const asideWayOf = (answer: Listed, machine: Machine) => {
  const known = knownFor("aside", answer, machine);

  if (known === null) {
    return NO_WAY;
  }

  const { can, isRead, list } = known;
  const { name } = machine;

  if (list.skills.length + (list.aside?.length ?? 0) === 0) {
    return NO_WAY;
  }

  if (isRead) {
    return noWay(
      "let-hub-act",
      `${name} does not let the hub take skills off.`
    );
  }

  return list.aside === undefined
    ? noWay(
        "update-devbox",
        `${name} runs an older devbox that can take off only the skills it put there.`
      )
    : ({ can, said: null } satisfies SkillWay);
};

/** Why neither can be done, in one line where the same mends both, or null where there is no more to say. */
export const waysSaid = (
  name: string,
  { said: link }: SkillWay,
  { said: aside }: SkillWay
) => {
  if (link === null || aside === null) {
    return link ?? aside;
  }

  return {
    mend: aside.mend,
    why:
      aside.mend === "let-hub-act"
        ? `${name} does not let the hub link skills or take them off.`
        : `${name} runs an older devbox that cannot link skills for the accounts that miss them, and can take off only those it put there.`,
  };
};
