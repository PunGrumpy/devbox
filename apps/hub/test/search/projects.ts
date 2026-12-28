import type { Random } from "../../../../packages/cli/test/search/search";
import { project, release } from "../support/projects";
import type { ModelHub } from "./page/model-hub";
import { pageSearch } from "./page/page";
import type { PageStep, Seen } from "./page/page";
import { finish, go, machine, press, type, wait } from "./page/steps";

const LIST = "#/projects";
const NEW = "#/projects/new?machine=edge-7";
const SHOP = "#/projects/edge-7/shop";
const REPO = "https://github.com/example/web";

const PLACES = [
  LIST,
  NEW,
  SHOP,
  `${SHOP}/change`,
  `${SHOP}/data`,
  `${SHOP}/logs`,
  `${SHOP}/releases`,
  `${SHOP}/settings`,
  "#/projects/edge-7/blog/settings",
  "#/projects/edge-7/web",
  "#/domains",
  "#/releases",
] as const;

const setShop = (over: Parameters<typeof project>[1]) => (hub: ModelHub) => {
  const shop = hub.held().projects.find(({ name }) => name === "shop");

  if (shop !== undefined) {
    hub.setProject("edge-7", "shop", { ...shop, ...over });
  }
};

const SOMEBODY = {
  "changes shop": (hub: ModelHub) => {
    const shop = hub.held().projects.find(({ name }) => name === "shop");

    if (shop !== undefined) {
      setShop({ spec: { ...shop.spec, port: 4000 } })(hub);
    }
  },
  "deploys shop": (hub: ModelHub) => {
    setShop({
      deployment: { kept: "1", live: "2", next: "50" },
      releases: [
        release("50", { endedAt: null, outcome: "deploying", step: "build" }),
        release("2"),
        release("1"),
      ],
    })(hub);
  },
  "makes web": (hub: ModelHub) => {
    hub.setProject("edge-7", "web", project("web"));
  },
  "removes shop": (hub: ModelHub) => {
    hub.setProject("edge-7", "shop", null);
  },
  "removes web": (hub: ModelHub) => {
    hub.setProject("edge-7", "web", null);
  },
} satisfies Record<string, (hub: ModelHub) => void>;

const BUTTONS = [
  "Add another",
  "Add secrets",
  "Back up now",
  "Cancel",
  "Change",
  "Change and deploy",
  "Change name",
  "Deploy",
  "Dismiss",
  "More settings",
  "Read again",
  "Remove",
  "Remove KEY",
  "Replace KEY",
  "Roll back",
  "Save",
  "Start again from that",
  "Try again",
  "Use a repo instead",
  "Use an image instead",
  "Write them again",
  "edge-8",
] as const;

const LABELS = [
  "Domain",
  "Domains, one on each line",
  "Image",
  "Name",
  "Port",
  "Repo",
  "Value",
] as const;

const FORM = [
  go(NEW),
  press("Use an image instead"),
  type("Image", "ghcr.io/example/web:1"),
  type("Domain", "app.example.com"),
] as const satisfies readonly PageStep[];

const SECRET = [
  type("Name", "KEY"),
  type("Value", "made-up"),
] as const satisfies readonly PageStep[];

const plans = (random: Random) => [
  [...FORM, press("Deploy")],
  [
    ...FORM,
    press("More settings"),
    press("Add secrets"),
    ...SECRET,
    press("Deploy"),
    wait(1),
  ],
  [
    go(NEW),
    type("Repo", REPO),
    wait(1),
    type("Domain", "app.example.com"),
    press("Deploy"),
  ],
  [
    go(`${SHOP}/change`),
    type("Port", "8080"),
    press("Change and deploy"),
    wait(1),
  ],
  [
    go(`${SHOP}/settings`),
    press("Add secrets"),
    ...SECRET,
    press("Save"),
    wait(1),
    press("Remove KEY"),
    press("Remove"),
  ],
  [
    go(`${SHOP}/settings`),
    press("Add secrets"),
    ...SECRET,
    machine("offline"),
    wait(16),
    machine("online"),
    wait(16),
  ],
  [go(`${SHOP}/settings`), press("Remove"), press("Remove"), wait(1)],
  [go(SHOP), press("Deploy"), wait(1), finish(random.chance(0.7)), wait(3)],
  [go(SHOP), press("Roll back"), press("Roll back"), wait(1)],
  [go(`${SHOP}/data`), press("Back up now"), wait(1)],
];

const wrongList = ({ hash, hub }: Seen) => {
  if (hash !== LIST) {
    return null;
  }

  const rows = document.querySelectorAll("tbody tr").length;

  return rows === hub.held().projects.length
    ? null
    : "the list shows other projects than the hub has";
};

const wrongNote = ({ hub, text }: Seen) => {
  if (!text.includes("web deploys without")) {
    return null;
  }

  const isThere = hub.held().projects.some(({ name }) => name === "web");

  return isThere === text.includes("Write them again")
    ? null
    : "a note about secrets leads to a project that is gone, or not to one that is there";
};

const unreadLog = ({ text }: Seen) =>
  text.includes("The deploy has said nothing yet") ||
  text.includes("could not read what the deploy said")
    ? "the page has no log of a deploy, and its machine has"
    : null;

/**
 * Setting a project up, changing, deploying, rolling back, backing up and removing one, and writing
 * its secrets, while others change the same machine and answers are late, lost or refused.
 */
export const projects = pageSearch({
  doings: {
    plans,
    buttons: BUTTONS,
    labels: LABELS,
    places: PLACES,
    texts: ["web", "shop", "KEY", REPO, "app.example.com", ""],
    withMachines: true,
  },
  atRest: (seen) => wrongList(seen) ?? wrongNote(seen) ?? unreadLog(seen),
  drops: /Signed out|No such|The hub knows no project/u,
  hides:
    /No machine here can run a project|is offline, so the hub can ask it|does not list edge-7/u,
  seals: true,
  somebody: SOMEBODY,
});
