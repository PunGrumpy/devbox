import { hub } from "@/components/has-hub";
import { skillsAnswerSchema } from "@/lib/skills-list";

const HTTP_OK = 200;

/** Asks the hub for the list it keeps of the skills of `name`, and in short for those of the others. */
export const askLists = async (name: string) => {
  const { askOnce, jsonIn, opPath, settle, WAIT_MS } = hub();

  return await settle(
    askOnce(opPath(name, "skills"), {
      cache: "no-store",
      signal: AbortSignal.timeout(WAIT_MS.skills),
    }),
    (status, _reply, body) =>
      status === HTTP_OK
        ? (skillsAnswerSchema.safeParse(jsonIn(body)).data ?? null)
        : null,
    `The hub did not say which skills ${name} has.`
  );
};
