import { countWords } from "@/lib/host";

/** How many things a list holds, such as `12 domains`, and how many of them its search found. */
export const foundWords = (
  found: readonly unknown[],
  all: readonly unknown[],
  one: string
) =>
  found.length === all.length
    ? countWords(all.length, one)
    : `${found.length} of ${countWords(all.length, one)}`;
