import { createContext, use } from "react";

import type { Setup } from "../../../packages/machine/src/setup";

type Tab = Pick<Setup, "id" | "machines" | "name">;

/** The setup under whose tabs its files are shown, or null where files have a page of their own. */
export const TabContext = createContext<Tab | null>(null);

export const useTab = () => use(TabContext);
