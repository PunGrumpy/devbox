"use client";
import { useRef, useState } from "react";
import type { PropsWithChildren, ReactNode } from "react";

import { Ask, useAnchor } from "@/components/actions";
import { PANEL, SMALL_ACTION, SMALL_PRIMARY, TAP } from "@/components/frame";
import { ChevronIcon, TickMark } from "@/components/icons";
import { TEXT_LINK } from "@/components/list";
import { Logo } from "@/components/logo";
import { MoreMenu } from "@/components/more-menu";
import { Clipped } from "@/components/popover";
import { monogramOf } from "@/lib/marks";

import { LOGO_OF, PLACES } from "./data";
import type { Agent, MachineId, Skill, Thing } from "./data";
import { dialogs } from "./dialogs-store";
import { ago, held, agentsOf, blindTo, differs, dropThing, evenOut, giveTo, isLoose, isOlder, link, listed, many, say, takeOff } from "./store";

/** Who keeps a skill, by their first letter, or an empty ring where nobody knows. */
export const Face = ({ source }: { source: string | null }) => (
  <span aria-hidden="true" className={`grid size-5 shrink-0 place-items-center overflow-hidden rounded-full ${source === null ? "border-muted/50 border border-dashed" : "bg-fg/8"}`}>
    {source === null ? null : <span className="text-fg text-tiny leading-none before:content-[attr(data-monogram)]" data-monogram={monogramOf(source)} />}
  </span>
);

export const Repo = ({ source }: { source: string }) => {
  const [owner = "", ...rest] = source.split("/");
  return (
    <Clipped>
      <span className="flex">
        <span className="text-muted min-w-0 truncate" data-part>{`${owner}/`}</span>
        <span className="text-fg max-w-full min-w-0 truncate" data-part>{rest.join("/")}</span>
      </span>
    </Clipped>
  );
};

/** One agent of a machine, and whether it sees the skill. */
const Seer = ({ agent, sees }: { agent: Agent; sees: boolean }) => (
  <li className={`flex h-6 items-center gap-1.5 text-xs ${sees ? "text-fg" : "text-muted"}`}>
    <Logo className={sees ? "" : "opacity-50"} fit id={LOGO_OF[agent]} name={agent} size={12} />
    <span className={sees ? "" : "decoration-muted line-through"}>{agent}</span>
    {sees ? <TickMark className="size-2.5" /> : null}
    <span className="sr-only">{sees ? "sees it" : "does not see it"}</span>
  </li>
);

interface PlaceRowProps {
  id: MachineId;
  skill: Skill;
}

const wordsAt = (skill: Skill, id: MachineId) => {
  const { state } = PLACES.find((place) => place.id === id)!;
  const copy = skill.on[id];

  if (state === "old") {
    return "Its devbox is too old to say.";
  }
  if (state === "off") {
    return copy === undefined ? "Off for 2 days. It did not have it then." : "Off for 2 days. It had it then.";
  }
  if (copy === undefined) {
    return skill.source === null ? "Not there. It has no source to come from." : "Not there.";
  }
  if (skill.broken !== undefined) {
    return `It ${skill.broken}.`;
  }
  if (copy.own !== undefined) {
    return `Only in ${copy.own}’s own folder. ${held(copy.days)}`;
  }
  if (differs(skill)) {
    return isOlder(skill, id) ? `An older text, from ${ago(copy.days)}.` : `The newer text, from ${ago(copy.days)}.`;
  }
  return held(copy.days);
};

const offQuestion = (skill: Skill, id: MachineId) => {
  const files = many(skill.files, "file");
  const elsewhere = Object.keys(skill.on).filter((other) => other !== id);
  const back =
    skill.source === null
      ? ` No repo is named for it, so ${elsewhere.length === 0 ? "nothing can bring it back" : `only ${listed(elsewhere)} would still have it`}.`
      : ` ${skill.source} can bring it back.`;
  const sees = skill.on[id]?.sees ?? [];
  const loses = sees.length === 0 ? "" : `, and ${listed(sees)} ${sees.length === 1 ? "loses" : "lose"} it`;
  return `${skill.byDevbox ? "devbox put it there." : `devbox did not install ${skill.name}. You or another tool did.`} This deletes its ${files} from ${id}${loses}.${back}`;
};

const PlaceRow = ({ id, skill }: PlaceRowProps) => {
  const { attach, element } = useAnchor();
  const [isAsking, setIsAsking] = useState(false);
  const { state } = PLACES.find((place) => place.id === id)!;
  const copy = skill.on[id];
  const blind = state === "online" ? blindTo(skill, id) : [];
  const isStale = state === "online" && copy !== undefined && skill.source !== null && isOlder(skill, id);

  const mend = (() => {
    if (state === "old") {
      return { label: "Update devbox", run: () => say(`Asked ${id} to update devbox. It says what it has in about a minute.`) };
    }
    if (state !== "online" || skill.broken !== undefined) {
      return null;
    }
    if (copy === undefined) {
      return skill.source === null ? null : { label: `Give it to ${id}`, run: () => giveTo([skill.name], id) };
    }
    if (isStale) {
      return { label: `Update it on ${id}`, run: () => evenOut(skill.name) };
    }
    return blind.length === 0 ? null : { label: `Link for ${blind.length > 2 ? "every agent" : listed(blind)}`, run: () => link([skill.name], id) };
  })();

  return (
    <li className="flex min-h-14 flex-wrap items-center gap-x-4 gap-y-2 py-2 pr-2 pl-4 text-sm">
      <div className="min-w-0 flex-[1_1_12rem]">
        <p className="flex min-w-0 items-baseline gap-2">
          <span className={`shrink-0 ${copy === undefined || state !== "online" ? "text-muted" : "font-heading"}`}>{id}</span>
          <span className="text-muted min-w-0 text-xs leading-normal">{wordsAt(skill, id)}</span>
        </p>
        {copy === undefined || skill.broken !== undefined ? null : (
          <ul className={`mt-1 flex flex-wrap gap-x-4 ${state === "online" ? "" : "opacity-60"}`}>
            {agentsOf(id).map((agent) => (
              <Seer agent={agent} key={agent} sees={copy.sees.includes(agent)} />
            ))}
          </ul>
        )}
      </div>
      <div className="ml-auto flex shrink-0 items-center gap-2">
        {mend === null ? null : (
          <button className={SMALL_ACTION} onClick={mend.run} type="button">
            {mend.label}
          </button>
        )}
        {copy === undefined || state !== "online" ? null : (
          <>
            <MoreMenu asking={isAsking} busy={false} choices={[{ key: "off", label: `Take it off ${id}…`, onSelect: () => setIsAsking(true) }]} name={`${skill.name} on ${id}`} onTakeBack={() => setIsAsking(false)} ref={attach} />
            <Ask
              anchor={element}
              confirmLabel="Take it off"
              message={offQuestion(skill, id)}
              onCancel={() => setIsAsking(false)}
              onConfirm={() => {
                setIsAsking(false);
                takeOff(skill.name, id);
              }}
              open={isAsking}
            />
          </>
        )}
      </div>
    </li>
  );
};

const LONG = 260;

const About = ({ about, broken }: Skill) => {
  const [isOpen, setIsOpen] = useState(false);
  if (about === null) {
    return <p className="text-muted text-sm leading-normal">{broken === undefined ? "Its SKILL.md does not say what it is for, so an agent will hardly open it by itself." : `It ${broken}.`}</p>;
  }
  return (
    <div>
      <p className={`text-sm leading-normal wrap-anywhere ${about.length > LONG && !isOpen ? "line-clamp-3" : ""}`}>{about}</p>
      {about.length > LONG ? (
        <button className={`${TEXT_LINK} mt-1 text-xs`} onClick={() => setIsOpen(!isOpen)} type="button">
          {isOpen ? "Show less" : "Show all of it"}
        </button>
      ) : null}
    </div>
  );
};

/** What a person can do about a skill that nobody knows the repo of. */
const NoSource = ({ skill }: { skill: Skill }) => (
  <div className="rounded-panel bg-fg/4 flex flex-wrap items-center gap-x-4 gap-y-3 px-4 py-3 text-sm">
    <p className="text-muted min-w-0 flex-[1_1_16rem] leading-normal">
      <span className="text-fg">No machine knows which repo it came from.</span> It works as it is. To put it on another machine, devbox needs a repo to fetch it from.
    </p>
    <div className="flex flex-wrap gap-2">
      <button className={SMALL_ACTION} onClick={() => dialogs.open({ kind: "name", names: [skill.name] })} type="button">
        Name its repo
      </button>
      <button className={SMALL_ACTION} onClick={() => dialogs.open({ kind: "repo", names: [skill.name] })} type="button">
        Make a repo of it
      </button>
    </div>
  </div>
);

/** One skill: what it says it is for, where it came from, which machines have it, and which agents there see it. */
export const SkillAbout = ({ isTitled = true, skill }: { isTitled?: boolean; skill: Skill }) => (
  <div className="flex min-w-0 flex-col gap-4">
    <div className="flex min-w-0 flex-col gap-2">
      {isTitled ? <h2 className="text-lg font-heading wrap-anywhere">{skill.name}</h2> : null}
      <About {...skill} key={skill.name} />
      <p className="text-muted flex min-w-0 flex-wrap items-center gap-x-2 gap-y-1 text-xs">
        <Face source={skill.source} />
        {skill.source === null ? <span>No source</span> : <span className="max-w-full min-w-0"><Repo source={skill.source} /></span>}
        {skill.files === 0 ? null : (
          <>
            <span aria-hidden="true">·</span>
            <span className="tabular-nums">{`${many(skill.files, "file")}, ${skill.kb >= 1000 ? `${(skill.kb / 1000).toFixed(1)} MB` : `${skill.kb} KB`}`}</span>
          </>
        )}
        <span aria-hidden="true">·</span>
        <span>{skill.byDevbox ? "devbox installed it" : "devbox did not install it"}</span>
      </p>
    </div>
    {skill.source === null && skill.broken === undefined ? <NoSource skill={skill} /> : null}
    <section aria-label="Where it is">
      <ul className={`${PANEL} divide-line divide-y`}>
        {PLACES.map(({ id }) => (
          <PlaceRow id={id} key={id} skill={skill} />
        ))}
      </ul>
    </section>
  </div>
);

/** The word that a row of a list says of a skill, for the one thing most worth knowing. */
export const oddWord = (skill: Skill, on: MachineId | null = null) => {
  if (skill.broken !== undefined) {
    return "broken";
  }
  const at = on === null ? (["desk", "laptop"] as const) : [on];
  for (const id of at) {
    const blind = blindTo(skill, id).length;
    if (blind > 0) {
      return `${agentsOf(id).length - blind} of ${agentsOf(id).length} see it`;
    }
  }
  if (differs(skill)) {
    return "two texts";
  }
  return null;
};

/** A row that opens and shuts. The chevron turns, and what it holds fades in, but not for a key. */
export const Fold = ({ children, isOpen, label, onToggle, right }: PropsWithChildren<{ isOpen: boolean; label: ReactNode; onToggle: () => void; right?: ReactNode }>) => {
  const byKey = useRef(false);
  return (
    <li className="min-w-0">
      <div className="hover:bg-fg/4 relative flex min-h-11 min-w-0 items-center gap-3 py-2 pr-3 pl-3 transition-[background-color] duration-(--speed-quick)">
        <button
          aria-expanded={isOpen}
          className="flex min-w-0 flex-1 cursor-pointer items-center gap-3 text-left text-sm outline-none after:absolute after:inset-0 focus-visible:after:outline-2 focus-visible:after:-outline-offset-2 focus-visible:after:outline-(--focus)"
          onClick={(event) => {
            byKey.current = event.detail === 0;
            onToggle();
          }}
          type="button"
        >
          <ChevronIcon className={`text-muted size-3 shrink-0 ${byKey.current ? "" : "transition-[rotate] duration-(--speed-turn) motion-reduce:transition-none"} ${isOpen ? "rotate-180" : "rotate-90"}`} />
          {label}
        </button>
        {right === undefined ? null : <div className="relative z-1 flex shrink-0 items-center gap-2">{right}</div>}
      </div>
      {isOpen ? <div className={byKey.current ? "" : "transition-opacity duration-(--speed-enter) starting:opacity-0 motion-reduce:transition-none"}>{children}</div> : null}
    </li>
  );
};

const GRID = `${PANEL} grid gap-px [--fill:var(--line)] overflow-hidden @2xl:grid-cols-2`;

const ThingCell = ({ id, isSetup, thing }: { id: MachineId; isSetup: boolean; thing: Thing }) => {
  const { attach, element } = useAnchor();
  const [isAsking, setIsAsking] = useState(false);
  return (
    <li className="bg-page flex min-h-11 min-w-0 items-center gap-2 py-1 pr-2 pl-3 text-sm">
      <Logo id={thing.id} name={thing.name} size={16} slot />
      <span className="min-w-0 flex-1">
        <Clipped>{thing.name}</Clipped>
      </span>
      <span className="text-muted shrink-0 text-xs tabular-nums">{isSetup ? null : thing.byDevbox ? thing.version : `${thing.version}, not by devbox`}</span>
      <MoreMenu asking={isAsking} busy={false} choices={[{ key: "off", label: isSetup ? "Take it out of Work…" : `Take it off ${id}…`, onSelect: () => setIsAsking(true) }]} name={thing.name} onTakeBack={() => setIsAsking(false)} ref={attach} />
      <Ask
        anchor={element}
        confirmLabel={isSetup ? "Take it out" : "Take it off"}
        message={isSetup ? `Work stops holding ${thing.name}. It comes off the machines where devbox put it, and stays where you did.` : `${thing.byDevbox ? "devbox installed it." : `devbox did not install ${thing.name}. You or another tool did.`} This takes it off ${id}. Add can bring it back.`}
        onCancel={() => setIsAsking(false)}
        onConfirm={() => {
          setIsAsking(false);
          dropThing(id, thing);
        }}
        open={isAsking}
      />
    </li>
  );
};

/** What a machine has of one kind, and nothing it has not. */
export const ThingGrid = ({ id, isSetup = false, things }: { id: MachineId; isSetup?: boolean; things: readonly Thing[] }) => (
  <ul className={GRID}>
    {things.map((thing) => (
      <ThingCell id={id} isSetup={isSetup} key={thing.id} thing={thing} />
    ))}
    {things.length % 2 === 0 ? null : <li aria-hidden="true" className="bg-page @max-2xl:hidden" />}
  </ul>
);

export const SkillButton = ({ hasFace = false, on = null, skill }: { hasFace?: boolean; on?: MachineId | null; skill: Skill }) => {
  const word = oddWord(skill, on);
  return (
    <button className={`hover:bg-fg/4 rounded-row flex h-8 w-full min-w-0 cursor-pointer items-center gap-2 px-2 text-left text-sm pointer-coarse:h-11 ${TAP.replace("relative ", "relative ")}`} onClick={() => dialogs.open({ kind: "skill", name: skill.name })} type="button">
      {hasFace ? <Face source={skill.source} /> : null}
      <span className="min-w-0 flex-1">
        <Clipped>{skill.name}</Clipped>
      </span>
      {word === null ? null : <span className="text-muted max-w-1/2 shrink-0 truncate text-xs">{word}</span>}
    </button>
  );
};

/** Skills side by side, as many as fit, each a button that opens it. */
export const SkillCells = ({ hasFace = false, on = null, skills }: { hasFace?: boolean; on?: MachineId | null; skills: readonly Skill[] }) => (
  <ul className="grid grid-cols-1 gap-x-4 @md:grid-cols-2 @4xl:grid-cols-3">
    {skills.map((skill) => (
      <li className="min-w-0" key={skill.name}>
        <SkillButton hasFace={hasFace} on={on} skill={skill} />
      </li>
    ))}
  </ul>
);

/** What is worth a look on one machine, each with the one press that mends it. */
export const Looks = ({ id, onShow, skills }: { id: MachineId; onShow: (filter: "broken" | "differs" | "loose" | "unseen") => void; skills: readonly Skill[] }) => {
  const isOff = PLACES.find((place) => place.id === id)?.state === "off";
  const broken = skills.filter((skill) => skill.on[id] !== undefined && skill.broken !== undefined);
  const here = skills.filter((skill) => skill.on[id] !== undefined && skill.broken === undefined);
  const shared = here.filter((skill) => skill.on[id]?.own === undefined);
  const blind = shared.filter((skill) => blindTo(skill, id).length > 0);
  const who = agentsOf(id).filter((agent) => blind.some((skill) => blindTo(skill, id).includes(agent)));
  const own = here.filter((skill) => skill.on[id]?.own !== undefined);
  const two = here.filter(differs);
  const loose = here.filter(isLoose);

  const rows = [
    blind.length === 0
      ? null
      : {
          act: { label: `Link ${blind.length === 1 ? "it" : `all ${blind.length}`}`, run: () => link(blind.map(({ name }) => name), id) },
          count: blind.length,
          key: "blind",
          show: () => onShow("unseen"),
          text: `${listed(who)} ${who.length === 1 ? "does" : "do"} not see ${many(blind.length, "skill")} that the others do.`,
        },
    own.length === 0
      ? null
      : {
          act: { label: "Share with every agent", run: () => link(own.map(({ name }) => name), id) },
          count: own.length,
          key: "own",
          show: () => onShow("unseen"),
          text: `${many(own.length, "skill")} ${own.length === 1 ? "is" : "are"} only in ${own[0]?.on[id]?.own}’s own folder.`,
        },
    two.length === 0 ? null : { act: null, count: two.length, key: "two", show: () => onShow("differs"), text: `${many(two.length, "skill")} ${two.length === 1 ? "has" : "have"} another text on ${id === "laptop" ? "desk" : "laptop"}.` },
    loose.length === 0
      ? null
      : {
          act: { label: `Make a repo of ${loose.length === 1 ? "it" : "them"}`, run: () => dialogs.open({ kind: "repo", names: loose.map(({ name }) => name) }) },
          count: loose.length,
          key: "loose",
          show: () => onShow("loose"),
          text: `${many(loose.length, "skill")} ${loose.length === 1 ? "has" : "have"} no source, so devbox cannot put ${loose.length === 1 ? "it" : "them"} on another machine.`,
        },
    broken.length === 0 ? null : { act: null, count: broken.length, key: "broken", show: () => onShow("broken"), text: `${many(broken.length, "folder")} ${broken.length === 1 ? "holds" : "hold"} no skill that an agent can read.` },
  ].flatMap((row) => row ?? []);

  return rows.length === 0 ? null : (
    <ul className="divide-line divide-y">
      {rows.map(({ act, count, key, show, text }) => (
        <li className="flex min-h-11 flex-wrap items-center gap-x-4 gap-y-2 px-4 py-2 text-sm" key={key}>
          <p className="min-w-0 flex-[1_1_14rem] leading-normal">{text}</p>
          <div className="ml-auto flex shrink-0 items-center gap-2">
            <button className="text-muted hover:text-fg h-7 cursor-pointer px-2 text-xs transition-[color] duration-(--speed-quick)" onClick={show} type="button">
              {count === 1 ? "Show it" : "Show them"}
            </button>
            {act === null || isOff ? null : (
              <button className={SMALL_ACTION} onClick={act.run} type="button">
                {act.label}
              </button>
            )}
          </div>
        </li>
      ))}
    </ul>
  );
};

export { SMALL_PRIMARY };
