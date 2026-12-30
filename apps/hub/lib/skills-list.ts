import { z } from "zod";

const skillSchema = z.object({
  broken: z.string().nullable(),
  hashes: z.array(z.string()),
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
  knowsSources: z.boolean(),
  left: z.number().int().nonnegative(),
  readAt: z.string(),
  rev: z.string(),
  skills: z.array(
    skillSchema.extend({
      description: z.string().nullable(),
      isCut: z.boolean(),
    })
  ),
});

/** Reads what the hub answers where it is asked for the skills of a machine. */
export const skillsAnswerSchema = z.object({
  list: listSchema.nullable(),
  others: z.array(
    z.object({
      list: listSchema
        .pick({ left: true, readAt: true })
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

const SOON_MS = 3000;
const LATER_MS = 60_000;

interface Held {
  readonly rows: Pick<SkillsAnswer, "list" | "state"> | null;
  readonly why: string | null;
}

/**
 * How long an open list waits before it asks the hub again, or null where nothing new can come or
 * the first answer is on its way. `rev` is what the machine says of its skills now, or null where it
 * says nothing.
 */
export const nextAskMs = ({ rows, why }: Held, rev: string | null) => {
  if (rows === null) {
    return why === null ? null : LATER_MS;
  }

  if (rev === null) {
    return null;
  }

  const { list, state } = rows;

  if (state === "current") {
    return list?.rev === rev ? null : SOON_MS;
  }

  return state === "asking" || state === "changing" || state === "untold"
    ? SOON_MS
    : LATER_MS;
};
