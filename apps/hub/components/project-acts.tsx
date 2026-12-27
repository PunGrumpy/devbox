"use client";

import { useEffect, useState } from "react";

import {
  Ask,
  useAnchor,
  useFocusBack,
  useFocusNext,
} from "@/components/actions";
import { useDeploy } from "@/components/deploy";
import { BusyLabel, SMALL_ACTION, SMALL_ACTION_LINK } from "@/components/frame";
import { useBackup } from "@/components/kept-data";
import { SeverityMark } from "@/components/mark";
import { MoreMenu } from "@/components/more-menu";
import type { Choice } from "@/components/more-menu";
import { PageLink } from "@/components/page-link";
import { deployQuestion, rollbackQuestion } from "@/lib/deploy";
import { ago } from "@/lib/machines";
import { ACT_WORDS } from "@/lib/project-acts";
import type { Mend, ProjectAct } from "@/lib/project-acts";
import { addressOf } from "@/lib/projects";
import type { Project } from "@/lib/projects";
import { hrefOf, router } from "@/lib/route";

type Asked = Exclude<ProjectAct, "back-up">;

const askedIn = (
  asking: ReturnType<typeof useDeploy>["asking"],
  phase: "confirming" | "sending"
) => {
  if (asking?.phase !== phase) {
    return null;
  }

  const act: Asked = asking.back ? "roll-back" : "deploy";

  return act;
};

/**
 * What a row can do to `project`, one act at a time: which asks, which runs, and why its machine
 * said no. A deploy and a rollback ask first, since a row says less than the project's own page.
 */
export const useProjectActs = (project: Project, onTaken?: () => void) => {
  const deploy = useDeploy(project, onTaken);
  const backup = useBackup(project);
  const { asking } = deploy;

  return {
    asking: askedIn(asking, "confirming"),
    busy:
      askedIn(asking, "sending") ?? (backup.busy ? ("back-up" as const) : null),
    cancel: deploy.cancel,
    giveUp: deploy.giveUp,
    refused: asking?.phase === "refused" ? asking.message : backup.refused,
    send: (act: Asked) => {
      deploy.send(act === "deploy" ? null : project.deployment.kept);
    },
    start: (act: ProjectAct) => {
      if (act === "back-up") {
        deploy.cancel();
        backup.start();
      } else {
        backup.forget();
        deploy.confirm(act === "roll-back");
      }
    },
  };
};

type Control = ReturnType<typeof useProjectActs>;

interface QuestionProps {
  anchor: HTMLButtonElement | null;
  control: Control;
  now: number;
  /** The acts whose question hangs from `anchor`. */
  owns: readonly ProjectAct[];
  project: Project;
}

const Question = ({ anchor, control, now, owns, project }: QuestionProps) => {
  const { asking, busy, cancel, giveUp, send } = control;
  const asked = asking !== null && owns.includes(asking) ? asking : null;
  const [act, setAct] = useState<Asked>(asked ?? "deploy");

  if (asked !== null && asked !== act) {
    setAct(asked);
  }

  useEffect(() => (asked === null ? undefined : giveUp), [asked, giveUp]);

  return (
    <Ask
      anchor={anchor}
      confirmLabel={ACT_WORDS[act].idle}
      message={
        act === "deploy"
          ? deployQuestion(project)
          : rollbackQuestion(project, (at) => ago(at, now))
      }
      onCancel={cancel}
      onConfirm={() => {
        send(act);
      }}
      open={asked !== null}
      sending={busy !== null}
    />
  );
};

type AskedProps = Pick<QuestionProps, "control" | "now" | "project">;

interface MendButtonProps extends AskedProps {
  act: ProjectAct;
}

const MendButton = ({ act, control, now, project }: MendButtonProps) => {
  const { attach, element, ref } = useAnchor();
  const { asking, busy, cancel, start } = control;
  const isAsking = asking === act;
  const { busy: working, idle } = ACT_WORDS[act];

  useFocusBack(busy !== null);
  useFocusNext(ref, act !== "back-up" && (isAsking || busy !== null));

  return (
    <>
      <button
        aria-busy={busy === act}
        aria-expanded={act === "back-up" ? undefined : isAsking}
        className={SMALL_ACTION}
        disabled={busy !== null}
        onClick={() => {
          if (isAsking) {
            cancel();
          } else {
            start(act);
          }
        }}
        ref={attach}
        type="button"
      >
        <BusyLabel busy={busy === act} idle={idle} working={working} />
      </button>
      <Question
        anchor={element}
        control={control}
        now={now}
        owns={[act]}
        project={project}
      />
    </>
  );
};

interface MendingProps extends AskedProps {
  mend: Mend | null;
}

/**
 * What mends what a row says is wrong, as the row's one button: the act itself, or the way to the
 * project's page where a person has to do it.
 */
export const Mending = ({ mend, project, ...asked }: MendingProps) => {
  if (mend === null) {
    return null;
  }

  if (mend === "add-key" || mend === "allow") {
    const { machine, name } = project;

    return (
      <PageLink
        className={SMALL_ACTION_LINK}
        href={hrefOf({ machine, name, kind: "project", tab: "overview" })}
      >
        {mend === "allow" ? "Let the hub act" : "Add its key"}
      </PageLink>
    );
  }

  return <MendButton act={mend} project={project} {...asked} />;
};

/** Why a project's machine did not do what a row asked of it. */
export const Refused = ({ control: { refused } }: { control: Control }) =>
  refused === null ? null : (
    <p className="flex items-start gap-2 text-sm" role="alert">
      <SeverityMark severity="urgent" />
      <span className="min-w-0 wrap-anywhere">{refused}</span>
    </p>
  );

const leadsOf = (project: Project, canChange: boolean) => {
  const { deployment, domains, machine, name } = project;
  const [domain] = domains;

  const visit: readonly Choice[] =
    domain === undefined || deployment.live === null
      ? []
      : [
          {
            key: "visit",
            label: "Visit",
            onSelect: () => {
              window.open(addressOf(domain), "_blank", "noopener,noreferrer");
            },
          },
        ];

  const change: readonly Choice[] = canChange
    ? [
        {
          key: "change",
          label: "Change",
          onSelect: () => {
            router.navigate({ kind: "project-form", of: { machine, name } });
          },
        },
      ]
    : [];

  return { change, visit };
};

interface ProjectMenuProps extends AskedProps {
  acts: readonly ProjectAct[];
  /** Whether its machine lets the hub change the project. */
  canChange: boolean;
  /** Acts the row has a button of its own for, which asks its question from there. */
  shown?: ProjectAct | null;
}

/** Everything a row can do to the project it names, at the row's end. */
export const ProjectMenu = ({
  acts,
  canChange,
  control,
  now,
  project,
  shown = null,
}: ProjectMenuProps) => {
  const { attach, element, ref } = useAnchor();
  const { asking, busy, cancel, start } = control;
  const { change, visit } = leadsOf(project, canChange);
  const owns = acts.filter((act) => act !== shown);
  const isAsking = asking !== null && owns.some((act) => act === asking);

  useFocusNext(ref, isAsking || (busy !== null && busy !== shown));

  return (
    <>
      <MoreMenu
        asking={isAsking}
        busy={busy !== null && busy !== shown}
        choices={[
          ...visit,
          ...owns.map((act) => ({
            disabled: busy !== null || asking !== null,
            key: act,
            label: ACT_WORDS[act].idle,
            onSelect: () => {
              start(act);
            },
          })),
          ...change,
        ]}
        name={project.name}
        onTakeBack={cancel}
        ref={attach}
      />
      <Question
        anchor={element}
        control={control}
        now={now}
        owns={owns}
        project={project}
      />
    </>
  );
};
