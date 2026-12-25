import type { Project } from "@devbox/machine/project.ts";

import type { HubMachine } from "./hub.ts";
import { json, refuse } from "./login.ts";
import type { ServedHost } from "./sample.ts";

/** The path of every machine's projects in one list. */
export const PROJECTS_PATH = "/api/projects";

/** What the list is read from: when, and each machine with the projects its inventory holds. */
export interface Holding {
  readonly generatedAt: string;
  readonly machines: readonly (Pick<HubMachine, "name" | "state"> & {
    readonly host?: Pick<ServedHost, "projects">;
  })[];
}

/** A project, with the machine it runs on and whether that machine is online. */
export type HeldProject = Project & {
  readonly machine: string;
  readonly online: boolean;
};

const compared = (one: string, other: string) => {
  if (one === other) {
    return 0;
  }

  return one < other ? -1 : 1;
};

/**
 * The projects of every machine, by project name and then by machine. An offline machine's are as
 * its last inventory said. A hub on a machine has none, since no spoke sends it an inventory.
 */
export const projectsOf = ({ machines }: Pick<Holding, "machines">) =>
  machines
    .flatMap(({ host, name, state }) =>
      (host?.projects ?? []).map(
        (project) =>
          ({
            ...project,
            machine: name,
            online: state !== "offline",
          }) satisfies HeldProject
      )
    )
    .toSorted(
      (a, b) => compared(a.name, b.name) || compared(a.machine, b.machine)
    );

/** The reply to a signed-in request for `PROJECTS_PATH`. */
export const projectsReply = (method: string, holding: Holding) =>
  method === "GET"
    ? json(200, {
        generatedAt: holding.generatedAt,
        projects: projectsOf(holding),
      })
    : refuse(405, "Use GET.", { allow: "GET" });
