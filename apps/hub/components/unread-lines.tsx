import type { Lending } from "@/components/help-code";
import type { UnreadLines } from "@/lib/projects";

export interface UnreadAsked {
  /** Where the machine keeps the file. */
  readonly file: string;
  readonly lines: UnreadLines;
  readonly machine: string;
}

const linesText = (many: number) => (many === 1 ? "1 line" : `${many} lines`);

/**
 * The lines of a project's env file its machine cannot read, by number and what is wrong with each,
 * and what to do about them. Its machine never sends what a line holds.
 */
export const Unread = ({
  file,
  lent: { SeverityMark },
  lines: { first, more },
  machine,
}: Lending & UnreadAsked) => {
  const many = first.length + more;

  return (
    <div className="border-line text-muted flex items-start gap-2 border-b p-4 text-sm last:border-b-0">
      <SeverityMark severity="urgent" />
      <div className="flex min-w-0 flex-col gap-2 wrap-anywhere">
        <p className="text-fg">
          {`${machine} cannot read ${linesText(many)} of `}
          <code className="font-mono text-xs">{file}</code>, so every deploy
          fails.
        </p>
        <ul>
          {first.map(({ line, why }) => (
            <li key={line}>{`Line ${line} ${why}.`}</li>
          ))}
          {more === 0 ? null : <li>{`And ${linesText(more)} more.`}</li>}
        </ul>
        <p>
          {`Edit the file on ${machine} so that ${many === 1 ? "it is" : "each is"} NAME=value, then deploy. Until then no release gets what you add here, and the file may set names this page does not list. A container that already runs keeps the secrets it has.`}
        </p>
      </div>
    </div>
  );
};
