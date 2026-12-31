import { countText, listed } from "@/lib/count";
import { countWords } from "@/lib/host";
import { ago } from "@/lib/machines";
import type { NotTold, SetupMachine } from "@/lib/setups-lists";
import { skillRefOf } from "@/lib/skills";

import { skillsNamed } from "../../../packages/machine/src/setup";
import type {
  FolderHere,
  MachineHere,
  SkillThere,
  Stand,
  ThingId,
} from "../../../packages/machine/src/setup";

/**
 * What a skill that is on a machine has other than on the others that share the setup: another text,
 * or fewer skills of a whole repo.
 */
export type Note =
  | { readonly kind: "text" }
  | { readonly kind: "fewer"; readonly has: number; readonly of: number };

interface There {
  readonly machine: string;
  readonly stand: Stand | null;
}

type ByName = ReadonlyMap<string, SkillThere>;

interface Copies {
  readonly machine: string;
  readonly skills: ByName;
}

const isFrom = ({ broken, source }: SkillThere, repo: string) =>
  broken === null && source?.toLowerCase() === repo;

const copiesOf = ({ folder }: Pick<MachineHere, "folder">, ref: string) => {
  const [repo = "", name] = ref.toLowerCase().split("@");

  if (folder === null || folder === undefined) {
    return new Map<string, SkillThere>() satisfies ByName;
  }

  const named =
    name === undefined ? folder.skills : [skillsNamed(folder).get(name)];

  return new Map(
    named.flatMap((skill) =>
      skill !== undefined && isFrom(skill, repo)
        ? [[skill.name, skill] as const]
        : []
    )
  ) satisfies ByName;
};

const textIn = ({ skills }: Copies, name: string) => {
  const hashes = skills.get(name)?.hashes ?? [];

  return hashes.length === 0 ? null : hashes.toSorted().join(" ");
};

const usualOf = (texts: readonly string[]) => {
  const counts = new Map<string, number>();

  for (const text of texts) {
    counts.set(text, (counts.get(text) ?? 0) + 1);
  }

  const [first, second] = [...counts].toSorted(([, a], [, b]) => b - a);

  return first !== undefined && first[1] > (second?.[1] ?? 0) ? first[0] : null;
};

/**
 * What the machines that have the skill `thing` have of it that others have not, by machine. Of two
 * texts nobody can tell the older, so the one that most have counts as usual, and where no text is on
 * more machines than every other, each of them differs.
 */
export const notesOf = (
  { id, kind }: ThingId,
  places: readonly There[],
  byName: ReadonlyMap<string, Pick<MachineHere, "folder">>
) => {
  const notes = new Map<string, Note>();

  if (kind !== "skill") {
    return notes;
  }

  const all = places.flatMap(({ machine, stand }) => {
    const here = byName.get(machine.toLowerCase());

    return here === undefined || stand?.answer !== "has"
      ? []
      : [{ machine, skills: copiesOf(here, id) } satisfies Copies];
  });

  const names = [...new Set(all.flatMap(({ skills }) => [...skills.keys()]))];

  for (const name of names) {
    const texts = all.flatMap((each) => textIn(each, name) ?? []);

    if (new Set(texts).size > 1) {
      const usual = usualOf(texts);

      for (const each of all) {
        const text = textIn(each, name);

        if (text !== null && text !== usual) {
          notes.set(each.machine, { kind: "text" });
        }
      }
    }
  }

  for (const { machine, skills } of all) {
    if (skills.size < names.length) {
      notes.set(machine, {
        has: skills.size,
        kind: "fewer",
        of: names.length,
      });
    }
  }

  return notes;
};

const holds = (folder: FolderHere, ref: string) =>
  copiesOf({ folder }, ref).size > 0;

/** What the last list of a machine that is off says of `skills`, with its age, or null without one. */
export const lastWords = (
  { last }: Pick<SetupMachine, "last">,
  skills: readonly ThingId[],
  now: number
) => {
  if (last === null || skills.length === 0) {
    return null;
  }

  const { folder, readAt } = last;
  const isCut = folder.left > 0 || folder.unread > 0;
  const lacked = skills.filter(({ id }) => !holds(folder, id)).length;

  const when = Number.isNaN(Date.parse(readAt))
    ? "Its last list"
    : `Its list from ${ago(readAt, now)}`;

  if (!folder.knowsSources) {
    return `${when} does not say where its skills are from`;
  }

  if (isCut && lacked > 0) {
    return `${when} does not hold all of them`;
  }

  return lacked === 0
    ? `${when} has every skill`
    : `${when} lacks ${countWords(lacked, "skill")}`;
};

/** Why nobody can tell of some skill whether a machine has it: no list, or a list with a gap. */
export type Unsure = NotTold | "more" | "no-sources" | "unread";

/** Which gap or missing list keeps a machine from saying that it has a skill. */
export const unsureOf = ({
  folder,
  notTold,
}: Pick<SetupMachine, "folder" | "notTold">) => {
  if (folder === null) {
    return notTold ?? ("coming" satisfies Unsure);
  }

  if (!folder.knowsSources) {
    return "no-sources" satisfies Unsure;
  }

  return (folder.unread > 0 ? "unread" : "more") satisfies Unsure;
};

const SKILLS_WORDS = {
  coming: "Checking its skills",
  failed: "The hub did not say its skills",
  more: "It has more skills than its list holds",
  "no-sources": "It cannot say where its skills are from",
  "not-allowed": "Its devboxd does not let the hub read its skills",
  off: "Offline",
  "old-devbox": "Its devbox is too old to say its skills",
  reading: "The hub is reading its skills",
  trouble: "The hub could not read its skills, and tries again",
  unread: "Some of its folders cannot be read",
  untrusted: "It does not let the hub read its skills",
} satisfies Record<Unsure, string>;

/** What a machine's line says where nobody can tell which skills it has. */
export const unsureWords = (why: Unsure) => SKILLS_WORDS[why];

type Staying = Pick<SetupMachine, "folder" | "name" | "notTold" | "skills">;

const isStuck = ({ broken, name, source }: SkillThere) =>
  broken === null &&
  (source === null || skillRefOf(`${source}@${name}`) === null);

const staysOn = ({ folder, skills }: Staying) => {
  const counted = skills?.unsourced ?? 0;

  if (folder === null) {
    return counted;
  }

  if (!folder.knowsSources) {
    return null;
  }

  const stuck = folder.skills.filter(isStuck).length;

  return folder.left > 0 ? Math.max(counted, stuck) : stuck;
};

const FEW = 2;

const manyOr = (names: readonly string[]) =>
  names.length > FEW ? `${names.length} machines` : listed(names);

interface Counted {
  readonly count: number;
  readonly name: string;
}

const whereWords = (counted: readonly Counted[]) => {
  const all = counted.reduce((sum, { count }) => sum + count, 0);

  if (counted.length > FEW) {
    return `${countWords(all, "skill")} on ${counted.length} machines`;
  }

  return counted
    .map(({ count, name }, nth) => {
      const many = nth === 0 ? countWords(count, "skill") : countText(count);

      return `${many} on ${name}`;
    })
    .join(" and ");
};

const countedWords = (counted: readonly Counted[]) => {
  const [first] = counted;

  if (first === undefined) {
    return null;
  }

  const where = whereWords(counted);

  if (counted.length > 1) {
    return `${where} have no source, so they stay where they are. No machine knows where to fetch them from.`;
  }

  return first.count === 1
    ? `${where} has no source, so it stays there. No machine knows where to fetch it from.`
    : `${where} have no source, so they stay there. No machine knows where to fetch them from.`;
};

/**
 * What of the skills on `machines` no setup can bring to another, and why, in one line, or null where
 * there is none. A machine that cannot read where its skills are from has none that another can fetch.
 */
export const stayWords = (machines: readonly Staying[]) => {
  const all = machines.map((machine) => ({
    count: staysOn(machine),
    name: machine.name,
  }));

  const mute = all.flatMap(({ count, name }) => (count === null ? [name] : []));

  const words = [
    countedWords(
      all.flatMap(({ count, name }) =>
        count === null || count === 0 ? [] : [{ count, name }]
      )
    ),
    mute.length === 0
      ? null
      : `${manyOr(mute)} cannot say where any skill is from, so all of them stay there.`,
  ].filter((each) => each !== null);

  return words.length === 0 ? null : words.join(" ");
};

/** Which of `machines` bring no skill to a new setup, since nobody can tell which they have, or null. */
export const unheardWords = (machines: readonly Staying[]) => {
  const names = machines.flatMap(({ folder, name }) =>
    folder === null ? [name] : []
  );

  if (names.length === 0) {
    return null;
  }

  const have = names.length === 1 ? "has" : "have";

  return `Nobody can tell now which skills ${manyOr(names)} ${have}, so none of them come from there.`;
};
