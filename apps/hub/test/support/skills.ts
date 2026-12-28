import { skillRefOf } from "@/lib/skills";

/** The ref `text` names, which has to be one. */
export const refOf = (text: string) => {
  const ref = skillRefOf(text);

  if (ref === null) {
    throw new Error(`${text} is no ref`);
  }

  return ref;
};
