import { DownIcon } from "@/components/icons";
import { RunMark, SeverityMark } from "@/components/mark";
import { releaseNamed } from "@/lib/projects";
import type { Project, Standing } from "@/lib/projects";

const STANDING = {
  deploying: { mark: "running", text: "Deploying" },
  down: { mark: "failed", text: "Not running" },
  failed: { mark: "failed", text: "Deploy failed" },
  live: { mark: "ok", text: "Live" },
  locked: { mark: "look", text: "Needs its key" },
  none: { mark: "ok", text: "Not deployed" },
  silent: { mark: "failed", text: "Not answering" },
} satisfies Record<Standing["kind"], { mark: string; text: string }>;

interface StandingTextProps {
  /** Leaves out the space an empty mark keeps, where no other row lines up with this one. */
  alone?: boolean;
  project: Project;
  standing: Standing;
}

/**
 * How a project stands, in words beside its mark, and the step a deploy is at. Of one whose machine
 * is away the hub knows nothing newer, so that is all this says.
 */
export const StandingText = ({
  alone = false,
  project,
  standing,
}: StandingTextProps) => {
  if (!project.online) {
    return (
      <span className="text-muted flex items-center gap-2">
        <span className="flex w-2.5 shrink-0 justify-center">
          <DownIcon className="size-3.5 shrink-0" />
        </span>
        Offline
      </span>
    );
  }

  const { mark, text } = STANDING[standing.kind];

  const step =
    standing.kind === "deploying"
      ? (releaseNamed(project, standing.id)?.step ?? null)
      : null;

  return (
    <span
      className={`flex items-center gap-2 ${mark === "ok" ? "text-muted" : "text-fg"}`}
    >
      {mark === "look" ? <SeverityMark severity="warning" /> : null}
      {mark === "look" || (alone && mark === "ok") ? null : (
        <RunMark status={mark} />
      )}
      {step === null ? text : `${text}, ${step}`}
    </span>
  );
};
