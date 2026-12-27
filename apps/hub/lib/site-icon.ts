import { addressOf, isSettled } from "@/lib/projects";
import type { Project } from "@/lib/projects";

/** A project by its name, with where it answers when that is known. */
export type SitedProject = Partial<Pick<Project, "deployment" | "domains">> &
  Pick<Project, "name">;

const PATHS = ["/favicon.ico", "/favicon.svg"] as const;

/**
 * Where a project's site may keep its own icon, likeliest first: on the first of its domains that
 * a browser can open. None for one that is not live anywhere.
 */
export const siteIconsOf = ({ deployment, domains = [] }: SitedProject) => {
  const home =
    (deployment?.live ?? null) === null ? undefined : domains.find(isSettled);

  return home === undefined
    ? []
    : PATHS.map((path) => `${addressOf(home)}${path}`);
};

const seen = new Map<string, "missing" | "there">();
const listeners = new Set<() => void>();

/** Keeps whether there is a picture at `address`, so no mark on the page asks for a missing one again. */
export const noteSiteIcon = (address: string, is: "missing" | "there") => {
  if (seen.get(address) === is) {
    return;
  }

  seen.set(address, is);

  for (const listener of listeners) {
    listener();
  }
};

export const subscribeSiteIcons = (listener: () => void) => {
  listeners.add(listener);

  return () => {
    listeners.delete(listener);
  };
};

/** The first of `addresses` not known to be missing, or null when none is left. */
export const siteIconIn = (addresses: readonly string[]) =>
  addresses.find((address) => seen.get(address) !== "missing") ?? null;

export const isSiteIconThere = (address: string | null) =>
  address !== null && seen.get(address) === "there";
