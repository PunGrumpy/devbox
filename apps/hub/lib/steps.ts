import { providerBrand, systemBrand } from "@/lib/brands";
import type { Brand } from "@/lib/brands";
import { INTEGRATIONS } from "@/lib/integrations";
import type { Machine } from "@/lib/machines";
import type { ProjectName } from "@/lib/projects";
import { hrefOf } from "@/lib/route";
import type { Route } from "@/lib/route";

/** One step of the breadcrumb: a section, or the machine or integration the page is about. */
export interface Step {
  brand?: Brand | null;
  href: string | null;
  label: string;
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
      brand:
        viewing === null
          ? null
          : (providerBrand(viewing.host?.hardware) ?? systemBrand(viewing)),
      href: null,
      label: viewing?.name ?? name,
    },
  ] satisfies Step[];

const PROJECTS_STEP = {
  href: hrefOf({ kind: "projects" }),
  label: "Projects",
} satisfies Step;

const formSteps = (of: ProjectName | null) =>
  (of === null
    ? [PROJECTS_STEP, { href: null, label: "New project", title: true }]
    : [
        PROJECTS_STEP,
        {
          href: hrefOf({ kind: "project", ...of, tab: "overview" }),
          label: of.name,
        },
        { href: null, label: "Change", title: true },
      ]) satisfies Step[];

/** Where `route` sits, from its section down. `viewing` is the machine it names, as the hub knows it, or null. */
export const stepsOf = (route: Route, viewing: Machine | null) => {
  switch (route.kind) {
    case "activity": {
      return [{ href: null, label: "Activity", title: true }] satisfies Step[];
    }

    case "agents": {
      return route.machine === null
        ? ([{ href: null, label: "Agents", title: true }] satisfies Step[])
        : ([
            {
              href: hrefOf({ kind: "agents", machine: null }),
              label: "Agents",
              title: true,
            },
            { href: null, label: viewing?.name ?? route.machine },
          ] satisfies Step[]);
    }

    case "integrations": {
      return route.integration === undefined
        ? ([{ href: null, label: "Integrations" }] satisfies Step[])
        : ([
            {
              href: hrefOf({ kind: "integrations" }),
              label: "Integrations",
            },
            { href: null, label: INTEGRATIONS[route.integration].name },
          ] satisfies Step[]);
    }

    case "look": {
      return [
        { href: null, label: "Needs a look", title: true },
      ] satisfies Step[];
    }

    case "machine": {
      return machineSteps(route.name, viewing);
    }

    case "machines": {
      return [{ href: null, label: "Machines", title: true }] satisfies Step[];
    }

    case "overview": {
      return [{ href: null, label: "Home", title: true }] satisfies Step[];
    }

    case "project": {
      return [
        PROJECTS_STEP,
        { href: null, label: route.name },
      ] satisfies Step[];
    }

    case "project-form": {
      return formSteps(route.of);
    }

    case "projects": {
      return [{ href: null, label: "Projects", title: true }] satisfies Step[];
    }

    case "provision": {
      return [
        MACHINES_STEP,
        { href: null, label: "New machine", title: true },
      ] satisfies Step[];
    }

    case "topology": {
      return [{ href: null, label: "Topology", title: true }] satisfies Step[];
    }

    default: {
      return route satisfies never;
    }
  }
};
