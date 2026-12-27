import { nameProblem, valueProblem } from "@/lib/env-file";

/** A new secret's row, with what was wrong with it when someone last pasted it or tried to save it. */
export interface Row {
  readonly id: number;
  readonly name: string;
  readonly problems: {
    readonly name: string | null;
    readonly value: string | null;
  };
}

/** How many of the secrets a repo names the page offers at once. */
export const FEW_SECRETS = 6;

/**
 * The rows that hold anything, each with what is wrong with it now. A pasted value that a field cannot
 * hold leaves the field as it was, so what was wrong with that one still is, whatever the field shows.
 */
export const checkedRows = (
  rows: readonly Row[],
  typedIn: (id: number) => string
) => {
  const seen = new Set<string>();

  return rows.flatMap((row) => {
    const { id, name, problems } = row;
    const value = typedIn(id);

    if (name === "" && value === "" && problems.value === null) {
      return [];
    }

    const twice = seen.has(name) ? "It is here twice." : null;

    seen.add(name);

    return [
      {
        ...row,
        problems: {
          name: nameProblem(name) ?? twice,
          value: problems.value ?? valueProblem(value) ?? null,
        },
      } satisfies Row,
    ];
  });
};

/** Which part of a row a machine would refuse, the name first, or null when it takes both. */
export const problemIn = ({ problems: { name, value } }: Row) => {
  if (name !== null) {
    return "name";
  }

  return value === null ? null : "value";
};
