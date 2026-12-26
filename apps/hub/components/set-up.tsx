import type { ReactNode } from "react";

import { ACTION, CardFoot, Panel } from "@/components/frame";
import { PageLink } from "@/components/page-link";
import { Clipped } from "@/components/popover";
import type { Project } from "@/lib/projects";
import { sourceText } from "@/lib/projects";
import { hrefOf } from "@/lib/route";

const Row = ({ children, label }: { children: ReactNode; label: string }) => (
  <div className="flex flex-wrap items-baseline gap-x-4 gap-y-1 px-4 py-3 text-sm">
    <dt className="text-muted w-44 shrink-0">{label}</dt>
    <dd className="flex min-w-0 flex-[1_1_12rem] flex-col gap-1">{children}</dd>
  </div>
);

const Mono = ({ children }: { children: string }) => (
  <Clipped className="font-mono text-xs leading-5">{children}</Clipped>
);

interface SetUpProps {
  /** Whether its machine lets the hub change it. */
  canChange: boolean;
  project: Project;
}

/** What a project is set to, which is what its next deploy uses, and the way to change it. */
export const SetUp = ({ canChange, project }: SetUpProps) => {
  const { machine, name, spec } = project;
  const { data, domains, health, https, port, source } = spec;

  return (
    <Panel
      flush
      foot={
        <CardFoot note="The next deploy uses this. A change is a release too, so you can roll it back.">
          {canChange ? (
            <PageLink
              className={ACTION}
              href={hrefOf({ kind: "project-form", of: { machine, name } })}
            >
              Change
            </PageLink>
          ) : undefined}
        </CardFoot>
      }
      title="Setup"
    >
      <dl className="divide-line flex flex-col divide-y">
        <Row label={source.image === undefined ? "Repo and branch" : "Image"}>
          <Clipped>{sourceText({ source })}</Clipped>
        </Row>
        {source.follow === undefined ? null : (
          <Row label="Deploys each push">{source.follow ? "Yes" : "No"}</Row>
        )}
        <Row label="Port">
          <span className="tabular-nums">{port}</span>
        </Row>
        <Row label="Checked at">
          <Mono>{health}</Mono>
        </Row>
        <Row label="Domains">
          {domains.map((domain) => (
            <Clipped key={domain}>{domain}</Clipped>
          ))}
        </Row>
        <Row label="HTTPS">
          {https ? "Its machine gets the certificates" : "Off"}
        </Row>
        <Row label="Folders it keeps">
          {data.length === 0
            ? "None"
            : data.map((folder) => <Mono key={folder}>{folder}</Mono>)}
        </Row>
      </dl>
    </Panel>
  );
};
