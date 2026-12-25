import { CardFoot, Panel } from "@/components/frame";
import { RunMark } from "@/components/mark";
import { ChartPeek } from "@/components/popover";
import { DayStrip } from "@/components/strip";
import { exactTime } from "@/lib/activity";
import { span } from "@/lib/machines";
import { whyText } from "@/lib/projects";
import type { Project, Watch } from "@/lib/projects";
import { checkedDays, checkReadouts } from "@/lib/watch";

interface AnswersProps {
  now: number;
  project: Project;
  watch: Watch;
}

const Answers = ({ now, project, watch }: AnswersProps) => {
  const { since, up, why } = watch;

  if (!project.online) {
    return (
      <p className="text-muted text-sm wrap-anywhere">
        {`It was ${up ? "answering" : "not answering"} when ${project.machine} went offline.`}
      </p>
    );
  }

  return (
    <p className="flex items-start gap-2 text-sm">
      {up ? null : <RunMark status="failed" />}
      <span className="min-w-0 wrap-anywhere">
        {up ? "Answering for " : "Not answering for "}
        <time
          className="tabular-nums"
          dateTime={since}
          title={exactTime(since)}
        >
          {span(now - Date.parse(since))}
        </time>
        {up || why === null ? "." : `. ${whyText(why)}`}
      </span>
    </p>
  );
};

interface ProjectUptimeProps {
  now: number;
  project: Project;
  watch: Watch;
}

/**
 * Whether a project answers and how its last 30 days went. Its machine asks from beside the
 * container, so the foot says what that leaves out.
 */
export const ProjectUptime = ({ now, project, watch }: ProjectUptimeProps) => {
  const { days, share } = checkedDays(watch, now);

  return (
    <Panel
      foot={
        <CardFoot
          note={
            <span className="wrap-anywhere">
              {`${project.machine} asks for ${project.health} from beside the container, about once a minute, so this says nothing of the domains or their certificates.`}
            </span>
          }
        />
      }
      meta={
        share === null ? undefined : (
          <span className="tabular-nums">{`${share} of checks answered`}</span>
        )
      }
      title="Uptime"
    >
      <div className="flex flex-col gap-4">
        <Answers now={now} project={project} watch={watch} />
        <ChartPeek
          className="rounded-chip"
          label={`Checks of ${project.name} over the last 30 days`}
          readouts={checkReadouts(days)}
        >
          {(shown) => <DayStrip className="h-6" days={days} shown={shown} />}
        </ChartPeek>
      </div>
    </Panel>
  );
};
