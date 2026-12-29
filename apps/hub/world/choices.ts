/** Something a person can pick, by the name it has on the page. */
export interface Option {
  readonly id: string;
  readonly name: string;
}

export interface Swatch extends Option {
  readonly css: string;
}

/**
 * What a person can pick in one world, for the page to show before any of that world has come. The
 * first pet is the one the world has by itself, and the last is none at all.
 */
export interface WorldChoices {
  /** The character of an agent that nobody cast. */
  readonly castOf: (app: string) => string;
  readonly characters: readonly Option[];
  readonly colours: readonly Swatch[];
  /** What a machine is in this world. */
  readonly machine: string;
  readonly pets: readonly Option[];
  /** What the sign says until a person writes on it. */
  readonly sign: string;
}

/** The id of having no pet. */
export const NO_PET = "none";

/** What a person picked of `options`, or what the world has itself where it does not know that. */
export const pickedOf = <Id extends string>(
  options: readonly { readonly id: Id }[],
  picked: string | null | undefined,
  own: Id
) => options.find(({ id }) => id === picked)?.id ?? own;
