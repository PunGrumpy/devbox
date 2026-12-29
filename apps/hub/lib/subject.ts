import { databaseNamed } from "@/lib/databases";
import type { FleetDatabase } from "@/lib/databases";
import type { Machine } from "@/lib/machines";
import type { EntryId } from "@/lib/market-ids";
import { isProject } from "@/lib/projects";
import type { Project, ProjectName } from "@/lib/projects";
import type { SitedProject } from "@/lib/site-icon";

/** Something a page can name, with what its mark is drawn from. Null is one the hub has not told of. */
export type Subject =
  | {
      readonly database: Pick<FleetDatabase, "engine"> | null;
      readonly kind: "database";
    }
  | { readonly id: EntryId; readonly kind: "entry" }
  | {
      readonly kind: "machine";
      readonly machine: Pick<Machine, "host" | "kind" | "tailscale"> | null;
    }
  | { readonly kind: "project"; readonly project: SitedProject };

/** What the hub knows of the things a page can name. */
export interface Known {
  readonly machines: readonly Machine[];
  /** What the hub deploys, or null while it has not said. */
  readonly projects?: readonly Project[] | null;
  /** What each set of dotfiles is called, by its id. */
  readonly sets?: ReadonlyMap<string, string>;
}

/** The project `named`, by its name alone where the hub has not told of it. */
export const projectSubject = (
  { projects }: Pick<Known, "projects">,
  named: ProjectName
) =>
  ({
    kind: "project",
    project: projects?.find((each) => isProject(each, named)) ?? {
      name: named.name,
    },
  }) satisfies Subject;

export const databaseSubject = (
  { machines }: Pick<Known, "machines">,
  named: Pick<FleetDatabase, "machine" | "name">
) =>
  ({
    database: databaseNamed(machines, named),
    kind: "database",
  }) satisfies Subject;
