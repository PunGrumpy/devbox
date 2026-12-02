/** Programs a machine can run beside T3 Code. The order is the display order and the order of apps.json. */
export const APPS = [
  { id: "rex", name: "Rex Server" },
  { id: "herdr", name: "herdr" },
  { id: "orca", name: "Orca" },
  { id: "agent-browser", name: "agent-browser" },
  { id: "board", name: "Board" },
] as const;

export type AppId = (typeof APPS)[number]["id"];

export const APP_IDS: readonly AppId[] = APPS.map((app) => app.id);

export const appName = (id: AppId) =>
  APPS.find((app) => app.id === id)?.name ?? id;
