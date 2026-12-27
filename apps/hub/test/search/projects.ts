import type { Random } from "../../../../packages/cli/test/search/search";
import { project, release } from "../support/projects";
import type { ModelHub } from "./model-hub";
import { pageSearch } from "./page";
import type { PageStep, Seen } from "./page";

const SECOND = 1000;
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

const OTHERS = [
  "changes shop",
  "deploys shop",
  "makes web",
  "removes shop",
  "removes web",
] as const satisfies readonly (keyof typeof SOMEBODY)[];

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
      text: random.pick(["web", "shop", "KEY", REPO, "app.example.com", ""]),
    }),
  ])();

const FORM = [
  { do: "go", to: NEW },
  { do: "press", name: "Use an image instead" },
  { do: "type", label: "Image", text: "ghcr.io/example/web:1" },
  { do: "type", label: "Domain", text: "app.example.com" },
] as const satisfies readonly PageStep[];

const SECRET = [
  { do: "type", label: "Name", text: "KEY" },
  { do: "type", label: "Value", text: "made-up" },
] as const satisfies readonly PageStep[];

const plan = (random: Random) =>
  random.pick<readonly PageStep[]>([
    [...FORM, { do: "press", name: "Deploy" }],
    [
      ...FORM,
      { do: "press", name: "More settings" },
      { do: "press", name: "Add secrets" },
      ...SECRET,
      { do: "press", name: "Deploy" },
      { do: "wait", ms: SECOND },
    ],
    [
      { do: "go", to: NEW },
      { do: "type", label: "Repo", text: REPO },
      { do: "wait", ms: SECOND },
      { do: "type", label: "Domain", text: "app.example.com" },
      { do: "press", name: "Deploy" },
    ],
    [
      { do: "go", to: `${SHOP}/change` },
      { do: "type", label: "Port", text: "8080" },
      { do: "press", name: "Change and deploy" },
      { do: "wait", ms: SECOND },
    ],
    [
      { do: "go", to: `${SHOP}/settings` },
      { do: "press", name: "Add secrets" },
      ...SECRET,
      { do: "press", name: "Save" },
      { do: "wait", ms: SECOND },
      { do: "press", name: "Remove KEY" },
      { do: "press", name: "Remove" },
    ],
    [
      { do: "go", to: `${SHOP}/settings` },
      { do: "press", name: "Remove" },
      { do: "press", name: "Remove" },
      { do: "wait", ms: SECOND },
    ],
    [
      { do: "go", to: SHOP },
      { do: "press", name: "Deploy" },
      { do: "wait", ms: SECOND },
      { do: "finish", works: random.chance(0.7) },
      { do: "wait", ms: 3 * SECOND },
    ],
    [
      { do: "go", to: SHOP },
      { do: "press", name: "Roll back" },
      { do: "press", name: "Roll back" },
      { do: "wait", ms: SECOND },
    ],
    [
      { do: "go", to: `${SHOP}/data` },
      { do: "press", name: "Back up now" },
      { do: "wait", ms: SECOND },
    ],
  ]);

const wrongList = ({ hash, hub }: Seen) => {
  if (hash !== LIST) {
    return null;
  }

  const rows = document.querySelectorAll("tbody tr").length;

  return rows === hub.held().projects.length
    ? null
    : "the list shows other projects than the hub has";
};

const speaksOfGone = ({ hub, text }: Seen) => {
  const { machines, projects: held } = hub.held();

  return machines.some(({ name }) => name === "edge-7") &&
    held.every(({ name }) => !text.includes(`${name} deploys without`)) &&
    text.includes("deploys without")
    ? "the page says that a project deploys, and it is gone"
    : null;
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
  atRest: (seen) => wrongList(seen) ?? speaksOfGone(seen) ?? unreadLog(seen),
  drops: /Signed out|No such|The hub knows no project/u,
  hides:
    /No machine here can run a project|is offline, so the hub can ask it|does not list edge-7/u,
  seals: true,
  somebody: SOMEBODY,
  steps: (random) =>
    Array.from({ length: 1 + random.int(3) }, () =>
      plan(random).flatMap((each) =>
        random.chance(0.3) ? [step(random), each] : [each]
      )
    ).flat(),
});
