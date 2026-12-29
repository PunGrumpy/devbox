import { SeverityMark } from "@/components/mark";
import { secretsFile } from "@/lib/projects";
import type { Project, UnreadLines } from "@/lib/projects";

const linesText = (many: number) => (many === 1 ? "1 line" : `${many} lines`);

/**
 * The lines of a project's env file its machine cannot read, by number and what is wrong with each,
 * and what to do about them. Its machine never sends what a line holds.
 */
export const Unread = ({
  lines: { first, more },
  project,
}: {
  lines: UnreadLines;
  project: Pick<Project, "machine" | "name">;
}) => {
  const many = first.length + more;

  return (
    <div className="border-line text-muted flex items-start gap-2 border-b p-4 text-sm last:border-b-0">
      <SeverityMark severity="urgent" />
      <div className="flex min-w-0 flex-col gap-2 wrap-anywhere">
        <p className="text-fg">
          {`${project.machine} cannot read ${linesText(many)} of `}
          <code className="font-mono text-xs">{secretsFile(project)}</code>, so
          every deploy fails.
        </p>
        <ul>
          {first.map(({ line, why }) => (
            <li key={line}>{`Line ${line} ${why}.`}</li>
          ))}
          {more === 0 ? null : <li>{`And ${linesText(more)} more.`}</li>}
        </ul>
        <p>
          {`Edit the file on ${project.machine} so that ${many === 1 ? "it is" : "each is"} NAME=value, then deploy. Until then no release gets what you add here, and the file may set names this page does not list. A container that already runs keeps the secrets it has.`}
        </p>
      </div>
    </div>
  );
};
