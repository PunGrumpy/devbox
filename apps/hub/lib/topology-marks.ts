import type { Step } from "@/lib/topology-way";

/** How something on the map stands out now. */
export interface Marks {
  /** Whether it is what a search found. */
  readonly isFound: boolean;
  readonly isLit: boolean;
  readonly isPicked: boolean;
  /** The step of the way that it is. */
  readonly step: Step | undefined;
}

/** What the map marks on a part of itself, for its style. */
export const marksOf = ({ isFound, isLit, isPicked }: Marks) => ({
  "aria-current": isPicked ? ("true" as const) : undefined,
  "data-found": isFound ? "" : undefined,
  "data-lit": isLit ? "" : undefined,
});
