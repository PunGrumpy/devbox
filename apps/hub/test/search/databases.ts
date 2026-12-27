import { exactTime } from "@/lib/activity";

import type { Random } from "../../../../packages/cli/test/search/search";
import { database } from "../support/databases";
import type { ModelHub } from "./model-hub";
import { pageSearch } from "./page";
import type { PageStep, Seen } from "./page";

const SECOND = 1000;
const LIST = "#/databases";
const NEW = "#/databases/new?machine=edge-7";
const NEW_FOR_BLOG = `${NEW}&project=blog`;
const SHOP = "#/databases/edge-7/shop-db";
const FRESH = "#/databases/edge-7/fresh";
const DUMP = `Restore the dump of ${exactTime("2026-12-02T03:40:00Z")}`;

const PLACES = [
  FRESH,
  LIST,
  NEW,
  NEW_FOR_BLOG,
  SHOP,
  `${SHOP}/backups`,
  `${SHOP}/settings`,
  "#/databases/edge-7/blog-db",
  "#/projects/edge-7/blog",
  "#/projects/edge-7/blog/data",
] as const;

const setShop = (over: Parameters<typeof database>[1]) => (hub: ModelHub) => {
  const shop = hub
    .held()
    .databases.get("edge-7")
    ?.find(({ name }) => name === "shop-db");

  if (shop !== undefined) {
    hub.setDatabase("edge-7", "shop-db", { ...shop, ...over });
  }
};

const SOMEBODY = {
  "connects blog": setShop({
    projects: [{ connected: true, env: "DATABASE_URL", project: "blog" }],
  }),
  "leaves blog half connected": setShop({
    projects: [{ connected: false, env: "DATABASE_URL", project: "blog" }],
  }),
  "makes fresh": (hub: ModelHub) => {
    hub.setDatabase("edge-7", "fresh", database("fresh"));
  },
  "removes blog": (hub: ModelHub) => {
    hub.setProject("edge-7", "blog", null);
  },
  "removes fresh": (hub: ModelHub) => {
    hub.setDatabase("edge-7", "fresh", null);
  },
  "removes shop-db": (hub: ModelHub) => {
    hub.setDatabase("edge-7", "shop-db", null);
  },
} satisfies Record<string, (hub: ModelHub) => void>;

const OTHERS = [
  "connects blog",
  "leaves blog half connected",
  "makes fresh",
  "removes blog",
  "removes fresh",
  "removes shop-db",
] as const satisfies readonly (keyof typeof SOMEBODY)[];

const BUTTONS = [
  "Back up now",
  "Cancel",
  "Connect",
  "Connect a project",
  "Deploy blog",
  "Disconnect",
  "Disconnect blog from shop-db",
  "Dismiss",
  "Empty",
  "Finish connecting blog to shop-db",
  "From a dump",
  "Machine",
  "Make it",
  "Project",
  "Remove",
  "Restore",
  "Try again",
  "Update",
  "blog",
  "edge-7",
  "edge-8",
  "shop",
  DUMP,
] as const;

const LABELS = [
  "Name",
  "Name it gets the address under",
  "Name of the new database",
  "Name the old database had",
] as const;

const step = (random: Random) =>
  random.pick<() => PageStep>([
    () => ({ do: "press", name: random.pick(BUTTONS) }),
    () => ({ do: "press", name: random.pick(BUTTONS) }),
    () => ({ do: "somebody", what: random.pick(OTHERS) }),
    () => ({ do: "wait", ms: random.pick([SECOND, 16 * SECOND]) }),
    () => ({ do: "hub", now: random.pick(["down", "quick", "slow"]) }),
    () => ({ at: random.int(3), do: "answer", lost: random.chance(0.2) }),
    () => ({ do: "finish", works: random.chance(0.7) }),
    () => ({ do: "go", to: random.pick(PLACES) }),
    () => ({ do: "quiet", on: random.chance(0.5) }),
    () => ({ do: "role", role: random.pick(["viewer", "member", "owner"]) }),
    () => ({
      do: "machine",
      name: "edge-7",
      now: random.pick(["gone", "offline", "online"]),
    }),
    () => ({
      do: "type",
      label: random.pick(LABELS),
      text: random.pick(["fresh", "shop-db", "DB_URL", "A B", ""]),
    }),
  ])();

const plan = (random: Random) =>
  random.pick<readonly PageStep[]>([
    [
      { do: "go", to: NEW },
      { do: "type", label: "Name", text: "fresh" },
      { do: "press", name: "Make it" },
    ],
    [
      { do: "go", to: NEW_FOR_BLOG },
      { do: "type", label: "Name", text: "fresh" },
      { do: "press", name: "Make it" },
      { do: "wait", ms: SECOND },
      { do: "finish", works: random.chance(0.7) },
      { do: "wait", ms: 16 * SECOND },
    ],
    [
      { do: "go", to: NEW },
      { do: "press", name: "From a dump" },
      { do: "type", label: "Name the old database had", text: "shop-db" },
      { do: "type", label: "Name of the new database", text: "fresh" },
      { do: "press", name: "Restore" },
    ],
    [
      { do: "go", to: `${SHOP}/backups` },
      { do: "press", name: DUMP },
      { do: "type", label: "Name of the new database", text: "fresh" },
      { do: "press", name: "Restore" },
    ],
    [
      { do: "go", to: `${SHOP}/backups` },
      { do: "press", name: "Back up now" },
      { do: "wait", ms: 2 * SECOND },
    ],
    [
      { do: "go", to: SHOP },
      { do: "press", name: "Connect a project" },
      { do: "press", name: "Connect" },
      { do: "wait", ms: SECOND },
    ],
    [
      { do: "somebody", what: "connects blog" },
      { do: "go", to: SHOP },
      { do: "press", name: "Disconnect blog from shop-db" },
      { do: "press", name: "Disconnect" },
    ],
    [
      { do: "go", to: `${SHOP}/settings` },
      { do: "press", name: "Remove" },
      { do: "press", name: "Remove" },
      { do: "wait", ms: SECOND },
    ],
    [
      { do: "go", to: `${SHOP}/settings` },
      { do: "press", name: "Update" },
      { do: "press", name: "Update" },
    ],
  ]);

const wrongList = ({ hash, hub }: Seen) => {
  if (hash !== LIST) {
    return null;
  }

  const held = [...hub.held().databases.values()].flat();
  const rows = document.querySelectorAll("tbody tr");

  return rows.length === held.length
    ? null
    : "the list shows other databases than the hub has";
};

const waitsForGone = ({ hub, text }: Seen) =>
  text.includes("is connected once fresh is up") &&
  !(hub.held().databases.get("edge-7") ?? []).some(
    ({ name }) => name === "fresh"
  )
    ? "the page waits for a database that comes no more"
    : null;

/**
 * Making, restoring, connecting, updating, backing up and removing databases, over their list, their
 * own pages, the form for a new one and the page of a project, while others change the same machine
 * and answers are late, lost or refused.
 */
export const databases = pageSearch({
  atRest: (seen) => wrongList(seen) ?? waitsForGone(seen),
  drops: /Signed out|No such/u,
  hides:
    /No machine here can run a database|is offline, so the hub can ask it|has no project the hub knows of/u,
  somebody: SOMEBODY,
  steps: (random) =>
    Array.from({ length: 1 + random.int(3) }, () =>
      plan(random).flatMap((each) =>
        random.chance(0.3) ? [step(random), each] : [each]
      )
    ).flat(),
});
