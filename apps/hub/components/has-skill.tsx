"use client";

import { useId, useLayoutEffect, useRef, useState } from "react";
import type { ReactNode, RefObject } from "react";

import { DotDialog } from "@/components/dotfiles-dialog";
import { AsideAnswer, OffIt } from "@/components/has-aside";
import type { Asides } from "@/components/has-aside";
import { hub } from "@/components/has-hub";
import { LinkAct, LinkLines, LinkSaid } from "@/components/has-link";
import type { Links } from "@/components/has-link";
import { Face, OffAsk, Opens } from "@/components/has-parts";
import type { TakeOff } from "@/components/has-parts";
import { countText } from "@/lib/count";
import type { HereSkill } from "@/lib/has";
import type { Machine } from "@/lib/machines";
import { isFocusLost } from "@/lib/page-focus";
import { chosenSpec } from "@/lib/setup";
import { skillLinkable } from "@/lib/skill-link";
import type { LinkLine } from "@/lib/skill-link";
import {
  goneWords,
  heldWords,
  placesOf,
  seenWords,
  seersOf,
} from "@/lib/skill-one";
import type { Place, Seer } from "@/lib/skill-one";
import { spotIn } from "@/lib/skill-spots";
import type { SkillsAnswer } from "@/lib/skills-list";
import { aboutWords, offWords } from "@/lib/skills-look";
import type { LookSkill, SkillsLook } from "@/lib/skills-look";
import { standingWords } from "@/lib/skills-standing";

const FEW_SEERS = 8;

const NEARLY = 4;

const FEW_PLACES = 12;

const FOLDED = 3;

interface LongProps<Row> {
  children: (row: Row) => ReactNode;
  className: string;
  few: number;
  label: string;
  rows: readonly Row[];
  what: string;
}

const Long = <Row,>({
  children,
  className,
  few,
  label,
  rows,
  what,
}: LongProps<Row>) => {
  const { ShowAll, SMALL_ACTION } = hub();
  const id = useId();
  const [isOpen, setIsOpen] = useState(false);
  const first = rows.slice(0, few);

  return (
    <>
      <ul aria-label={label} className={className} id={id}>
        {(isOpen ? rows : first).map(children)}
      </ul>
      <ShowAll
        className={`${SMALL_ACTION} self-start`}
        list={id}
        toggle={{
          isOpen,
          all: rows.length,
          first: first.length,
          onOpen: setIsOpen,
        }}
        what={what}
      />
    </>
  );
};

const HEAD = "font-heading text-sm wrap-anywhere";

const WORDS = "text-muted text-sm leading-normal wrap-anywhere";

const Account = ({ name, sees }: Seer) => {
  const { CloseIcon, TickMark } = hub();

  return (
    <li className="edge rounded-panel inline-flex min-h-7 max-w-full min-w-0 items-center gap-1 px-2 py-1 text-xs">
      {sees ? (
        <TickMark className="size-2.5 shrink-0" />
      ) : (
        <CloseIcon className="text-muted size-2.5 shrink-0" />
      )}
      <bdi className={`min-w-0 wrap-anywhere ${sees ? "" : "text-muted"}`}>
        {name}
      </bdi>{" "}
      <span className="sr-only">{sees ? "sees it" : "does not see it"}</span>
    </li>
  );
};

interface HereProps {
  copies: number;
  lines: readonly LinkLine[];
  links: Links;
  name: string;
  seers: readonly Seer[];
  skill: string;
}

const Here = ({ copies, lines, links, name, seers, skill }: HereProps) => {
  const shown = links.can === "no" ? [] : lines;
  const pressed = new Set(shown.map(({ id }) => id));
  const rest = seers.filter(({ id }) => !pressed.has(id));
  const missing = rest.filter(({ sees }) => !sees).length;
  const few = Math.max(FEW_SEERS, missing);
  const every = { account: null, skill } as const;
  const count = shown.filter((line) => line.count > 0).length;
  const linked = shown.filter((line) => line.linked > 0).length;

  return (
    <section aria-label={`On ${name}`} className="flex flex-col gap-2">
      <h3 className={HEAD}>{`On ${name}`}</h3>
      <div className="flex min-w-0 flex-wrap items-center justify-end gap-x-4 gap-y-2">
        <p className={`${WORDS} flex-[1_1_12rem]`}>
          {[
            seenWords(seers),
            copies > 1
              ? `Its copies here are not the same: there are ${countText(copies)} texts.`
              : null,
          ]
            .filter((words) => words !== null)
            .join(" ")}{" "}
          <LinkSaid className="block empty:hidden" links={links} of={every} />
        </p>
        <LinkAct
          count={count > 1 ? count : 0}
          linked={linked > 1 ? linked : 0}
          links={links}
          of={every}
          who={null}
        />
      </div>
      {shown.length === 0 ? null : (
        <LinkLines
          label="Accounts to link it for"
          lines={shown}
          links={links}
          skill={skill}
        />
      )}
      {seers.length > 1 && rest.length > 0 ? (
        <Long
          className="flex min-w-0 flex-wrap gap-2"
          few={rest.length > few + NEARLY ? few : rest.length}
          label="Accounts"
          rows={rest}
          what="accounts"
        >
          {(seer) => <Account key={seer.id} {...seer} />}
        </Long>
      ) : null}
    </section>
  );
};

const Elsewhere = ({ name, words }: Place) => {
  const { Clipped, hrefOf, PageLink, UNDERLINED_LINK } = hub();

  return (
    <li className="flex min-h-11 min-w-0 flex-wrap content-center items-baseline gap-x-3 px-3 py-2 text-sm">
      <PageLink
        className={`${UNDERLINED_LINK} max-w-full min-w-0`}
        href={hrefOf({
          name,
          kind: "machine",
          tab: "users",
        })}
      >
        <Clipped>{name}</Clipped>
      </PageLink>{" "}
      <span className="text-muted min-w-0 leading-normal wrap-anywhere">
        {words}
      </span>
    </li>
  );
};

interface FewProps {
  places: readonly Place[];
  words: string;
}

const foldIf = ({ places, words }: FewProps) =>
  places.length > FOLDED
    ? [
        <Opens key={words} title={`${countText(places.length)} ${words}`}>
          {() => (
            <ul className="divide-line border-line divide-y border-t pl-3">
              {places.map((place) => (
                <Elsewhere key={place.name} {...place} />
              ))}
            </ul>
          )}
        </Opens>,
      ]
    : places.map((place) => <Elsewhere key={place.name} {...place} />);

const Others = ({ has, unsure, without }: ReturnType<typeof placesOf>) => {
  const { PANEL } = hub();

  return has.length + unsure.length + without.length === 0 ? null : (
    <section aria-label="Other machines" className="flex flex-col gap-2">
      <h3 className={HEAD}>Other machines</h3>
      {has.length === 0 ? null : (
        <Long
          className={`${PANEL} divide-line divide-y`}
          few={FEW_PLACES}
          label="Machines that have it"
          rows={has}
          what="that have it"
        >
          {(place) => <Elsewhere key={place.name} {...place} />}
        </Long>
      )}
      {unsure.length + without.length === 0 ? null : (
        <ul
          aria-label="Machines without it"
          className={`${PANEL} divide-line divide-y overflow-hidden`}
        >
          {foldIf({ places: unsure, words: "machines cannot say" })}
          {foldIf({ places: without, words: "machines do not have it" })}
        </ul>
      )}
    </section>
  );
};

const sourceWords = (repo: string | null, knowsSources: boolean) => {
  if (repo !== null) {
    return repo;
  }

  return knowsSources ? "No source" : "Its source cannot be read";
};

const whoseWords = (
  ours: HereSkill | undefined,
  look: SkillsLook,
  machine: Machine
) => {
  if (ours !== undefined) {
    return ours.note === null
      ? "devbox put it there"
      : `devbox put it there, ${ours.note}`;
  }

  return look.knowsSources && chosenSpec(machine) !== null
    ? "devbox did not put it there"
    : null;
};

interface OffButtonProps {
  done: RefObject<HTMLButtonElement | null>;
  ours: HereSkill | undefined;
  takeOff: TakeOff | null;
}

const OffButton = ({ done, ours, takeOff }: OffButtonProps) => {
  const { ACTION, Clipped } = hub();
  const [anchor, setAnchor] = useState<HTMLButtonElement | null>(null);
  const [phase, setPhase] = useState<"asking" | "sent" | null>(null);

  if (takeOff === null || ours === undefined || ours.tick === null) {
    return null;
  }

  return (
    <>
      <button
        aria-expanded={phase === "asking"}
        aria-haspopup="dialog"
        className={`${ACTION} mr-auto max-w-full min-w-0`}
        onClick={() => {
          setPhase(phase === "asking" ? null : "asking");
        }}
        ref={setAnchor}
        type="button"
      >
        <Clipped>{offWords(ours.ref)}</Clipped>
      </button>
      <OffAsk
        anchor={anchor}
        head={done}
        phase={phase}
        setPhase={setPhase}
        takeOff={takeOff}
        tick={ours.tick}
      />
    </>
  );
};

interface AboutProps {
  isCut: boolean;
  look: SkillsLook;
  machine: Machine;
  ours: HereSkill | undefined;
  skill: LookSkill;
}

const About = ({ isCut, look, machine, ours, skill }: AboutProps) => {
  const { broken, repo } = skill;
  const whose = whoseWords(ours, look, machine);

  return (
    <div className="flex min-w-0 flex-col gap-2">
      <p className="leading-normal wrap-anywhere" dir="auto">
        {broken === null ? null : "Broken. "}
        {aboutWords(skill)}
      </p>
      {isCut && broken === null ? (
        <p className={WORDS}>
          {`This is where the list cuts it. The rest is in its SKILL.md on ${machine.name}.`}
        </p>
      ) : null}
      <div className="text-muted flex min-w-0 items-start gap-2 text-xs">
        <Face repo={repo} />
        <p className="min-w-0 leading-5 wrap-anywhere">
          <bdi>{sourceWords(repo, look.knowsSources)}</bdi>
          {whose === null ? null : ` · ${whose}`}
        </p>
      </div>
    </div>
  );
};

const readIn = (
  { list }: SkillsAnswer,
  look: SkillsLook | null,
  name: string
) => {
  if (list === null || look === null) {
    return null;
  }

  const skill = look.skills.find((each) => each.name === name);
  const told = list.skills.find((each) => each.name === name);

  return skill === undefined || told === undefined
    ? null
    : {
        look,
        skill,
        told,
        lines: skillLinkable(told, list, look.accounts),
        seers: seersOf(told, list, look.accounts),
      };
};

/** The skill a person pressed, for as long as it is open. */
export interface Opened {
  readonly name: string;
  /** The stops of the list that may take the focus after it, the best first. */
  readonly near: readonly string[];
  readonly title: string;
}

interface OneSkillProps {
  answer: SkillsAnswer;
  asides: Asides;
  /** The list it was opened from. */
  box: RefObject<HTMLElement | null>;
  chosen: ReadonlyMap<string, HereSkill>;
  links: Links;
  look: SkillsLook | null;
  machine: Machine;
  machines: readonly Machine[];
  now: number;
  onClose: () => void;
  opened: Opened;
  takeOff: TakeOff | null;
}

/**
 * One skill of a machine: what it is for, where it came from, which accounts see it and which other
 * machines have it. It stays open while the list comes again, and when the skill is gone from it.
 */
export const OneSkill = ({
  answer,
  asides,
  box,
  chosen,
  links,
  look,
  machine,
  machines,
  now,
  onClose,
  opened: { name, near, title },
  takeOff,
}: OneSkillProps) => {
  const { ACTION, FocusNext } = hub();
  const done = useRef<HTMLButtonElement>(null);
  const { list, others } = answer;
  const read = readIn(answer, look, name);
  const standing = standingWords(answer, machine, now);
  const ours = read === null ? undefined : chosen.get(name);
  const isAside = read !== null && asides.can !== "no";
  const hasOld = asides.can === "no" && (ours?.tick ?? null) !== null;
  const { said } = asides;
  const isTold = said?.name === name && said.act === "off" && !said.isRefused;

  useLayoutEffect(
    () => () => {
      queueMicrotask(() => {
        if (isFocusLost()) {
          spotIn(box.current, near)?.focus({ preventScroll: true });
        }
      });
    },
    [box, near]
  );

  return (
    <DotDialog
      foot={
        <>
          {isAside ? <OffIt asides={asides} name={name} /> : null}
          {hasOld ? (
            <OffButton done={done} ours={ours} takeOff={takeOff} />
          ) : null}
          <button className={ACTION} onClick={onClose} ref={done} type="button">
            Done
          </button>
        </>
      }
      isWhole
      onClose={onClose}
      title={title}
    >
      <FocusNext away={isAside || hasOld} next={done} />
      <section
        aria-label={`About ${title}`}
        className="relative flex min-h-0 flex-col gap-6 overflow-y-auto overscroll-contain px-4 pt-1 pb-6 text-sm outline-none focus-visible:outline-2 focus-visible:-outline-offset-2 focus-visible:outline-(--focus)"
        data-first
        tabIndex={-1}
      >
        {standing === null ? null : (
          <p className={WORDS}>
            {standing.why} {list === null ? null : heldWords(list, now)}
          </p>
        )}
        <AsideAnswer asides={asides} name={name} />
        <p
          aria-live="polite"
          className="leading-normal wrap-anywhere empty:hidden"
        >
          {list === null || read !== null || isTold
            ? null
            : goneWords(title, machine.name, list)}
        </p>
        {read === null ? null : (
          <>
            <About
              isCut={read.told.isCut}
              look={read.look}
              machine={machine}
              ours={ours}
              skill={read.skill}
            />
            {read.told.broken === null ? (
              <Here
                copies={read.skill.copies}
                lines={read.lines}
                links={links}
                name={machine.name}
                seers={read.seers}
                skill={name}
              />
            ) : null}
            <Others
              {...placesOf(read.told, others, machines, machine.name, now)}
            />
          </>
        )}
      </section>
    </DotDialog>
  );
};
