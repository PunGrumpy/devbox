import { z } from "zod";

const skillSchema = z.object({
  broken: z.string().nullable(),
  canLink: z.boolean().optional(),
  hashes: z.array(z.string()),
  linkedFor: z.array(z.number()).optional(),
  name: z.string(),
  seenBy: z.array(z.number()),
  source: z.string().nullable(),
});

const stateSchema = z.enum([
  "asking",
  "changing",
  "current",
  "no-answer",
  "not-allowed",
  "old-devbox",
  "unreadable",
  "untold",
  "untrusted",
]);

const listSchema = z.object({
  accounts: z.array(z.string()),
  aside: z
    .array(
      z.object({
        goes: z.string(),
        name: z.string(),
        source: z.string().nullable(),
      })
    )
    .optional(),
  asideLeft: z.number().int().nonnegative().optional(),
  knowsSources: z.boolean(),
  left: z.number().int().nonnegative(),
  readAt: z.string(),
  rev: z.string(),
  skills: z.array(
    skillSchema.extend({
      description: z.string().nullable(),
      isCut: z.boolean(),
      isLink: z.boolean().optional(),
      keptBy: z.array(z.number()).optional(),
      ownOf: z.number().optional(),
    })
  ),
});

/** Reads what the hub answers where it is asked for the skills of a machine. */
export const skillsAnswerSchema = z.object({
  list: listSchema.nullable(),
  others: z.array(
    z.object({
      list: listSchema
        .pick({ knowsSources: true, left: true, readAt: true })
        .extend({ skills: z.array(skillSchema) })
        .nullable(),
      machine: z.string(),
      state: stateSchema,
    })
  ),
  state: stateSchema,
});

/** Every skill of one machine, as `SkillsList` in packages/machine/src/skills-list.ts has it. */
export type SkillsList = z.infer<typeof listSchema>;

/**
 * What the hub knows of the skills of one machine, and of its others without what each is for.
 * `state` says how the list stands, as `skillsReply` in packages/cli/src/hub/skill-lists.ts has it:
 * `list` is the one the machine has now where that is `current`, and else the one before, or null.
 */
export type SkillsAnswer = z.infer<typeof skillsAnswerSchema>;

/** How soon the page asks again for a list that is about to come. */
export const SOON_MS = 3000;
const LATER_MS = 60_000;

interface Held {
  /** The `rev` of each list the page had before this one. */
  readonly past?: readonly string[];
  readonly rows: Pick<SkillsAnswer, "list" | "state"> | null;
  readonly why: string | null;
}

/**
 * How long an open list waits before it asks the hub again, or null where nothing new can come or
 * the first answer is on its way. `rev` is what the machine says of its skills now, or null where it
 * says nothing. After a press the list is the newer of the two for up to a minute, and the machine
 * still says one of the `past`.
 */
export const nextAskMs = (
  { past = [], rows, why }: Held,
  rev: string | null
) => {
  if (rows === null) {
    return why === null ? null : LATER_MS;
  }

  if (rev === null) {
    return null;
  }

  const { list, state } = rows;

  if (state === "current") {
    if (list?.rev === rev) {
      return null;
    }

    return past.includes(rev) ? LATER_MS : SOON_MS;
  }

  return state === "asking" || state === "changing" || state === "untold"
    ? SOON_MS
    : LATER_MS;
};
