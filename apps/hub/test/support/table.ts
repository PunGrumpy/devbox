import { readFileSync } from "node:fs";

export const HUB = new URL(
  "../../../../packages/cli/src/hub/",
  import.meta.url
);

/** The names and values of the object literal `table` in `file`, as its source has them. */
export const entriesOf = (file: URL, table: string) => {
  const source = readFileSync(file, "utf-8");
  const from = source.search(new RegExp(`^const ${table}(?::| =)`, "mu"));
  const block = source.slice(from, source.indexOf("\n}", from));

  return [
    ...block.matchAll(/^ {2}"?(?<name>[a-z][a-z-]*)"?: (?<value>.*)$/gmu),
  ].map(({ groups }) => [groups?.name ?? "", groups?.value ?? ""] as const);
};
