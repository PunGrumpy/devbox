import { hostnameIn, machineNamed, strayTunnels } from "@/lib/machines";
import type { Machine, Made, Snapshot } from "@/lib/machines";
import {
  addressOf,
  certificateText,
  isSettled,
  standingOf,
} from "@/lib/projects";
import type { Project } from "@/lib/projects";
import type { Route } from "@/lib/route";
import { remember } from "@/lib/same";
import type { Subject } from "@/lib/subject";

/** The columns of the list of domains. */
export const DOMAIN_HEADS = [
  "Domain",
  "Leads to",
  "Certificate",
  "Machine",
] as const;

/** One address on the internet that the hub knows of. */
export interface DomainRow {
  /** How its certificate stands, or that its machine is away. */
  readonly certificate: string;
  /** Where the address opens, or null while nothing answers there. */
  readonly href: string | null;
  /** Whether its machine is away, so the hub knows nothing newer. */
  readonly isAway: boolean;
  /** Whether something about it wants a look. */
  readonly isOpen: boolean;
  readonly leadsTo: string;
  readonly machine: string;
  readonly name: string;
  /** What it leads to, for its mark. */
  readonly subject: Subject;
  readonly to: Route;
}

const collator = new Intl.Collator("en", { numeric: true });

const ofProject = remember((project: Project) => {
  const { domains, machine, name, online } = project;
  const answers = online && standingOf(project).kind !== "none";

  return domains.map(
    (domain) =>
      ({
        machine,
        certificate: online ? certificateText(domain) : "Offline",
        href:
          answers && project.deployment.live !== null
            ? addressOf(domain)
            : null,
        isAway: !online,
        isOpen: online && !isSettled(domain),
        leadsTo: name,
        name: domain.name,
        subject: { project, kind: "project" },
        to: { machine, name, kind: "project", tab: "overview" },
      }) satisfies DomainRow
  );
});

const ofTunnel = remember(
  (made: Made, isStray: boolean, known: Machine | null) =>
    ({
      certificate: isStray ? "May still answer" : "At Cloudflare",
      href: made.url,
      isAway: false,
      isOpen: isStray,
      leadsTo: "T3 Code",
      machine: known?.name ?? made.name,
      name: hostnameIn(made),
      subject: { kind: "machine", machine: known },
      to:
        isStray || known === null
          ? { integration: "cloudflare", kind: "integrations" }
          : { kind: "machine", name: known.name, tab: "overview" },
    }) satisfies DomainRow
);

const ofTunnels = (
  snapshot: Pick<Snapshot, "cloudflare" | "machines" | "tunnels">
) => {
  const strays = new Set(strayTunnels(snapshot).map(({ url }) => url));

  return (snapshot.tunnels ?? []).map((made) =>
    ofTunnel(
      made,
      strays.has(made.url),
      machineNamed(snapshot.machines, made.name)
    )
  );
};

/**
 * Every address on the internet the hub knows of: each project's domains, and each machine it
 * published through Cloudflare. Those that want a look come first, then by name.
 */
export const domainRows = (
  projects: readonly Project[],
  snapshot: Pick<Snapshot, "cloudflare" | "machines" | "tunnels">
) =>
  [
    ...projects.flatMap((project) => ofProject(project)),
    ...ofTunnels(snapshot),
  ].toSorted(
    (a, b) =>
      Number(b.isOpen) - Number(a.isOpen) || collator.compare(a.name, b.name)
  );

/** What a row of the list says of a domain in words. */
export const domainWords = ({
  certificate,
  leadsTo,
  machine,
  name,
}: DomainRow) => [name, leadsTo, machine, certificate];

/** The rows whose name, certificate, machine or what they lead to holds `query`. */
export const domainsFound = (rows: readonly DomainRow[], query: string) => {
  const wanted = query.trim().toLowerCase();

  return rows.filter((row) =>
    domainWords(row).some((text) => text.toLowerCase().includes(wanted))
  );
};
