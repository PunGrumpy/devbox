import { memo, useMemo } from "react";

import { SystemMark } from "@/components/brand";
import { EmptyCard } from "@/components/frame";
import { LinkOutIcon } from "@/components/icons";
import {
  FlushHead,
  FlushTable,
  MenuCell,
  NoneShown,
  RowName,
  TEXT_LINK,
  ToolSearch,
  ListRows,
  WidestRows,
  ListBar,
} from "@/components/list";
import { SeverityMark } from "@/components/mark";
import { PageLink } from "@/components/page-link";
import { Clipped } from "@/components/popover";
import { Away } from "@/components/standing";
import { SubjectMark } from "@/components/subject-mark";
import {
  DOMAIN_HEADS,
  domainRows,
  domainsFound,
  domainWords,
} from "@/lib/domains";
import type { DomainRow } from "@/lib/domains";
import { useFilled } from "@/lib/filled";
import { foundWords } from "@/lib/found-words";
import { useKeptWords } from "@/lib/kept";
import { machineNamed } from "@/lib/machines";
import type { Machine, Snapshot } from "@/lib/machines";
import type { Project } from "@/lib/projects";
import { hrefOf } from "@/lib/route";

const RowView = ({
  machine,
  row: {
    certificate,
    href,
    isAway,
    isOpen,
    leadsTo,
    name,
    subject,
    to,
    ...row
  },
}: {
  machine: Machine | null;
  row: DomainRow;
}) => (
  <tr className="group hover:bg-fg/6 relative transition-[background-color] duration-(--speed-quick)">
    <td data-narrow="name">
      <RowName href={hrefOf(to)} isLong name={name} />
    </td>
    <td className="text-muted" data-narrow="about">
      <span className="flex items-center gap-2">
        <SubjectMark subject={subject} />
        <Clipped className="max-w-[max(7rem,min(12rem,10cqw))]">
          {leadsTo}
        </Clipped>
      </span>
    </td>
    <td data-narrow="state">
      <span
        className={`flex items-center gap-2 ${isOpen ? "text-fg" : "text-muted"}`}
      >
        {isAway ? (
          <Away />
        ) : (
          <SeverityMark severity={isOpen ? "warning" : "info"} />
        )}
        <Clipped>{certificate}</Clipped>
      </span>
    </td>
    <td className="@min-[40rem]:w-full" data-narrow="fact">
      <span className="flex items-center gap-2">
        {machine === null ? null : <SystemMark machine={machine} />}
        <Clipped className="max-w-[max(6.5rem,min(12rem,10cqw))]">
          {row.machine}
        </Clipped>
      </span>
    </td>
    <MenuCell>
      {href === null ? null : (
        <a
          aria-label={`Open ${name}`}
          className="edge text-muted hover:text-fg relative grid size-(--control) shrink-0 place-items-center rounded-full [--fill:var(--page)] pointer-coarse:after:absolute pointer-coarse:after:-inset-3"
          href={href}
          rel="noreferrer"
          target="_blank"
        >
          <LinkOutIcon className="size-3.5" />
        </a>
      )}
    </MenuCell>
  </tr>
);

const Row = memo(RowView);

interface FleetDomainsProps {
  projects: readonly Project[];
  snapshot: Pick<Snapshot, "cloudflare" | "machines" | "tunnels">;
}

/**
 * Every address on the internet that leads to one of the hub's machines, in one place: what answers
 * there, how its certificate stands, and a way to open it.
 */
export const FleetDomains = ({ projects, snapshot }: FleetDomainsProps) => {
  const [query, setQuery] = useKeptWords("search", "");

  const rows = useMemo(
    () => domainRows(projects, snapshot),
    [projects, snapshot]
  );

  const found = domainsFound(rows, query);
  const fill = useFilled(found, { words: domainWords });

  const draw = (row: DomainRow) => (
    <Row
      key={`${row.machine}/${row.leadsTo}/${row.name}`}
      machine={machineNamed(snapshot.machines, row.machine)}
      row={row}
    />
  );

  if (rows.length === 0) {
    return (
      <EmptyCard>
        No domains yet. A project answers at the domains you give it, once their
        DNS records lead to its machine.{" "}
        <PageLink className={TEXT_LINK} href={hrefOf({ kind: "projects" })}>
          See your projects
        </PageLink>
      </EmptyCard>
    );
  }

  return (
    <>
      <ListBar said={foundWords(found, rows, "domain")}>
        <ToolSearch label="Search domains" onChange={setQuery} value={query} />
      </ListBar>
      {found.length === 0 ? (
        <NoneShown
          onClear={() => {
            setQuery("");
          }}
          query={query}
          searched="domain, project or machine"
        />
      ) : (
        <FlushTable label="Domains" show={fill.show}>
          <FlushHead heads={DOMAIN_HEADS} menu />
          <ListRows fill={fill}>{draw}</ListRows>
          <WidestRows of={fill.widest}>{draw}</WidestRows>
        </FlushTable>
      )}
    </>
  );
};
