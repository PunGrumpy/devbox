import type { AddThings } from "@/components/has-add";
import { hub } from "@/components/has-hub";
import type { OneSkill } from "@/components/has-skill";
import type { createPart } from "@/lib/part";

let made: ReturnType<typeof createPart<typeof AddThings>> | null = null;

/** What Add opens, which a person who only reads what is here does not wait for. */
export const addPart = () => {
  made ??= hub().createPart(async () => {
    const { AddThings: Panel } = await import("@/components/has-add");

    return Panel;
  });

  return made;
};

let one: ReturnType<typeof createPart<typeof OneSkill>> | null = null;

/** What a skill opens to, which comes once a person looks through the list. */
export const skillPart = () => {
  one ??= hub().createPart(async () => {
    const { OneSkill: Panel } = await import("@/components/has-skill");

    return Panel;
  });

  return one;
};
