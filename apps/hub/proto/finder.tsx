"use client";
import { useEffect, useMemo, useState } from "react";
import type { ReactNode } from "react";

import { DotDialog } from "@/components/dotfiles-dialog";
import { PANEL, PRIMARY, TAP } from "@/components/frame";
import { SearchIcon, TickMark } from "@/components/icons";
import { TEXT_LINK } from "@/components/list";
import { Logo } from "@/components/logo";
import { Clipped } from "@/components/popover";
import { Ticked } from "@/components/setup-tick";
import { useOneStop } from "@/components/setup-things";
import { AGENTS, APPS, TOOLS } from "@/lib/recipe";

import { FOUND, PLACES, THINGS } from "./data";
import type { MachineId, Skill } from "./data";
import { dialogs } from "./dialogs-store";
import type { Target } from "./dialogs-store";
import mise from "./mise.json";
import { newMachine } from "./new-store";
import { Face } from "./parts";
import { addSkill, addThing, agentsOf, giveTo, listed, many, say, useShelf } from "./store";

type Kind = "agent" | "app" | "skill" | "tool";

interface Hit {
  readonly key: string;
  readonly kind: Kind;
  readonly id: string;
  readonly name: string;
  readonly about: string;
  readonly note: string | null;
  /** Why it cannot be ticked. */
  readonly stuck?: string;
  readonly source?: string | null;
}

const KNOWN = [
  ...AGENTS.map((each) => ({ ...each, kind: "agent" as const })),
  ...APPS.map((each) => ({ ...each, kind: "app" as const })),
  ...TOOLS.map((each) => ({ ...each, kind: "tool" as const })),
];
const OURS = new Set<string>(TOOLS.map(({ id }) => id));

const rank = (word: string, name: string, more: string) => {
  const low = name.toLowerCase();
  const at = low.indexOf(word);
  if (low === word) {
    return 0;
  }
  if (at === 0) {
    return 1;
  }
  if (at > 0) {
    return 2;
  }
  return ` ${more.toLowerCase()}`.includes(` ${word}`) ? 3 : null;
};

const sorted = <Item,>(items: readonly Item[], of: (item: Item) => number | null) =>
  items
    .flatMap((item) => {
      const at = of(item);
      return at === null ? [] : [{ at, item }];
    })
    .sort((a, b) => a.at - b.at)
    .map(({ item }) => item);

const TYPED = /^(?<owner>[\w.-]+)\/(?<repo>[\w.-]+)(?:@(?<skill>[a-z0-9-]+))?$/u;

const IS_DOWN = new URLSearchParams(location.search).get("find") === "down";

const TITLES = { agent: "Agents", app: "Apps", skill: "Skills", tool: "Tools", yours: "On your other machines" };

const Row = ({ hit, isOn, onFlip, stop }: { hit: Hit; isOn: boolean; onFlip: () => void; stop: ReturnType<ReturnType<typeof useOneStop>["stopAt"]> }) => {
  const words = (
    <>
      {hit.kind === "skill" ? <span className="flex w-6 shrink-0 justify-center"><Face source={hit.source ?? null} /></span> : <Logo id={hit.id} name={hit.name} size={16} slot />}
      <span className="flex min-w-0 flex-1 items-center gap-3">
        <span className="flex min-w-0 flex-1 flex-col">
          <Clipped className="text-fg text-sm">{hit.name}</Clipped>
          <Clipped className="text-muted text-xs">{hit.about}</Clipped>
        </span>
        {hit.note === null && hit.stuck === undefined ? null : (
          <span className="text-muted max-w-2/5 shrink-0 text-right text-xs leading-tight text-balance">{hit.stuck ?? hit.note}</span>
        )}
      </span>
    </>
  );
  return hit.stuck === undefined ? (
    <Ticked className="min-h-12 w-full gap-2 px-3 py-1" isOn={isOn} onToggle={onFlip} stop={stop}>
      {words}
    </Ticked>
  ) : (
    <div className="flex min-h-12 items-center gap-2 px-3 py-1 opacity-70">
      <span className="size-4.5 shrink-0" />
      {words}
    </div>
  );
};

interface Group {
  readonly key: keyof typeof TITLES;
  readonly from: string | null;
  readonly hits: readonly Hit[];
  readonly say?: ReactNode;
}

const FEW = 3;

const machineSkills = (skills: readonly Skill[], word: string): Hit[] =>
  sorted(
    skills.filter(({ broken }) => broken === undefined),
    (skill) => (word === "" ? 1 : rank(word, skill.name, skill.about ?? ""))
  ).map((skill) => {
    const at = Object.keys(skill.on);
    return {
      about: skill.source ?? "No source",
      id: skill.name,
      key: `skill:${skill.name}`,
      kind: "skill",
      name: skill.name,
      note: `on ${listed(at)}`,
      source: skill.source,
      stuck: skill.source === null ? `no source, so it stays on ${at[0]}` : undefined,
    };
  });

/** One field over everything there is: your other machines, agents, apps, mise's tools and skills.sh. It shows nothing nobody asked for. */
export const Finder = ({ to }: { to: Target }) => {
  const { skills, things } = useShelf();
  const [query, setQuery] = useState("");
  const [asked, setAsked] = useState("");
  const [whole, setWhole] = useState<ReadonlySet<string>>(new Set());
  const [picked, setPicked] = useState<readonly Hit[]>([]);
  const [on, setOn] = useState<ReadonlySet<MachineId>>(new Set(to === null || to === "new" || to === "setup" ? ["desk"] : [to]));
  const chosen = newMachine.use();
  const word = query.trim().toLowerCase();
  const isIn = asked === word;

  useEffect(() => {
    const timer = setTimeout(() => setAsked(word), word === "" ? 0 : 280);
    return () => clearTimeout(timer);
  }, [word]);

  const called = to === "new" ? "the new machine" : to === "setup" ? "Work" : listed([...on]);

  const { already, groups } = useMemo<{ already: readonly string[]; groups: readonly Group[] }>(() => {
    const targets: readonly MachineId[] = to === "new" ? [] : to === "setup" ? ["desk"] : [...on];
    const keysOn = (id: MachineId) => new Set([
      ...things[id].filter(({ byDevbox }) => to !== "setup" || byDevbox).map((thing) => `${thing.kind}:${thing.id}`),
      ...skills.filter((skill) => skill.on[id] !== undefined && (to !== "setup" || skill.source !== null)).flatMap(({ name, source }) => [`skill:${name}`, `sh:${source}@${name}`]),
    ]);
    const sets = to === "new" ? [new Set(chosen.map(({ key }) => key))] : targets.map(keysOn);
    const isThere = ({ key }: Hit) => sets.length > 0 && sets.every((keys) => keys.has(key));
    const ourSkills = machineSkills(skills, word);
    const yours = ourSkills.filter((hit) => !isThere(hit));
    if (word === "") {
      return { already: [], groups: yours.length === 0 || to === "new" ? [] : [{ from: null, hits: yours, key: "yours" }] };
    }
    const known = (kind: Kind) =>
      sorted(
        KNOWN.filter((each) => each.kind === kind),
        (each) => rank(word, each.name, `${each.id} ${each.why}`)
      ).map<Hit>(({ id, name, why }) => ({ about: why, id, key: `${kind}:${id}`, kind, name, note: null }));
    const tools = sorted(
      [
        ...KNOWN.flatMap(({ id, kind, name, why }) => (kind === "tool" ? [{ about: why, id, more: id, name }] : [])),
        ...(mise as [string, string, string][]).flatMap(([id, about, more]) => (OURS.has(id) ? [] : [{ about, id, more, name: id }])),
      ],
      ({ about, more, name }) => rank(word, name, `${more} ${about}`)
    ).map<Hit>(({ about, id, name }) => ({ about, id, key: `tool:${id}`, kind: "tool", name, note: null }));
    const typed = TYPED.exec(query.trim())?.groups;
    const found: Hit[] = isIn && !IS_DOWN ? sorted(FOUND, ({ about, ref }) => rank(word, ref.split("@")[1] ?? ref, `${ref} ${about}`)).map(({ installs, ref }) => ({ about: ref.split("@")[0] ?? "", id: ref, key: `sh:${ref}`, kind: "skill", name: ref.split("@")[1] ?? ref, note: `${installs >= 10_000 ? `${Math.round(installs / 1000)}k` : installs.toLocaleString("en")} installs`, source: ref.split("@")[0] })) : [];
    if (typed !== undefined) {
      const repo = `${typed.owner}/${typed.repo}`;
      found.unshift({ about: repo, id: query.trim(), key: `sh:${query.trim()}`, kind: "skill", name: typed.skill ?? `Every skill in ${typed.repo}`, note: "as you typed it", source: repo });
    }
    const down = (
      <p className="text-muted px-3 py-3 text-sm leading-normal">
        skills.sh is not answering. You can still name a skill, as <span className="text-fg font-mono text-xs">owner/repo@skill</span>.
      </p>
    );
    const agents = known("agent");
    const apps = known("app");
    const rows = [
      { from: null, hits: ourSkills, key: "yours" as const },
      { from: null, hits: agents, key: "agent" as const },
      { from: null, hits: apps, key: "app" as const },
      { from: "skills.sh", hits: found, key: "skill" as const, say: IS_DOWN && typed === undefined ? down : isIn ? undefined : <p className="text-muted px-3 py-3 text-sm">Searching skills.sh…</p> },
      { from: "mise", hits: tools, key: "tool" as const },
    ];
    return {
      already: [...agents, ...apps, ...tools, ...ourSkills].filter(isThere).map(({ name }) => name),
      groups: rows.map((row) => ({ ...row, hits: row.hits.filter((hit) => !isThere(hit)) })).filter(({ hits, say: said }) => hits.length > 0 || said !== undefined),
    };
  }, [chosen, isIn, on, query, skills, things, to, word]);

  const shown = groups.map((group) => ({ ...group, cut: whole.has(`${group.key}:${word}`) ? group.hits : group.hits.slice(0, FEW) }));
  const { onKeyDownCapture, stopAt } = useOneStop(shown.flatMap(({ cut }) => cut.filter(({ stuck }) => stuck === undefined).map(({ key }) => key)));
  const fromRepos = [...new Set(picked.flatMap(({ kind, source }) => (kind === "skill" && source ? [source] : [])))];
  const kinds = (["agent", "app", "tool", "skill"] as const).flatMap((kind) => {
    const count = picked.filter((hit) => hit.kind === kind).length;
    return count === 0 ? [] : [many(count, kind)];
  });
  const flip = (hit: Hit) => setPicked(picked.some(({ key }) => key === hit.key) ? picked.filter(({ key }) => key !== hit.key) : [...picked, hit]);

  const add = () => {
    if (to === "new") {
      newMachine.add(picked.map(({ about, id, key, kind, name, source }) => ({ about, id, key, kind, name, source: source ?? null })));
    } else if (to !== "setup") {
      for (const machine of on) {
        for (const { about, id, key, kind, name, source } of picked) {
          if (kind !== "skill") {
            addThing(machine, { byDevbox: true, id, kind, name, version: "newest" });
          } else if (key.startsWith("skill:")) {
            giveTo([name], machine);
          } else {
            const hit = FOUND.find(({ ref }) => ref === id);
            addSkill({ about: hit?.about ?? null, byDevbox: true, files: 2, kb: 8, name, on: { [machine]: { days: 0, sees: agentsOf(machine), text: "a" } }, source: source ?? about });
          }
        }
      }
      say(`Added ${listed(kinds)} to ${called}.`);
    } else {
      say(`Added ${listed(kinds)} to Work. Its 3 machines get ${picked.length === 1 ? "it" : "them"} next.`);
    }
    dialogs.close();
  };

  const nothing = word !== "" && isIn && already.length === 0 && groups.every(({ hits }) => hits.length === 0) && !IS_DOWN;

  return (
    <DotDialog
      foot={
        <button aria-disabled={picked.length === 0 || on.size === 0} className={PRIMARY} onClick={() => picked.length > 0 && on.size > 0 && add()} type="button">
          {picked.length === 0 ? "Add" : `Add ${picked.length} to ${called}`}
        </button>
      }
      onClose={dialogs.close}
      staysBeside={picked.length > 0}
      title={to === null ? "Add" : `Add to ${to === "new" ? "the new machine" : to === "setup" ? "Work" : to}`}
    >
      <div className="flex min-h-0 flex-col gap-3 px-4 pt-1 pb-4 text-sm">
        <div className="relative shrink-0">
          <input
            aria-label="Find a skill, a tool, an agent or an app"
            autoComplete="off"
            className="edge rounded-panel placeholder:text-muted h-11 w-full pr-3 pl-9 text-sm [&::-webkit-search-cancel-button]:appearance-none [--fill:var(--surface)] pointer-coarse:text-base"
            data-first
            onChange={(event) => setQuery(event.target.value)}
            placeholder="Find a skill, a tool, an agent or an app"
            spellCheck={false}
            type="search"
            value={query}
          />
          <SearchIcon className="text-muted pointer-events-none absolute top-1/2 left-3 size-4 -translate-y-1/2" />
        </div>
        {to === null ? (
          <div aria-label="Which machines get it" className="flex shrink-0 flex-wrap items-center gap-2" role="group">
            <span className="text-muted text-xs">Goes to</span>
            {PLACES.filter(({ state }) => state === "online").map(({ id }) => (
              <button
                aria-pressed={on.has(id)}
                className={`aria-pressed:bg-fg/8 aria-pressed:text-fg text-muted flex h-7 cursor-pointer items-center gap-2 rounded-full px-3 text-xs shadow-[inset_0_0_0_1px_var(--line)] ${TAP}`}
                key={id}
                onClick={() => {
                  const next = new Set(on);
                  if (!next.delete(id)) {
                    next.add(id);
                  }
                  setOn(next);
                }}
                type="button"
              >
                {on.has(id) ? <TickMark className="size-2.5" /> : null}
                {id}
              </button>
            ))}
          </div>
        ) : null}
        <div className={`${PANEL} h-[min(30rem,52dvh)] min-h-33 overflow-y-auto overscroll-contain`} onKeyDownCapture={onKeyDownCapture}>
          {already.length === 0 ? null : (
            <p className="text-muted px-3 py-2 text-xs leading-normal wrap-anywhere">
              {`${to === "new" ? "Chosen already" : to === "setup" ? "In Work already" : `On ${called} already`}: `}
              <span className="text-fg">{listed(already.length > 4 ? [...already.slice(0, 3), `${already.length - 3} more`] : already)}</span>.
            </p>
          )}
          {shown.map(({ cut, from, hits, key, say: said }) => (
            <section aria-label={TITLES[key]} className="border-line not-first:border-t" key={key}>
              <h3 className="text-muted bg-surface sticky top-0 z-1 flex h-8 items-center gap-2 px-3 text-xs">
                {key === "yours" && word === "" ? `On your other machines, not ${to === "setup" ? "in" : "on"} ${called}` : TITLES[key]}
                {hits.length === 0 ? null : <span className="tabular-nums">{hits.length}</span>}
                {from === null ? null : <span className="ml-auto">{from}</span>}
              </h3>
              {said}
              {cut.map((hit) => (
                <Row hit={hit} isOn={picked.some((each) => each.key === hit.key)} key={hit.key} onFlip={() => flip(hit)} stop={stopAt(hit.key)} />
              ))}
              {cut.length === hits.length ? null : (
                <button className={`${TEXT_LINK} mx-3 mt-1 mb-3 text-xs`} onClick={() => setWhole(new Set([...whole, `${key}:${word}`]))} type="button">
                  {`Show all ${hits.length}`}
                </button>
              )}
            </section>
          ))}
          {word === "" ? (
            <p className={`text-muted px-3 py-3 leading-normal ${shown.length > 0 ? "border-line border-t" : ""}`}>
              Type to find more: skills on skills.sh, tools in mise, and devbox’s own agents and apps. A skill can also be named, as <span className="text-fg font-mono text-xs">owner/repo@skill</span>.
            </p>
          ) : null}
          {nothing ? (
            <p className="text-muted px-3 py-3 leading-normal wrap-anywhere">
              {`Nothing is called “${query.trim()}”, here, on skills.sh or in mise.`} A skill that is not listed can be named, as <span className="text-fg font-mono text-xs">owner/repo@skill</span>.
            </p>
          ) : null}
        </div>
        <div aria-live="polite" className="flex min-h-10 shrink-0 flex-col gap-1 text-xs leading-normal">
          {picked.length === 0 ? (
            <p className="text-muted">Only the words you type here leave the hub.</p>
          ) : (
            <p className="wrap-anywhere">{`${listed(picked.slice(0, 4).map(({ name }) => name))}${picked.length > 4 ? ` and ${picked.length - 4} more` : ""}.`}</p>
          )}
          {fromRepos.length === 0 ? null : <p className="text-muted wrap-anywhere">{`Your agents do what a skill says. ${fromRepos.length === 1 ? "This one is" : "These are"} from ${listed(fromRepos)}.`}</p>}
        </div>
      </div>
    </DotDialog>
  );
};
void THINGS;
