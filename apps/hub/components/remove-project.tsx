"use client";

import { useId, useState } from "react";

import { Ask, useAnchor, useFocusNext } from "@/components/actions";
import { Command } from "@/components/command";
import { ACTION, BusyLabel, CardFoot, Panel } from "@/components/frame";
import { SeverityMark } from "@/components/mark";
import { requestRemoval } from "@/lib/project-ops";
import { isProject, secretsFile } from "@/lib/projects";
import type { Project } from "@/lib/projects";
import { projectsStore } from "@/lib/projects-store";
import { router } from "@/lib/route";
import { markSignedOut } from "@/lib/store";

type Removing =
  | { readonly phase: "confirming" }
  | { readonly phase: "idle" }
  | { readonly message: string; readonly phase: "refused" }
  | { readonly phase: "sending" };

const Kept = ({ data }: Pick<Project, "data">) => (
  <div className="mt-4 flex max-w-(--measure) flex-col gap-2">
    <p className="text-muted text-sm leading-normal">
      Its data stays too. To delete a folder for good, run its command on the
      machine once the project is gone. This page shows them only until then.
    </p>
    <ul className="flex flex-col gap-3">
      {data.map(({ path, volume }) => (
        <li className="flex min-w-0 flex-col gap-1" key={volume}>
          <span className="font-mono text-xs wrap-anywhere">{path}</span>
          <Command
            label={`Copy the command that deletes ${path}`}
            text={`sudo docker volume rm ${volume}`}
          />
        </li>
      ))}
    </ul>
  </div>
);

const noteOf = (deploying: boolean, databases: readonly string[]) => {
  if (deploying) {
    return "A deploy is on its way. It can go once that ends.";
  }

  return databases.length === 0
    ? "It can take a minute."
    : `It is connected to ${databases.join(", ")}. Disconnect it first, under Data.`;
};

interface RemoveProjectProps {
  /** The databases it is connected to, which hold it back. */
  databases: readonly string[];
  project: Project;
}

/**
 * Taking a project off its machine, in a panel at the foot of its page. It asks first, since its
 * visitors get nothing from then on, and it waits while a deploy is on its way or a database is connected. The folders the
 * project kept stay, so the panel has the command that deletes each.
 */
export const RemoveProject = ({ databases, project }: RemoveProjectProps) => {
  const note = useId();
  const anchor = useAnchor();
  const [removing, setRemoving] = useState<Removing>({ phase: "idle" });
  const { machine, name } = project;
  const deploying = project.deployment.next !== null;
  const held = deploying || databases.length > 0;
  const confirming = removing.phase === "confirming";
  const sending = removing.phase === "sending";

  if (held && confirming) {
    setRemoving({ phase: "idle" });
  }

  useFocusNext(anchor.ref, confirming || sending);

  const cancel = () => {
    setRemoving({ phase: "idle" });
  };

  const remove = async () => {
    setRemoving({ phase: "sending" });

    const isHere = router.stay();
    const outcome = await requestRemoval(project);

    if (!outcome.ok && outcome.signedOut) {
      cancel();
      markSignedOut();

      return;
    }

    const isGone = await projectsStore.until(
      (projects) => !projects.some((each) => isProject(each, project)),
      outcome.ok ? undefined : 1
    );

    if (outcome.ok || isGone) {
      cancel();

      if (isHere()) {
        router.navigate({ kind: "projects" });
      }

      return;
    }

    setRemoving({ message: outcome.message, phase: "refused" });
  };

  return (
    <Panel
      foot={
        <CardFoot
          note={
            removing.phase === "refused" ? (
              <span className="text-fg flex items-start gap-2" role="alert">
                <SeverityMark severity="urgent" />
                <span className="min-w-0 wrap-anywhere">
                  {removing.message}
                </span>
              </span>
            ) : (
              <span className="wrap-anywhere" id={note}>
                {noteOf(deploying, databases)}
              </span>
            )
          }
        >
          <button
            aria-busy={sending}
            aria-describedby={note}
            className={ACTION}
            disabled={sending || held}
            onClick={
              confirming
                ? cancel
                : () => {
                    setRemoving({ phase: "confirming" });
                  }
            }
            ref={anchor.attach}
            type="button"
          >
            <BusyLabel busy={sending} idle="Remove" working="Removing…" />
          </button>
          <Ask
            anchor={anchor.element}
            confirmLabel="Remove"
            message={`Remove ${name} from ${machine}? Its visitors get nothing from then on. ${project.data.length === 0 ? "Its secrets stay there." : "Its secrets and its data stay there."}`}
            onCancel={cancel}
            onConfirm={() => {
              void remove();
            }}
            open={confirming}
            sending={sending}
          />
        </CardFoot>
      }
      title="Remove this project"
    >
      <p className="text-muted max-w-(--measure) text-sm leading-normal wrap-anywhere">
        {`${machine} stops its containers and takes away its domains, releases and logs. The secrets in `}
        <code className="text-fg font-mono text-xs">
          {secretsFile(project)}
        </code>
        {" stay until a person deletes them."}
      </p>
      {project.data.length === 0 ? null : <Kept data={project.data} />}
    </Panel>
  );
};
