"use client";

import { useId, useState } from "react";

import { Ask, useAnchor, useFocusBack } from "@/components/actions";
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

/**
 * Taking a project off its machine, in a panel at the foot of its page. It asks first, since its
 * visitors get nothing from then on, and it waits while a deploy is on its way.
 */
export const RemoveProject = ({ project }: { project: Project }) => {
  const note = useId();
  const anchor = useAnchor();
  const [removing, setRemoving] = useState<Removing>({ phase: "idle" });
  const { machine, name } = project;
  const deploying = project.deployment.next !== null;
  const confirming = removing.phase === "confirming";
  const sending = removing.phase === "sending";

  useFocusBack(anchor.ref, confirming || sending);

  const cancel = () => {
    setRemoving({ phase: "idle" });
  };

  const remove = async () => {
    setRemoving({ phase: "sending" });

    const here = window.location.hash;
    const outcome = await requestRemoval(project);

    if (outcome.ok) {
      await projectsStore.until(
        (projects) => !projects.some((each) => isProject(each, project))
      );

      if (window.location.hash === here) {
        router.navigate({ kind: "projects" });
      }

      return;
    }

    if (outcome.signedOut) {
      cancel();
      markSignedOut();

      return;
    }

    setRemoving({ message: outcome.message, phase: "refused" });
    void projectsStore.refresh();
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
              <span id={note}>
                {deploying
                  ? "A deploy is on its way. It can go once that ends."
                  : "It can take a minute."}
              </span>
            )
          }
        >
          <button
            aria-busy={sending}
            aria-describedby={note}
            className={ACTION}
            disabled={sending || deploying}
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
            message={`Remove ${name} from ${machine}? Its visitors get nothing from then on.`}
            onCancel={cancel}
            onConfirm={() => {
              void remove();
            }}
            open={confirming && !deploying}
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
    </Panel>
  );
};
