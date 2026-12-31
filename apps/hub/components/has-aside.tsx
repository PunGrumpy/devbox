"use client";

import { useId, useState } from "react";

import { hub } from "@/components/has-hub";
import { LINE_OF_FACT, OffAsk, SHOW_THEM } from "@/components/has-parts";
import type { Head, OffPhase, TakeOff } from "@/components/has-parts";
import type { Asides } from "@/components/use-asides";
import { asideFact, leftFor } from "@/lib/aside-words";
import type { AsideRow } from "@/lib/aside-words";
import { countText } from "@/lib/count";
import type { HereSkill } from "@/lib/has";
import type { Stop } from "@/lib/one-stop";
import { stopsNear } from "@/lib/skill-spots";
import { skillOf } from "@/lib/skills";
import type { SkillsList } from "@/lib/skills-list";
import { offWords, repoFrom, titleOf } from "@/lib/skills-look";

export type { Asides } from "@/components/use-asides";

const TAKE_OFF = "Take it off…";

const FEW_ASIDE = 12;

const isGoing = ({ sending }: Asides, name: string) =>
  sending?.act === "off" && sending.name === name;

interface AskOffProps {
  anchor: HTMLButtonElement | null;
  asides: Asides;
  isOpen: boolean;
  name: string;
  onClose: () => void;
}

const AskOff = ({ anchor, asides, isOpen, name, onClose }: AskOffProps) => {
  const { Ask } = hub();
  const [asked, setAsked] = useState("");
  const words = isOpen ? asides.wordsFor(name) : asked;

  if (words !== asked) {
    setAsked(words);
  }

  return (
    <Ask
      anchor={anchor}
      confirmLabel="Take it off"
      message={words}
      onCancel={onClose}
      onConfirm={() => {
        anchor?.focus({ preventScroll: true });
        onClose();
        asides.onPress({ act: "off", name });
      }}
      open={isOpen}
    />
  );
};

interface SkillMenuProps {
  asides: Asides;
  head: Head;
  name: string;
  ours: HereSkill | undefined;
  stop: Stop;
  takeOff: TakeOff | null;
  title: string;
}

/**
 * The menu of a skill, which takes it off once a person agreed. Where its whole repo was chosen, it
 * also stops choosing that.
 */
export const SkillMenu = ({
  asides,
  head,
  name,
  ours,
  stop,
  takeOff,
  title,
}: SkillMenuProps) => {
  const { MoreMenu } = hub();
  const [anchor, setAnchor] = useState<HTMLButtonElement | null>(null);
  const [isAsking, setIsAsking] = useState(false);
  const [phase, setPhase] = useState<OffPhase>(null);
  const isBusy = isGoing(asides, name);
  const isWaiting = asides.can !== "now" || asides.sending !== null;
  const tick = ours?.tick ?? null;
  const repo = ours !== undefined && skillOf(ours.ref) === null ? ours : null;

  return (
    <>
      <MoreMenu
        asking={isAsking || phase === "asking"}
        busy={isBusy}
        choices={[
          {
            disabled: isWaiting,
            key: "off",
            label: TAKE_OFF,
            onSelect: () => {
              setIsAsking(true);
            },
          },
          ...(repo === null || takeOff === null || tick === null
            ? []
            : [
                {
                  disabled: isWaiting,
                  key: "all",
                  label: offWords(repo.ref),
                  onSelect: () => {
                    setPhase("asking");
                  },
                },
              ]),
        ]}
        name={title}
        onTakeBack={() => {
          setIsAsking(false);
          setPhase(null);
        }}
        ref={setAnchor}
        stop={stop}
      />
      <AskOff
        anchor={anchor}
        asides={asides}
        isOpen={isAsking}
        name={name}
        onClose={() => {
          setIsAsking(false);
        }}
      />
      {takeOff === null || tick === null ? null : (
        <OffAsk
          anchor={anchor}
          head={head}
          phase={phase}
          setPhase={setPhase}
          takeOff={takeOff}
          tick={tick}
        />
      )}
    </>
  );
};

interface OffItProps {
  asides: Asides;
  name: string;
}

/** The button in the dialog of the skill `name` that takes it off. */
export const OffIt = ({ asides, name }: OffItProps) => {
  const { ACTION, BusyLabel } = hub();
  const [anchor, setAnchor] = useState<HTMLButtonElement | null>(null);
  const [isAsking, setIsAsking] = useState(false);
  const isBusy = isGoing(asides, name);
  const isOff = asides.can !== "now" || asides.sending !== null;

  return (
    <>
      <button
        aria-busy={isBusy}
        aria-disabled={isOff}
        aria-expanded={isAsking}
        aria-haspopup="dialog"
        className={`${ACTION} mr-auto`}
        onClick={() => {
          if (!isOff) {
            setIsAsking(!isAsking);
          }
        }}
        ref={setAnchor}
        type="button"
      >
        <BusyLabel busy={isBusy} idle={TAKE_OFF} working="Taking it off…" />
      </button>
      <AskOff
        anchor={anchor}
        asides={asides}
        isOpen={isAsking}
        name={name}
        onClose={() => {
          setIsAsking(false);
        }}
      />
    </>
  );
};

interface BackProps {
  asides: Asides;
  label: string;
  nearOf: (button: HTMLButtonElement) => readonly string[];
  row: AsideRow;
  stop?: string;
}

const Back = ({ asides, label, nearOf, row, stop }: BackProps) => {
  const { BusyLabel, SMALL_ACTION } = hub();
  const { can, onPress, sending } = asides;
  const { goes, name, source } = row;

  const isBusy =
    sending?.act === "back" && sending.name === name && sending.goes === goes;

  const isOff = can !== "now" || sending !== null;

  return (
    <button
      aria-busy={isBusy}
      aria-disabled={isOff}
      className={SMALL_ACTION}
      data-stop={stop}
      onClick={({ currentTarget, detail }) => {
        if (!isOff && detail < 2) {
          onPress({ act: "back", goes, name, source }, nearOf(currentTarget));
        }
      }}
      type="button"
    >
      <BusyLabel busy={isBusy} idle={label} working="Putting back…" />
      <span className="sr-only">{` ${titleOf(name)}`}</span>
    </button>
  );
};

const TOGGLE = "aside";

interface AsideAnswerProps {
  asides: Asides;
  className?: string;
  /** Set where it says only what came of the skill of that name. */
  name?: string;
}

/** What came of the last press, read out where it comes, with the way back from it. */
export const AsideAnswer = ({
  asides,
  className = "",
  name,
}: AsideAnswerProps) => {
  const { can, rows, said } = asides;
  const isMine = said !== null && (name === undefined || said.name === name);

  const last =
    isMine && said.act === "off" && !said.isRefused
      ? rows.find((row) => row.name === said.name)
      : undefined;

  return (
    <div
      className={`${className} flex flex-wrap items-center justify-end gap-x-4 gap-y-2 has-[>:first-child:empty]:hidden`}
    >
      <span
        aria-live="polite"
        className="min-w-0 flex-[1_1_8rem] leading-normal wrap-anywhere empty:hidden"
      >
        {isMine ? said.words : null}
      </span>
      {can === "no" || last === undefined ? null : (
        <Back
          asides={asides}
          label="Put it back"
          nearOf={() => [`about ${last.name}`, TOGGLE]}
          row={last}
        />
      )}
    </div>
  );
};

const stopOf = ({ goes, name }: AsideRow) => `${name} ${goes}`;

interface TakenOffProps {
  asides: Asides;
  list: SkillsList;
  now: number;
}

interface AsideRowsProps extends TakenOffProps {
  id: string;
}

const AsideRows = ({ asides, id, list, now }: AsideRowsProps) => {
  const { Clipped, ShowAll, SMALL_ACTION } = hub();
  const [isWhole, setIsWhole] = useState(false);
  const { can, rows } = asides;
  const left = list.asideLeft ?? 0;
  const first = rows.length > FEW_ASIDE + 1 ? rows.slice(0, FEW_ASIDE) : rows;

  return (
    <div className="mt-2 flex min-w-0 basis-full flex-col items-start gap-2 pb-1">
      <ul
        aria-label="Skills that were taken off"
        className="border-line w-full border-l pl-3"
        id={id}
      >
        {(isWhole ? rows : first).map((row) => (
          <li
            className="flex min-h-9 flex-wrap items-center justify-end gap-x-4 py-1"
            key={stopOf(row)}
          >
            <span className="flex min-w-0 flex-[1_1_6rem] flex-col">
              <bdi className="min-w-0">
                <Clipped>{titleOf(row.name)}</Clipped>
              </bdi>{" "}
              <span className="text-muted flex min-w-0 gap-1 text-xs">
                <span className="shrink-0">{leftFor(row, now)}</span>
                {repoFrom(row.source) === null ? null : (
                  <>
                    {" · "}
                    <Clipped>{repoFrom(row.source)}</Clipped>
                  </>
                )}
              </span>
            </span>{" "}
            {can === "no" ? null : (
              <Back
                asides={asides}
                label="Put back"
                nearOf={(button) => [
                  ...stopsNear(button.closest("ul"), "back", stopOf(row)),
                  TOGGLE,
                  `about ${row.name}`,
                ]}
                row={row}
                stop={`back ${stopOf(row)}`}
              />
            )}
          </li>
        ))}
      </ul>
      <ShowAll
        className={SMALL_ACTION}
        list={id}
        toggle={{
          all: rows.length,
          first: first.length,
          isOpen: isWhole,
          onOpen: setIsWhole,
        }}
        what="taken off"
      />
      {left === 0 ? null : (
        <p className="text-muted leading-normal wrap-anywhere">
          {`${countText(left)} more ${left === 1 ? "is" : "are"} not in the list. Put some back to see ${left === 1 ? "it" : "them"}.`}
        </p>
      )}
    </div>
  );
};

/** The line of what was taken off, which opens to each and to what puts it back. */
export const TakenOff = ({ asides, list, now }: TakenOffProps) => {
  const id = useId();
  const [isOpen, setIsOpen] = useState(false);
  const words = asideFact(list, now);
  const count = asides.rows.length;

  return words === null ? null : (
    <li className={LINE_OF_FACT}>
      <span className="min-w-0 flex-[1_1_8rem] leading-normal wrap-anywhere">
        {words}
      </span>
      {count === 0 ? null : (
        <span className="flex shrink-0">
          <button
            aria-controls={isOpen ? id : undefined}
            aria-expanded={isOpen}
            className={SHOW_THEM}
            data-stop={TOGGLE}
            onClick={() => {
              setIsOpen(!isOpen);
            }}
            type="button"
          >
            {`${isOpen ? "Hide" : "Show"} ${count === 1 ? "it" : "them"}`}
          </button>
        </span>
      )}
      {isOpen && count > 0 ? (
        <AsideRows asides={asides} id={id} list={list} now={now} />
      ) : null}
    </li>
  );
};
