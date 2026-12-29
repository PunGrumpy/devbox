"use client";
import { Fragment, useEffect, useRef, useState } from "react";
import type { ReactNode } from "react";

import { Choice, EmptyCard, PANEL, SMALL_ACTION, TAP, Section } from "@/components/frame";
import { CloseIcon, PlusIcon, TickMark } from "@/components/icons";
import { NoneShown, TEXT_LINK, ToolSearch } from "@/components/list";
import { PageLink } from "@/components/page-link";
import { Clipped } from "@/components/popover";
import { SEGMENT } from "@/components/tab-parts";
import { useFades } from "@/components/use-fades";
import { useRowKeys } from "@/components/sidebar";
import { hrefOf, router } from "@/lib/route";

import { LOGO_OF, PLACES, VERSION } from "./data";
import type { Agent, MachineId, Skill, Thing } from "./data";
import { dialogs } from "./dialogs-store";
import type { Target } from "./dialogs-store";
import { Face, Fold, Looks, oddWord, Repo, SkillAbout, SkillButton, SkillCells, ThingGrid } from "./parts";
import { agentsOf, blindTo, FILTERS, groupsOf, holds, isLoose, isOlder, link, listed, many, passes, say, useShelf } from "./store";
import type { Filter } from "./store";

const skillsRoute = (name?: string, on?: string, show?: string) => ({ kind: "skills", name, on, show }) as never;

export const AddButton = ({ to }: { to: Target }) => (
  <button
    className={`text-fg font-button hover:bg-fg/8 inline-flex h-8 shrink-0 cursor-pointer items-center gap-2 rounded-full px-4 text-sm whitespace-nowrap shadow-[inset_0_0_0_1px_var(--line)] transition-[background-color] duration-(--speed-quick) ${TAP}`}
    onClick={() => dialogs.open({ kind: "find", to })}
    type="button"
  >
    <PlusIcon className="size-3" />
    Add
  </button>
);

const useFilters = (all: readonly Skill[], only: MachineId | null, first: Filter = "all") => {
  const [query, setQuery] = useState("");
  const [filter, setFilter] = useState<Filter>(first);
  const options = FILTERS.map(({ key, label }) => ({ count: all.filter((skill) => passes(skill, key, only)).length, key, label })).filter(({ count, key }) => key === "all" || key === filter || count > 0);
  return { filter, options, query, setFilter, setQuery, shown: all.filter((skill) => passes(skill, filter, only) && holds(skill, query)) };
};

const Tools = ({ children, end, filters }: { children?: ReactNode; end?: ReactNode; filters: ReturnType<typeof useFilters> }) => (
  <div className="flex flex-wrap items-center gap-x-3 gap-y-2">
    <ToolSearch label="Search skills" onChange={filters.setQuery} value={filters.query} />
    {filters.options.length < 2 ? null : (
 <div className="max-w-full min-w-0 max-sm:order-last max-sm:w-full">
        <Choice className={`${SEGMENT} w-fit !flex-nowrap [scrollbar-width:none]`} label="Which skills" onChoose={filters.setFilter} options={filters.options} value={filters.filter} />
      </div>
    )}
    {children}
    {end === undefined ? null : <div className="ml-auto flex shrink-0 items-center gap-2">{end}</div>}
  </div>
);

const OnChip = ({ on, onDrop }: { on: string; onDrop: () => void }) => (
  <button aria-label={`Show every machine, not ${on} alone`} className="border-line text-muted hover:text-fg rounded-chip relative inline-flex h-7 max-w-full cursor-pointer items-center gap-2 border px-2 text-xs transition-[color] duration-(--speed-quick)" onClick={onDrop} type="button">
    <span className="truncate">{`on ${on}`}</span>
    <CloseIcon className="size-2.5 shrink-0" />
  </button>
);

/** Over what a filter shows, the one press that mends all of it. */
const FilterAct = ({ filter, on, skills }: { filter: Filter; on: MachineId | null; skills: readonly Skill[] }) => {
  const id = on ?? "desk";
  const blind = skills.filter((skill) => skill.on[id]?.own === undefined && blindTo(skill, id).length > 0);
  const who = agentsOf(id).filter((agent) => blind.some((skill) => blindTo(skill, id).includes(agent)));
  const loose = skills.filter(({ broken, on: at, source }) => source === null && broken === undefined && at.desk !== undefined);
  const row =
    filter === "unseen" && blind.length > 0
      ? { label: `Link all ${blind.length}`, run: () => link(blind.map(({ name }) => name), id), text: `On ${id}, ${listed(who)} ${who.length === 1 ? "does" : "do"} not see ${many(blind.length, "skill")} that the others do.` }
      : filter === "loose" && loose.length > 0
        ? { label: loose.length === 1 ? "Make a repo of it" : "Make a repo of them", run: () => dialogs.open({ kind: "repo", names: loose.map(({ name }) => name) }), text: "No machine knows the repo of these, so devbox cannot put them on another machine. They work as they are." }
        : null;
  return row === null ? null : (
    <div className="rounded-panel bg-fg/4 flex flex-wrap items-center gap-x-4 gap-y-2 py-2 pr-3 pl-4 text-sm">
      <p className="min-w-0 flex-[1_1_14rem] leading-normal">{row.text}</p>
      <button className={SMALL_ACTION} onClick={row.run} type="button">{row.label}</button>
    </div>
  );
};

const NoSkills = ({ to }: { to: Target }) => (
  <EmptyCard>
    <span>{to === null ? "No machine has a skill yet. A skill tells your agents how you want one kind of work done." : `${to} has no skill yet.`}</span>
    <button className={TEXT_LINK} onClick={() => dialogs.open({ kind: "find", to })} type="button">
      Find one
    </button>
  </EmptyCard>
);

interface PageProps {
  readonly name?: string;
  readonly on?: string;
  readonly show?: string;
}

const placeOf = (on: string | undefined) => PLACES.find(({ id }) => id === on)?.id ?? null;

const WHO_SAYS = (count: number) => `${many(count, "skill")} on 3 machines. studio is off, so its part is 2 days old. box-2 runs a devbox too old to say.`;

const LibraryRow = ({ isPicked, on, skill }: { isPicked: boolean; on: MachineId | null; skill: Skill }) => {
  const word = oddWord(skill, on);
  return (
    <PageLink
      aria-current={isPicked ? "true" : undefined}
      className="rounded-row aria-[current]:bg-fg/8 hover:bg-fg/4 flex h-9 min-w-0 items-center gap-2 px-2 text-sm -outline-offset-2 pointer-coarse:h-12"
      href={hrefOf(skillsRoute(skill.name, on ?? undefined))}
      onClick={(event) => {
        event.preventDefault();
        router.navigate(skillsRoute(skill.name, on ?? undefined), { replace: innerWidth >= 960 });
      }}
      tabIndex={isPicked ? 0 : -1}
    >
      <Face source={skill.source} />
      <span className="min-w-0 flex-1">
        <Clipped>{skill.name}</Clipped>
      </span>
      {word === null ? null : <span className="text-muted max-w-1/2 shrink-0 truncate text-xs">{word}</span>}
    </PageLink>
  );
};

/** A: every skill of every machine in one list, and the one that is picked beside it. */
export const Library = ({ name, on, show }: PageProps) => {
  const { skills } = useShelf();
  const only = placeOf(on);
  const all = only === null ? skills : skills.filter((skill) => skill.on[only] !== undefined);
  const filters = useFilters(all, only, FILTERS.find(({ key }) => key === show)?.key);
  const rows = [...filters.shown].sort((a, b) => a.name.localeCompare(b.name));
  const picked = skills.find((skill) => skill.name === name) ?? null;
  const beside = picked ?? rows[0] ?? null;
  const nav = useRowKeys();
  const scroller = useRef<HTMLDivElement>(null);
  const onScroll = useFades(scroller);

  useEffect(() => {
    const box = scroller.current;
    const row = box?.querySelector<HTMLElement>("[aria-current]") ?? null;
    if (box && row && (row.offsetTop < box.scrollTop || row.offsetTop + row.offsetHeight > box.scrollTop + box.clientHeight)) {
      box.scrollTop = row.offsetTop - box.clientHeight / 2;
    }
  }, [beside?.name]);

  if (skills.length === 0) {
    return <NoSkills to={null} />;
  }

  return (
    <div className="@container">
      <div className="flex flex-col gap-4">
        <div className={picked === null ? "" : "@max-3xl:hidden"}>
          <Tools end={<AddButton to={null} />} filters={filters}>
            {only === null ? null : <OnChip on={only} onDrop={() => router.navigate(skillsRoute(name), { replace: true })} />}
          </Tools>
        </div>
        <div className={`empty:hidden ${picked === null ? "" : "@max-3xl:hidden"}`}>
          <FilterAct filter={filters.filter} on={only} skills={skills} />
        </div>
        <div className="grid gap-6 @3xl:grid-cols-[19rem_minmax(0,1fr)]">
          <div className={`flex min-w-0 flex-col gap-2 ${picked === null ? "" : "@max-3xl:hidden"}`}>
            {rows.length === 0 ? (
              <NoneShown onClear={() => filters.setQuery("")} query={filters.query} searched="skill">
                None of them.
              </NoneShown>
            ) : (
              <nav aria-label="Skills" ref={nav}>
                <div className={`scroll-fade-y relative overflow-y-auto overscroll-contain ${filters.filter === "unseen" || filters.filter === "loose" ? "@3xl:max-h-[calc(100dvh-17.5rem)]" : "@3xl:max-h-[calc(100dvh-13.5rem)]"}`} onScroll={onScroll} ref={scroller}>
                  <div className="flex flex-col gap-px">
                    {rows.map((skill) => (
                      <LibraryRow isPicked={skill === beside && (picked !== null || innerWidth >= 960)} key={skill.name} on={only} skill={skill} />
                    ))}
                  </div>
                </div>
              </nav>
            )}
            <p className="text-muted px-2 text-xs leading-normal">{WHO_SAYS(skills.length)}</p>
          </div>
          <div className={`min-w-0 ${picked === null ? "@max-3xl:hidden" : ""}`}>{beside === null ? null : <SkillAbout key={beside.name} skill={beside} />}</div>
        </div>
      </div>
    </div>
  );
};

type Column = { readonly key: string; readonly label: string; readonly logo?: string; readonly of: (skill: Skill) => boolean | null; readonly odd?: (skill: Skill) => string | null; readonly state?: string };

const COLUMNS = "grid grid-cols-[minmax(0,1fr)_repeat(var(--columns),5.5rem)] items-center gap-x-2";

const cellWords = (column: Column, skills: readonly Skill[]) => {
  const said = skills.map(column.of);
  if (said.includes(null)) {
    return null;
  }
  const count = said.filter(Boolean).length;
  return count === 0 ? "–" : count === skills.length ? `${count}` : `${count} of ${skills.length}`;
};

const Cells = ({ columns, skills }: { columns: readonly Column[]; skills: readonly Skill[] }) =>
  columns.map((column) => {
    const words = cellWords(column, skills);
    const isPart = words?.includes("of") ?? false;
    return (
      <span className={`text-right text-xs tabular-nums @max-2xl:hidden ${isPart ? "text-fg" : "text-muted"}`} key={column.key}>
        <span className="sr-only">{`${column.label}: `}</span>
        {words ?? ""}
      </span>
    );
  });

const SourceRow = ({ columns, group, isOpen, onToggle, source }: { columns: readonly Column[]; group: { key: string; label: string; skills: readonly Skill[] }; isOpen: boolean; onToggle: () => void; source: string | null }) => {
  const phone = columns
    .map((column) => ({ column, words: cellWords(column, group.skills) }))
    .filter(({ words }) => words !== null && words !== `${group.skills.length}`)
    .map(({ column, words }) => `${column.label} ${words === "–" ? "none" : words}`);
  return (
    <Fold
      isOpen={isOpen}
      label={
        <span className={`${COLUMNS} min-w-0 flex-1 @max-2xl:!flex @max-2xl:flex-wrap`}>
          <span className="flex min-w-0 items-center gap-2 @max-2xl:w-full">
            <Face source={source} />
            {source === null ? <Clipped>{group.label}</Clipped> : <Repo source={source} />}
            <span className="text-muted shrink-0 text-xs tabular-nums">{group.skills.length}</span>
          </span>
          <Cells columns={columns} skills={group.skills} />
          <span className="text-muted pl-7 text-xs @2xl:hidden">{phone.length > 0 ? phone.join(", ") : columns[0]?.key === "desk" ? "On all 3 that can say" : "Every agent sees them"}</span>
        </span>
      }
      onToggle={onToggle}
    >
      <ul className="border-line bg-fg/2 border-t py-1">
        {group.skills.map((skill) => (
          <li className="min-w-0" key={skill.name}>
            <button className="hover:bg-fg/4 flex min-h-9 w-full cursor-pointer items-center gap-3 py-1 pr-3 pl-3 text-left text-sm -outline-offset-2 pointer-coarse:min-h-12" onClick={() => dialogs.open({ kind: "skill", name: skill.name })} type="button">
              <span className="w-3 shrink-0" />
              <span className={`${COLUMNS} min-w-0 flex-1 @max-2xl:!block`}>
                <span className="block min-w-0 pl-7">
                  <Clipped>{skill.name}</Clipped>
                </span>
                {columns.map((column) => {
                  const has = column.of(skill);
                  const odd = column.odd?.(skill) ?? null;
                  return (
                    <span className="text-muted flex justify-end text-xs @max-2xl:hidden" key={column.key}>
                      {has === null ? null : has ? odd ?? <TickMark className="text-fg size-3" /> : <span aria-hidden="true">–</span>}
                      <span className="sr-only">{`${column.label}: ${has === null ? "unknown" : has ? "has it" : "not there"}`}</span>
                    </span>
                  );
                })}
                <span className="text-muted block pl-7 text-xs @2xl:hidden">{oddWord(skill) ?? listed(columns.filter((column) => column.of(skill)).map(({ label }) => label))}</span>
              </span>
            </button>
          </li>
        ))}
      </ul>
    </Fold>
  );
};

/** B: one row for each repo, and those without one by their first word. The machine is the filter, and picking one turns the columns into its agents. */
export const BySource = ({ on, show }: PageProps) => {
  const { skills } = useShelf();
  const only = placeOf(on);
  const all = only === null ? skills : skills.filter((skill) => skill.on[only] !== undefined);
  const filters = useFilters(all, only, FILTERS.find(({ key }) => key === show)?.key);
  const [open, setOpen] = useState<ReadonlySet<string>>(new Set());
  const { broken, loose, repos } = groupsOf(filters.shown);
  const isNarrowed = filters.filter !== "all" || filters.query.trim() !== "";

  const columns: readonly Column[] =
    only === null
      ? PLACES.map(({ id, state }) => ({ key: id, label: id, odd: (skill) => (isOlder(skill, id) ? "older text" : skill.on[id]?.own === undefined ? null : `${skill.on[id]?.own} only`), of: (skill) => (state === "old" ? null : skill.on[id] !== undefined), state: state === "off" ? "off 2 days" : state === "old" ? "too old to say" : undefined }))
      : agentsOf(only).map((agent) => ({ key: agent, label: agent, logo: LOGO_OF[agent], of: (skill) => skill.on[only]?.sees.includes(agent) ?? false }));

  const flip = (key: string) => {
    const next = new Set(open);
    if (!next.delete(key)) {
      next.add(key);
    }
    setOpen(next);
  };

  if (skills.length === 0) {
    return <NoSkills to={null} />;
  }

  const looseCount = loose.reduce((sum, { skills: each }) => sum + each.length, 0);
  const isOpen = (key: string) => open.has(key) !== (isNarrowed && filters.shown.length <= 40);

  const head = (title: string, end: ReactNode) => (
    <div className={`${COLUMNS} border-line text-muted min-h-9 border-b py-1 pr-3 pl-9 text-xs`}>
      <span className="@max-2xl:col-span-full">{title}</span>
      {end}
    </div>
  );

  return (
    <div className="@container flex flex-col gap-4" style={{ "--columns": columns.length } as never}>
      <div className="max-w-full min-w-0">
        <Choice
          className={`${SEGMENT} w-fit !flex-nowrap [scrollbar-width:none]`}
          label="Which machine"
          onChoose={(next) => router.navigate(skillsRoute(undefined, next === "all" ? undefined : next, filters.filter), { replace: true })}
          options={[{ count: skills.length, key: "all", label: "Every machine" }, ...PLACES.map(({ id, state }) => ({ count: state === "old" ? undefined : skills.filter((skill) => skill.on[id] !== undefined).length, key: id as string, label: id as string }))]}
          value={only ?? "all"}
        />
      </div>
      {only === "box-2" ? (
        <EmptyCard>
          <span>box-2 runs a devbox too old to say which skills it has.</span>
          <button className={TEXT_LINK} onClick={() => say("Asked box-2 to update devbox. It says what it has in about a minute.")} type="button">Update devbox there</button>
        </EmptyCard>
      ) : (
        <>
          <Tools end={<AddButton to={only} />} filters={filters} />
          {only === null || filters.filter !== "all" ? null : (
            <div className={`${PANEL} empty:hidden`}>
              <Looks id={only} onShow={filters.setFilter} skills={skills} />
            </div>
          )}
          {filters.shown.length === 0 ? (
            <NoneShown onClear={() => filters.setQuery("")} query={filters.query} searched="skill">None of them.</NoneShown>
          ) : (
            <div className={`${PANEL} overflow-hidden`}>
              {head(
                repos.length === 0 ? `${looseCount} with no source` : `${many(repos.length, "repo")}, ${repos.reduce((sum, { skills: each }) => sum + each.length, 0)} skills`,
                columns.map(({ key, label, state }) => (
                  <span className="text-right leading-tight @max-2xl:hidden" key={key}>
                    <span className="text-fg block truncate">{label}</span>
                    {state === undefined ? null : <span className="block text-tiny">{state}</span>}
                  </span>
                ))
              )}
              <ul className="divide-line divide-y">
                {repos.map((group) => (
                  <SourceRow columns={columns} group={group} isOpen={isOpen(group.key)} key={group.key} onToggle={() => flip(group.key)} source={group.key} />
                ))}
              </ul>
              {loose.length === 0 ? null : (
                <>
                  <div className="border-line bg-fg/4 flex flex-wrap items-center gap-x-4 gap-y-2 border-y py-2 pr-3 pl-9 text-sm">
                    <p className="min-w-0 flex-[1_1_16rem] leading-normal">
                      {`${looseCount} with no source. `}
                      <span className="text-muted">No machine knows their repo, so devbox cannot put them on another machine.</span>
                    </p>
                    <button className={SMALL_ACTION} onClick={() => dialogs.open({ kind: "repo", names: loose.flatMap(({ skills: each }) => each.map(({ name }) => name)) })} type="button">
                      Make a repo of them
                    </button>
                  </div>
                  <ul className="divide-line divide-y">
                    {loose.map((group) => (
                      <SourceRow columns={columns} group={group} isOpen={isOpen(group.key)} key={group.key} onToggle={() => flip(group.key)} source={null} />
                    ))}
                  </ul>
                </>
              )}
              {broken.length === 0 ? null : (
                <ul className="border-line border-t">
                  <SourceRow columns={columns} group={broken[0]!} isOpen={isOpen("broken")} onToggle={() => flip("broken")} source={null} />
                </ul>
              )}
            </div>
          )}
        </>
      )}
    </div>
  );
};

const KINDS = [
  { key: "agent", label: "Agents" },
  { key: "app", label: "Apps" },
  { key: "tool", label: "Tools" },
] as const;

const thingWords = (things: readonly Thing[]) => {
  const ours = things.filter(({ byDevbox }) => byDevbox).map(({ name }) => name);
  const own = things.length - ours.length;
  return listed([...ours, ...(own === 0 ? [] : [`${own} that devbox did not install`])]);
};

const skillWords = (skills: readonly Skill[], id: MachineId) => {
  const repos = new Set(skills.flatMap(({ source }) => source ?? []));
  const from = skills.filter(({ source }) => source !== null).length;
  const loose = skills.filter(isLoose).length;
  const broken = skills.length - from - loose;
  const blind = agentsOf(id)
    .map((agent) => ({ agent, count: skills.filter((skill) => blindTo(skill, id).includes(agent)).length }))
    .filter(({ count }) => count > 2);
  const first = from === 0 ? "None has a source." : from === skills.length ? `From ${many(repos.size, "repo")}.` : `${from} from ${many(repos.size, "repo")}, ${loose} with no source${broken === 0 ? "" : `, ${broken} broken`}.`;
  const [one, ...others] = blind;
  return one === undefined ? first : `${first} ${one.agent} does not see ${one.count}${others.map(({ agent, count }) => `, ${agent} ${count}`).join("")}.`;
};

const unseenIn = (skills: readonly Skill[], id: MachineId) => {
  const count = skills.filter((skill) => skill.on[id]?.own === undefined && blindTo(skill, id).length > 0).length;
  return count === 0 ? null : `${count} to link`;
};

/** The skills of one machine, by where they came from, under what wants a look. C opens it in its place. */
const SkillsHere = ({ id, skills }: { id: MachineId; skills: readonly Skill[] }) => {
  const here = skills.filter((skill) => skill.on[id] !== undefined);
  const filters = useFilters(here, id);
  const [open, setOpen] = useState<ReadonlySet<string>>(new Set());
  const { broken, loose, repos } = groupsOf(filters.shown);
  const isNarrowed = filters.filter !== "all" || filters.query.trim() !== "";
  const singles = repos.filter(({ skills: each }) => each.length === 1).flatMap(({ skills: each }) => each);
  const groups = [
    ...repos.filter(({ skills: each }) => each.length > 1 || singles.length === 1).map((group) => ({ ...group, source: group.key as string | null })),
    ...(singles.length < 2 ? [] : [{ key: "singles", label: "repos with one skill each", skills: singles, source: "+" as string | null }]),
    ...loose.map((group) => ({ ...group, source: null })),
    ...broken.map((group) => ({ ...group, source: null })),
  ];
  const flip = (key: string) => {
    const next = new Set(open);
    if (!next.delete(key)) {
      next.add(key);
    }
    setOpen(next);
  };

  if (here.length <= 12) {
    return (
      <div className="border-line @container border-t px-7 py-2">
        <SkillCells hasFace on={id} skills={here} />
      </div>
    );
  }

  return (
    <div className="border-line @container border-t">
      {filters.filter === "all" ? <Looks id={id} onShow={filters.setFilter} skills={skills} /> : null}
      <div className="border-line flex flex-col gap-3 border-t px-4 py-3">
        <Tools filters={filters} />
        <FilterAct filter={filters.filter} on={id} skills={skills} />
        {filters.shown.length === 0 ? (
          <NoneShown onClear={() => filters.setQuery("")} query={filters.query} searched="skill here">None of them.</NoneShown>
        ) : isNarrowed ? (
          <div className="-mx-2">
            <SkillCells on={id} skills={[...filters.shown].sort((a, b) => a.name.localeCompare(b.name))} />
          </div>
        ) : null}
      </div>
      {isNarrowed ? null : (
        <ul className="border-line divide-line divide-y border-t">
          {groups.map(({ key, label, skills: each, source }, index) => (
            <Fragment key={key}>
            {source === null && loose.length > 1 && groups[index - 1]?.source !== null ? (
              <li className="bg-fg/4 text-muted flex min-h-9 items-center px-4 text-xs">{`${loose.reduce((sum, group) => sum + group.skills.length, 0)} with no source, by the first word of their names`}</li>
            ) : null}
            <Fold
              isOpen={open.has(key)}
              label={
                <span className="flex min-w-0 flex-1 items-center gap-2">
                  {source === "+" ? <span className="bg-fg/8 text-fg text-tiny grid size-5 shrink-0 place-items-center rounded-full tabular-nums">{each.length}</span> : <Face source={source} />}
                  {source === null || source === "+" ? <Clipped>{label}</Clipped> : <Repo source={source} />}
                  {source === "+" ? null : <span className="text-muted shrink-0 text-xs tabular-nums">{each.length}</span>}
                  <span className="text-muted ml-auto shrink-0 pl-2 text-xs tabular-nums">{unseenIn(each, id)}</span>
                </span>
              }
              onToggle={() => flip(key)}
            >
              <div className="px-7 pb-2">
                <SkillCells on={id} skills={each} />
              </div>
            </Fold>
            </Fragment>
          ))}
        </ul>
      )}
    </div>
  );
};

/** What one machine has: agents, apps, tools and skills, and nothing that it has not. */
export const Has = ({ id }: { id: MachineId }) => {
  const { skills, things } = useShelf();
  const [open, setOpen] = useState<ReadonlySet<string>>(new Set(new URLSearchParams(location.search).get("open")?.split(",") ?? []));
  const here = skills.filter((skill) => skill.on[id] !== undefined);
  const place = PLACES.find((each) => each.id === id)!;

  if (place.state === "old") {
    return (
      <Section title={`What ${id} has`}>
        <EmptyCard>
          <span>{`${id} runs a devbox from before it looked in its folders, so the page knows what was chosen for it and not what it has.`}</span>
          <button className={TEXT_LINK} onClick={() => say(`Asked ${id} to update devbox. It says what it has in about a minute.`)} type="button">Update devbox there</button>
        </EmptyCard>
      </Section>
    );
  }

  const isOff = place.state === "off";
  const add = isOff ? <span className="text-muted text-sm">As it was 2 days ago, when it went off</span> : <AddButton to={id} />;
  const empty = things[id].length === 0 && here.length === 0;

  if (empty) {
    return (
      <Section action={add} title={`What ${id} has`}>
        <EmptyCard>{`Nothing but devbox. ${id} shows its numbers here and gives you a terminal. Add an agent, a tool or a skill when you want one.`}</EmptyCard>
      </Section>
    );
  }

  const kinds = KINDS.map((kind) => ({ ...kind, things: things[id].filter((thing) => thing.kind === kind.key) })).filter(({ things: each }) => each.length > 0);

  if (VERSION === "C") {
    const flip = (key: string) => {
      const next = new Set(open);
      if (!next.delete(key)) {
        next.add(key);
      }
      setOpen(next);
    };
    const line = (label: string, count: number, words: string) => (
      <span className="flex min-w-0 flex-1 flex-wrap items-baseline gap-x-3 gap-y-0.5 py-1">
        <span className="font-heading w-20 shrink-0">
          {label}
          <span className="text-muted ml-2 font-normal tabular-nums">{count}</span>
        </span>
        <span className="text-muted min-w-0 flex-[1_1_16rem] leading-normal">{words}</span>
      </span>
    );
    return (
      <Section action={add} title={`What ${id} has`}>
        <ul className={`${PANEL} divide-line divide-y overflow-hidden`}>
          {kinds.map(({ key, label, things: each }) => (
            <Fold isOpen={open.has(key)} key={key} label={line(label, each.length, thingWords(each))} onToggle={() => flip(key)}>
              <div className="px-3 pb-3"><ThingGrid id={id} things={each} /></div>
            </Fold>
          ))}
          {here.length === 0 ? null : (
            <Fold isOpen={open.has("skill")} label={line("Skills", here.length, skillWords(here, id))} onToggle={() => flip("skill")}>
              <SkillsHere id={id} skills={skills} />
            </Fold>
          )}
        </ul>
      </Section>
    );
  }

  return (
    <>
      <div className="flex min-h-8 items-center justify-between gap-4">
        <h2 className="font-heading text-sm">{`What ${id} has`}</h2>
        {add}
      </div>
      {kinds.map(({ key, label, things: each }) => (
        <Section count={each.length} key={key} title={label}>
          <ThingGrid id={id} things={each} />
        </Section>
      ))}
      <Section
        action={
          here.length === 0 ? undefined : (
            <PageLink className={SMALL_ACTION + " inline-flex items-center"} href={hrefOf(skillsRoute(undefined, id))}>
              {`Open all ${here.length}`}
            </PageLink>
          )
        }
        count={here.length}
        title="Skills"
      >
        {here.length === 0 ? <NoSkills to={id} /> : (
          <div className={PANEL}>
            <p className="text-muted px-4 py-3 text-sm leading-normal">{skillWords(here, id)}</p>
            <div className="border-line border-t empty:hidden">
              <Looks id={id} onShow={(filter) => router.navigate(skillsRoute(undefined, id, filter))} skills={skills} />
            </div>
          </div>
        )}
      </Section>
    </>
  );
};

/** What a setup holds. It carries what has a source, says how many stay behind, and never lists what nobody chose. */
export const SetupHolds = () => {
  const { skills, things } = useShelf();
  const [open, setOpen] = useState<ReadonlySet<string>>(new Set(VERSION === "C" ? [] : ["agent", "app", "tool"]));
  const [query, setQuery] = useState("");
  const inIt = skills.filter(({ on, source }) => source !== null && on.desk !== undefined);
  const loose = skills.filter(({ broken, on, source }) => source === null && broken === undefined && on.desk !== undefined);
  const found = skills.filter(({ on, source }) => source !== null && on.laptop !== undefined && on.desk === undefined);
  const groups = groupsOf(inIt.filter((skill) => holds(skill, query))).repos;
  const flip = (key: string) => {
    const next = new Set(open);
    if (!next.delete(key)) {
      next.add(key);
    }
    setOpen(next);
  };
  const kinds = KINDS.map((kind) => ({ ...kind, things: things.desk.filter((thing) => thing.kind === kind.key && thing.byDevbox && thing.id !== "agent-browser") }));
  const row = (label: string, count: number, words: string) => (
    <span className="flex min-w-0 flex-1 flex-wrap items-baseline gap-x-3 gap-y-0.5 py-1">
      <span className="font-heading w-20 shrink-0">
        {label}
        <span className="text-muted ml-2 font-normal tabular-nums">{count}</span>
      </span>
      <span className="text-muted min-w-0 flex-[1_1_14rem] leading-normal">{words}</span>
    </span>
  );
  return (
    <div className="flex min-w-0 flex-col gap-6">
      {found.length === 0 ? null : (
        <Section count={found.length} title="Found on a machine">
          <ul className={`${PANEL} divide-line divide-y`}>
            {found.map((skill) => (
              <li className="flex min-h-13 items-center gap-3 py-1 pr-3 pl-3 text-sm" key={skill.name}>
                <Face source={skill.source} />
                <span className="flex min-w-0 flex-1 flex-col">
                  <Clipped>{skill.name}</Clipped>
                  <Clipped className="text-muted text-xs">{`${skill.source}, on laptop`}</Clipped>
                </span>
                <button className={SMALL_ACTION} onClick={() => say(`Added ${skill.name} to Work. desk gets it now, and studio once it is on.`)} type="button">Add to all</button>
              </li>
            ))}
          </ul>
        </Section>
      )}
      <Section title="What it holds">
        <ul className={`${PANEL} divide-line divide-y overflow-hidden`}>
          {kinds.map(({ key, label, things: each }) => (
            <Fold isOpen={open.has(key)} key={key} label={row(label, each.length, listed(each.map(({ name }) => name)))} onToggle={() => flip(key)}>
              <div className="px-3 pb-3"><ThingGrid id="desk" isSetup things={each} /></div>
            </Fold>
          ))}
          <Fold isOpen={open.has("skill")} label={row("Skills", inIt.length, `From ${many(new Set(inIt.map(({ source }) => source)).size, "repo")}. A setup holds up to 100.`)} onToggle={() => flip("skill")}>
            <div className="border-line border-t">
              <div className="flex px-4 py-3"><ToolSearch label="Search skills" onChange={setQuery} value={query} /></div>
              <ul className="border-line divide-line divide-y border-t">
                {groups.map(({ key, skills: each }) => (
                  <Fold
                    isOpen={open.has(key)}
                    key={key}
                    label={<span className="flex min-w-0 flex-1 items-center gap-2"><Face source={key} /><Repo source={key} /><span className="text-muted shrink-0 text-xs tabular-nums">{each.length}</span></span>}
                    onToggle={() => flip(key)}
                  >
                    <div className="px-7 pb-2">{each.map((skill) => <SkillButton key={skill.name} skill={skill} />)}</div>
                  </Fold>
                ))}
              </ul>
            </div>
          </Fold>
        </ul>
      </Section>
      {loose.length === 0 ? null : (
        <div className="rounded-panel bg-fg/4 flex flex-wrap items-center gap-x-4 gap-y-3 px-4 py-3 text-sm">
          <p className="text-muted min-w-0 flex-[1_1_16rem] leading-normal">
            <span className="text-fg">{`${many(loose.length, "skill")} of desk ${loose.length === 1 ? "stays" : "stay"} on desk.`}</span> No machine knows their repo, so a setup has nowhere to fetch them from.
          </p>
          <button className={SMALL_ACTION} onClick={() => dialogs.open({ kind: "repo", names: loose.map(({ name }) => name) })} type="button">Make a repo of them</button>
        </div>
      )}
    </div>
  );
};
export type { Agent };
