import {
  DEPLOY_STEPS,
  isDeployStep,
  isRollback,
  lastAsked,
  releaseNamed,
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
 * How far a release is through its steps. One that goes `back` to a release still on the machine
 * has nothing to build. A step this page does not know leaves every one it does know waiting.
 */
export const stepStates = (
  release: Pick<Release, "outcome" | "step">,
  back: boolean
) => {
  const at = reachedOf(release);
  const failed = release.outcome === "failed";

  const stateAt: (index: number) => StepState = (index) => {
    if (back && index === 0 && at !== 0) {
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

type Deployed = Pick<Project, "deployment" | "releases">;

/**
 * Whether what the page knows of `project` is from after the deploy of `id` ended. The hub's list is
 * up to a minute behind the machine, so a release someone just asked for may not be in it yet.
 */
export const hasEnded = (project: Deployed, id: string) => {
  const last = lastAsked(project);

  return (
    project.deployment.live === id ||
    (last?.id === id && last.outcome === "failed")
  );
};

/** What a deploy is called while it runs and once it has ended. */
export const deployTitle = (project: Deployed, { id, outcome }: Release) => {
  const back = isRollback(project, id);

  if (outcome === "failed") {
    return back ? `Rollback to release ${id} failed` : `Release ${id} failed`;
  }

  if (project.deployment.next === id) {
    return back ? `Rolling back to release ${id}` : `Deploying release ${id}`;
  }

  return `Release ${id} is live`;
};

/** What Deploy takes: the newest version of where the project comes from. */
export const deployTakes = ({
  source: { branch, image },
}: Pick<Project, "source">) => {
  if (image !== undefined) {
    return "Deploy takes the image as its registry has it now.";
  }

  return branch === undefined
    ? "Deploy takes the newest version of its source."
    : `Deploy takes the newest commit of ${branch}.`;
};

/** What a person is asked before visitors go back to the release its machine kept. */
export const rollbackQuestion = (
  project: Pick<Project, "deployment" | "name" | "releases">,
  agoOf: (at: string) => string
) => {
  const { kept, live } = project.deployment;
  const release = releaseNamed(project, kept);
  const asked = release === null ? "" : `, from ${agoOf(release.askedAt)}`;
  const after = live === null ? "" : ` Release ${live} is kept in its place.`;

  return `Send the visitors of ${project.name} back to release ${kept ?? ""}${asked}?${after}`;
};
