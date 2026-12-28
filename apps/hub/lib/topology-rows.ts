import { baseOf } from "@/lib/brands";
import {
  backupKind,
  databaseStanding,
  databaseWorkedAt,
  engineText,
} from "@/lib/databases";
import type { FleetDatabase } from "@/lib/databases";
import { fullestDisk, storageOf } from "@/lib/disks";
import { countWords } from "@/lib/host";
import { ago, lastSeen, meter, shareOf, t3Status } from "@/lib/machines";
import type { Machine } from "@/lib/machines";
import { releaseNamed, shortOf } from "@/lib/projects";
import type { DomainThing, ProjectThing, Thing } from "@/lib/topology";
import type { Fold } from "@/lib/topology-map";
import { portsText } from "@/lib/topology-words";

const PERCENT = 100;

/** The readings on the head of a machine's card: its CPU, its memory and its fullest disk. */
export const metersOf = (machine: Machine) => {
  const { vitals } = machine;
  const disk = fullestDisk(storageOf(machine)?.disks ?? []);

  return [
    ...(vitals === null || vitals.cpu === null
      ? []
      : [meter("cpu", vitals.cpu / PERCENT)]),
    ...(vitals === null ? [] : [meter("memory", shareOf(vitals.memory))]),
    ...(disk === null ? [] : [disk.meter]),
  ];
};

/** What stands after the name of `thing`: its ports, its release or its engine, or null. */
export const atText = (thing: Exclude<Thing, { kind: "machine" }>) => {
  switch (thing.kind) {
    case "service": {
      const { more, shown } = portsText(thing.of);

      return more === 0 ? shown || null : `${shown} +${more}`;
    }

    case "project": {
      const { of } = thing;
      const release = releaseNamed(of, of.deployment.live);

      return release === null ? null : shortOf(release);
    }

    case "database": {
      return engineText(thing.of);
    }

    case "domain": {
      return null;
    }

    default: {
      return thing satisfies never;
    }
  }
};

const backupText = (database: FleetDatabase, now: number) => {
  const kind = backupKind(database);

  if (kind !== "ready") {
    return kind === "none" ? "No backups" : null;
  }

  if (database.backup?.running === true) {
    return "Backing up now";
  }

  const at = databaseWorkedAt(database);

  return at === null ? "No backup yet" : `Backed up ${ago(at, now)}`;
};

const releaseText = ({ of, standing, text }: ProjectThing, now: number) => {
  const release = releaseNamed(of, of.deployment.live);

  return standing.kind !== "live" || release === null
    ? text
    : `Deployed ${ago(release.askedAt, now)}`;
};

const PLACES = {
  every: null,
  machine: null,
  some: "Some addresses",
  tailnet: "Tailscale only",
};

const calmText = (
  thing: Exclude<Thing, DomainThing | { kind: "machine" }>,
  now: number
) => {
  if (thing.kind === "service") {
    return PLACES[thing.of.reach];
  }

  if (thing.kind === "project") {
    return releaseText(thing, now);
  }

  return databaseStanding(thing.of) === "up"
    ? backupText(thing.of, now)
    : thing.text;
};

/** How `thing` is now, for the end of its row: what is wrong with it, or else what it did last. */
export const nowText = (thing: Thing, now: number) => {
  if (thing.trouble !== null) {
    return thing.text;
  }

  if (thing.kind === "machine") {
    const seen = lastSeen(thing.of, now);

    return seen === null ? thing.text : `Offline, ${seen}`;
  }

  return thing.kind === "domain" || thing.text === "Offline"
    ? null
    : calmText(thing, now);
};

/** Whether `thing` is T3 Code, which has an address to open and a version to say. */
export const isT3 = (thing: Thing) =>
  thing.kind === "service" &&
  baseOf(thing.of.unit ?? thing.of.name) === "t3code";

/**
 * One more fact for the end of the row of `thing`, from what else its machine reports, or null.
 * T3 Code has its version there, or that it does not answer.
 */
export const factOn = (thing: Thing, machine: Machine) => {
  if (!isT3(thing) || thing.trouble !== null) {
    return null;
  }

  const status = t3Status(machine);

  if (status.kind === "silent") {
    return "Not answering";
  }

  return status.kind === "answered" ? status.version : null;
};

/** What the end of a card says of the rows a press on it opens. */
export const foldText = (
  { count, hasTailscale }: Fold,
  kind: "machine" | "tailscale"
) => {
  if (kind === "tailscale") {
    return countWords(count, "more device");
  }

  return `${count} more, for this machine${hasTailscale ? " and Tailscale" : " only"}`;
};

/** The colour of the words that say what is wrong with a thing. */
export const TROUBLE_TONE = {
  failed: "text-destructive",
  look: "text-severity-warning",
} as const;
