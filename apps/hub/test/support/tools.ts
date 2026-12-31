import { toolIdOf } from "@/lib/recipe";

/** The tool `word` names, which has to be able to be one. */
export const toolOf = (word: string) => {
  const id = toolIdOf(word);

  if (id === null) {
    throw new Error(`${word} is no tool`);
  }

  return id;
};
