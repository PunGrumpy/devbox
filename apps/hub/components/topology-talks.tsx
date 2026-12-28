import { memo, useId, useLayoutEffect, useMemo, useRef, useState } from "react";

import { TAP, UNDERLINED_LINK } from "@/components/frame";
import { TEXT_LINK } from "@/components/list";
import { PageLink } from "@/components/page-link";
import { Ports, TalkList } from "@/components/talk-list";
import type { OnMap } from "@/components/talk-list";
import { untoldOf } from "@/lib/connections";
import type { Answer } from "@/lib/connections-store";
import { countText } from "@/lib/count";
import type { Machine } from "@/lib/machines";
import { hrefOf } from "@/lib/route";
import { groupsOf, noneText, untoldBrief } from "@/lib/talk-words";
import type { TalkGroup, TalkRow } from "@/lib/talk-words";

/** What is known of the talks of one machine. */
export interface SiteTalks {
  readonly answer: Answer | null;
  readonly rows: readonly TalkRow[];
}

interface Brief {
  readonly leads: boolean;
  readonly text: string;
}

const TOLD_BY_OTHERS = "Other machines told this.";

const briefOf = (machine: Machine, { answer, rows }: SiteTalks) => {
  const { name } = machine;
  const untold = untoldOf(machine);
  const none = rows.length === 0;

  if (untold !== null) {
    return {
      leads: !none || LEADS.has(untold.why),
      text: none ? `Unknown. ${untoldBrief(untold)}` : TOLD_BY_OTHERS,
    } satisfies Brief;
  }

  if (answer === null) {
    return none
      ? ({ leads: false, text: `Asking ${name}` } satisfies Brief)
      : null;
  }

  if (answer.told === null) {
    return {
      leads: true,
      text: none ? "Unknown. It did not say." : TOLD_BY_OTHERS,
    } satisfies Brief;
  }

  return none
    ? ({ leads: false, text: noneText(name, answer.told) } satisfies Brief)
    : null;
};

const LEADS: ReadonlySet<string> = new Set([
  "not-allowed",
  "silent",
  "too-old",
  "untrusted",
]);

export interface TalksProps {
  machine: Machine;
  onMap: OnMap;
  talks: SiteTalks;
}

const Dot = ({ isOpen }: { isOpen: boolean }) => (
  <>
    <span
      aria-hidden="true"
      className={`size-1.5 shrink-0 rounded-full ${isOpen ? "bg-fg" : "shadow-[inset_0_0_0_1px_var(--muted)]"}`}
    />
    <span className="sr-only">
      {isOpen ? "Open now: " : "Seen in the last day: "}
    </span>
  </>
);

const Chip = ({
  controls,
  group,
  isOn,
  onPress,
}: {
  controls: string;
  group: TalkGroup;
  isOn: boolean;
  onPress: () => void;
}) => (
  <button
    aria-controls={isOn ? controls : undefined}
    aria-expanded={isOn}
    className={`border-line rounded-chip hover:border-muted aria-expanded:border-fg inline-flex h-7 shrink-0 items-center gap-2 border px-2 text-sm whitespace-nowrap ${TAP}`}
    onClick={onPress}
    type="button"
  >
    <Dot isOpen={group.isOpen} />
    <span className={group.isOpen ? "" : "text-muted"}>
      {group.label}
      {group.addresses === null ? null : (
        <>
          {` ${countText(group.addresses)}`}
          <span className="sr-only">
            {group.addresses === 1 ? " address" : " addresses"}
          </span>
        </>
      )}
    </span>
    <Ports rows={group.rows} />
  </button>
);

const useCut = () => {
  const ref = useRef<HTMLDivElement>(null);
  const [isCut, setIsCut] = useState(false);

  useLayoutEffect(() => {
    const box = ref.current;

    if (box === null) {
      return () => null;
    }

    const measure = () => {
      setIsCut(box.scrollWidth > box.clientWidth + 1);
    };

    const sizes = new ResizeObserver(measure);
    const chips = new MutationObserver(measure);

    sizes.observe(box);
    chips.observe(box, { characterData: true, childList: true, subtree: true });
    measure();

    return () => {
      sizes.disconnect();
      chips.disconnect();
    };
  }, []);

  return { isCut, ref };
};

interface ShownProps extends Pick<TalksProps, "onMap"> {
  leads: boolean;
  name: string;
  rows: readonly TalkRow[];
  text: string | null;
}

const ONE_LINE =
  "h-7 [scrollbar-width:none] overflow-x-auto overscroll-x-contain -mx-1 px-1";

const moreText = (count: number) =>
  count > 1 ? `All ${countText(count)}` : "More";

const Shown = ({ leads, name, onMap, rows, text }: ShownProps) => {
  const [key, setKey] = useState<string | null>(null);
  const [isAll, setIsAll] = useState(false);
  const id = useId();
  const groups = useMemo(() => groupsOf(name, rows), [name, rows]);
  const { isCut, ref } = useCut();
  const open = groups.find((group) => group.key === key);

  return (
    <div className="min-w-0">
      <div className="flex min-w-0 items-start gap-2">
        <div
          className={`flex min-w-0 items-center gap-2 ${isAll ? "flex-wrap" : ONE_LINE}`}
          ref={ref}
        >
          {groups.map((group) => (
            <Chip
              controls={id}
              group={group}
              isOn={group === open}
              key={group.key}
              onPress={() => {
                setKey(group === open ? null : group.key);
              }}
            />
          ))}
          {text === null ? null : (
            <span className="text-muted min-w-0 shrink-0 text-sm @max-lg:text-xs">
              {`${text} `}
              {leads ? (
                <PageLink
                  className={UNDERLINED_LINK}
                  href={hrefOf({
                    kind: "topology",
                    pick: { kind: "machine", machine: name, name },
                  })}
                >
                  Why
                  <span className="sr-only">{` ${name} does not tell whom it talks to`}</span>
                </PageLink>
              ) : null}
            </span>
          )}
        </div>
        {isAll || isCut ? (
          <button
            aria-expanded={isAll}
            className={`${TEXT_LINK} flex h-7 shrink-0 items-center text-xs`}
            onClick={() => {
              setIsAll(!isAll);
            }}
            type="button"
          >
            {isAll ? "One line" : moreText(groups.length)}
            <span className="sr-only">{` that ${name} talks with`}</span>
          </button>
        ) : null}
      </div>
      {open === undefined ? null : (
        <div className="mt-2 flex max-w-(--measure) flex-col gap-2" id={id}>
          <TalkList
            folds={false}
            isWhole
            machine={name}
            onMap={onMap}
            rows={open.rows}
          />
        </div>
      )}
    </div>
  );
};

const Kept = memo(Shown);

/**
 * Whom a machine talks to, on one line of the map whose room is there before any answer is, so that
 * one that comes late moves nothing. A press on one opens its talks below.
 */
export const Talks = ({ machine, onMap, talks }: TalksProps) => {
  const brief = briefOf(machine, talks);

  return (
    <Kept
      leads={brief?.leads === true}
      name={machine.name}
      onMap={onMap}
      rows={talks.rows}
      text={brief?.text ?? null}
    />
  );
};
