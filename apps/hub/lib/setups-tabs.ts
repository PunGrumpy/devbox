/** What the tabs of a setup are called. */
export const SETUP_TAB_LABEL = {
  changes: "Changes",
  files: "Files",
  overview: "Overview",
} as const;

export type SetupTab = keyof typeof SETUP_TAB_LABEL;

/** The tabs of a setup, in their order. */
export const SETUP_TABS = [
  "overview",
  "files",
  "changes",
] as const satisfies readonly SetupTab[];
