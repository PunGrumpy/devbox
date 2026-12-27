import { exactTime } from "@/lib/activity";

import type { Random } from "../../../../packages/cli/test/search/search";
import { database } from "../support/databases";
import type { ModelHub } from "./page/model-hub";
import { pageSearch } from "./page/page";
import type { Seen } from "./page/page";
import {
  answer,
  finish,
  go,
  hubIs,
  machine,
  press,
  somebody,
  type,
  wait,
} from "./page/steps";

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

const plans = (random: Random) => [
  [go(NEW), type("Name", "fresh"), press("Make it")],
  [
    go(NEW),
    hubIs("slow"),
    type("Name", "fresh"),
    press("Make it"),
    go(LIST),
    go(NEW),
    hubIs("quick"),
    answer(0),
    answer(0),
    wait(2),
  ],
  [
    go(NEW_FOR_BLOG),
    type("Name", "fresh"),
    press("Make it"),
    wait(1),
    finish(random.chance(0.7)),
    wait(16),
  ],
  [
    go(NEW),
    press("From a dump"),
    type("Name the old database had", "shop-db"),
    type("Name of the new database", "fresh"),
    press("Restore"),
  ],
  [
    go(`${SHOP}/backups`),
    press(DUMP),
    type("Name of the new database", "fresh"),
    press("Restore"),
  ],
  [
    go(`${SHOP}/backups`),
    press(DUMP),
    type("Name of the new database", "fresh"),
    machine("offline"),
    wait(16),
    machine("online"),
    wait(16),
  ],
  [go(`${SHOP}/backups`), press("Back up now"), wait(2)],
  [go(SHOP), press("Connect a project"), press("Connect"), wait(1)],
  [
    somebody("connects blog"),
    go(SHOP),
    press("Disconnect blog from shop-db"),
    press("Disconnect"),
  ],
  [go(`${SHOP}/settings`), press("Remove"), press("Remove"), wait(1)],
  [go(`${SHOP}/settings`), press("Update"), press("Update")],
];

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
  doings: {
    plans,
    buttons: BUTTONS,
    labels: LABELS,
    places: PLACES,
    texts: ["fresh", "shop-db", "DB_URL", "A B", ""],
    withMachines: true,
  },
  atRest: (seen) => wrongList(seen) ?? waitsForGone(seen),
  drops: /Signed out|No such/u,
  hides:
    /No machine here can run a database|is offline, so the hub can ask it|has no project the hub knows of/u,
  somebody: SOMEBODY,
});
