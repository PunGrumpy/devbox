import type { Dataset } from "@/dev/datasets";
import { MARKET_SHOWS } from "@/lib/market-ids";

const MACHINE = "machines/edge-7";
const PROJECT = "projects/edge-7/shop";
const DATABASE = "databases/edge-7/api-db";
const SETUP = "setups/4a1f0c9e27b3";

/** An address of each page the hub has, by the made-up data that fills it. */
export const DRAWN = {
  demo: [
    "",
    "activity",
    "agents",
    "backups",
    "backups/setup",
    "databases",
    "databases/new",
    DATABASE,
    `${DATABASE}/backups`,
    `${DATABASE}/settings`,
    "domains",
    "look",
    "machines",
    MACHINE,
    `${MACHINE}/activity`,
    `${MACHINE}/logs`,
    `${MACHINE}/network`,
    `${MACHINE}/processes`,
    `${MACHINE}/services`,
    `${MACHINE}/updates`,
    `${MACHINE}/users`,
    "marketplace",
    ...MARKET_SHOWS.flatMap(({ key }) =>
      key === "all" ? [] : [`marketplace/${key}`]
    ),
    "marketplace/claude",
    "new",
    "new/code",
    "new/provider",
    "new/server",
    "projects",
    "projects/new",
    PROJECT,
    `${PROJECT}/change`,
    `${PROJECT}/data`,
    `${PROJECT}/logs`,
    `${PROJECT}/releases`,
    `${PROJECT}/settings`,
    "releases",
    "settings",
    "settings/agents",
    "settings/appearance",
    "settings/general",
    "settings/notices",
    "settings/people",
    "settings/shortcuts",
    "storage",
    "topology",
  ],
  together: [
    "setups",
    "setups/new",
    "setups/new/files",
    SETUP,
    `${SETUP}/changes`,
    `${SETUP}/files`,
    `${SETUP}/files/changes`,
    `${SETUP}/files/use`,
    `${SETUP}/join`,
    `${SETUP}/sign-in`,
  ],
} satisfies Partial<Record<Dataset, readonly string[]>>;
