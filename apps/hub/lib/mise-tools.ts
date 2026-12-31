import { ranked, ranker } from "@/lib/word-rank";

import type { Thing } from "../../../packages/machine/src/setup";

/** What `registry/tools.json` holds. */
export interface MiseList {
  readonly plugins: readonly string[];
  readonly tools: readonly {
    readonly about: string;
    readonly commands: readonly string[];
    readonly id: string;
    readonly names: readonly string[];
  }[];
}

/** A tool as Add and a setup hold it, by the name mise has for it. */
export const otherTool = (id: string) =>
  ({ id, about: null, kind: "tool", name: id }) satisfies Thing;

const LEAST_TYPED = 3;

/**
 * The tools mise knows, for Add to find one by what a person types. It is all in the page, so no word
 * of it leaves.
 */
export const miseTools = ({ plugins, tools }: MiseList) => {
  const byId = new Map(tools.map((tool) => [tool.id, tool]));

  const ids = new Map(
    tools.flatMap(({ id, names }) => [id, ...names].map((name) => [name, id]))
  );

  const namesOf = (id: string) => {
    const tool = byId.get(id);

    return tool === undefined ? [id] : [id, ...tool.names, ...tool.commands];
  };

  const aboutOf = (id: string) => byId.get(id)?.about ?? null;

  return {
    aboutOf,
    namesOf,
    find: (query: string) => {
      const rank = ranker(query);

      return ranked(tools, ({ about, id }) =>
        rank({ about, names: namesOf(id) })
      ).map(({ id }) => otherTool(id));
    },
    idOf: (word: string) => ids.get(word) ?? null,
    pluginFor: (query: string) => {
      const typed = query.trim().toLowerCase();

      return (
        plugins.find((id) => id === typed) ??
        (typed.length < LEAST_TYPED
          ? null
          : (plugins.find((id) => id.startsWith(typed)) ?? null))
      );
    },
  };
};

export type MiseTools = ReturnType<typeof miseTools>;
