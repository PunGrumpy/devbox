import { DownIcon } from "@/components/icons";
import { RunMark, SeverityMark } from "@/components/mark";
import type { Project, Standing } from "@/lib/projects";
import { PROJECT_STANDING, standingText } from "@/lib/standing";

/** The mark of what is away, in the room every other mark of a state takes. */
export const Away = () => (
  <span className="flex w-2.5 shrink-0 justify-center">
    <DownIcon className="size-3.5 shrink-0" />
  </span>
);

/** Says that a machine is away, so the hub knows nothing newer of what is on it. */
export const Offline = () => (
  <span className="text-muted flex items-center gap-2">
    <Away />
    Offline
  </span>
);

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
    return <Offline />;
  }

  const { mark } = PROJECT_STANDING[standing.kind];

  return (
    <span
      className={`flex items-center gap-2 ${mark === "ok" ? "text-muted" : "text-fg"}`}
    >
      {mark === "look" ? <SeverityMark severity="warning" /> : null}
      {mark === "look" || (alone && mark === "ok") ? null : (
        <RunMark status={mark} />
      )}
      {standingText(project, standing)}
    </span>
  );
};
