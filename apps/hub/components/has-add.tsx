"use client";

import { useAsyncOptions } from "@ui-sdk/react/async-options";
import { useEffect, useId, useRef, useState } from "react";

import { DotDialog } from "@/components/dotfiles-dialog";
import { PANEL, PRIMARY } from "@/components/frame";
import { SearchIcon } from "@/components/icons";
import { Logo } from "@/components/logo";
import { Clipped } from "@/components/popover";
import { useOneStop } from "@/components/setup-things";
import { Ticked } from "@/components/setup-tick";
import { OwnerPicture } from "@/components/skills";
import { countText, listed } from "@/lib/count";
import { thingsHere, thingsToAdd, tickName } from "@/lib/has";
import type { Machine } from "@/lib/machines";
import type { Tick } from "@/lib/recipe";
import { chosenSpec, saysSkills, ticksOf } from "@/lib/setup";
import type { SetupState } from "@/lib/setup";
import {
  installsWords,
  NOT_ANSWERING,
  noMatchWords,
  SEARCH_CHARS,
  SEARCH_PAUSE_MS,
  SearchFailedError,
  SEARCHING,
  searchSkills,
  typedRef,
} from "@/lib/skill-search";
import {
  covers,
  normalizeRefs,
  ownerOf,
  refWords,
  repoOf,
  sameRef,
  skillOf,
} from "@/lib/skills";
import type { SkillRef } from "@/lib/skills";
import { markSignedOut } from "@/lib/store";

const LOGO = 16;

interface Offer {
  readonly about: string;
  readonly name: string;
  readonly note: string | null;
  readonly tick: Tick;
}

const keyOf = ({ id, kind }: Tick) => `${kind} ${id}`;

const isSame = (a: Tick, b: Tick) =>
  a.kind === "skills" && b.kind === "skills"
    ? sameRef(a.id, b.id)
    : keyOf(a) === keyOf(b);

const flipped = (picked: readonly Tick[], tick: Tick) =>
  picked.some((each) => isSame(each, tick))
    ? picked.filter((each) => !isSame(each, tick))
    : [...picked, tick];

const skillOffer = (ref: SkillRef, note: string | null = null) =>
  ({
    note,
    about: repoOf(ref),
    name: skillOf(ref) ?? "Every skill",
    tick: { id: ref, kind: "skills" },
  }) satisfies Offer;

const holds = (query: string) => {
  const wanted = query.trim().toLowerCase();

  return (...words: readonly string[]) =>
    words.some((each) => each.toLowerCase().includes(wanted));
};

const useSkillSearch = () => {
  const search = useAsyncOptions(
    async (text, { signal }) => {
      try {
        return await searchSkills(text, signal);
      } catch (error) {
        if (error instanceof SearchFailedError && error.signedOut) {
          markSignedOut();
        }

        throw error;
      }
    },
    { debounce: SEARCH_PAUSE_MS, minLength: SEARCH_CHARS.min }
  );

  return {
    setQuery: search.setQuery,
    answerTo: (query: string) => {
      if (query.trim().length < SEARCH_CHARS.min) {
        return { found: [], note: null };
      }

      if (search.status === "error") {
        return { found: [], note: NOT_ANSWERING };
      }

      return search.status === "idle" && search.query.trim() === query.trim()
        ? { found: search.items, note: null }
        : { found: [], note: SEARCHING };
    },
  };
};

interface OfferedProps {
  fleet: readonly SkillRef[];
  machine: Machine;
  state: SetupState;
}

const useOffered = ({ fleet, machine, state }: OfferedProps) => {
  const [query, setQuery] = useState("");
  const { answerTo, setQuery: ask } = useSkillSearch();
  const hasSkills = saysSkills(machine);
  const isTyped = query.trim() !== "";
  const matches = holds(query);
  const has = ticksOf(state, chosenSpec(machine))?.skills ?? [];
  const typed = hasSkills ? typedRef(query) : null;
  const { found, note } = hasSkills ? answerTo(query) : answerTo("");

  const installs = new Map(
    found.map((each) => [each.ref, installsWords(each.installs)])
  );

  const refs = [
    ...(typed === null ? [] : [typed]),
    ...normalizeRefs(fleet).filter((ref) => hasSkills && matches(ref)),
    ...found.map(({ ref }) => ref),
  ];

  const unique = refs.filter(
    (ref, at) => refs.findIndex((other) => sameRef(other, ref)) === at
  );

  const things = thingsToAdd(machine, state).filter(({ name, why }) =>
    matches(name, why)
  );

  const of = (kind: Tick["kind"]) =>
    things.flatMap(({ name, tick, why }) =>
      tick.kind === kind
        ? [{ name, tick, about: why, note: null } satisfies Offer]
        : []
    );

  const { agents, apps, tools } = thingsHere(machine, state);

  const already = isTyped
    ? [
        ...[...agents, ...apps, ...tools].flatMap(({ name }) =>
          matches(name) ? [name] : []
        ),
        ...unique.flatMap((ref) => (covers(has, ref) ? [refWords(ref)] : [])),
      ]
    : [];

  return {
    already,
    hasSkills,
    isTyped,
    note,
    query,
    groups: [
      { label: "Agents", offers: of("agents") },
      { label: "Apps", offers: of("apps") },
      { label: "Tools", offers: of("tools") },
      {
        label: "Skills",
        offers: unique.flatMap((ref) =>
          covers(has, ref) ? [] : [skillOffer(ref, installs.get(ref) ?? null)]
        ),
      },
    ].filter(({ offers }) => offers.length > 0),
    setQuery: (next: string) => {
      setQuery(next);
      ask(hasSkills ? next : "");
    },
  };
};

const NAMED = 6;

const pickedWords = (picked: readonly Tick[]) => {
  const names = picked.map(tickName);

  return names.length > NAMED + 1
    ? listed([
        ...names.slice(0, NAMED),
        `${countText(names.length - NAMED)} more`,
      ])
    : listed(names);
};

const fromWords = (picked: readonly Tick[]) => {
  const refs = picked.flatMap(({ id, kind }) =>
    kind === "skills" ? [id] : []
  );

  const repos = [...new Set(refs.map(repoOf))];

  if (repos.length === 0) {
    return null;
  }

  const who = refs.length === 1 ? "This one is" : "These are";

  const whose =
    repos.length > NAMED ? `${countText(repos.length)} repos` : listed(repos);

  return `Your agents do what a skill says. ${who} from ${whose}.`;
};

interface FieldProps {
  label: string;
  list: string;
  onChange: (query: string) => void;
  query: string;
}

const Field = ({ label, list, onChange, query }: FieldProps) => {
  const id = useId();

  const input = useRef<HTMLInputElement>(null);

  useEffect(() => {
    if (!matchMedia("(pointer: coarse)").matches) {
      input.current?.focus({ preventScroll: true });
    }
  }, []);

  return (
    <div className="relative shrink-0">
      <label className="sr-only" htmlFor={id}>
        {label}
      </label>
      <input
        autoCapitalize="none"
        autoComplete="off"
        autoCorrect="off"
        className="edge rounded-panel placeholder:text-muted relative h-11 w-full min-w-0 pr-3 pl-8 text-sm outline-offset-0 [--fill:var(--page)]"
        id={id}
        onChange={(event) => {
          onChange(event.target.value);
        }}
        onKeyDown={(event) => {
          if (event.key === "ArrowDown") {
            const stop = document.querySelector<HTMLElement>(
              `#${CSS.escape(list)} [data-stop][tabindex="0"]`
            );

            event.preventDefault();
            stop?.focus();
          }
        }}
        placeholder={label}
        ref={input}
        spellCheck={false}
        type="search"
        value={query}
      />
      <SearchIcon className="text-muted pointer-events-none absolute top-1/2 left-3 size-4 -translate-y-1/2" />
    </div>
  );
};

interface AddThingsProps extends OfferedProps {
  onAdd: (ticks: readonly Tick[]) => void;
  onClose: () => void;
}

/** What a machine does not have, to pick several of and add with one press. Nothing is ticked. */
export const AddThings = ({ onAdd, onClose, ...about }: AddThingsProps) => {
  const { name } = about.machine;
  const list = useId();
  const scroller = useRef<HTMLDivElement>(null);
  const [picked, setPicked] = useState<readonly Tick[]>([]);

  const { already, groups, hasSkills, isTyped, note, query, setQuery } =
    useOffered(about);

  const { onKeyDownCapture, stopAt } = useOneStop(
    groups.flatMap(({ offers }) => offers.map(({ tick }) => keyOf(tick)))
  );

  const from = fromWords(picked);

  const last = () => {
    if (note !== null) {
      return note;
    }

    if (already.length > 0) {
      return `${name} has ${listed(already.slice(0, NAMED))} already.`;
    }

    if (isTyped) {
      if (groups.length > 0) {
        return null;
      }

      return hasSkills
        ? noMatchWords(query)
        : `Nothing here holds “${query.trim()}”.`;
    }

    if (hasSkills) {
      return (
        <>
          Type to find a skill on skills.sh, or name one as{" "}
          <span className="text-fg font-mono text-xs">owner/repo@skill</span>.
        </>
      );
    }

    return groups.length === 0
      ? `${name} has every agent, app and tool there is.`
      : null;
  };

  const said = last();

  return (
    <DotDialog
      foot={
        <button
          aria-disabled={picked.length === 0}
          className={PRIMARY}
          onClick={() => {
            if (picked.length > 0) {
              onAdd(picked);
              onClose();
            }
          }}
          type="button"
        >
          {picked.length === 0 ? "Add" : `Add ${countText(picked.length)}`}
        </button>
      }
      onClose={onClose}
      staysBeside={picked.length > 0}
      title={`Add to ${name}`}
    >
      <div className="flex min-h-0 flex-col gap-3 p-4 pt-1 text-sm">
        <Field
          label={
            hasSkills
              ? "Find an agent, an app, a tool or a skill"
              : "Find an agent, an app or a tool"
          }
          list={list}
          onChange={(next) => {
            setQuery(next);
            scroller.current?.scrollTo({ top: 0 });
          }}
          query={query}
        />
        <div
          className={`${PANEL} h-[min(28rem,50dvh)] min-h-24 overflow-y-auto overscroll-contain [--fill:var(--page)]`}
          id={list}
          onKeyDownCapture={onKeyDownCapture}
          ref={scroller}
        >
          {groups.map(({ label, offers }) => (
            <section aria-label={label} key={label}>
              <h3 className="bg-page text-muted border-line sticky top-0 z-1 flex h-8 items-center gap-2 border-b px-3 text-xs">
                {label}
                <span className="tabular-nums">{countText(offers.length)}</span>
              </h3>
              <ul className="border-line border-b">
                {offers.map(
                  ({ about: words, name: called, note: at, tick }) => (
                    <li className="flex min-w-0" key={keyOf(tick)}>
                      <Ticked
                        className="min-h-12 w-full gap-3 px-3 py-1"
                        isOn={picked.some((each) => isSame(each, tick))}
                        onToggle={() => {
                          setPicked(flipped(picked, tick));
                        }}
                        stop={stopAt(keyOf(tick))}
                      >
                        {tick.kind === "skills" ? (
                          <span className="flex w-6 shrink-0 justify-center">
                            <OwnerPicture lit owner={ownerOf(tick.id)} />
                          </span>
                        ) : (
                          <Logo id={tick.id} name={called} size={LOGO} slot />
                        )}
                        <span className="flex min-w-0 flex-1 flex-col">
                          <Clipped>{called}</Clipped>{" "}
                          <Clipped className="text-muted text-xs">
                            {words}
                          </Clipped>
                        </span>
                        {at === null ? null : (
                          <span className="text-muted shrink-0 text-xs tabular-nums">
                            {at}
                          </span>
                        )}
                      </Ticked>
                    </li>
                  )
                )}
              </ul>
            </section>
          ))}
          <p
            aria-live="polite"
            className="text-muted px-3 py-3 leading-normal wrap-anywhere empty:hidden"
          >
            {said}
          </p>
        </div>
        <div
          aria-live="polite"
          className="text-muted flex min-h-12 shrink-0 flex-col gap-1 text-xs leading-normal wrap-anywhere"
        >
          {picked.length === 0 ? (
            <p>
              {hasSkills ? "Only the words you type here leave the hub." : null}
            </p>
          ) : (
            <p className="text-fg">{pickedWords(picked)}</p>
          )}
          {from === null ? null : <p>{from}</p>}
        </div>
      </div>
    </DotDialog>
  );
};
