"use client";

import { useRef, useState } from "react";
import type { PropsWithChildren } from "react";

import { useFocusBack } from "@/components/actions";
import {
  ACTION,
  BusyLabel,
  CardFoot,
  EmptyCard,
  Panel,
  UNDERLINED_LINK,
} from "@/components/frame";
import { TEXT_LINK } from "@/components/list";
import { RunMark, SeverityMark } from "@/components/mark";
import { PageLink } from "@/components/page-link";
import { Clipped } from "@/components/popover";
import { exactTime } from "@/lib/activity";
import { staleText } from "@/lib/attention";
import { ago, span, workedAt } from "@/lib/machines";
import type { Backup } from "@/lib/machines";
import { ACT_WORDS } from "@/lib/project-acts";
import { requestBackup } from "@/lib/project-ops";
import { foldersOf, isProject } from "@/lib/projects";
import type { Project } from "@/lib/projects";
import { projectsStore } from "@/lib/projects-store";
import { hrefOf } from "@/lib/route";
import { markSignedOut } from "@/lib/store";

const DOCS = "https://github.com/PunGrumpy/devbox/blob/main/docs/projects.md";

const DocsLink = ({ children, to }: PropsWithChildren<{ to: string }>) => (
  <a
    className={UNDERLINED_LINK}
    href={`${DOCS}#${to}`}
    rel="noreferrer"
    target="_blank"
  >
    {children}
  </a>
);

const When = ({ at, now }: { at: string; now: number }) => (
  <time className="tabular-nums" dateTime={at} title={exactTime(at)}>
    {ago(at, now)}
  </time>
);

interface TroubledProps extends PropsWithChildren {
  machine: string;
}

const Troubled = ({ children, machine }: TroubledProps) => (
  <span className="text-fg flex items-start gap-2">
    <SeverityMark severity="warning" />
    <span className="min-w-0 wrap-anywhere">
      {children} Run{" "}
      <code className="font-mono text-xs">sudo journalctl -u devboxd</code>
      {` on ${machine} to see why. See also `}
      <DocsLink to="bring-it-back">Bring it back</DocsLink>.
    </span>
  </span>
);

interface LastProps {
  last: Backup;
  machine: string;
  now: number;
  stale: boolean;
}

const Last = ({ last, machine, now, stale }: LastProps) => {
  const worked = workedAt(last);

  if (stale) {
    return (
      <Troubled machine={machine}>
        {staleText(worked === null ? null : span(now - Date.parse(worked)))}
      </Troubled>
    );
  }

  if (last.last === "never") {
    return "Not backed up yet.";
  }

  if (last.last === "ok") {
    return (
      <>
        Backed up <When at={last.at} now={now} />.{" "}
        <DocsLink to="bring-it-back">How to bring it back</DocsLink>
      </>
    );
  }

  return (
    <Troubled machine={machine}>
      The last backup failed <When at={last.at} now={now} />.{" "}
      {worked === null ? (
        "None has worked yet."
      ) : (
        <>
          The last one that worked was <When at={worked} now={now} />.
        </>
      )}
    </Troubled>
  );
};

const NoBackup = ({ machine }: { machine: string }) => (
  <CardFoot
    note={
      <span className="wrap-anywhere">
        {`${machine} backs none of this up. Root sets backups up once, on the machine. `}
        <DocsLink to="back-up-its-data">Back up its data</DocsLink>
      </span>
    }
  />
);

/** Backs `project` up now: whether one is on its way, and why its machine did not start it. */
export const useBackup = (project: Project) => {
  const { backup } = project;
  const [asking, setAsking] = useState(false);
  const [refused, setRefused] = useState<string | null>(null);
  const running = backup?.running === true;

  if (running && refused !== null) {
    setRefused(null);
  }

  const start = async () => {
    setRefused(null);
    setAsking(true);

    const outcome = await requestBackup(project);

    if (outcome.ok) {
      await projectsStore.until((projects) =>
        projects.some(
          (each) =>
            isProject(each, project) &&
            (each.backup?.running === true ||
              JSON.stringify(each.backup?.last) !==
                JSON.stringify(backup?.last))
        )
      );
    } else if (outcome.signedOut) {
      markSignedOut();
    } else {
      setRefused(outcome.message);
      void projectsStore.refresh();
    }

    setAsking(false);
  };

  return {
    refused,
    busy: asking || running,
    forget: () => {
      setRefused(null);
    },
    start: () => {
      void start();
    },
  };
};

interface BackupFootProps {
  allowed: boolean;
  backup: NonNullable<Project["backup"]>;
  now: number;
  project: Project;
  stale: boolean;
}

const BackupFoot = ({
  allowed,
  backup,
  now,
  project,
  stale,
}: BackupFootProps) => {
  const button = useRef<HTMLButtonElement>(null);
  const { busy, refused, start } = useBackup(project);

  useFocusBack(button, busy);

  const said = backup.running ? (
    <span className="flex items-center gap-2">
      <RunMark status="running" />
      Backing up now.
    </span>
  ) : (
    <Last
      last={backup.last}
      machine={project.machine}
      now={now}
      stale={stale}
    />
  );

  return (
    <CardFoot
      note={
        refused === null ? (
          said
        ) : (
          <span className="text-fg flex items-start gap-2" role="alert">
            <SeverityMark severity="urgent" />
            <span className="min-w-0 wrap-anywhere">{refused}</span>
          </span>
        )
      }
    >
      {allowed && project.data.length > 0 ? (
        <button
          aria-busy={busy}
          className={ACTION}
          disabled={busy}
          onClick={start}
          ref={button}
          type="button"
        >
          <BusyLabel
            busy={busy}
            idle={ACT_WORDS["back-up"].idle}
            working={ACT_WORDS["back-up"].busy}
          />
        </button>
      ) : undefined}
    </CardFoot>
  );
};

interface KeptDataProps {
  /** Whether its machine lets the hub ask for a backup. */
  allowed: boolean;
  /** Whether its machine lets the hub change the project. */
  canChange: boolean;
  now: number;
  project: Project;
  /** Whether no backup of them has worked for too long, by the hub's word. */
  stale: boolean;
}

/**
 * The folders a project keeps from one release to the next, the volume each is in, and how their
 * backups stand. A folder that a change took off stays listed, since its volume is still there.
 */
export const KeptData = ({
  allowed,
  canChange,
  now,
  project,
  stale,
}: KeptDataProps) => {
  const { backup, machine } = project;
  const folders = foldersOf(project);

  if (folders.length === 0) {
    return (
      <EmptyCard>
        It keeps no folder, so what its container writes is gone with each
        release.
        {canChange ? (
          <PageLink
            className={TEXT_LINK}
            href={hrefOf({
              kind: "project-form",
              of: { machine, name: project.name },
            })}
          >
            Name one to keep
          </PageLink>
        ) : null}
      </EmptyCard>
    );
  }

  return (
    <Panel
      flush
      foot={
        backup === null ? (
          <NoBackup machine={machine} />
        ) : (
          <BackupFoot
            allowed={allowed}
            backup={backup}
            now={now}
            project={project}
            stale={stale}
          />
        )
      }
      meta={String(folders.length)}
      title="Folders it keeps"
    >
      <ul className="divide-line flex flex-col divide-y">
        {folders.map(({ path, used, volume }) => (
          <li
            className="flex flex-wrap items-center gap-x-4 gap-y-1 px-4 py-3 text-sm"
            key={path}
          >
            <span className="flex max-w-full min-w-0 flex-1 basis-40 font-mono text-xs">
              <Clipped>{path}</Clipped>
            </span>
            {used ? null : (
              <span className="text-muted">Not in the next release</span>
            )}
            <span className="text-muted flex max-w-full min-w-0">
              {volume === null ? (
                "The next release makes it"
              ) : (
                <Clipped className="font-mono text-xs">{volume}</Clipped>
              )}
            </span>
          </li>
        ))}
      </ul>
    </Panel>
  );
};
