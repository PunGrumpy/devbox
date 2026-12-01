import type { App, Machine, Rex } from "@/lib/machines";
import { APPS } from "@/lib/recipe";

/** A program in a Rex terminal that waits for you or has failed. */
export interface Attention {
  readonly key: string;
  readonly sentence: string;
  readonly status: "blocked" | "failed";
}

export interface AppView {
  readonly attention: readonly Attention[];
  readonly detail: string | null;
  readonly id: string;
  readonly name: string;
  readonly state: "installed" | "running" | "stopped";
  readonly url: string | null;
  readonly version: string | null;
}

const programName = (app: string | null, name: string) =>
  app ?? name.split("/").at(-1) ?? name;

const attentionOf = (rex: Rex) =>
  rex.sessions.flatMap(({ id, label, programs }) =>
    programs.flatMap(({ app, name, status }, index) => {
      if (status !== "blocked" && status !== "failed") {
        return [];
      }

      const who = programName(app, name);
      const where = label === null ? who : `${who} in ${label}`;

      return [
        {
          key: `${id}/${index}`,
          sentence:
            status === "blocked"
              ? `${where} is waiting for you`
              : `${where} failed`,
          status,
        } satisfies Attention,
      ];
    })
  );

const sessionsOf = (count: number) =>
  count === 1 ? "1 session" : `${count} sessions`;

const linkOf = (address: string | null) =>
  address?.startsWith("https://") === true ? address : null;

const KNOWN = new Set<string>(APPS.map(({ id }) => id));

const WITHOUT_A_SERVER = new Set<string>(["herdr"]);

const stateOf = (id: string, running: boolean) => {
  if (WITHOUT_A_SERVER.has(id)) {
    return "installed";
  }

  return running ? "running" : "stopped";
};

const viewOf = (
  id: string,
  name: string,
  reported: App | null,
  rex: Rex | null
) =>
  ({
    id,
    name,
    attention: rex === null ? [] : attentionOf(rex),
    detail: rex === null ? null : sessionsOf(rex.sessions.length),
    state: stateOf(id, rex !== null || reported?.running === true),
    url: linkOf(rex?.address ?? null),
    version: reported?.version ?? rex?.version ?? null,
  }) satisfies AppView;

/**
 * The apps a machine reports: Rex, herdr and Orca in the order the Add a machine sheet offers
 * them, then any app a newer spoke names, by its id.
 */
export const appsOf = (machine: Machine) => [
  ...APPS.flatMap(({ id, name }) => {
    const reported = machine.apps.find((app) => app.id === id) ?? null;
    const rex = id === "rex" ? machine.rex : null;

    return reported === null && rex === null
      ? []
      : [viewOf(id, name, reported, rex)];
  }),
  ...machine.apps.flatMap((app) =>
    KNOWN.has(app.id) ? [] : [viewOf(app.id, app.id, app, null)]
  ),
];
