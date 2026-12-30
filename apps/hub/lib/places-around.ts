import { createContext } from "react";

import type { Places } from "@/lib/places";
import type { Sibling } from "@/lib/siblings";

interface Around {
  readonly shown: Places;
  /** The machines, projects or databases beside the one that shows, by name, and itself among them. */
  readonly siblings: readonly Sibling[];
}

/** The places of the thing whose page shows and what stands beside it, or null where a page has none. */
export const PlacesContext = createContext<Around | null>(null);
