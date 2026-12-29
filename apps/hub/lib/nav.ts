import type { OutlineName } from "@/components/icons";
import { needsText } from "@/lib/agents";
import { SETTINGS_LABEL } from "@/lib/route";
import type { Route, SettingsSection } from "@/lib/route";
import type { Offer, Offers } from "@/lib/search";

/** One area of the hub, as the sidebar lists it. */
export interface Area {
  /** What its row counts when that needs the person: agents that need you, or things that need a look. */
  readonly counts?: "agents" | "looks";
  readonly icon: OutlineName;
  readonly label: string;
  /** What a hub must have for the area to be there. Every hub has one without it. */
  readonly offer?: Offer;
  readonly to: Route;
}

/** Areas that belong together, under a title unless they come first. */
export interface AreaGroup {
  readonly areas: readonly Area[];
  readonly title: string | null;
}

/**
 * The hub's areas, in the order the sidebar and the phone's menu list them. It names no machine and
 * no project, so a row never moves: what each of those is doing is on the pages, and the switcher in
 * the top bar goes from one to the next.
 */
export const AREA_GROUPS: readonly AreaGroup[] = [
  {
    areas: [
      { icon: "home", label: "Home", to: { kind: "overview" } },
      {
        counts: "looks",
        icon: "look",
        label: "Needs a look",
        to: { kind: "look" },
      },
      {
        icon: "activity",
        label: "Activity",
        to: { kind: "activity", show: "all" },
      },
    ],
    title: null,
  },
  {
    areas: [
      {
        icon: "projects",
        label: "Projects",
        offer: "projects",
        to: { kind: "projects" },
      },
      {
        icon: "database",
        label: "Databases",
        offer: "projects",
        to: { kind: "databases" },
      },
      {
        icon: "releases",
        label: "Releases",
        offer: "projects",
        to: { kind: "releases" },
      },
      {
        icon: "globe",
        label: "Domains",
        offer: "projects",
        to: { kind: "domains" },
      },
    ],
    title: "Deploy",
  },
  {
    areas: [
      {
        icon: "machines",
        label: "Machines",
        to: { kind: "machines", state: null },
      },
      { icon: "terminal", label: "Dotfiles", to: { kind: "dotfiles" } },
      {
        counts: "agents",
        icon: "agents",
        label: "Factory",
        to: { kind: "agents", machine: null },
      },
      { icon: "backups", label: "Backups", to: { kind: "backups" } },
      { icon: "storage", label: "Storage", to: { kind: "storage" } },
      { icon: "network", label: "Topology", to: { kind: "topology" } },
    ],
    title: "Fleet",
  },
  {
    areas: [
      { icon: "store", label: "Marketplace", to: { kind: "marketplace" } },
      {
        icon: "settings",
        label: "Settings",
        to: { kind: "settings", section: "profile" },
      },
    ],
    title: "Hub",
  },
];

const partOf = (icon: OutlineName, section: SettingsSection) =>
  ({
    icon,
    label: SETTINGS_LABEL[section],
    to: { kind: "settings", section },
  }) satisfies Area;

/** The parts of Settings, which take the areas' place in the sidebar while one of them shows. */
export const SETTINGS_GROUPS: readonly AreaGroup[] = [
  {
    areas: [
      partOf("user", "profile"),
      partOf("theme", "appearance"),
      partOf("keyboard", "shortcuts"),
    ],
    title: "You",
  },
  {
    areas: [
      partOf("info", "general"),
      partOf("people", "people"),
      partOf("key", "agents"),
      partOf("look", "notices"),
    ],
    title: "Hub",
  },
];

/** The groups a hub with `offers` has, without the areas it lacks. */
export const areasFor = (offers: Offers) =>
  AREA_GROUPS.flatMap(({ areas, title }) => {
    const has = areas.filter(
      ({ offer }) => offer === undefined || offers.has(offer)
    );

    return has.length === 0 ? [] : [{ areas: has, title } satisfies AreaGroup];
  });

/** Which of its two lists the sidebar shows: the hub's areas, or the parts of Settings. */
export type NavLevel = "areas" | "settings";

/** The list that a page belongs to. */
export const navLevelOf = (route: Route | null) =>
  (route?.kind === "settings" ? "settings" : "areas") satisfies NavLevel;

interface Waiting {
  /** How many agents need the person. */
  readonly agents: number;
  /** How many things need a look. */
  readonly looks: number;
  /** How many of those need it now. */
  readonly urgent: number;
}

/** What the sidebar's counts say, in words, for where its rows do not show, and whether some of it needs the person now. */
export const waitsOf = ({ agents, looks, urgent }: Waiting) => ({
  isUrgent: agents + urgent > 0,
  waits: [
    looks > 0 && `${looks} ${looks === 1 ? "needs" : "need"} a look`,
    urgent > 0 && `${urgent} now`,
    agents > 0 && needsText(agents),
  ].filter((said) => said !== false),
});

const HELD_BY = new Map<Route["kind"], Route["kind"]>([
  ["backup-setup", "backups"],
  ["copy-setup", "machines"],
  ["database", "databases"],
  ["database-form", "databases"],
  ["machine", "machines"],
  ["project", "projects"],
  ["project-form", "projects"],
  ["provision", "machines"],
]);

const isPart = (route: Route) =>
  (route.kind === "marketplace" && route.entry !== undefined) ||
  (route.kind === "dotfiles" && route.set !== undefined);

/** What `aria-current` says of an area at `to` while `route` shows: the page itself, or that the page is part of it. */
export const currentOf = (route: Route, to: Route) => {
  if (route.kind === "settings" && to.kind === "settings") {
    return route.section === to.section ? "page" : undefined;
  }

  if (route.kind === to.kind) {
    return isPart(route) ? "true" : "page";
  }

  return HELD_BY.get(route.kind) === to.kind ? "true" : undefined;
};
