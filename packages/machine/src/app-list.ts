/** Programs `devbox up` sets up on a machine. The order is the display order and the order of apps.json. */
export const APPS = [
  { id: "t3", name: "T3 Code" },
  { id: "rex", name: "Rex Server" },
  { id: "herdr", name: "herdr" },
  { id: "orca", name: "Orca" },
  { id: "agent-browser", name: "agent-browser" },
  { id: "board", name: "Board" },
  { id: "capy", name: "Capy" },
] as const;

export type AppId = (typeof APPS)[number]["id"];

export const APP_IDS: readonly AppId[] = APPS.map((app) => app.id);

/** The apps that run coding agents or are for agents to use, so on a machine without one they do nothing. */
export const NEED_AN_AGENT: readonly AppId[] = [
  "t3",
  "herdr",
  "orca",
  "agent-browser",
  "board",
];

export const appName = (id: AppId) =>
  APPS.find((app) => app.id === id)?.name ?? id;
