import {
  DEPLOY_STEPS,
  isDeployStep,
  releaseNamed,
  standingOf,
  whyText,
} from "@/lib/projects";
import type { DeployStep, Project, Release } from "@/lib/projects";

/** What each step of a deploy is called, and what it does, in the words of someone who waits for it. */
export const STEP_WORDS = {
  build: { does: "Make the image", name: "Build" },
  check: { does: "Wait until it is healthy", name: "Check" },
  settle: { does: "Stop the old one, and keep it", name: "Settle" },
  start: { does: "Run it beside the live one", name: "Start" },
  switch: { does: "Send visitors to it", name: "Switch" },
} satisfies Record<DeployStep, { does: string; name: string }>;

export type StepState =
  | "done"
  | "failed"
  | "now"
  | "skipped"
  | "unreached"
  | "waiting";

const reachedOf = ({ outcome, step }: Pick<Release, "outcome" | "step">) => {
  if (outcome === "deployed") {
    return DEPLOY_STEPS.length;
  }

  return isDeployStep(step) ? DEPLOY_STEPS.indexOf(step) : -1;
};

/**
 * How far a release is through its steps. A rollback starts from an image still on the machine, so
 * it has nothing to build. A step this page does not know leaves every one it does know waiting.
 */
export const stepStates = (
  release: Pick<Release, "back" | "outcome" | "step">
) => {
  const at = reachedOf(release);
  const failed = release.outcome === "failed";

  const stateAt: (index: number) => StepState = (index) => {
    if (release.back !== null && index === 0 && at !== 0) {
      return "skipped";
    }

    if (index === at) {
      return failed ? "failed" : "now";
    }

    if (index < at) {
      return "done";
    }

    return failed ? "unreached" : "waiting";
  };

  return DEPLOY_STEPS.map((step, index) => ({ state: stateAt(index), step }));
};

const FAILED_AT = {
  build: "did not build",
  check: "did not pass its check",
  settle: "stopped passing its check once visitors reached it",
  start: "did not start",
  switch: "was up, but visitors could not be sent to it",
} satisfies Record<DeployStep, string>;

/** What went wrong with a release that failed: the step it failed at, and why, as its machine says. */
export const failedText = ({
  id,
  step,
  why,
}: Pick<Release, "id" | "step" | "why">) => {
  const failed = isDeployStep(step) ? FAILED_AT[step] : "did not deploy";
  const at = `Release ${id} ${failed}.`;

  return why === null ? at : `${at} ${whyText(why)}`;
};

/** What a deploy is called while it runs and once it has ended. */
export const deployTitle = ({
  back,
  id,
  outcome,
}: Pick<Release, "back" | "id" | "outcome">) => {
  if (outcome === "failed") {
    return back === null
      ? `Release ${id} failed`
      : `Rollback to release ${back} failed`;
  }

  if (outcome === "deployed") {
    return `Release ${id} is live`;
  }

  return back === null
    ? `Deploying release ${id}`
    : `Rolling back to release ${back}`;
};

/** What Deploy takes: the newest version of where the project was last set to come from. */
export const deployTakes = ({
  spec: {
    source: { branch, follow, image },
  },
}: {
  spec: Pick<Project["spec"], "source">;
}) => {
  if (image !== undefined) {
    return "Deploy takes the image as its registry has it now.";
  }

  if (branch === undefined) {
    return "Deploy takes the newest version of its source.";
  }

  return follow === true
    ? `Each push to ${branch} deploys by itself, within about a minute.`
    : `Deploy takes the newest commit of ${branch}.`;
};

const newestOf = ({
  name,
  spec: {
    source: { branch, image },
  },
}: Pick<Project, "name" | "spec">) => {
  if (image !== undefined) {
    return `the image of ${name} as its registry has it now`;
  }

  return branch === undefined
    ? `the newest version of ${name}`
    : `the newest commit of ${branch} for ${name}`;
};

/** What a person is asked before a deploy that starts away from the project's own page. */
export const deployQuestion = (project: Project) => {
  const { kind } = standingOf(project);
  const { live } = project.deployment;

  const until =
    live === null || kind === "down" || kind === "silent"
      ? ""
      : ` Visitors keep release ${live} until the new one passes its check.`;

  return `Deploy ${newestOf(project)}?${until}`;
};

/** What a person is asked before visitors go back to the release its machine kept. */
export const rollbackQuestion = (
  project: Pick<Project, "deployment" | "name" | "releases" | "spec">,
  agoOf: (at: string) => string
) => {
  const { kept, live } = project.deployment;
  const release = releaseNamed(project, kept);
  const asked = release === null ? "" : `, from ${agoOf(release.askedAt)}`;
  const after = live === null ? "" : ` Release ${live} is kept in its place.`;

  const until =
    project.spec.source.follow === true ? " The next push deploys again." : "";

  return `Send the visitors of ${project.name} back to release ${kept ?? ""}${asked}?${after}${until}`;
};
