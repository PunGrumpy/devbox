"use client";

import { useEffect, useState } from "react";

import { DeployLog } from "@/components/deploy";
import { ACTION, BusyLabel, EmptyCard } from "@/components/frame";
import { LogView } from "@/components/log-view";
import { SeverityMark } from "@/components/mark";
import { Select } from "@/components/select";
import { TabSection, TOOL_SELECT } from "@/components/tab-parts";
import { EMPTY_LOG } from "@/lib/install";
import { requestProjectLog } from "@/lib/project-ops";
import type { ProjectLog } from "@/lib/project-ops";
import { releaseNamed } from "@/lib/projects";
import type { Project, ProjectName } from "@/lib/projects";
import { router } from "@/lib/route";
import { markSignedOut } from "@/lib/store";

interface AppRead {
  readonly log: ProjectLog | null;
  readonly of: string;
  readonly trouble: string | null;
}

const useAppLog = (
  { machine, name }: ProjectName,
  live: string | null,
  asked: boolean
) => {
  const [turn, setTurn] = useState(0);
  const [read, setRead] = useState<AppRead | null>(null);
  const of = `${live} ${turn}`;

  useEffect(() => {
    let here = true;

    const settle = (outcome: Awaited<ReturnType<typeof requestProjectLog>>) => {
      if (outcome.ok) {
        setRead({ of, log: outcome.value, trouble: null });
      } else if (outcome.signedOut) {
        markSignedOut();
      } else {
        setRead((before) => ({
          of,
          log: before?.log ?? null,
          trouble: outcome.message,
        }));
      }
    };

    const ask = async () => {
      const outcome = await requestProjectLog(
        { machine, name },
        { log: "app", release: null }
      );

      if (here) {
        settle(outcome);
      }
    };

    if (asked) {
      void ask();
    }

    return () => {
      here = false;
    };
  }, [asked, machine, name, of]);

  return {
    again: () => {
      setTurn(turn + 1);
    },
    log: read?.log ?? null,
    reading: asked && read?.of !== of,
    trouble: read?.trouble ?? null,
  };
};

const AppLines = ({
  control: { log, trouble },
  name,
}: {
  control: ReturnType<typeof useAppLog>;
  name: string;
}) => (
  <>
    {trouble === null ? null : (
      <p className="flex items-start gap-2 text-sm" role="alert">
        <SeverityMark severity="urgent" />
        <span className="min-w-0 wrap-anywhere">{trouble}</span>
      </p>
    )}
    {log === null ? null : (
      <LogView
        className="max-h-[32rem]"
        empty="Its container has printed nothing."
        label={`App log of ${name}`}
        log={{ ...EMPTY_LOG, lines: log.lines }}
        numbered={false}
        title={
          <>
            {name}
            <span className="text-muted"> / </span>
            {`release ${log.release}`}
          </>
        }
      />
    )}
    {log === null && trouble === null ? (
      <EmptyCard>Reading what its container printed last.</EmptyCard>
    ) : null}
  </>
);

const APP = "app";

interface ProjectLogsProps {
  project: Project;
  /** The release whose deploy log the address names, or undefined for what the app prints. */
  release: string | undefined;
  /** Whether the tab shows. Nothing is read before it does. */
  shown: boolean;
}

/**
 * The Logs tab: what the project's container printed last, or what the deploy of one release said.
 * The release is in the address, so a row of Releases opens its own log here.
 */
export const ProjectLogs = ({ project, release, shown }: ProjectLogsProps) => {
  const { deployment, machine, name, releases } = project;
  const { live, next } = deployment;
  const named = releaseNamed(project, release ?? null);
  const first = live === null ? (releases.at(0)?.id ?? null) : null;
  const chosen = named?.id ?? first;

  const app = useAppLog(
    project,
    live,
    shown && live !== null && chosen === null
  );

  if (live === null && releases.length === 0) {
    return (
      <EmptyCard>
        Nothing to read yet. A deploy says what it does here.
      </EmptyCard>
    );
  }

  return (
    <TabSection
      action={
        <>
          <Select
            className={`${TOOL_SELECT} max-w-72`}
            label="Log"
            labelShown={false}
            onChoose={(value) => {
              router.navigate(
                value === APP
                  ? { machine, name, kind: "project", tab: "logs" }
                  : {
                      machine,
                      name,
                      kind: "project",
                      release: value,
                      tab: "logs",
                    }
              );
            }}
            options={[
              ...(live === null
                ? []
                : [{ label: "What the app prints", value: APP }]),
              ...releases.map(({ id }) => ({
                label: `Deploy of release ${id}`,
                value: id,
              })),
            ]}
            value={chosen ?? APP}
          />
          {chosen === null ? (
            <button
              aria-busy={app.reading}
              className={ACTION}
              onClick={() => {
                if (!app.reading) {
                  app.again();
                }
              }}
              type="button"
            >
              <BusyLabel
                busy={app.reading}
                idle="Read again"
                working="Reading…"
              />
            </button>
          ) : null}
        </>
      }
      title="Logs"
    >
      {release !== undefined && named === null ? (
        <p className="text-muted text-sm wrap-anywhere">
          {`${machine} no longer has release ${release}.`}
        </p>
      ) : null}
      {chosen === null ? <AppLines control={app} name={name} /> : null}
      {chosen !== null && shown ? (
        <DeployLog following={next === chosen} id={chosen} project={project} />
      ) : null}
    </TabSection>
  );
};
