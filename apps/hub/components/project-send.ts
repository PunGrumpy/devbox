"use client";

import { useEffect, useRef, useState } from "react";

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
  | {
      readonly isHere: () => boolean;
      readonly named: ProjectName;
      readonly phase: "taken";
      readonly release: string;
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
    unwrittenStore.add({
      ...named,
      listed: false,
      secrets: secrets.map(({ name }) => name),
      why: `${named.machine} did not report ${named.name} in time.`,
    });

    return;
  }

  const { lost, signedOut } = await requestSecrets(there, secrets);

  if (lost.length > 0) {
    unwrittenStore.add({
      ...named,
      listed: true,
      secrets: lost.map(({ name }) => name),
      why: [...new Set(lost.map(({ why }) => why))].join(" "),
    });
  }

  if (signedOut) {
    markSignedOut();
  }
};

const isThere = (named: ProjectName) => (projects: readonly Project[]) =>
  projects.some((each) => isProject(each, named));

const holds = (named: ProjectName) =>
  isThere(named)(projectsStore.getState().projects ?? []);

const goOnceListed = ({
  isHere,
  named,
  release,
}: Extract<Sending, { phase: "taken" }>) => {
  const isListed = hasRelease(named, release);

  return projectsStore.subscribe(() => {
    if (isListed(projectsStore.getState().projects ?? []) && isHere()) {
      router.navigate({ kind: "project", ...named, tab: "overview" });
    }
  });
};

interface Heard {
  readonly onSend: (sent: Pick<Project, "spec">) => void;
  readonly onTaken: () => void;
}

/**
 * Sends a project to its machine, then the secrets typed with it, and goes on to its page. A machine
 * takes a secret only for a project it has, so they follow it, while it is still being built, and
 * they do so even where the person went to another page meanwhile. Those it does not take go to the
 * `unwrittenStore`, and so do all of them when the machine did not say in time that it took the
 * project, and has it after all.
 */
export const useSend = ({ onSend, onTaken }: Heard) => {
  const [sending, setSending] = useState<Sending>({ phase: "idle" });
  const turn = useRef(0);

  useEffect(
    () => (sending.phase === "taken" ? goOnceListed(sending) : undefined),
    [sending]
  );

  const watch = async (named: ProjectName, secrets: readonly SecretValue[]) => {
    const mine = turn.current;

    if ((await projectsStore.until(isThere(named))) && mine === turn.current) {
      unwrittenStore.add({
        ...named,
        listed: true,
        secrets: secrets.map(({ name }) => name),
        why: `${named.machine} did not say in time that it took ${named.name}, so they were not sent.`,
      });
    }
  };

  const send = async (
    machine: string,
    spec: ProjectSpec,
    secrets: readonly SecretValue[]
  ) => {
    onSend({ spec });
    setSending({ phase: "sending" });
    turn.current += 1;

    const isHere = router.stay();
    const named = { machine, name: spec.name };
    const wasThere = holds(named);
    const outcome = await requestProject(machine, spec);

    if (!outcome.ok) {
      setSending({ message: outcome.message, phase: "failed" });

      if (outcome.signedOut) {
        markSignedOut();
      } else if (secrets.length > 0 && !wasThere) {
        await watch(named, secrets);
      }

      return;
    }

    const release = outcome.value;

    onTaken();

    const shown = await projectsStore.until(hasRelease(named, release));

    if (secrets.length > 0) {
      setSending({ phase: "writing" });

      await writeTo(named, release, secrets);
    }

    if (!shown) {
      setSending({ phase: "taken", isHere, named, release });
    } else if (isHere()) {
      router.navigate({ kind: "project", ...named, tab: "overview" });
    }
  };

  return {
    busy: sending.phase === "sending" || sending.phase === "writing",
    resting: sending.phase === "idle" || sending.phase === "failed",
    send,
    sending,
  };
};
