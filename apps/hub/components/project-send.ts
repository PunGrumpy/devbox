"use client";

import { useState } from "react";

import { requestProject, requestSecrets } from "@/lib/project-ops";
import type { SecretValue } from "@/lib/project-ops";
import type { ProjectSpec } from "@/lib/project-spec";
import { hasRelease, isProject } from "@/lib/projects";
import type { Project, ProjectName } from "@/lib/projects";
import { projectsStore } from "@/lib/projects-store";
import { router } from "@/lib/route";
import { markSignedOut } from "@/lib/store";

/** How far a project is on its way to its machine. */
export type Sending =
  | { readonly phase: "failed"; readonly message: string }
  | { readonly phase: "idle" }
  | { readonly phase: "sending" }
  | { readonly phase: "taken"; readonly release: string }
  | {
      readonly phase: "unwritten";
      readonly message: string;
      readonly named: ProjectName;
    }
  | { readonly phase: "writing" };

const writeTo = async (
  named: ProjectName,
  release: string,
  secrets: readonly SecretValue[]
) => {
  await projectsStore.until(hasRelease(named, release));

  const there = projectsStore
    .getState()
    .projects?.find((each) => isProject(each, named));

  if (there === undefined) {
    return `${named.machine} has not reported ${named.name} yet, so none of its secrets were written. Write them on its page.`;
  }

  const lost = await requestSecrets(there, secrets);

  if (lost?.signedOut === true) {
    markSignedOut();
  }

  return lost === null
    ? null
    : `It deploys without ${lost.name}. ${lost.message}`;
};

/**
 * Sends a project to its machine, then the secrets typed with it, and goes on to its page. A machine
 * takes a secret only for a project it has, so they follow it, while it is still being built, and
 * they do so even where the person went to another page meanwhile.
 */
export const useSend = (onTaken: (settled: Pick<Project, "spec">) => void) => {
  const [sending, setSending] = useState<Sending>({ phase: "idle" });

  const send = async (
    machine: string,
    spec: ProjectSpec,
    secrets: readonly SecretValue[]
  ) => {
    setSending({ phase: "sending" });

    const here = window.location.hash;
    const named = { machine, name: spec.name };
    const outcome = await requestProject(machine, spec);

    if (!outcome.ok) {
      if (outcome.signedOut) {
        markSignedOut();
      }

      setSending({ message: outcome.message, phase: "failed" });

      return;
    }

    const release = outcome.value;

    onTaken({ spec });

    const shown = await projectsStore.until(hasRelease(named, release));

    if (secrets.length > 0) {
      setSending({ phase: "writing" });

      const message = await writeTo(named, release, secrets);

      if (message !== null) {
        setSending({ message, named, phase: "unwritten" });

        return;
      }
    }

    if (window.location.hash !== here) {
      return;
    }

    if (shown) {
      router.navigate({ kind: "project", ...named, tab: "overview" });
    } else {
      setSending({ phase: "taken", release });
    }
  };

  return {
    busy: sending.phase === "sending" || sending.phase === "writing",
    resting: sending.phase === "idle" || sending.phase === "failed",
    send,
    sending,
  };
};
