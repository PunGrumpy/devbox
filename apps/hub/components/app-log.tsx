"use client";

import { useEffect, useRef, useState } from "react";

import { ACTION, BusyLabel, EmptyCard, Section } from "@/components/frame";
import { LogView } from "@/components/log-view";
import { SeverityMark } from "@/components/mark";
import { EMPTY_LOG } from "@/lib/install";
import { requestProjectLog } from "@/lib/project-ops";
import type { ProjectLog } from "@/lib/project-ops";
import type { Project } from "@/lib/projects";
import { projectsStore } from "@/lib/projects-store";
import { markSignedOut } from "@/lib/store";

interface AppRead {
  readonly log: ProjectLog | null;
  readonly reading: boolean;
  readonly trouble: string | null;
}

const UNREAD: AppRead = { log: null, reading: false, trouble: null };

const useAppLog = (project: Project) => {
  const [state, setState] = useState(UNREAD);
  const live = useRef(true);

  useEffect(() => {
    live.current = true;

    return () => {
      live.current = false;
    };
  }, []);

  const read = async () => {
    setState((before) => ({ ...before, reading: true }));

    const outcome = await requestProjectLog(project, {
      log: "app",
      release: null,
    });

    if (!live.current) {
      return;
    }

    if (outcome.ok) {
      setState({ log: outcome.value, reading: false, trouble: null });
      projectsStore.heard(project, outcome.value.project);
    } else if (outcome.signedOut) {
      markSignedOut();
    } else {
      setState((before) => ({
        ...before,
        reading: false,
        trouble: outcome.message,
      }));
    }
  };

  return { ...state, read };
};

/** What the project's container printed last, read when someone asks for it. */
export const AppLog = ({ project }: { project: Project }) => {
  const { log, read, reading, trouble } = useAppLog(project);

  return (
    <Section
      action={
        <button
          aria-busy={reading}
          className={ACTION}
          onClick={() => {
            if (!reading) {
              void read();
            }
          }}
          type="button"
        >
          <BusyLabel
            busy={reading}
            idle={log === null ? "Read it" : "Read again"}
            working="Reading…"
          />
        </button>
      }
      title="App log"
    >
      <div className="flex flex-col gap-2">
        {trouble === null ? null : (
          <p className="flex items-start gap-2 text-sm" role="alert">
            <SeverityMark severity="urgent" />
            <span className="min-w-0 wrap-anywhere">{trouble}</span>
          </p>
        )}
        {log === null ? (
          <EmptyCard>What its container printed last.</EmptyCard>
        ) : (
          <LogView
            className="max-h-80"
            empty="Its container has printed nothing."
            label={`App log of ${project.name}`}
            log={{ ...EMPTY_LOG, lines: log.lines }}
            numbered={false}
            title={
              <>
                {project.name}
                <span className="text-muted"> / </span>
                {`release ${log.release}`}
              </>
            }
          />
        )}
      </div>
    </Section>
  );
};
