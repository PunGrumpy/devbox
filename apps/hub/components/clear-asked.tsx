import { hub } from "@/components/storage-hub";
import { storageStore } from "@/components/storage-own";
import { roomText } from "@/lib/disk-size";
import { groupBack } from "@/lib/storage";
import { answerOf, askWords, troubleOf } from "@/lib/storage-answer";
import { groupsOf } from "@/lib/storage-brief";
import { wholeOf } from "@/lib/storage-store";
import type { Seen } from "@/lib/storage-view";
import { keptWords, tickedWords } from "@/lib/storage-words";

const Goes = ({ seen: { machine, standing } }: { seen: Seen }) => {
  const { hrefOf, PageLink, UNDERLINED_LINK } = hub();

  const { storage } = machine;
  const { book, choices } = standing;
  const whole = wholeOf(book);

  return storage === undefined ? null : (
    <>
      <ul className="divide-line mt-2 divide-y text-sm">
        {groupsOf(storage.goes).map((group) => {
          const words = tickedWords(group, choices, whole);
          const back = groupBack(storage, group, choices, whole);

          return words === null ? null : (
            <li
              className="flex items-baseline justify-between gap-4 py-2"
              key={group.id}
            >
              <span className="min-w-0 wrap-anywhere">{words}</span>
              <span className="shrink-0 tabular-nums">
                {back === null ? "No size" : roomText(back)}
              </span>
            </li>
          );
        })}
      </ul>
      <p className="text-muted mt-2 text-xs leading-normal">
        {keptWords(storage)}{" "}
        <PageLink
          className={UNDERLINED_LINK}
          href={hrefOf({ kind: "storage" })}
        >
          See each one
        </PageLink>
      </p>
    </>
  );
};

interface QuestionProps {
  anchor: HTMLButtonElement | null;
  onClose: () => void;
  open: boolean;
  seen: Seen;
}

/** The question a press on Clear space asks: what goes from a machine, and what stays. */
export const Question = ({ anchor, onClose, open, seen }: QuestionProps) => {
  const { Ask } = hub();

  return (
    <Ask
      anchor={anchor}
      confirmLabel="Clear space"
      message={askWords(seen)}
      onCancel={onClose}
      onConfirm={() => {
        onClose();
        storageStore().clear([seen.machine]);
      }}
      open={open}
    >
      <Goes seen={seen} />
    </Ask>
  );
};

const ViewStorage = () => {
  const { hrefOf, PageLink, UNDERLINED_LINK } = hub();

  return (
    <PageLink className={UNDERLINED_LINK} href={hrefOf({ kind: "storage" })}>
      View storage
    </PageLink>
  );
};

/** How a clear goes or went, under the row it was asked in. */
export const Answer = ({ seen }: { seen: Seen }) => {
  const { Refusal } = hub();

  const trouble = troubleOf(seen);
  const answer = answerOf(seen);

  if (trouble !== null) {
    return (
      <p className="text-sm">
        <Refusal>
          {trouble} <ViewStorage />
        </Refusal>
      </p>
    );
  }

  return (
    <p aria-live="polite" className="text-muted text-sm empty:hidden">
      {answer === null ? null : (
        <>
          {answer} <ViewStorage />
        </>
      )}
    </p>
  );
};
