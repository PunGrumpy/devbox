import { keyOf } from "@/lib/attention";
import type { Item, Severity } from "@/lib/attention";
import { isTailscaleOnly } from "@/lib/machines";
import type { Machine } from "@/lib/machines";
import { standingOf, visitorsGet, whyText } from "@/lib/projects";
import type { Project } from "@/lib/projects";
import { hrefOf } from "@/lib/route";

/** Something that needs a look: an item a machine raises, or a project that stands badly. */
export type Look =
  | {
      readonly at: string | null;
      readonly item: Item;
      readonly kind: "machine";
      readonly machine: Machine;
      readonly severity: Severity;
    }
  | {
      readonly at: string | null;
      readonly detail: string;
      readonly kind: "project";
      readonly project: Project;
      readonly sentence: string;
      readonly severity: Severity;
    };

const projectLook = (project: Project) => {
  const standing = standingOf(project);

  if (!project.online) {
    return [];
  }

  if (standing.kind === "down") {
    return [
      {
        at: null,
        detail: visitorsGet(project),
        kind: "project",
        sentence: "Not running.",
        severity: "urgent",
        project,
      } satisfies Look,
    ];
  }

  if (standing.kind !== "failed") {
    return [];
  }

  const { askedAt, endedAt, id, step, why } = standing.release;

  return [
    {
      at: endedAt ?? askedAt,
      detail: [why === null ? "" : whyText(why), visitorsGet(project)]
        .filter(Boolean)
        .join(" "),
      kind: "project",
      sentence:
        step === null
          ? `Release ${id} failed.`
          : `Release ${id} failed at ${step}.`,
      severity: "urgent",
      project,
    } satisfies Look,
  ];
};

const timeOf = ({ at }: Look) => (at === null ? 0 : Date.parse(at));

/**
 * Everything that needs a look, newest first: what each machine raises, and every project that is
 * down or whose last deploy failed. A device that is only on the tailnet raises nothing here, as on
 * Home, and a project on an offline machine is left to its machine, since what the hub knows of it
 * is old.
 */
export const looksOf = (
  items: readonly Item[],
  machines: readonly Machine[],
  projects: readonly Project[]
) => {
  const reporting = new Map(
    machines.flatMap((machine) =>
      isTailscaleOnly(machine) ? [] : [[machine.name, machine] as const]
    )
  );

  return [
    ...projects.flatMap<Look>(projectLook),
    ...items.flatMap<Look>((item) => {
      const machine = reporting.get(item.machine);

      return machine === undefined
        ? []
        : [
            {
              at: item.at,
              kind: "machine",
              severity: item.severity,
              item,
              machine,
            },
          ];
    }),
  ].toSorted((a, b) => timeOf(b) - timeOf(a));
};

/** The three parts of the page, in the order it shows them. */
export const LOOK_BANDS = [
  { severity: "urgent", title: "Needs you now" },
  { severity: "warning", title: "When you have a moment" },
  { severity: "info", title: "For your information" },
] as const satisfies readonly { severity: Severity; title: string }[];

/** How many of `looks` need the person now, which is what the sidebar counts. */
export const urgentCount = (looks: readonly Look[]) =>
  looks.filter(({ severity }) => severity === "urgent").length;

/** What tells one thing that needs a look from the others, for as long as it does. */
export const idOf = (look: Look) =>
  look.kind === "machine"
    ? keyOf(look.item)
    : hrefOf({
        kind: "project",
        machine: look.project.machine,
        name: look.project.name,
      });
