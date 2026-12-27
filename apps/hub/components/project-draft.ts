"use client";

import { useState } from "react";

import { useRepoLook } from "@/components/repo-look";
import { createKept } from "@/lib/kept";
import {
  draftOf,
  EMPTY_SPEC,
  nameFor,
  specOf,
  specProblems,
} from "@/lib/project-spec";
import type { SpecDraft } from "@/lib/project-spec";
import { isProject } from "@/lib/projects";
import type { Project, ProjectName } from "@/lib/projects";
import { addressIn } from "@/lib/repo";
import type { RepoSaid } from "@/lib/repo-look";
import { FEW_SECRETS } from "@/lib/secret-rows";

const hasProject = (projects: readonly Project[], named: ProjectName) =>
  projects.some((each) => isProject(each, named));

const TAKEN_NAME =
  "That machine has a project of this name already. Change that one, or pick another name.";

interface Read {
  readonly said: RepoSaid;
  readonly url: string;
}

interface Named {
  readonly key: string;
  readonly name: string;
}

interface Starting {
  readonly address: string;
  readonly from: SpecDraft;
  readonly machine: string;
  readonly named: Named | null;
  readonly projects: readonly Project[];
  readonly said: RepoSaid | null;
}

const keyOf = (machine: string, address: string) =>
  JSON.stringify([machine, address]);

const startOf = ({
  address,
  from,
  machine,
  named,
  projects,
  said,
}: Starting) => ({
  ...from,
  name:
    named?.key === keyOf(machine, address)
      ? named.name
      : nameFor(address, (name) => hasProject(projects, { machine, name })),
  port: String(said?.port ?? from.port),
});

const useKeptDraft = createKept<Partial<SpecDraft>>();

const NOTHING_TYPED: Partial<SpecDraft> = {};

const draftOfWhat = (project: ProjectName | null) =>
  project === null ? "new" : `${project.machine}/${project.name}`;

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
 * `opened` once its repo has answered, or cannot be asked, and one there already from the start. What a repo said
 * stands only for its own address, through a later read that fails. `holdName` keeps the name as it is
 * for this address, since a project just sent would else be in the way of its own name.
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

  const [typed, setTyped] = useKeptDraft(draftOfWhat(project), NOTHING_TYPED);

  const [read, setRead] = useState<Read | null>(null);
  const [named, setNamed] = useState<Named | null>(null);
  const [opened, setOpened] = useState(!isNew);
  const source = typed.source ?? from.source;
  const typedUrl = typed.url ?? from.url;
  const { branch: shownBranch, url } = addressIn(typedUrl);
  const said = read?.url === url ? read.said : null;

  const look = useRepoLook({
    branch: typed.branch?.trim() ?? shownBranch,
    onSettled: (now) => {
      if (now !== null) {
        setRead({ url, said: now });
      }

      setOpened(true);
      offer(((now ?? said)?.env ?? []).slice(0, FEW_SECRETS));
    },
    url: isNew && source === "repo" ? url : "",
  });

  const address = source === "image" ? (typed.image ?? "") : url;

  const start = isNew
    ? startOf({ address, from, machine, named, projects, said })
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
    hasProject(projects, { machine, name: specOf(draft).name })
  ) {
    problems.set("name", TAKEN_NAME);
  }

  return {
    edit: (over: Partial<SpecDraft>) => {
      setTyped((before) => ({ ...before, ...over }));

      if (over.image !== undefined && over.image.trim() !== "") {
        setOpened(true);
      }
    },
    holdName: () => {
      setNamed({ key: keyOf(machine, address), name: draft.name });
    },
    open: () => {
      setOpened(true);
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
