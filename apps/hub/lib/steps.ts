import type { Machine } from "@/lib/machines";
import { entryName } from "@/lib/market-ids";
import type { ProjectName } from "@/lib/projects";
import { hrefOf, SETTINGS_LABEL } from "@/lib/route";
import type { DotfilesPart, Route } from "@/lib/route";
import { databaseSubject, projectSubject } from "@/lib/subject";
import type { Known, Subject } from "@/lib/subject";

/** One step of the breadcrumb: a section, or the one thing the page is about. */
export interface Step {
  href: string | null;
  label: string;
  /** What the step names, where that is one thing with a mark of its own. */
  subject?: Subject;
  title?: boolean;
}

const MACHINES_STEP = {
  href: hrefOf({ kind: "machines", state: null }),
  label: "Machines",
} satisfies Step;

const machineSteps = (name: string, viewing: Machine | null) =>
  [
    MACHINES_STEP,
    {
      href: null,
      label: viewing?.name ?? name,
      subject: { kind: "machine", machine: viewing },
    },
  ] satisfies Step[];

const PROJECTS_STEP = {
  href: hrefOf({ kind: "projects" }),
  label: "Projects",
} satisfies Step;

const formSteps = (of: ProjectName | null, known: Known) =>
  (of === null
    ? [PROJECTS_STEP, { href: null, label: "New project", title: true }]
    : [
        PROJECTS_STEP,
        {
          href: hrefOf({ kind: "project", ...of, tab: "overview" }),
          label: of.name,
          subject: projectSubject(known, of),
        },
        { href: null, label: "Change", title: true },
      ]) satisfies Step[];

const DATABASES_STEP = {
  href: hrefOf({ kind: "databases" }),
  label: "Databases",
} satisfies Step;

const SETUPS_STEP = {
  href: hrefOf({ kind: "setups" }),
  label: "Setups",
} satisfies Step;

const FILES_LABEL = {
  changes: "What changed",
  use: "Use the files",
} satisfies Record<DotfilesPart, string>;

const setupStep = (id: string, { sets }: Known) => {
  const label = sets?.get(id) ?? (id === "new" ? "New files" : "Setup");

  return { label, href: hrefOf({ id, kind: "setup" }) } satisfies Step;
};

const filesSteps = (
  { part, set }: Extract<Route, { kind: "dotfiles" }>,
  known: Known
) => {
  if (set === undefined) {
    return [{ href: null, label: "Files" }] satisfies Step[];
  }

  const { label } = setupStep(set, known);

  return (
    part === undefined
      ? [SETUPS_STEP, { href: null, label }]
      : [
          SETUPS_STEP,
          { href: hrefOf({ kind: "dotfiles", set }), label },
          { href: null, label: FILES_LABEL[part] },
        ]
  ) satisfies Step[];
};

const setupSteps = (
  { id, part }: Extract<Route, { kind: "setup" }>,
  known: Known
) => {
  const step = setupStep(id, known);

  return (
    part === "sign-in"
      ? [SETUPS_STEP, step, { href: null, label: "Sign in", title: true }]
      : [SETUPS_STEP, { href: null, label: step.label }]
  ) satisfies Step[];
};

const PAGE_TITLE = {
  activity: "Activity",
  backups: "Backups",
  databases: "Databases",
  domains: "Domains",
  look: "Needs a look",
  machines: "Machines",
  overview: "Home",
  projects: "Projects",
  releases: "Releases",
  setups: "Setups",
  storage: "Storage",
  topology: "Topology",
} satisfies Partial<Record<Route["kind"], string>>;

const isPage = (
  route: Route
): route is Extract<Route, { kind: keyof typeof PAGE_TITLE }> =>
  Object.hasOwn(PAGE_TITLE, route.kind);

const NOTHING: Known = { machines: [] };

/** Where `route` sits, from its section down. `viewing` is the machine it names, as the hub knows it, or null. */
export const stepsOf = (
  route: Route,
  viewing: Machine | null,
  known: Known = NOTHING
) => {
  if (isPage(route)) {
    return [
      { href: null, label: PAGE_TITLE[route.kind], title: true },
    ] satisfies Step[];
  }

  switch (route.kind) {
    case "agents": {
      return route.machine === null
        ? ([{ href: null, label: "Factory", title: true }] satisfies Step[])
        : ([
            {
              href: hrefOf({ kind: "agents", machine: null }),
              label: "Factory",
              title: true,
            },
            {
              href: null,
              label: viewing?.name ?? route.machine,
              subject: { kind: "machine", machine: viewing },
            },
          ] satisfies Step[]);
    }

    case "backup-setup": {
      return [
        { href: hrefOf({ kind: "backups" }), label: PAGE_TITLE.backups },
        { href: null, label: "Set up backups", title: true },
      ] satisfies Step[];
    }

    case "database": {
      return [
        DATABASES_STEP,
        {
          href: null,
          label: route.name,
          subject: databaseSubject(known, route),
        },
      ] satisfies Step[];
    }

    case "database-form": {
      return [
        DATABASES_STEP,
        { href: null, label: "New database", title: true },
      ] satisfies Step[];
    }

    case "dotfiles": {
      return filesSteps(route, known);
    }

    case "machine": {
      return machineSteps(route.name, viewing);
    }

    case "marketplace": {
      return route.entry === undefined
        ? ([{ href: null, label: "Marketplace" }] satisfies Step[])
        : ([
            { href: hrefOf({ kind: "marketplace" }), label: "Marketplace" },
            {
              href: null,
              label: entryName(route.entry),
              subject: { id: route.entry, kind: "entry" },
            },
          ] satisfies Step[]);
    }

    case "skills": {
      const { name } = route as { name?: string };
      return (name === undefined ? [{ href: null, label: "Skills", title: true }] : [{ href: hrefOf({ kind: "skills" } as Route), label: "Skills" }, { href: null, label: name, title: true }]) as Step[];
    }

    case "project": {
      return [
        PROJECTS_STEP,
        {
          href: null,
          label: route.name,
          subject: projectSubject(known, route),
        },
      ] satisfies Step[];
    }

    case "project-form": {
      return formSteps(route.of, known);
    }

    case "provision": {
      return [
        MACHINES_STEP,
        { href: null, label: "New machine", title: true },
      ] satisfies Step[];
    }

    case "settings": {
      return [
        {
          href: hrefOf({ kind: "settings", section: "profile" }),
          label: "Settings",
        },
        { href: null, label: SETTINGS_LABEL[route.section] },
      ] satisfies Step[];
    }

    case "setup": {
      return setupSteps(route, known);
    }

    case "setup-form": {
      return [
        SETUPS_STEP,
        { href: null, label: "New setup", title: true },
      ] satisfies Step[];
    }

    default: {
      return route satisfies never;
    }
  }
};
