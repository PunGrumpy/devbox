"use client";

import {
  memo,
  startTransition,
  useCallback,
  useEffect,
  useLayoutEffect,
  useMemo,
  useRef,
  useState,
  useSyncExternalStore,
} from "react";
import type { FocusEvent, ReactNode, RefObject } from "react";

import { AsideAnswer, SkillMenu, TakenOff } from "@/components/has-aside";
import type { Asides } from "@/components/has-aside";
import { hub } from "@/components/has-hub";
import { LinkAct, LinkLines, LinkSaid } from "@/components/has-link";
import type { Links } from "@/components/has-link";
import { skillPart } from "@/components/has-own";
import {
  Cell,
  Face,
  GRID,
  LINE_OF_FACT,
  Note,
  OffMenu,
  Opens,
  SHOW_THEM,
} from "@/components/has-parts";
import type { Head, TakeOff } from "@/components/has-parts";
import type { Opened } from "@/components/has-skill";
import type { useAsides } from "@/components/use-asides";
import { useLeaving } from "@/components/use-leaving";
import { isSamePlace, useLinks } from "@/components/use-links";
import { useOneStop } from "@/components/use-one-stop";
import type { StopAt } from "@/components/use-one-stop";
import { askWords, withoutGone } from "@/lib/aside-words";
import type { AsideRow } from "@/lib/aside-words";
import { countText } from "@/lib/count";
import type { HereSkill } from "@/lib/has";
import type { Machine } from "@/lib/machines";
import { remember } from "@/lib/same";
import { asideWayOf, linkable, linkWayOf, waysSaid } from "@/lib/skill-link";
import type { Linkable, SkillWay } from "@/lib/skill-link";
import { stopsNear } from "@/lib/skill-spots";
import { ownerOf, repoOf, skillOf } from "@/lib/skills";
import { accountName, unreadWords } from "@/lib/skills-here";
import { nextAskMs, skillsAnswerSchema, SOON_MS } from "@/lib/skills-list";
import type { SkillsAnswer, SkillsList } from "@/lib/skills-list";
import {
  aboutWords,
  chosenIn,
  factsOf,
  filtersOf,
  lookOf,
  offWords,
  oddWords,
  partsOf,
  plainLine,
  skillsFound,
} from "@/lib/skills-look";
import type {
  LookSkill,
  SkillFilter,
  SkillGroup,
  SkillsLook,
} from "@/lib/skills-look";
import { leftWords, standingWords } from "@/lib/skills-standing";
import type { SkillsMend } from "@/lib/skills-standing";

const HTTP_OK = 200;

const FEW = 24;
const MORE = 96;

const ask = async (name: string) => {
  const { askOnce, jsonIn, opPath, settle, WAIT_MS } = hub();

  return await settle(
    askOnce(opPath(name, "skills"), {
      cache: "no-store",
      signal: AbortSignal.timeout(WAIT_MS.skills),
    }),
    (status, _reply, body) =>
      status === HTTP_OK
        ? (skillsAnswerSchema.safeParse(jsonIn(body)).data ?? null)
        : null,
    `The hub did not say which skills ${name} has.`
  );
};

interface Place {
  readonly row: string;
  readonly top: number;
}

const rowsIn = (box: HTMLElement | null) => [
  ...(box?.querySelectorAll<HTMLElement>("[data-row]") ?? []),
];

const placesIn = (box: HTMLElement | null) => {
  const own = document.activeElement?.closest("[data-row]") ?? null;

  const seen = rowsIn(box).flatMap((row) => {
    const { bottom, top } = row.getBoundingClientRect();

    return bottom > 0 && top < window.innerHeight
      ? [{ isOwn: row === own, row: row.dataset.row ?? "", top }]
      : [];
  });

  return seen.toSorted(
    (a, b) => Number(b.isOwn) - Number(a.isOwn)
  ) satisfies readonly Place[];
};

const putBack = (box: HTMLElement | null, places: readonly Place[]) => {
  const now = new Map(rowsIn(box).map((row) => [row.dataset.row ?? "", row]));
  const kept = places.find(({ row }) => now.has(row));

  if (kept !== undefined) {
    const top = now.get(kept.row)?.getBoundingClientRect().top ?? kept.top;

    window.scrollBy({ behavior: "instant", top: top - kept.top });
  }
};

const doNothing = () => null;

const stay = () => doNothing;

/**
 * The skills of a machine, asked for once a person wants them and forgotten with the page. A new list
 * leaves the row a person reads, or stands on, where it is in the window.
 */
export const useSkills = (name: string) => {
  const { createListStore, markSignedOut } = hub();
  const box = useRef<HTMLElement>(null);
  const places = useRef<readonly Place[]>([]);
  const [isWanted, setIsWanted] = useState(false);

  const store = useMemo(
    () => createListStore(async () => await ask(name), markSignedOut),
    [createListStore, markSignedOut, name]
  );

  const subscribe = useCallback(
    (listener: () => void) =>
      store.subscribe(() => {
        places.current = placesIn(box.current);
        listener();
      }),
    [store]
  );

  const state = useSyncExternalStore(
    isWanted ? subscribe : stay,
    store.getState,
    store.getServerState
  );

  useLayoutEffect(() => {
    putBack(box.current, places.current);
    places.current = [];
  });

  return {
    ...state,
    box,
    refresh: store.refresh,
    want: () => {
      setIsWanted(true);
    },
  };
};

type Asked = ReturnType<typeof useSkills>;

const NO_REVS: readonly string[] = [];

const usePastRevs = (rev: string | null) => {
  const [had, setHad] = useState({ rev, past: NO_REVS });

  if (rev !== null && rev !== had.rev) {
    setHad({
      rev,
      past: had.rev === null ? had.past : [...had.past, had.rev],
    });
  }

  return had.past;
};

const useNews = (
  { refresh, rows, why }: Asked,
  isOpen: boolean,
  rev: string | null
) => {
  const past = usePastRevs(rows?.list?.rev ?? null);
  const wait = isOpen ? nextAskMs({ past, rows, why }, rev) : null;
  const isOld = rows?.state === "current" && wait === SOON_MS;

  useEffect(() => {
    if (isOld) {
      void refresh();
    }
  }, [isOld, refresh]);

  useEffect(() => {
    if (wait === null) {
      return doNothing;
    }

    const timer = setInterval(() => {
      if (!document.hidden) {
        void refresh();
      }
    }, wait);

    return () => {
      clearInterval(timer);
    };
  }, [refresh, wait]);
};

const lookAt = remember(
  (list: SkillsList, others: SkillsAnswer["others"], names: string) =>
    lookOf(list, others, names.split("\n"))
);

const linkAt = remember((list: SkillsList, names: string) =>
  linkable(list, names.split("\n"))
);

const namesIn = ({ accounts }: SkillsList, machine: Machine) =>
  accounts.map((id) => plainLine(accountName(machine, id))).join("\n");

const lookIn = ({ list, others }: SkillsAnswer, machine: Machine) =>
  list === null ? null : lookAt(list, others, namesIn(list, machine));

const NO_LINKS: Linkable = { count: 0, lines: [], linked: 0, why: null };

const linkIn = (list: SkillsList, machine: Machine) =>
  linkAt(list, namesIn(list, machine));

const Repo = ({ repo }: { repo: string }) => {
  const { Clipped } = hub();
  const { own, owner } = partsOf(repo);

  return (
    <Clipped>
      <span className="flex">
        <span className="text-muted min-w-0 truncate" data-part>
          {owner}
        </span>
        <span className="max-w-full min-w-0 shrink-0 truncate" data-part>
          {owner === "" ? null : <span className="text-muted">/</span>}
          {own}
        </span>
      </span>
    </Clipped>
  );
};

interface SomeProps<Row> {
  children: (rows: readonly Row[]) => ReactNode;
  keyOf: (row: Row) => string;
  of: string;
  rows: readonly Row[];
  what: string;
}

const countStill = (
  before: readonly string[],
  now: readonly string[],
  count: number
) => {
  const drawn = new Set(before.slice(0, count));

  return Math.max(count, now.findLastIndex((key) => drawn.has(key)) + 1);
};

const Some = <Row,>({ children, keyOf, of, rows, what }: SomeProps<Row>) => {
  const { SMALL_ACTION } = hub();
  const box = useRef<HTMLDivElement>(null);
  const before = useRef<ReadonlySet<HTMLElement> | null>(null);
  const [asked, setAsked] = useState({ count: FEW, of, rows });

  if (asked.of !== of || asked.rows !== rows) {
    setAsked({
      of,
      rows,
      count:
        asked.of === of
          ? countStill(asked.rows.map(keyOf), rows.map(keyOf), asked.count)
          : FEW,
    });
  }

  const { count } = asked;
  const left = rows.length - count;

  useLayoutEffect(() => {
    if (before.current === null) {
      return;
    }

    const had = before.current;
    const next = rowsIn(box.current).find((row) => !had.has(row));

    before.current = null;
    (next?.querySelector<HTMLElement>("[data-stop], button") ?? next)?.focus();
  });

  return (
    <div className="flex min-w-0 flex-col gap-2" ref={box}>
      {children(rows.slice(0, count))}
      {left > 0 ? (
        <button
          className={`${SMALL_ACTION} self-start`}
          onClick={() => {
            before.current = new Set(rowsIn(box.current));
            setAsked({
              of,
              rows,
              count: left > MORE ? count + MORE : rows.length,
            });
          }}
          type="button"
        >
          {left > MORE
            ? `Show ${MORE} more of ${countText(rows.length)} ${what}`
            : `Show all ${countText(rows.length)} ${what}`}
        </button>
      ) : null}
    </div>
  );
};

interface Acts {
  readonly asides: Asides;
  readonly chosen: ReadonlyMap<string, HereSkill>;
  readonly head: Head;
  readonly onOpen: (skill: Pick<LookSkill, "name" | "title">) => void;
  readonly takeOff: TakeOff | null;
}

interface SkillProps extends Acts {
  accounts: number;
  hasRepo: boolean;
  skill: LookSkill;
  stopAt: StopAt;
}

const Skill = ({
  accounts,
  asides,
  chosen,
  hasRepo,
  head,
  onOpen,
  skill,
  stopAt,
  takeOff,
}: SkillProps) => {
  const { Clipped } = hub();
  const { name, repo, title } = skill;
  const ours = chosen.get(name);

  return (
    <Cell name={`skill ${name}`}>
      <button
        aria-haspopup="dialog"
        className="hover:after:bg-fg/4 flex min-w-0 flex-1 cursor-pointer items-center gap-2 text-left outline-none after:absolute after:inset-0 after:transition-[background-color] after:duration-(--speed-quick) focus-visible:after:outline-2 focus-visible:after:-outline-offset-2 focus-visible:after:outline-(--focus)"
        onClick={() => {
          onOpen({ name, title });
        }}
        type="button"
        {...stopAt(`about ${name}`)}
      >
        {hasRepo ? <Face repo={repo} /> : null}
        <span className="flex min-w-0 flex-1 flex-col">
          <span className="flex min-w-0 items-baseline gap-3">
            <bdi className="max-w-full shrink-0 not-last:max-w-3/5">
              <Clipped>{title}</Clipped>
            </bdi>{" "}
            <Note
              shares
              words={[ours?.note ?? null, oddWords(skill, accounts)]}
            />
          </span>{" "}
          <Clipped className="text-muted text-xs">
            {hasRepo && repo !== null ? `${repo} · ` : null}
            <bdi>{aboutWords(skill)}</bdi>
          </Clipped>
        </span>
      </button>
      {asides.can === "no" ? (
        <OffMenu
          head={head}
          label={offWords(ours?.ref ?? null)}
          name={title}
          stop={stopAt(`menu ${name}`)}
          takeOff={takeOff}
          tick={ours?.tick ?? null}
        />
      ) : (
        <SkillMenu
          asides={asides}
          head={head}
          name={name}
          ours={ours}
          stop={stopAt(`menu ${name}`)}
          takeOff={takeOff}
          title={title}
        />
      )}
    </Cell>
  );
};

interface SkillRowsProps extends Acts {
  accounts: number;
  hasRepo: boolean;
  label: string;
  of: string;
  skills: readonly LookSkill[];
}

const nameOf = ({ name }: LookSkill) => name;

const SkillRowsView = ({
  hasRepo,
  label,
  of,
  skills,
  ...rest
}: SkillRowsProps) => (
  <Some keyOf={nameOf} of={of} rows={skills} what="skills">
    {(shown) => (
      <Shown hasRepo={hasRepo} label={label} shown={shown} {...rest} />
    )}
  </Some>
);

const SkillRows = memo(SkillRowsView);

interface ShownProps extends Omit<SkillRowsProps, "of" | "skills"> {
  shown: readonly LookSkill[];
}

const Shown = ({ label, shown, ...rest }: ShownProps) => {
  const { PANEL } = hub();

  const { onKeyDownCapture, stopAt } = useOneStop(
    shown.flatMap(({ name }) => [`about ${name}`, `menu ${name}`])
  );

  return (
    <ul
      aria-label={label}
      className={`${PANEL} ${GRID}`}
      onKeyDownCapture={onKeyDownCapture}
    >
      {shown.map((skill) => (
        <Skill key={skill.name} skill={skill} stopAt={stopAt} {...rest} />
      ))}
    </ul>
  );
};

const GroupTitle = ({ group }: { group: SkillGroup }) => {
  const { Clipped } = hub();
  const { kind, label, skills } = group;
  const count = countText(skills.length);
  const missed = skills.filter(({ blind }) => blind.length > 0).length;

  return (
    <span className="flex min-w-0 flex-1 items-center gap-2">
      {kind === "singles" ? (
        <span className="bg-fg/8 text-fg grid h-5 min-w-5 shrink-0 place-items-center rounded-full px-1 text-xs leading-none tabular-nums">
          {count}
        </span>
      ) : (
        <Face repo={kind === "repo" ? label : null} />
      )}{" "}
      <span className="min-w-0">
        {kind === "repo" ? <Repo repo={label} /> : <Clipped>{label}</Clipped>}
      </span>{" "}
      {kind === "singles" ? null : (
        <span className="text-muted shrink-0 text-xs tabular-nums">
          {count}
        </span>
      )}{" "}
      {missed === 0 ? null : (
        <span className="text-muted ml-auto shrink-0 pl-2 text-xs tabular-nums">
          {countText(missed)} not seen
        </span>
      )}
    </span>
  );
};

const keyOf = ({ key }: SkillGroup) => key;

interface GroupsProps extends Acts {
  groups: readonly SkillGroup[];
  look: SkillsLook;
}

const GroupsView = ({ groups, look, ...acts }: GroupsProps) => {
  const { accounts, counts, knowsSources } = look;
  const first = groups.find(({ kind }) => kind === "loose");
  const hasWords = groups.some(({ key }) => key.startsWith("word "));

  return (
    <Some keyOf={keyOf} of="groups" rows={groups} what="groups">
      {(shown) => (
        <ul
          aria-label={knowsSources ? "Where they came from" : "By name"}
          className="divide-line divide-y"
        >
          {shown.flatMap((group) => [
            group === first && hasWords ? (
              <li
                className="bg-fg/4 text-muted flex min-h-9 items-center px-4 py-2 text-xs"
                key="heading"
              >
                {knowsSources
                  ? `${countText(counts.loose)} with no source, by the first word of their names`
                  : "By the first word of their names"}
              </li>
            ) : null,
            <Opens
              key={group.key}
              name={`group ${group.key}`}
              title={<GroupTitle group={group} />}
            >
              {() => (
                <div className="px-3 pt-1 pb-3">
                  <SkillRows
                    accounts={accounts.length}
                    hasRepo={group.kind === "singles"}
                    label={group.label}
                    of={group.key}
                    skills={group.skills}
                    {...acts}
                  />
                </div>
              )}
            </Opens>,
          ])}
        </ul>
      )}
    </Some>
  );
};

const Groups = memo(GroupsView);

const EVERY = { account: null, skill: null } as const;

const linkedWords = ({ lines, linked }: Linkable) => {
  const whose = lines.filter((line) => line.linked > 0);
  const [only] = whose;
  const many = `${countText(linked)} ${linked === 1 ? "skill is" : "skills are"}`;

  return whose.length === 1 && only !== undefined
    ? `${many} linked for ${only.name}.`
    : `${many} linked for ${countText(whose.length)} accounts.`;
};

interface ShowThemProps {
  count: number;
  filter: SkillFilter;
  onFilter: (filter: SkillFilter) => void;
  which: SkillFilter;
}

const ShowThem = ({ count, filter, onFilter, which }: ShowThemProps) => {
  const isOn = filter === which;

  return (
    <button
      className={SHOW_THEM}
      onClick={() => {
        onFilter(isOn ? "all" : which);
      }}
      type="button"
    >
      {isOn ? "Show all" : `Show ${count === 1 ? "it" : "them"}`}
    </button>
  );
};

interface UnseenProps extends Omit<ShowThemProps, "which"> {
  link: Linkable;
  links: Links;
  words: string | null;
}

const unseenWords = ({
  count,
  link,
  words,
}: Pick<UnseenProps, "count" | "link" | "words">) => {
  if (words === null) {
    return null;
  }

  return link.lines.length > 1
    ? `Some accounts do not see ${countText(count)} ${count === 1 ? "skill" : "skills"}.`
    : words;
};

const Unseen = ({
  count,
  filter,
  link,
  links,
  onFilter,
  words,
}: UnseenProps) => {
  const { lines, linked, why } = link;
  const hasFew = lines.filter((line) => line.linked > 0).length < 2;
  const isSaid = links.answers.some((each) => isSamePlace(each.of, EVERY));

  const hasLines =
    lines.length > 1 || lines.some((line) => line.count > 0 && line.linked > 0);

  return (
    <li className={LINE_OF_FACT}>
      <span className="min-w-0 flex-[1_1_16rem] leading-normal wrap-anywhere">
        {unseenWords({ count, link, words }) ??
          (isSaid || linked === 0 ? null : linkedWords(link))}{" "}
        {why === null ? null : <span className="text-muted">{`${why} `}</span>}
        <LinkSaid className="block empty:hidden" links={links} of={EVERY} />
      </span>
      <span className="flex max-w-full flex-wrap items-center justify-end gap-2">
        {words === null && filter !== "unseen" ? null : (
          <ShowThem
            count={count}
            filter={filter}
            onFilter={onFilter}
            which="unseen"
          />
        )}
        <LinkAct
          count={link.count}
          linked={link.count > 0 && hasFew ? 0 : linked}
          links={links}
          of={EVERY}
          who={null}
        />
      </span>
      {hasLines ? (
        <div className="mt-2 basis-full pb-1">
          <LinkLines
            label="Accounts to link skills for"
            lines={lines}
            links={links}
            skill={null}
          />
        </div>
      ) : null}
    </li>
  );
};

interface FactsProps extends Pick<ShowThemProps, "filter" | "onFilter"> {
  asides: Asides;
  link: Linkable;
  links: Links;
  list: SkillsList;
  look: SkillsLook;
  now: number;
}

const factsIn = remember((look: SkillsLook) => factsOf(look));

const Facts = ({
  asides,
  filter,
  link,
  links,
  list,
  look,
  now,
  onFilter,
}: FactsProps) => {
  const facts = factsIn(look);
  const unseen = facts.find((fact) => fact.filter === "unseen") ?? null;

  const hasPress =
    (links.can !== "no" && link.lines.length > 0) ||
    links.answers.some((each) => isSamePlace(each.of, EVERY));

  const shown = facts.filter(
    (fact) => look.groups !== null && !(hasPress && fact.filter === "unseen")
  );

  const hasAside = asides.rows.length > 0 || (list.asideLeft ?? 0) > 0;

  return shown.length === 0 && !hasPress && !hasAside ? null : (
    <ul className="divide-line border-line divide-y border-y">
      {hasPress ? (
        <Unseen
          count={unseen?.count ?? 0}
          filter={filter}
          link={links.can === "no" ? NO_LINKS : link}
          links={links}
          onFilter={onFilter}
          words={unseen?.words ?? null}
        />
      ) : null}
      {shown.map(({ count, filter: which, words }) => (
        <li className={LINE_OF_FACT} key={which}>
          <span className="min-w-0 flex-[1_1_8rem] leading-normal wrap-anywhere">
            {words}
          </span>
          <ShowThem
            count={count}
            filter={filter}
            onFilter={onFilter}
            which={which}
          />
        </li>
      ))}
      <TakenOff asides={asides} list={list} now={now} />
    </ul>
  );
};

const useFocusKept = (box: RefObject<HTMLElement | null>) => {
  const focused = useRef<Element | null>(null);

  useEffect(() => {
    if (focused.current === null || focused.current.isConnected) {
      return;
    }

    focused.current = null;

    if (document.activeElement === document.body) {
      box.current?.focus({ preventScroll: true });
    }
  });

  return {
    onBlur: ({ target }: FocusEvent) => {
      queueMicrotask(() => {
        if (target.isConnected && focused.current === target) {
          focused.current = null;
        }
      });
    },
    onFocus: ({ target }: FocusEvent) => {
      focused.current = target;
    },
  };
};

const PAUSE_MS = 120;

const useAfterPause = (typed: string) => {
  const [paused, setPaused] = useState(typed);

  useEffect(() => {
    const timer = setTimeout(() => {
      startTransition(() => {
        setPaused(typed);
      });
    }, PAUSE_MS);

    return () => {
      clearTimeout(timer);
    };
  }, [typed]);

  return paused;
};

interface LookProps extends Acts {
  box: RefObject<HTMLElement | null>;
  link: Linkable;
  links: Links;
  list: SkillsList;
  look: SkillsLook;
  now: number;
}

const Look = ({ box, link, links, list, look, now, ...acts }: LookProps) => {
  const { ListBar, NoneShown, TEXT_LINK, ToolSearch } = hub();
  const { accounts, counts, groups, skills } = look;
  const kept = useFocusKept(box);
  const [filter, setFilter] = useState<SkillFilter>("all");
  const [typed, setTyped] = useState("");
  const query = useAfterPause(typed);
  const isNarrow = filter !== "all" || query.trim() !== "";

  const found = useMemo(
    () => (isNarrow ? skillsFound(skills, filter, query) : skills),
    [filter, isNarrow, query, skills]
  );

  const filters = filtersOf(counts, filter);

  const choose = (next: string) => {
    setFilter(filters.find(({ key }) => key === next)?.key ?? "all");
  };

  return (
    <section
      aria-label="Skills"
      className="border-line outline-none not-last:border-b"
      ref={box}
      tabIndex={-1}
      {...kept}
    >
      <AsideAnswer
        asides={acts.asides}
        className="bg-surface border-line sticky top-(--stuck) z-10 -mb-px min-h-11 border-b px-4 py-2 text-sm"
      />
      <Facts
        asides={acts.asides}
        filter={filter}
        link={link}
        links={links}
        list={list}
        look={look}
        now={now}
        onFilter={setFilter}
      />
      {groups === null ? null : (
        <ListBar
          inPanel
          said={`${countText(skills.length)} skills`}
          tabs={
            filters.length === 0
              ? undefined
              : {
                  current: filter,
                  label: "Which skills",
                  onChoose: choose,
                  tabs: filters,
                }
          }
        >
          <ToolSearch label="Search skills" onChange={setTyped} value={typed} />
        </ListBar>
      )}
      {skills.length > 0 && (groups === null || isNarrow) ? (
        <div className={`px-3 pb-3 ${groups === null ? "pt-1" : "pt-3"}`}>
          {found.length === 0 ? (
            <NoneShown
              onClear={() => {
                setTyped("");

                if (!matchMedia("(pointer: coarse)").matches) {
                  box.current
                    ?.querySelector<HTMLElement>("[data-tool-search]")
                    ?.focus();
                }
              }}
              query={query}
              searched={filter === "all" ? "skill here" : "skill of these"}
            >
              None now.{" "}
              <button
                className={TEXT_LINK}
                onClick={() => {
                  setFilter("all");
                }}
                type="button"
              >
                Show all
              </button>
            </NoneShown>
          ) : (
            <SkillRows
              accounts={accounts.length}
              hasRepo
              label="Skills"
              of={`${filter} ${query}`}
              skills={found}
              {...acts}
            />
          )}
        </div>
      ) : null}
      {groups === null ? null : (
        <div hidden={isNarrow}>
          <Groups groups={groups} look={look} {...acts} />
        </div>
      )}
      <output className="sr-only">
        {isNarrow
          ? `${countText(found.length)} of ${countText(skills.length)} skills`
          : null}
      </output>
    </section>
  );
};

const UPDATE = "daemon.md#update-it-or-change-what-it-allows";

const Mend = ({ mend, name }: { mend: SkillsMend; name: string }) => {
  const { DOCS, RunOn, UNDERLINED_LINK } = hub();

  return mend === "update-devbox" ? (
    <>
      <RunOn command="devbox update" name={name} />.
    </>
  ) : (
    <>
      <a
        className={UNDERLINED_LINK}
        href={`${DOCS}/${UPDATE}`}
        rel="noreferrer"
        target="_blank"
      >
        {mend === "let-hub-act" ? "Let the hub act" : "Update devboxd"}
      </a>{" "}
      there.
    </>
  );
};

const LINE = "text-muted px-4 py-2 text-sm leading-normal wrap-anywhere";

const refOf = ({ ref }: HereSkill) => ref;

const Chosen = ({
  chosen,
  head,
  takeOff,
  words,
}: Pick<Acts, "head" | "takeOff"> & {
  chosen: readonly HereSkill[];
  words: string;
}) => {
  const { Clipped, OwnerPicture, PANEL } = hub();

  return chosen.length === 0 ? null : (
    <div className="flex flex-col gap-2 px-3 py-3">
      <p className="text-muted px-1 text-sm wrap-anywhere">{words}</p>
      <Some keyOf={refOf} of="chosen" rows={chosen} what="skills">
        {(shown) => (
          <ul aria-label="Chosen skills" className={`${PANEL} ${GRID}`}>
            {shown.map(({ note, ref, tick }) => (
              <Cell key={ref} name={`chosen ${ref}`}>
                <span className="flex w-6 shrink-0 justify-center">
                  <OwnerPicture lit owner={ownerOf(ref)} />
                </span>
                <span className="flex min-w-0 flex-1 flex-col">
                  <Clipped>{skillOf(ref) ?? "Every skill"}</Clipped>
                  <Clipped className="text-muted text-xs">
                    {repoOf(ref)}
                  </Clipped>
                </span>
                <Note words={[note]} />
                <OffMenu
                  head={head}
                  name={skillOf(ref) ?? repoOf(ref)}
                  takeOff={takeOff}
                  tick={tick}
                />
              </Cell>
            ))}
          </ul>
        )}
      </Some>
    </div>
  );
};

interface AgainProps {
  onAgain: () => Promise<void>;
  why: string;
}

const Again = ({ onAgain, why }: AgainProps) => {
  const { TEXT_LINK } = hub();
  const [isAsking, setIsAsking] = useState(false);

  const again = async () => {
    setIsAsking(true);
    await onAgain();
    setIsAsking(false);
  };

  return (
    <p className={LINE}>
      <span aria-live="polite">{why}</span>{" "}
      <button
        aria-disabled={isAsking}
        className={TEXT_LINK}
        onClick={() => {
          if (!isAsking) {
            void again();
          }
        }}
        type="button"
      >
        {isAsking ? "Asking…" : "Try again"}
      </button>
    </p>
  );
};

const missingWords = (name: string, look: SkillsLook | null) =>
  look !== null && look.knowsSources && look.left === 0
    ? `Chosen for ${name}, and not in its folders yet.`
    : `Chosen for ${name}.`;

interface SaidProps {
  answer: SkillsAnswer;
  look: SkillsLook | null;
  machine: Machine;
  now: number;
  way: Pick<SkillWay, "said">;
}

const Said = ({ answer, look, machine, now, way }: SaidProps) => {
  const { name } = machine;
  const standing = standingWords(answer, machine, now);
  const left = answer.list === null ? null : leftWords(name, answer.list);
  const unread = answer.list === null ? null : unreadWords(machine);

  return (
    <>
      {standing === null ? null : (
        <p className={LINE}>
          {standing.why}{" "}
          {standing.mend === null ? null : (
            <>
              <Mend mend={standing.mend} name={name} />{" "}
            </>
          )}
          {standing.rest}
        </p>
      )}
      {look?.knowsSources === false ? (
        <p
          className={LINE}
        >{`Where they came from cannot be read on ${name}.`}</p>
      ) : null}
      {unread === null ? null : <p className={LINE}>{unread}</p>}
      {way.said === null ? null : (
        <p className={LINE}>
          {way.said.why} <Mend mend={way.said.mend} name={name} />
        </p>
      )}
      {left === null ? null : <p className={LINE}>{left}</p>}
      {look?.skills.length === 0 ? (
        <p className={LINE}>{`No skills are in the folders of ${name}.`}</p>
      ) : null}
    </>
  );
};

const useOpened = (box: RefObject<HTMLElement | null>, isWanted: boolean) => {
  const { again, ask: askPart, follow, getServerState, getState } = skillPart();
  const part = useSyncExternalStore(follow, getState, getServerState);
  const [opened, setOpened] = useState<Opened | null>(null);
  const hasFailed = part.kind === "failed";

  useEffect(() => {
    if (isWanted) {
      void askPart();
    }
  }, [askPart, isWanted]);

  const onClose = useCallback(() => {
    setOpened(null);
  }, []);

  useLeaving(onClose);

  return {
    onClose,
    opened,
    part,
    onOpen: useCallback(
      ({ name, title }: Pick<Opened, "name" | "title">) => {
        setOpened({ name, title, near: stopsNear(box.current, "about", name) });

        if (hasFailed) {
          void again();
        }
      },
      [again, box, hasFailed]
    ),
  };
};

type Pressing = ReturnType<typeof useAsides>;

const notYet = (
  missing: readonly HereSkill[],
  { gone, isBehind }: Pressing,
  list: SkillsList | null
) => (list !== null && isBehind ? withoutGone(missing, gone, list) : missing);

const hasLook = ({ skills }: SkillsLook, { rows, said }: Asides) =>
  skills.length > 0 || rows.length > 0 || said !== null;

const NO_ANSWER = { list: null, state: "asking" } as const;

const NO_ROWS: readonly AsideRow[] = [];

const later = ({ can }: SkillWay, other: { readonly sending: unknown }) =>
  can === "now" && other.sending !== null ? "soon" : can;

const useAsideActs = (
  { press, said, sending }: Pressing,
  can: SkillWay["can"],
  { box, rows: answer }: Asked,
  look: SkillsLook | null,
  { machine, machines }: Pick<SkillsHereProps, "machine" | "machines">
) =>
  useMemo(() => {
    const list = answer?.list ?? null;

    return {
      can,
      said,
      sending,
      onPress: (pressed, near) => {
        if (list !== null) {
          void press(
            list,
            pressed,
            near ?? stopsNear(box.current, "about", pressed.name)
          );
        }
      },
      rows: list?.aside ?? NO_ROWS,
      wordsFor: (name) => {
        const told = list?.skills.find((each) => each.name === name);

        return answer === null || told === undefined || look === null
          ? ""
          : askWords(told, answer, look.accounts, machines, machine.name);
      },
    } satisfies Asides;
  }, [answer, box, can, look, machine.name, machines, press, said, sending]);

const Coming = ({ name }: { name: string }) => (
  <div className="px-3 pt-1 pb-3">
    <span className="sr-only">{`Asking the hub which skills ${name} has.`}</span>
    <span className="skeleton block h-44 w-full" />
  </div>
);

interface SkillsHereProps {
  asked: Asked;
  chosen: readonly HereSkill[];
  head: Head;
  isOpen: boolean;
  machine: Machine;
  machines: readonly Machine[];
  now: number;
  pressing: Pressing;
  takeOff: TakeOff | null;
}

/** Every skill of a machine, to look through, and why the page cannot name them where it cannot. */
export const SkillsHere = ({
  asked,
  chosen,
  head,
  isOpen,
  machine,
  machines,
  now,
  pressing,
  takeOff,
}: SkillsHereProps) => {
  const { FocusNext } = hub();
  const { box, refresh, rows: answer, why } = asked;
  const { name } = machine;

  useNews(asked, isOpen, machine.skills?.rev ?? null);

  const look = answer === null ? null : lookIn(answer, machine);
  const list = answer?.list ?? null;
  const linkWay = linkWayOf(answer ?? NO_ANSWER, machine);
  const asideWay = asideWayOf(answer ?? NO_ANSWER, machine);
  const linking = useLinks(name, refresh);
  const { answers, press, sending } = linking;

  const asides = useAsideActs(pressing, later(asideWay, linking), asked, look, {
    machine,
    machines,
  });

  const links = {
    answers,
    sending,
    can: later(linkWay, pressing),
    onPress: (pressed) => {
      if (list !== null && look !== null) {
        void press(list, look.accounts, pressed);
      }
    },
  } satisfies Links;

  const { onClose, onOpen, opened, part } = useOpened(box, look !== null);

  const { missing, rows } = useMemo(
    () =>
      look === null
        ? { missing: chosen, rows: new Map<string, HereSkill>() }
        : chosenIn(look, chosen),
    [chosen, look]
  );

  return (
    <>
      <FocusNext away={why !== null} next={head} />
      {why === null ? null : <Again onAgain={refresh} why={why} />}
      {answer === null && why === null ? <Coming name={name} /> : null}
      {answer === null ? null : (
        <Said
          answer={answer}
          look={look}
          machine={machine}
          now={now}
          way={{ said: waysSaid(name, linkWay, asideWay) }}
        />
      )}
      {list !== null && look !== null && hasLook(look, asides) ? (
        <Look
          asides={asides}
          box={box}
          chosen={rows}
          head={head}
          link={linkIn(list, machine)}
          links={links}
          list={list}
          look={look}
          now={now}
          onOpen={onOpen}
          takeOff={takeOff}
        />
      ) : null}
      {opened !== null && part.kind === "failed" ? (
        <p className={LINE} role="alert">
          {`${opened.title} did not open. Press it again.`}
        </p>
      ) : null}
      {opened !== null && answer !== null && part.kind === "there" ? (
        <part.part
          answer={answer}
          asides={asides}
          box={box}
          chosen={rows}
          key={opened.name}
          links={links}
          look={look}
          machine={machine}
          machines={machines}
          now={now}
          onClose={onClose}
          opened={opened}
          takeOff={takeOff}
        />
      ) : null}
      <Chosen
        chosen={notYet(missing, pressing, list)}
        head={head}
        takeOff={takeOff}
        words={missingWords(name, look)}
      />
    </>
  );
};
