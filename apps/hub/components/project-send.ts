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
import { unwrittenStore } from "@/lib/unwritten";

/** How far a project is on its way to its machine. */
export type Sending =
  | { readonly phase: "failed"; readonly message: string }
  | { readonly phase: "idle" }
  | { readonly phase: "sending" }
  | { readonly phase: "taken"; readonly release: string }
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
    unwrittenStore.add({
      ...named,
      secrets: secrets.map(({ name }) => name),
      why: `${named.machine} has not reported ${named.name} yet.`,
    });

    return;
  }

  const { lost, signedOut } = await requestSecrets(there, secrets);

  if (lost.length > 0) {
    unwrittenStore.add({
      ...named,
      secrets: lost.map(({ name }) => name),
      why: [...new Set(lost.map(({ why }) => why))].join(" "),
    });
  }

  if (signedOut) {
    markSignedOut();
  }
};

/**
 * Sends a project to its machine, then the secrets typed with it, and goes on to its page. A machine
 * takes a secret only for a project it has, so they follow it, while it is still being built, and
 * they do so even where the person went to another page meanwhile. Those it does not take go to the
 * `unwrittenStore`.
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

      await writeTo(named, release, secrets);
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
