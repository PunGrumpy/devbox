"use client";

import { useCallback, useEffect, useId, useRef, useState } from "react";

import { Ask, useAnchor, useFocusBack } from "@/components/actions";
import {
  ACTION,
  BusyLabel,
  Card,
  CardFoot,
  Frame,
  PRIMARY,
} from "@/components/frame";
import { LogView } from "@/components/log-view";
import { ChosenMark, RunMark, SeverityMark } from "@/components/mark";
import { exactTime } from "@/lib/activity";
import {
  deployTakes,
  deployTitle,
  failedText,
  rollbackQuestion,
  STEP_WORDS,
  stepStates,
} from "@/lib/deploy";
import type { StepState } from "@/lib/deploy";
import { followDeploy } from "@/lib/follow-deploy";
import type { DeployRead } from "@/lib/follow-deploy";
import { EMPTY_LOG } from "@/lib/install";
import { ago } from "@/lib/machines";
import { ACT_WORDS } from "@/lib/project-acts";
import { requestDeploy } from "@/lib/project-ops";
import { hasRelease, releaseNamed, visitorsGet } from "@/lib/projects";
import type { DeployStep, Project, ProjectName, Release } from "@/lib/projects";
import { projectsStore } from "@/lib/projects-store";
import { markSignedOut } from "@/lib/store";

type Asking =
  | {
      readonly back: boolean;
      readonly phase: "confirming";
      readonly release: string | null;
    }
  | { readonly back: boolean; readonly phase: "sending" }
  | { readonly message: string; readonly phase: "refused" }
  | { readonly id: string; readonly phase: "taken" };

/**
 * Deploys `project` or takes it back to the release its machine kept, one request at a time. A
 * request counts as taken once the hub lists its release, so what the page then shows is the deploy
 * on its way, and `onTaken` runs before that, as soon as the machine takes it. What it asks about is
 * forgotten once another deploy starts or the machine keeps another release, since the answer would
 * be to another question. `giveUp` forgets a question that left the page unanswered.
 */
export const useDeploy = (project: Project, onTaken?: () => void) => {
  const [asking, setAsking] = useState<Asking | null>(null);
  const { kept, next } = project.deployment;

  if (
    asking?.phase === "confirming" &&
    (next !== null || asking.release !== kept)
  ) {
    setAsking(null);
  }

  const live = useRef(true);
  const sending = useRef(false);

  useEffect(() => {
    live.current = true;

    return () => {
      live.current = false;
    };
  }, []);

  const send = async (release: string | null) => {
    if (sending.current) {
      return;
    }

    sending.current = true;
    setAsking({ back: release !== null, phase: "sending" });

    const outcome = await requestDeploy(project, release);

    if (outcome.ok) {
      if (live.current) {
        onTaken?.();
      }

      await projectsStore.until(hasRelease(project, outcome.value));
    }

    sending.current = false;

    if (!live.current) {
      return;
    }

    if (outcome.ok) {
      setAsking({ id: outcome.value, phase: "taken" });
    } else if (outcome.signedOut) {
      setAsking(null);
      markSignedOut();
    } else {
      setAsking({ message: outcome.message, phase: "refused" });
      void projectsStore.refresh();
    }
  };

  const giveUp = useCallback(() => {
    setAsking((now) => (now?.phase === "confirming" ? null : now));
  }, []);

  return {
    asking,
    giveUp,
    cancel: () => {
      setAsking(null);
    },
    confirm: (back: boolean) => {
      setAsking({ back, phase: "confirming", release: kept });
    },
    send: (release: string | null) => {
      void send(release);
    },
  };
};

type DeployControl = ReturnType<typeof useDeploy>;

const footNote = (project: Project, asking: Asking | null) => {
  if (project.deployment.next !== null) {
    return "One deploy at a time. The next can start once this one ends.";
  }

  return asking?.phase === "taken" && releaseNamed(project, asking.id) === null
    ? `${project.machine} took it as release ${asking.id}. This page shows it once ${project.machine} reports it.`
    : deployTakes(project);
};

interface DeployFootProps {
  control: DeployControl;
  now: number;
  project: Project;
}

interface RollBackProps extends DeployFootProps {
  held: boolean;
  kept: string;
  note: string;
}

const RollBack = ({
  control: { asking, cancel, confirm, send },
  held,
  kept,
  note,
  now,
  project,
}: RollBackProps) => {
  const anchor = useAnchor();
  const confirming = asking?.phase === "confirming" && asking.back;
  const busy = asking?.phase === "sending" && asking.back;

  useFocusBack(anchor.ref, confirming || busy);

  return (
    <>
      <button
        aria-busy={busy}
        aria-describedby={note}
        className={ACTION}
        disabled={held}
        onClick={() => {
          if (confirming) {
            cancel();
          } else {
            confirm(true);
          }
        }}
        ref={anchor.attach}
        type="button"
      >
        <BusyLabel
          busy={busy}
          idle={ACT_WORDS["roll-back"].idle}
          working={ACT_WORDS["roll-back"].busy}
        />
      </button>
      <Ask
        anchor={anchor.element}
        confirmLabel={ACT_WORDS["roll-back"].idle}
        message={rollbackQuestion(project, (at) => ago(at, now))}
        onCancel={cancel}
        onConfirm={() => {
          send(kept);
        }}
        open={confirming}
        sending={busy}
      />
    </>
  );
};

/** Deploy and Roll back, under what they change, with why they wait while a deploy is on its way. */
export const DeployFoot = ({ control, now, project }: DeployFootProps) => {
  const note = useId();
  const deploy = useRef<HTMLButtonElement>(null);
  const { asking, send } = control;
  const { kept, next } = project.deployment;
  const held = next !== null || asking?.phase === "sending";
  const busy = asking?.phase === "sending" && !asking.back;
  const mine = asking?.phase === "taken" && asking.id === next;

  useFocusBack(deploy, busy || mine);

  return (
    <CardFoot
      note={
        asking?.phase === "refused" ? (
          <span className="text-fg flex items-start gap-2" role="alert">
            <SeverityMark severity="urgent" />
            <span className="min-w-0 wrap-anywhere">{asking.message}</span>
          </span>
        ) : (
          <span className="wrap-anywhere" id={note}>
            {footNote(project, asking)}
          </span>
        )
      }
    >
      {kept === null ? null : (
        <RollBack
          control={control}
          held={held}
          kept={kept}
          note={note}
          now={now}
          project={project}
        />
      )}
      <button
        aria-busy={busy}
        aria-describedby={note}
        className={PRIMARY}
        disabled={held}
        onClick={() => {
          send(null);
        }}
        ref={deploy}
        type="button"
      >
        <BusyLabel
          busy={busy}
          idle={ACT_WORDS.deploy.idle}
          working={ACT_WORDS.deploy.busy}
        />
      </button>
    </CardFoot>
  );
};

const STATE_WORDS = {
  done: "Done",
  failed: "Failed here",
  now: "Now",
  skipped: "Nothing to build",
  unreached: "Not reached",
  waiting: "Waiting",
} satisfies Record<StepState, string>;

const FILL = {
  done: "bg-fg",
  failed: "bg-destructive",
  now: "bg-fg opacity-60 motion-safe:animate-[working_1.2s_ease-in-out_infinite]",
  skipped: "bg-line",
  unreached: "bg-fg scale-x-0",
  waiting: "bg-fg scale-x-0",
} satisfies Record<StepState, string>;

const StepMark = ({ state }: { state: StepState }) =>
  state === "failed" ? (
    <RunMark status="failed" />
  ) : (
    <ChosenMark on={state === "done"} />
  );

const StepItem = ({ state, step }: { state: StepState; step: DeployStep }) => {
  const quiet = !["done", "failed", "now"].includes(state);
  const { does, name } = STEP_WORDS[step];

  return (
    <li
      aria-current={state === "now" ? "step" : undefined}
      className="flex min-w-0 flex-col gap-2"
    >
      <span
        aria-hidden="true"
        className="bg-line block h-0.5 overflow-hidden rounded-full"
      >
        <span
          className={`block h-full origin-left rounded-full transition-[scale] duration-(--speed-enter) ease-(--ease-out) motion-reduce:transition-none ${FILL[state]}`}
        />
      </span>
      <span className="flex items-baseline justify-between gap-x-4 gap-y-1 text-sm @xl:flex-col">
        <span
          className={`font-heading transition-[color] duration-(--speed-enter) ${quiet ? "text-muted" : "text-fg"}`}
        >
          {name}
        </span>
        <span
          className={`flex items-center gap-1 ${state === "failed" ? "text-fg" : "text-muted"}`}
        >
          {state === "failed" || state === "done" ? (
            <StepMark state={state} />
          ) : null}
          {STATE_WORDS[state]}
        </span>
      </span>
      <span className="text-muted hidden text-xs @xl:block">{does}</span>
    </li>
  );
};

const useDeployLog = (
  { machine, name }: ProjectName,
  id: string,
  following: boolean
) => {
  const [read, setRead] = useState<DeployRead | null>(null);

  useEffect(
    () =>
      followDeploy({ machine, name }, id, {
        following,
        onRead: (next) => {
          setRead((before) =>
            next.trouble === null || before?.id !== id
              ? next
              : { ...before, trouble: next.trouble }
          );
        },
        onSignedOut: markSignedOut,
      }),
    [following, id, machine, name]
  );

  return read?.id === id ? read : null;
};

/** What the deploy of release `id` said, read on as it goes while it is `following` one. */
export const DeployLog = ({
  following,
  id,
  project,
}: {
  following: boolean;
  id: string;
  project: Project;
}) => {
  const read = useDeployLog(project, id, following);

  return (
    <>
      <LogView
        className="max-h-80"
        empty={
          read === null
            ? "Reading what the deploy said."
            : "The deploy has said nothing yet."
        }
        label={`Deploy log of release ${id}`}
        log={{
          ...EMPTY_LOG,
          lines: read?.lines ?? [],
          trouble: following ? (read?.trouble ?? null) : null,
        }}
        numbered={false}
        title={
          <>
            {project.name}
            <span className="text-muted"> / </span>
            {`deploy ${id}`}
          </>
        }
      />
      {read?.cut === true ? (
        <p className="text-muted text-xs">
          Only the last lines are here. The machine has them all.
        </p>
      ) : null}
      {read === null || read.trouble === null || following ? null : (
        <p className="text-muted text-xs">{read.trouble}</p>
      )}
    </>
  );
};

/**
 * The release whose deploy the page shows: the one on its way, the last one asked for when it
 * failed, or one that was on its way since the page opened. Null when there is nothing to say.
 */
export const useShownDeploy = (project: Project) => {
  const { next } = project.deployment;
  const [seen, setSeen] = useState(next);

  if (next !== null && next !== seen) {
    setSeen(next);
  }

  const last = project.releases.at(0);
  const failed = last?.outcome === "failed" ? last.id : null;

  return next ?? failed ?? seen;
};

interface DeployPanelProps {
  now: number;
  project: Project;
  /** Whether its machine lets the hub read what the deploy said. */
  readable: boolean;
  release: Release;
}

/**
 * One deploy: the five steps, where it is or where it failed, what visitors get meanwhile, and
 * what it says as it goes. It stays once the deploy has ended, so whoever waited sees how.
 */
export const DeployPanel = ({
  now,
  project,
  readable,
  release,
}: DeployPanelProps) => {
  const { askedAt, askedBy, id } = release;
  const following = project.deployment.next === id;

  return (
    <Frame
      meta={
        <span className="wrap-anywhere">
          {`${askedBy}, `}
          <time
            className="tabular-nums"
            dateTime={askedAt}
            title={exactTime(askedAt)}
          >
            {ago(askedAt, now)}
          </time>
        </span>
      }
      title={deployTitle(release)}
    >
      <Card>
        <ol className="grid grid-cols-1 gap-3 @xl:grid-cols-5">
          {stepStates(release).map(({ state, step }) => (
            <StepItem key={step} state={state} step={step} />
          ))}
        </ol>
        <div
          aria-live="polite"
          className="mt-4 flex flex-col gap-1 text-sm wrap-anywhere"
        >
          {release.outcome === "failed" ? <p>{failedText(release)}</p> : null}
          <p className={release.outcome === "failed" ? "text-muted" : ""}>
            {visitorsGet(project)}
          </p>
        </div>
      </Card>
      {readable ? (
        <DeployLog following={following} id={id} project={project} />
      ) : null}
    </Frame>
  );
};
