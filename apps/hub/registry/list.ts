import { z } from "zod";

import { isListedTool } from "@/lib/recipe";

import { notATool } from "../../../packages/machine/src/tool-id";

const NONE: readonly string[] = [];

const rowsSchema = z.array(
  z.object({
    aliases: z.array(z.string()).default([]),
    backends: z.array(z.string()),
    bins: z.array(z.string()).default([]),
    description: z.string().default(""),
    short: z.string(),
  })
);

type Row = z.infer<typeof rowsSchema>[number];

const isPlugin = ({ backends }: Row) =>
  backends.every((backend) => /^(?:asdf|vfox):/u.test(backend));

const byName = (a: string, b: string) => (a < b ? -1 : 1);

const toolOf = ({ aliases, bins, description, short }: Row) => {
  const isPlain = bins.length === 1 && bins[0] === short;

  return {
    id: short,
    about: description
      .replaceAll(/\s+/gu, " ")
      .replace(/^ ?:[a-z_]+:/u, "")
      .trim(),
    commands: isPlain ? NONE : bins.toSorted(byName),
    names: aliases.toSorted(byName),
  };
};

/**
 * The tools Add finds by typing, from what `mise registry --json` prints. mise has a row for each
 * second name too, and only the row that is not among its own second names stays. What devbox installs
 * itself is left out. So is a tool that mise installs only with a plugin, which no machine takes:
 * `plugins` has those by name, for the page to say why. One with another way too comes that way,
 * since a machine lets mise use no plugin.
 */
export const listFrom = (mise: string, printed: string) => {
  const rows = rowsSchema
    .parse(JSON.parse(printed))
    .filter(
      ({ aliases, short }) =>
        !aliases.includes(short) &&
        !isListedTool(short) &&
        notATool(short) === undefined
    )
    .toSorted((a, b) => byName(a.short, b.short));

  return {
    mise,
    plugins: rows.flatMap((row) => (isPlugin(row) ? [row.short] : [])),
    tools: rows.flatMap((row) => (isPlugin(row) ? [] : [toolOf(row)])),
  };
};
