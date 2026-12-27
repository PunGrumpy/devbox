import type { SettingsSection } from "@/lib/route";

/** What each part of Settings is for, under its name. */
export const SETTINGS_ABOUT = {
  agents: "What a coding agent may do with this hub over MCP.",
  appearance: "How the page looks in this browser.",
  general: "Where this hub runs and what it is.",
  notices: "Where the hub sends word when something needs you.",
  people: "Who may use this hub, and what each of them may do.",
  profile: "Who this browser is signed in as.",
  shortcuts: "Every key that does something on this page.",
} satisfies Record<SettingsSection, string>;
