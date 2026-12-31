"use client";

import {
  Fragment,
  memo,
  useCallback,
  useEffect,
  useEffectEvent,
  useId,
  useLayoutEffect,
  useMemo,
  useRef,
  useState,
} from "react";
import type { KeyboardEvent, PropsWithChildren, RefObject } from "react";

import { CloseIcon, Outline, SearchIcon } from "@/components/icons";
import type { OutlineName } from "@/components/icons";
import { Clipped } from "@/components/popover";
import { SubjectMark } from "@/components/subject-mark";
import { Tip } from "@/components/tip";
import { chordTo, isField, isSearchChord, keyOf } from "@/lib/chords";
import { useFilled } from "@/lib/filled";
import { fold, stop, unfold } from "@/lib/morph";
import { focusPage, isFocusLost } from "@/lib/page-focus";
import type { Route } from "@/lib/route";
import { NO_OFFERS, quoted, search, suggest } from "@/lib/search";
import type { Offers, Part, Searched } from "@/lib/search";

const Marked = ({ parts }: { parts: readonly Part[] }) =>
  parts.map(({ at, hit, text }) =>
    hit ? <mark key={at}>{text}</mark> : <Fragment key={at}>{text}</Fragment>
  );

const reveal = (item: HTMLAnchorElement | null) => {
  item?.scrollIntoView({ block: "nearest" });
};

const stepOf = (event: KeyboardEvent) => {
  const key = event.key.toLowerCase();

  const chord =
    event.ctrlKey && !event.metaKey && !event.altKey && !event.shiftKey;

  if (key === "arrowdown" || (chord && key === "n")) {
    return 1;
  }

  return key === "arrowup" || (chord && key === "p") ? -1 : 0;
};

const POPUP_OPEN =
  '[popover][data-open]:is([role], :has([role="listbox"])):not([role="tooltip"])';

const closePopup = () => {
  if (document.querySelector(POPUP_OPEN) === null) {
    return false;
  }

  document.activeElement?.dispatchEvent(
    new globalThis.KeyboardEvent("keydown", {
      bubbles: true,
      cancelable: true,
      code: "Escape",
      composed: true,
      key: "Escape",
    })
  );

  return true;
};

/**
 * Runs `onAsk` on Ctrl+K, and on / unless the person is typing in a field. A menu or a list that is
 * open closes first, as Escape closes it, and has given focus back by then: search else opens over
 * it, and the first Escape goes to what is under it.
 */
export const useSearchKey = (
  onAsk: (event: globalThis.KeyboardEvent) => void
) => {
  const ask = useEffectEvent(onAsk);

  useEffect(() => {
    const onKey = (event: globalThis.KeyboardEvent) => {
      if (
        isSearchChord(event) ||
        (keyOf(event) === "/" && !isField(event.target))
      ) {
        if (closePopup()) {
          event.preventDefault();
          queueMicrotask(() => {
            ask(event);
          });
        } else {
          ask(event);
        }
      }
    };

    document.addEventListener("keydown", onKey);

    return () => {
      document.removeEventListener("keydown", onKey);
    };
  }, []);
};

const idOf = (list: string, index: number) => `${list}-${index}`;

const listOf = (list: string) =>
  ({ "aria-label": "Results", id: list, role: "listbox" }) as const;

const groupOf = (label: string) =>
  ({ "aria-label": label, role: "group" }) as const;

const optionOf = (list: string, index: number, active: boolean) =>
  ({
    "aria-selected": active,
    id: idOf(list, index),
    role: "option",
  }) as const;

const MINUTE_MS = 60_000;

const usePalette = (
  { machines, projects }: Searched,
  now: number,
  onPick: (to: Route) => void,
  { offers, suggests }: { offers: Offers; suggests: boolean }
) => {
  const list = useId();
  const [query, setQuery] = useState("");
  const [selected, setSelected] = useState(0);

  const minute = Math.floor(now / MINUTE_MS) * MINUTE_MS;

  const found = useMemo(
    () =>
      suggests && query.trim() === ""
        ? suggest({ machines, projects }, minute, offers)
        : search({ machines, projects }, query, minute, offers),
    [machines, minute, offers, projects, query, suggests]
  );

  const active = Math.min(selected, Math.max(found.count - 1, 0));

  const pick = useCallback(
    (to: Route) => {
      setQuery("");
      setSelected(0);
      onPick(to);
    },
    [onPick]
  );

  const handleKeyDown = (event: KeyboardEvent<HTMLInputElement>) => {
    if (event.nativeEvent.isComposing) {
      return;
    }

    const hit = found.groups
      .flatMap(({ hits }) => hits)
      .find(({ index }) => index === active);

    const step = stepOf(event);

    if (step !== 0) {
      event.preventDefault();

      if (found.count > 0) {
        setSelected((active + step + found.count) % found.count);
      }
    } else if (event.key === "Enter" && hit !== undefined) {
      event.preventDefault();
      pick(hit.to);
    }
  };

  return {
    active,
    found,
    list,
    query,
    field: {
      "aria-activedescendant":
        found.count === 0 ? undefined : idOf(list, active),
      "aria-autocomplete": "list",
      "aria-controls": found.count === 0 ? undefined : list,
      "aria-expanded": found.count > 0,
      "aria-label": "Search the hub",
      onKeyDown: handleKeyDown,
      role: "combobox",
      value: query,
    } as const,
    onPick: pick,
    onQuery: (value: string) => {
      setQuery(value);
      setSelected(0);
    },
    onSelect: setSelected,
  };
};

const PLACES = {
  dialog: {
    list: "search-results border-line h-72 overflow-y-auto overscroll-contain border-t px-2 pb-2",
    none: "border-line text-sm grid h-72 place-items-center border-t px-4 text-center wrap-anywhere",
    row: "h-11",
    title: "text-sm",
  },
  menu: {
    list: "",
    none: "text-sm block px-3 pt-6 wrap-anywhere",
    row: "h-12",
    title: "text-base",
  },
};

const TRIGGER =
  "text-muted hover:text-fg hover:bg-fg/4 focus-visible:text-fg grid size-7 shrink-0 cursor-pointer place-items-center rounded-full";

const KEY = "text-muted border-line rounded border px-1 font-sans text-xs";

const PAGE_ICON = {
  activity: "activity",
  agents: "agents",
  "backup-setup": "backups",
  backups: "backups",
  database: "database",
  "database-form": "database",
  databases: "database",
  domains: "globe",
  dotfiles: "setups",
  look: "look",
  machine: "machines",
  machines: "machines",
  marketplace: "store",
  overview: "home",
  project: "projects",
  "project-form": "projects",
  projects: "projects",
  provision: "machines",
  releases: "releases",
  settings: "settings",
  setup: "setups",
  "setup-form": "setups",
  setups: "setups",
  storage: "storage",
  topology: "network",
} satisfies Record<Route["kind"], OutlineName>;

const Keys = ({ to }: { to: Route }) => {
  const keys = chordTo(to);

  return keys === null ? null : (
    <span className="flex shrink-0 items-center gap-1">
      <kbd className={KEY}>{keys[0]}</kbd>
      <kbd className={KEY}>{keys[1]}</kbd>
    </span>
  );
};

type Place = keyof typeof PLACES;

type Palette = ReturnType<typeof usePalette>;

interface HitProps extends Pick<Palette, "list" | "onPick" | "onSelect"> {
  active: boolean;
  hit: Palette["found"]["groups"][number]["hits"][number];
  place: Place;
}

const Hit = memo(({ active, hit, list, onPick, onSelect, place }: HitProps) => {
  const { excerpt, index, key, subject, title, to } = hit;
  const classes = PLACES[place];

  return (
    <a
      {...optionOf(list, index, active)}
      className={`aria-selected:bg-fg/8 rounded-panel flex items-center gap-3 px-3 [content-visibility:auto] ${classes.row}`}
      href={key}
      onClick={(event) => {
        event.preventDefault();
        onPick(to);
      }}
      onPointerMove={() => {
        onSelect(index);
      }}
      ref={active ? reveal : undefined}
    >
      {subject === null ? (
        <Outline
          className="text-muted size-4 shrink-0"
          name={PAGE_ICON[to.kind]}
        />
      ) : (
        <SubjectMark subject={subject} />
      )}
      <span className="min-w-0 flex-1">
        <Clipped className={`search-title leading-5 ${classes.title}`}>
          <Marked parts={title} />
        </Clipped>
        <span className="search-excerpt text-muted block truncate text-xs">
          <Marked parts={excerpt} />
        </span>
      </span>
      {place === "dialog" ? <Keys to={to} /> : null}
    </a>
  );
});

Hit.displayName = "Hit";

type ResultsProps = Pick<
  Palette,
  "active" | "found" | "list" | "onPick" | "onSelect" | "query"
> & { place: Place };

const Results = ({
  active,
  found,
  list,
  onPick,
  onSelect,
  place,
  query,
}: ResultsProps) => {
  const classes = PLACES[place];

  const { left } = useFilled(
    useMemo(() => found.groups.flatMap(({ hits }) => hits), [found]),
    { list: query }
  );

  const none = found.count === 0 && query.trim() !== "";

  return (
    <>
      <output className={none ? `text-muted ${classes.none}` : undefined}>
        {none ? (
          <span>
            No results for “<span className="text-fg">{quoted(query)}</span>”
          </span>
        ) : null}
      </output>
      {found.count === 0 ? null : (
        <div {...listOf(list)} className={classes.list}>
          {found.groups.map(({ hits, key, label }) => (
            <div key={key} {...groupOf(label)}>
              <p className="text-muted px-3 pt-3 pb-1 text-xs">{label}</p>
              {hits.map((hit) =>
                hit.index <= active || !left.has(hit) ? (
                  <Hit
                    active={hit.index === active}
                    hit={hit}
                    key={hit.key}
                    list={list}
                    onPick={onPick}
                    onSelect={onSelect}
                    place={place}
                  />
                ) : null
              )}
            </div>
          ))}
        </div>
      )}
    </>
  );
};

const isOver = (
  element: Element,
  { clientX, clientY }: Pick<MouseEvent, "clientX" | "clientY">
) => {
  const { height, left, top, width } = element.getBoundingClientRect();

  return (
    Math.abs(clientX - left - width / 2) < width / 2 &&
    Math.abs(clientY - top - height / 2) < height / 2
  );
};

interface SearchProps extends Searched {
  now: number;
  /** The pages this hub has beyond those every hub does: none when left out. */
  offers?: Offers;
  onJump: (to: Route) => void;
}

export const Search = ({
  machines,
  now,
  offers = NO_OFFERS,
  onJump,
  projects,
  shortcut,
}: SearchProps & { shortcut: string }) => {
  const trigger = useRef<HTMLButtonElement>(null);
  const dialog = useRef<HTMLDialogElement>(null);
  const input = useRef<HTMLInputElement>(null);
  const isClosing = useRef(false);
  const [shown, setShown] = useState<"moving" | "still" | null>(null);

  const close = useCallback((animate: boolean) => {
    const panel = dialog.current;
    const button = trigger.current;

    if (panel?.open !== true) {
      return;
    }

    const shut = () => {
      isClosing.current = false;

      if (button) {
        button.style.visibility = "";
      }

      panel.close();
    };

    if (animate && button) {
      isClosing.current = true;

      const foldThenShut = async () => {
        if (await fold(panel, button)) {
          shut();
        }
      };

      void foldThenShut();
    } else {
      shut();
    }
  }, []);

  const open = (animate: boolean) => {
    if (dialog.current?.open === true) {
      isClosing.current = false;
      stop(dialog.current);
      input.current?.focus();
      input.current?.select();
    } else {
      setShown(animate ? "moving" : "still");
    }
  };

  useLayoutEffect(() => {
    const panel = dialog.current;
    const button = trigger.current;

    if (shown === null || !panel || !button || panel.open) {
      return;
    }

    button.style.visibility = "hidden";
    panel.showModal();
    input.current?.select();

    if (shown === "moving" && !matchMedia("(pointer: coarse)").matches) {
      unfold(panel, button);
    }
  }, [shown]);

  const go = useCallback(
    (to: Route) => {
      close(false);
      onJump(to);
    },
    [close, onJump]
  );

  const palette = usePalette({ machines, projects }, now, go, {
    offers,
    suggests: shown !== null,
  });

  useSearchKey((event) => {
    if (trigger.current?.checkVisibility() === true) {
      event.preventDefault();
      open(false);
    }
  });

  const dismiss = useEffectEvent((event: MouseEvent) => {
    const button = trigger.current;

    if (isClosing.current && button !== null && isOver(button, event)) {
      open(true);
    } else if (event.target === dialog.current) {
      close(true);
    }
  });

  useEffect(() => {
    const panel = dialog.current;

    panel?.addEventListener("click", dismiss);

    return () => {
      panel?.removeEventListener("click", dismiss);
    };
  }, []);

  return (
    <>
      <Tip keys={[shortcut]} label="Search">
        <button
          aria-label="Search"
          className={TRIGGER}
          onClick={() => {
            open(true);
          }}
          ref={trigger}
          type="button"
        >
          <SearchIcon className="size-3.5" />
        </button>
      </Tip>
      <dialog
        aria-label="Search the hub"
        className="search bg-surface text-fg rounded-panel right-auto bottom-auto m-0 w-[min(28rem,calc(100vw-2rem))] overflow-hidden font-sans outline-none"
        onCancel={(event) => {
          event.preventDefault();
          close(false);
        }}
        onClose={() => {
          palette.onQuery("");
          setShown(null);

          if (trigger.current) {
            trigger.current.style.visibility = "";

            if (shown === "moving") {
              trigger.current.focus({ preventScroll: true });
            }
          }

          if (isFocusLost()) {
            focusPage();
          }
        }}
        ref={dialog}
        tabIndex={-1}
      >
        <div className="flex flex-col">
          <div className="flex items-center gap-2 px-4">
            <SearchIcon className="text-muted size-3.5 shrink-0" />
            <input
              {...palette.field}
              autoComplete="off"
              className="placeholder:text-muted h-11 min-w-0 flex-1 bg-transparent text-sm outline-none"
              onChange={(event) => {
                palette.onQuery(event.target.value);
              }}
              placeholder="Search"
              ref={input}
              spellCheck={false}
              type="text"
            />
            <button
              aria-label="Close search"
              className="hover:[&>kbd]:text-fg cursor-pointer"
              onClick={() => {
                close(true);
              }}
              type="button"
            >
              <kbd className={KEY}>Esc</kbd>
            </button>
          </div>
          <Results {...palette} place="dialog" />
        </div>
      </dialog>
    </>
  );
};

interface MenuSearchProps extends PropsWithChildren<SearchProps> {
  /** The field, for the menu to put the focus in. */
  input: RefObject<HTMLInputElement | null>;
}

export const MenuSearch = ({
  children,
  input,
  machines,
  now,
  offers = NO_OFFERS,
  onJump,
  projects,
}: MenuSearchProps) => {
  const palette = usePalette({ machines, projects }, now, onJump, {
    offers,
    suggests: false,
  });

  const searching = palette.query.trim() !== "";

  return (
    <div>
      <label className="rounded-panel border-line flex h-8 w-full cursor-text items-center gap-2 border bg-(--fill,var(--surface)) pr-1 pl-3 focus-within:[--fill:var(--hover)]">
        <SearchIcon className="text-muted size-3.5 shrink-0" />
        <input
          {...palette.field}
          autoCapitalize="off"
          autoComplete="off"
          autoCorrect="off"
          className="text-fg placeholder:text-muted min-w-0 flex-1 self-stretch bg-transparent text-base outline-none"
          enterKeyHint="go"
          onChange={(event) => {
            palette.onQuery(event.target.value);
          }}
          placeholder="Search"
          ref={input}
          spellCheck={false}
          type="text"
        />
        {searching ? (
          <button
            aria-label="Clear search"
            className="text-muted grid size-7 shrink-0 cursor-pointer place-items-center rounded-full"
            onClick={() => {
              palette.onQuery("");
              input.current?.focus();
            }}
            type="button"
          >
            <CloseIcon className="size-3.5" />
          </button>
        ) : null}
      </label>
      {searching ? (
        <div className="pt-3">
          <Results {...palette} place="menu" />
        </div>
      ) : null}
      <div className="pt-3" hidden={searching}>
        {children}
      </div>
    </div>
  );
};
