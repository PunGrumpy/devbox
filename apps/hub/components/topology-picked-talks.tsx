import { DocsLink } from "@/components/docs-link";
import { OpsNote } from "@/components/host";
import { SeverityMark } from "@/components/mark";
import { TalkList } from "@/components/talk-list";
import type { TalksProps } from "@/components/topology-talks";
import { untoldOf } from "@/lib/connections";
import type { Answer } from "@/lib/connections-store";
import type { DaemonHub } from "@/lib/host";
import type { Machine } from "@/lib/machines";
import {
  gapsOf,
  noneText,
  OWNERS_ONLY,
  untoldSentence,
} from "@/lib/talk-words";

const Why = ({
  answer,
  hub,
  machine,
}: {
  answer: Answer | null;
  hub: DaemonHub | null;
  machine: Machine;
}) => {
  const untold = untoldOf(machine);

  if (untold?.why === "too-old") {
    return (
      <p className="text-muted">
        {`${untoldSentence(machine.name, untold)} `}
        <DocsLink to="daemon.md#what-the-machine-talks-to">
          How to allow it
        </DocsLink>
      </p>
    );
  }

  if (untold?.why === "no-daemon") {
    return <p className="text-muted">{untoldSentence(machine.name, untold)}</p>;
  }

  if (untold !== null) {
    return <OpsNote hub={hub} machine={machine} ops={["connections"]} />;
  }

  if (answer === null) {
    return (
      <p className="text-muted">{`Asking ${machine.name} what it talks to.`}</p>
    );
  }

  return answer.why === null ? null : (
    <p className="flex items-start gap-2">
      <SeverityMark severity="warning" />
      <span className="min-w-0 wrap-anywhere">{answer.why}</span>
    </p>
  );
};

interface AskedProps extends TalksProps {
  hub: DaemonHub | null;
  isWhole: boolean;
  name: string;
}

const Told = ({
  answer: { told },
  isEmpty,
  machine,
  name,
}: {
  answer: Answer;
  isEmpty: boolean;
  machine: string;
  name: string;
}) => {
  const gaps = told === null ? null : gapsOf(machine, told);

  return (
    <>
      {told !== null && isEmpty ? <p>{noneText(name, told)}</p> : null}
      {gaps === null ? null : <p className="text-muted text-xs">{gaps}</p>}
    </>
  );
};

const Asked = ({
  hub,
  isWhole,
  machine,
  name,
  onMap,
  talks: { answer, rows },
}: AskedProps) => {
  const isTold = (answer?.told ?? null) !== null;

  return (
    <>
      <Why answer={answer} hub={hub} machine={machine} />
      {isTold || rows.length === 0 ? null : (
        <p>{`Other machines told this of ${machine.name}:`}</p>
      )}
      <TalkList
        folds
        isWhole={isWhole}
        machine={machine.name}
        onMap={onMap}
        rows={rows}
      />
      {answer === null ? null : (
        <Told
          answer={answer}
          isEmpty={rows.length === 0}
          machine={machine.name}
          name={name}
        />
      )}
      {rows.length === 0 ? null : (
        <p className="text-muted text-xs">
          This is who talked to whom. It does not say what stops.
        </p>
      )}
    </>
  );
};

/**
 * Whom a picked thing talks to, in words, or why the hub cannot say. `isWhole` says that it is about
 * a machine, and not one thing on it.
 */
export const PickedTalks = ({
  mayAsk,
  ...asked
}: AskedProps & { mayAsk: boolean }) => (
  <div className="border-line flex flex-col gap-3 border-t pt-4">
    <h3 className="text-muted text-xs">Talks with</h3>
    {mayAsk ? <Asked {...asked} /> : <p>{OWNERS_ONLY}</p>}
  </div>
);
