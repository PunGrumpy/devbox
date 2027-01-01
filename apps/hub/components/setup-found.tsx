"use client";

import { useState } from "react";

import { Ask, useAnchor } from "@/components/actions";
import {
  BusyLabel,
  PANEL,
  Section,
  SMALL_ACTION,
  SMALL_QUIET,
} from "@/components/frame";
import { TEXT_LINK } from "@/components/list";
import { Refusal } from "@/components/mark";
import { useEdit } from "@/components/setup-acts";
import { ThingMark, ThingName } from "@/components/setup-things";
import { useOneStop } from "@/components/use-one-stop";
import { countWords } from "@/lib/host";
import type { Machine } from "@/lib/machines";
import { useMay } from "@/lib/my-role";
import type { Stop } from "@/lib/one-stop";
import { handOut } from "@/lib/setups-giving";
import { manyNamed } from "@/lib/setups-lines";
import { adding, tell, withThings } from "@/lib/setups-takers";
import type { Told } from "@/lib/setups-takers";
import { calledOf, repoIn } from "@/lib/setups-view";
import type { FoundRow, ThingRow } from "@/lib/setups-view";

import type { Setup, Thing } from "../../../packages/machine/src/setup";

const FIRST = 5;

interface AboutProps {
  machines: readonly Machine[];
  setup: Setup;
}

interface Question {
  readonly confirm: string;
  readonly told: Told;
  readonly words: string;
}

const questionOf = (thing: Thing, { machines, setup }: AboutProps) => {
  const told = tell(withThings(setup, [thing]), machines, { things: [thing] });
  const count = told.now.length + told.waits.length + told.later.length;
  const repo = repoIn(thing);

  const words = [
    repo === null
      ? null
      : `${calledOf(thing)} is a skill of ${repo}, and your agents do what a skill says.`,
    told.words,
  ];

  return {
    told,
    confirm: count === 0 ? "Add it" : `Add to ${countWords(count, "machine")}`,
    words: words.filter((each) => each !== null).join(" "),
  } satisfies Question;
};

const Refused = ({ why }: { why: string | null }) =>
  why === null ? null : (
    <p className="order-last basis-full text-xs">
      <Refusal>{why}</Refusal>
    </p>
  );

const AddToAll = ({
  machines,
  setup,
  stop,
  thing,
}: AboutProps & { stop: Stop; thing: Thing }) => {
  const { forget, isSending, send, why } = useEdit(setup.id);
  const { attach, element } = useAnchor();
  const [question, setQuestion] = useState<Question | null>(null);
  const [isAsking, setIsAsking] = useState(false);
  const called = calledOf(thing);

  const add = async ({ told }: Question) => {
    setIsAsking(false);

    const next = await send(adding(setup, [thing]), `Added ${called}`);

    if (next !== null) {
      void handOut(told, next);
    }
  };

  return (
    <>
      <button
        {...stop}
        aria-busy={isSending}
        aria-disabled={isSending}
        aria-label={`Add ${called} to all`}
        className={SMALL_ACTION}
        onClick={() => {
          if (!isSending) {
            forget();
            setQuestion(questionOf(thing, { machines, setup }));
            setIsAsking(!isAsking);
          }
        }}
        ref={attach}
        type="button"
      >
        <BusyLabel busy={isSending} idle="Add to all" working="Adding…" />
      </button>
      <Ask
        anchor={element}
        confirmLabel={question?.confirm ?? "Add it"}
        message={question?.words ?? ""}
        onCancel={() => {
          setIsAsking(false);
        }}
        onConfirm={() => {
          if (question !== null) {
            void add(question);
          }
        }}
        open={isAsking}
        sending={isSending}
      />
      <Refused why={why} />
    </>
  );
};

const OnlyHere = ({
  row: { machine, thing },
  setup,
  stop,
}: {
  row: FoundRow;
  setup: Setup;
  stop: Stop;
}) => {
  const { isSending, send, why } = useEdit(setup.id);
  const { id, kind } = thing;
  const called = calledOf(thing);

  return (
    <>
      <button
        {...stop}
        aria-busy={isSending}
        aria-disabled={isSending}
        aria-label={`Keep ${called} on ${machine} only`}
        className={SMALL_QUIET}
        onClick={() => {
          if (!isSending) {
            void send(
              { keep: [{ id, kind, machine, want: "has" }] },
              `${called} stays on ${machine} alone`
            );
          }
        }}
        type="button"
      >
        Only here
      </button>
      <Refused why={why} />
    </>
  );
};

const ROW = "flex min-h-14 min-w-0 flex-wrap items-center gap-2 px-3 py-2";

interface Kept {
  readonly key: string;
  readonly on: string;
  readonly thing: Thing;
}

const About = ({ row: { on, thing } }: { row: Kept }) => (
  <span className="flex min-w-0 flex-[1_1_12rem] items-center gap-2">
    <ThingMark thing={thing} />
    <ThingName on={on} thing={thing} />
  </span>
);

const ShowRest = ({ count, onPress }: { count: number; onPress: () => void }) =>
  count <= 0 ? null : (
    <button
      className={`${TEXT_LINK} mt-3 text-sm`}
      onClick={onPress}
      type="button"
    >
      {`${count} more`}
    </button>
  );

/**
 * What a machine has that the setup does not hold, and `stays`, what of it no setup can hold. Each row
 * takes a press of its own, since a machine can say anything of itself.
 */
export const Found = ({
  machines,
  rows,
  setup,
  stays,
}: AboutProps & { rows: readonly FoundRow[]; stays: string | null }) => {
  const may = useMay()("change-setup");
  const [isWhole, setIsWhole] = useState(false);
  const shown = isWhole ? rows : rows.slice(0, FIRST);

  const { onKeyDownCapture, stopAt } = useOneStop(
    shown.flatMap(({ key }) => [`${key} only`, `${key} all`])
  );

  const staying =
    stays === null ? null : (
      <p className="text-muted max-w-(--measure) text-sm wrap-anywhere">
        {stays}
      </p>
    );

  if (rows.length === 0) {
    return staying;
  }

  return (
    <Section
      count={rows.length > FIRST ? rows.length : undefined}
      title="Found on a machine"
    >
      <ul
        className={`${PANEL} divide-line divide-y`}
        onKeyDownCapture={onKeyDownCapture}
      >
        {shown.map((row) => (
          <li className={ROW} key={row.key}>
            <About
              row={{
                key: row.key,
                on: row.wasIn
                  ? `${row.machine}, taken out of the setup before`
                  : row.machine,
                thing: row.thing,
              }}
            />
            {may ? (
              <span className="ml-auto flex max-w-full flex-wrap items-center justify-end gap-2">
                <OnlyHere
                  row={row}
                  setup={setup}
                  stop={stopAt(`${row.key} only`)}
                />
                <AddToAll
                  machines={machines}
                  setup={setup}
                  stop={stopAt(`${row.key} all`)}
                  thing={row.thing}
                />
              </span>
            ) : null}
          </li>
        ))}
      </ul>
      <ShowRest
        count={rows.length - shown.length}
        onPress={() => {
          setIsWhole(true);
        }}
      />
      {staying === null ? null : <div className="mt-3">{staying}</div>}
    </Section>
  );
};

/** What a person keeps on some machines alone, which every other one can get after all. */
export const Alone = ({
  machines,
  rows,
  setup,
}: AboutProps & { rows: readonly ThingRow[] }) => {
  const may = useMay()("change-setup");
  const [isWhole, setIsWhole] = useState(false);
  const shown = isWhole ? rows : rows.slice(0, FIRST);
  const { onKeyDownCapture, stopAt } = useOneStop(shown.map(({ key }) => key));

  if (rows.length === 0) {
    return null;
  }

  const isOnOne = rows.every(
    ({ places }) =>
      places.filter(({ stand }) => stand?.answer === "only-here").length === 1
  );

  return (
    <Section
      count={rows.length}
      title={isOnOne ? "On one machine only" : "On some machines only"}
    >
      <ul
        className={`${PANEL} divide-line divide-y`}
        onKeyDownCapture={onKeyDownCapture}
      >
        {shown.map(({ key, places, thing }) => (
          <li className={ROW} key={key}>
            <About
              row={{
                key,
                thing,
                on: manyNamed(
                  places.flatMap(({ machine, stand }) =>
                    stand?.answer === "only-here" ? [machine] : []
                  )
                ),
              }}
            />
            {may ? (
              <AddToAll
                machines={machines}
                setup={setup}
                stop={stopAt(key)}
                thing={thing}
              />
            ) : null}
          </li>
        ))}
      </ul>
      <ShowRest
        count={rows.length - shown.length}
        onPress={() => {
          setIsWhole(true);
        }}
      />
    </Section>
  );
};
