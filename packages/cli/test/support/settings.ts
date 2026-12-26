import { settingsOf } from "../../src/hub/settings.ts";

/** How a hub says it is set up when nobody has set anything. */
export const NOTHING_SET = settingsOf({}, "cloudflare");
