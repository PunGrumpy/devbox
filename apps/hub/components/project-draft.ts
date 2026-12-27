"use client";

import { useState } from "react";

import { useRepoLook } from "@/components/repo-look";
import {
  draftOf,
  EMPTY_SPEC,
  nameFor,
  specOf,
  specProblems,
} from "@/lib/project-spec";
import type { SpecDraft } from "@/lib/project-spec";
import { isProject } from "@/lib/projects";
import type { Project } from "@/lib/projects";
import { addressIn, isSshRepo, namesRepo } from "@/lib/repo";
import type { RepoSaid } from "@/lib/repo-look";
import { FEW_SECRETS } from "@/lib/secret-rows";

const TAKEN_NAME =
  "That machine has a project of this name already. Change that one, or pick another name.";

const needsNoLook = ({ image = "", url = "" }: Partial<SpecDraft>) =>
  image.trim() !== "" || (isSshRepo(url) && namesRepo(url));

interface Drafting {
  readonly machine: string;
  /** Takes the names of the secrets the repo seems to need. */
  readonly offer: (names: readonly string[]) => void;
  readonly project: Project | null;
  readonly projects: readonly Project[];
  /** Whether nothing is being sent, since a project just sent is there by its own name. */
  readonly resting: boolean;
}

/**
 * What a project is to be: what the person typed, over what its repo says, over the usual. A new one is
 * `opened` once its repo has answered, or cannot be asked, and one there already from the start.
 */
export const useDraft = ({
  machine,
  offer,
  project,
  projects,
  resting,
}: Drafting) => {
  const isNew = project === null;

  const [from, setFrom] = useState<SpecDraft>(
    isNew ? EMPTY_SPEC : draftOf(project)
  );

  const [typed, setTyped] = useState<Partial<SpecDraft>>({});
  const [said, setSaid] = useState<RepoSaid | null>(null);
  const [opened, setOpened] = useState(!isNew);
  const source = typed.source ?? from.source;
  const typedUrl = typed.url ?? from.url;
  const { branch: shownBranch, url } = addressIn(typedUrl);

  const look = useRepoLook({
    branch: typed.branch?.trim() ?? shownBranch,
    onSeen: (seen) => {
      setSaid(seen);
      setOpened(true);
      offer((seen?.env ?? []).slice(0, FEW_SECRETS));
    },
    url: isNew && source === "repo" ? url : "",
  });

  const isTaken = (name: string) =>
    projects.some((each) => isProject(each, { machine, name }));

  const start = isNew
    ? {
        ...from,
        name: nameFor(source === "image" ? (typed.image ?? "") : url, isTaken),
        port: String(said?.port ?? from.port),
      }
    : from;

  const draft = {
    ...start,
    branch: shownBranch ?? said?.branch ?? from.branch,
    ...typed,
    url,
  } satisfies SpecDraft;

  const problems = specProblems(draft);

  if (
    isNew &&
    resting &&
    !problems.has("name") &&
    isTaken(specOf(draft).name)
  ) {
    problems.set("name", TAKEN_NAME);
  }

  return {
    edit: (over: Partial<SpecDraft>) => {
      setTyped((before) => ({ ...before, ...over }));

      if (needsNoLook(over)) {
        setOpened(true);
      }
    },
    startFrom: (now: Project) => {
      setFrom(draftOf(now));
      setTyped({});
    },
    draft,
    look,
    opened,
    problems,
    said,
    typedUrl,
  };
};
