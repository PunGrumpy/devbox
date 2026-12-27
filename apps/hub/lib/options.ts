import type { ReactNode } from "react";

/** One thing a list offers. */
export interface Option {
  readonly label: string;
  /** What it is, by its own mark, before the label in the list and in the trigger. */
  readonly mark?: ReactNode;
  /** What tells it from another of the same label, quieter after it. */
  readonly note?: string | null;
  /** How it stands, where no word on show says so: for assistive tech, and for a search. */
  readonly said?: string;
  /** How it stands, by its look alone, at the end of the row. Say it in `said` too. */
  readonly state?: ReactNode;
  readonly value: string;
}

/** The options as the select's own data, so a closed one finds them by typing and a search finds them by more than their name. */
export const itemsOf = (options: readonly Option[]) =>
  options.map(({ label, note, said, value }) => ({
    keywords: [note, said].flatMap((word) => word ?? []),
    label,
    value,
  }));
