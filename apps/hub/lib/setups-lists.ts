import { z } from "zod";

import { askOnce } from "@/lib/ask-once";
import type { FetchLike } from "@/lib/auth";
import type { Machine } from "@/lib/machines";
import { jsonIn, opPath, settle } from "@/lib/ops";
import { skillRefOf } from "@/lib/skills";
import type { SkillsAnswer } from "@/lib/skills-list";
import { WAIT_MS } from "@/lib/wait";

import type { FolderHere } from "../../../packages/machine/src/setup";

const HTTP_OK = 200;

const listSchema = z
  .object({
    knowsSources: z.boolean(),
    left: z.number(),
    readAt: z.string(),
    rev: z.string(),
    skills: z.array(
      z.object({
        broken: z.string().nullable(),
        hashes: z.array(z.string()),
        name: z.string(),
        source: z.string().nullable(),
      })
    ),
  })
  .nullable();

const heldSchema = z.object({
  list: listSchema,
  machine: z.string(),
  state: z.enum([
    "asking",
    "changing",
    "current",
    "no-answer",
    "not-allowed",
    "old-devbox",
    "unreadable",
    "untold",
    "untrusted",
  ]) satisfies z.ZodType<SkillsAnswer["state"]>,
});

const answerSchema = heldSchema.extend({ others: z.array(heldSchema) });

/** What the hub keeps of the skills folder of one machine. */
export interface HeldList {
  readonly folder: Omit<FolderHere, "unread"> | null;
  readonly readAt: string | null;
  /** What the list is a list of, as `rev` of the summary names it, or null without a list. */
  readonly rev: string | null;
  readonly state: SkillsAnswer["state"];
}

/** What the hub keeps of every machine, by its name in small letters. */
export type HeldLists = ReadonlyMap<string, HeldList>;

const heldOf = ({ list, state }: z.infer<typeof heldSchema>) =>
  ({
    folder:
      list === null
        ? null
        : {
            knowsSources: list.knowsSources,
            left: list.left,
            skills: list.skills.map((skill) => ({
              ...skill,
              source: skill.source === null ? null : skillRefOf(skill.source),
            })),
          },
    readAt: list?.readAt ?? null,
    rev: list?.rev ?? null,
    state,
  }) satisfies HeldList;

/**
 * Asks the hub for the list of skills it keeps of every machine. It answers by the name of one, and
 * says what each skill is for of that one alone, so the machine with the fewest is the one to name.
 */
export const requestLists = async (
  machines: readonly Pick<Machine, "name" | "skills">[],
  request: FetchLike = askOnce
) => {
  const [fewest] = machines.toSorted(
    (a, b) => (a.skills?.count ?? 0) - (b.skills?.count ?? 0)
  );

  return fewest === undefined
    ? { ok: true as const, value: new Map<string, HeldList>() }
    : await settle(
        request(opPath(fewest.name, "skills"), {
          cache: "no-store",
          signal: AbortSignal.timeout(WAIT_MS.skills),
        }),
        (status, _, body) => {
          const { data } = answerSchema.safeParse(jsonIn(body));

          return status === HTTP_OK && data !== undefined
            ? (new Map(
                [data, ...data.others].map((each) => [
                  each.machine.toLowerCase(),
                  heldOf(each),
                ])
              ) satisfies HeldLists)
            : null;
        },
        "The hub did not say which skills your machines have."
      );
};

/**
 * Why nobody can tell what the skills folder of a machine holds now: the first answer is on its way or
 * did not come, the machine is off, its devbox is too old, it does not trust this hub or let it ask,
 * the hub reads its list just now, or could not and tries again.
 */
export type NotTold =
  | "coming"
  | "failed"
  | "not-allowed"
  | "off"
  | "old-devbox"
  | "reading"
  | "trouble"
  | "untrusted";

/** A machine with what the hub knows of its skills folder. */
export interface SetupMachine extends Machine {
  /** What the folder holds now, or null where nobody can tell, and then `notTold` says why. */
  readonly folder: FolderHere | null;
  /** The last list the hub read of a machine that is off, and when, or null. */
  readonly last: {
    readonly folder: FolderHere;
    readonly readAt: string;
  } | null;
  readonly notTold: NotTold | null;
}

const WHY = {
  asking: "reading",
  changing: "reading",
  current: "reading",
  "no-answer": "trouble",
  "not-allowed": "not-allowed",
  "old-devbox": "old-devbox",
  unreadable: "trouble",
  untold: "reading",
  untrusted: "untrusted",
} satisfies Record<SkillsAnswer["state"], NotTold>;

const notToldOf = (
  { skills, spoke, state }: Machine,
  held: HeldList | undefined,
  missing: NotTold
) => {
  if (state === "offline") {
    return "off" satisfies NotTold;
  }

  if (skills === undefined) {
    return (
      spoke === "untrusted" ? "untrusted" : "old-devbox"
    ) satisfies NotTold;
  }

  if (held === undefined) {
    return missing;
  }

  return held.folder !== null && held.rev === skills.rev
    ? null
    : WHY[held.state];
};

/**
 * `machine` with its skills folder, by the list the hub keeps. A list speaks for the folder only while
 * it has the `rev` the machine says it has, so one from before a change says nothing. `missing` is why
 * where the hub's answer does not have the machine.
 */
export const withFolder = (
  machine: Machine,
  held: HeldList | undefined,
  missing: NotTold = "reading"
) => {
  const notTold = notToldOf(machine, held, missing);
  const { folder = null, readAt = null } = held ?? {};

  const whole =
    folder === null ? null : { ...folder, unread: machine.skills?.unread ?? 0 };

  return {
    ...machine,
    folder: notTold === null ? whole : null,
    last:
      notTold === "off" && whole !== null && readAt !== null
        ? { folder: whole, readAt }
        : null,
    notTold,
  } satisfies SetupMachine;
};

/** Each of `machines` with its skills folder. `lists` is null before the first answer. */
export const withFolders = (
  machines: readonly Machine[],
  lists: HeldLists | null,
  isFailed = false
) => {
  const missing = isFailed ? "failed" : "coming";

  return machines.map((machine) =>
    withFolder(
      machine,
      lists?.get(machine.name.toLowerCase()),
      lists === null ? missing : "reading"
    )
  );
};

/** Whether the hub has yet to give its first answer about some skills folder of `machines`. */
export const areComing = (machines: readonly Pick<SetupMachine, "notTold">[]) =>
  machines.some(({ notTold }) => notTold === "coming");

const SOON_MS = 3000;
const LATER_MS = 60_000;

/**
 * How long the page waits before it asks for the lists again, by the machine that needs it soonest, or
 * null where nothing new can come. Where the hub holds a list the machine has not told of yet, or the
 * other way round, the next `rev` is asked for at once by `revsOf`.
 */
export const askAgainMs = (
  machines: readonly Pick<SetupMachine, "name" | "notTold">[],
  lists: HeldLists | null
) => {
  const why = new Set(
    machines.map(({ name, notTold }) =>
      notTold === "reading" &&
      lists?.get(name.toLowerCase())?.state === "current"
        ? "trouble"
        : notTold
    )
  );

  if (why.has("reading")) {
    return SOON_MS;
  }

  return why.has("trouble") || why.has("failed") ? LATER_MS : null;
};

/** Which list each machine says it has, in one text that changes with any of them. */
export const revsOf = (machines: readonly Machine[]) =>
  machines
    .map(({ name, skills, state }) => `${name} ${state} ${skills?.rev ?? ""}`)
    .join("\n");
