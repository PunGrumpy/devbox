"use client";

import {
  Fragment,
  useEffect,
  useEffectEvent,
  useLayoutEffect,
  useRef,
  useState,
} from "react";
import type { KeyboardEvent, PropsWithChildren } from "react";

import { SystemMark } from "@/components/brand";
import { CloseIcon, Outline, SearchIcon } from "@/components/icons";
import type { OutlineName } from "@/components/icons";
import { Tip } from "@/components/tip";
import { chordTo } from "@/lib/chords";
import type { Machine } from "@/lib/machines";
import { fold, unfold } from "@/lib/morph";
import type { Route } from "@/lib/route";
import { search, suggest } from "@/lib/search";
import type { Part } from "@/lib/search";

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

const isField = (target: EventTarget | null) =>
  target instanceof HTMLElement &&
  (target.isContentEditable ||
    ["INPUT", "SELECT", "TEXTAREA"].includes(target.tagName));

const isShown = (element: HTMLElement | null) =>
  element?.checkVisibility({ visibilityProperty: true }) === true;

const behindDialog = () =>
  document.querySelector("dialog[open]:not(.search)") !== null;

const useSearchKey = (onAsk: (event: globalThis.KeyboardEvent) => void) => {
  const ask = useEffectEvent(onAsk);

  useEffect(() => {
    const onKey = (event: globalThis.KeyboardEvent) => {
      const chord =
        (event.metaKey || event.ctrlKey) && event.key.toLowerCase() === "k";

      if (behindDialog()) {
        return;
      }

      if (chord || (event.key === "/" && !isField(event.target))) {
        ask(event);
      }
    };

    document.addEventListener("keydown", onKey);

    return () => {
      document.removeEventListener("keydown", onKey);
    };
  }, []);
};

const usePalette = (
  machines: readonly Machine[],
  now: number,
  onPick: (to: Route) => void,
  suggests: boolean
) => {
  const [query, setQuery] = useState("");
  const [selected, setSelected] = useState(0);

  const found =
    suggests && query.trim() === ""
      ? suggest(machines, now)
      : search(machines, query, now);

  const active = Math.min(selected, Math.max(found.count - 1, 0));

  const pick = (to: Route) => {
    setQuery("");
    setSelected(0);
    onPick(to);
  };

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
    handleKeyDown,
    query,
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
    list: "search-results border-line h-72 max-h-[calc(100dvh-9rem)] overflow-y-auto overscroll-contain border-t px-2 pb-4",
    none: "border-line text-sm grid h-72 max-h-[calc(100dvh-9rem)] place-items-center border-t px-4 text-center",
    row: "h-11",
    title: "text-sm",
  },
  menu: {
    list: "",
    none: "text-sm px-3 pt-6",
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
  api: "api",
  machine: "machines",
  machines: "machines",
  overview: "home",
  settings: "settings",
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

type ResultsProps = Pick<
  ReturnType<typeof usePalette>,
  "active" | "found" | "onPick" | "onSelect" | "query"
> & { place: keyof typeof PLACES };

const Results = ({
  active,
  found,
  onPick,
  onSelect,
  place,
  query,
}: ResultsProps) => {
  const classes = PLACES[place];

  if (found.count === 0) {
    return query.trim() === "" ? null : (
      <p className={`text-muted ${classes.none}`}>
        <span className="line-clamp-3 wrap-anywhere">
          No results for “<span className="text-fg">{query}</span>”
        </span>
      </p>
    );
  }

  return (
    <div className={classes.list}>
      {found.groups.map(({ hits, key, label }) => (
        <div key={key}>
          <p className="text-muted px-3 pt-3 pb-1 text-xs">{label}</p>
          <ul>
            {hits.map(({ excerpt, index, key: hit, machine, title, to }) => (
              <li key={hit}>
                <a
                  aria-current={index === active ? "true" : undefined}
                  className={`aria-[current=true]:bg-fg/8 rounded-panel flex items-center gap-3 px-3 ${classes.row}`}
                  href={hit}
                  onClick={(event) => {
                    event.preventDefault();
                    onPick(to);
                  }}
                  onPointerMove={() => {
                    onSelect(index);
                  }}
                  ref={index === active ? reveal : undefined}
                >
                  {machine === null ? (
                    <Outline
                      className="text-muted size-4 shrink-0"
                      name={PAGE_ICON[to.kind]}
                    />
                  ) : (
                    <SystemMark machine={machine} />
                  )}
                  <span className="min-w-0 flex-1">
                    <span
                      className={`search-title block truncate leading-5 ${classes.title}`}
                    >
                      <Marked parts={title} />
                    </span>
                    <span className="text-muted block truncate text-xs">
                      <Marked parts={excerpt} />
                    </span>
                  </span>
                  {place === "dialog" ? <Keys to={to} /> : null}
                </a>
              </li>
            ))}
          </ul>
        </div>
      ))}
    </div>
  );
};

interface SearchProps {
  machines: readonly Machine[];
  now: number;
  onJump: (to: Route) => void;
}

export const Search = ({
  machines,
  now,
  onJump,
  shortcut,
}: SearchProps & { shortcut: string }) => {
  const trigger = useRef<HTMLButtonElement>(null);
  const dialog = useRef<HTMLDialogElement>(null);
  const input = useRef<HTMLInputElement>(null);
  const [shown, setShown] = useState<"moving" | "still" | null>(null);

  const close = (animate: boolean) => {
    const panel = dialog.current;
    const button = trigger.current;

    if (panel?.open !== true) {
      return;
    }

    if (animate && button) {
      const shut = async () => {
        await fold(panel, button);
        panel.close();
      };

      void shut();
    } else {
      panel.close();
    }
  };

  const open = (animate: boolean) => {
    if (dialog.current?.open === true) {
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

  const palette = usePalette(
    machines,
    now,
    (to) => {
      close(false);
      onJump(to);
    },
    shown !== null
  );

  useSearchKey((event) => {
    if (trigger.current?.checkVisibility() === true) {
      event.preventDefault();
      open(false);
    }
  });

  const dismiss = useEffectEvent((event: MouseEvent) => {
    if (event.target === dialog.current) {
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
        aria-label="Search machines and pages"
        className="search bg-surface text-fg rounded-panel right-auto bottom-auto m-0 w-[min(28rem,calc(100vw-2rem))] overflow-hidden font-sans"
        onCancel={(event) => {
          event.preventDefault();
          close(false);
        }}
        onClose={() => {
          palette.onQuery("");
          setShown(null);

          if (trigger.current) {
            trigger.current.style.visibility = "";
            trigger.current.focus({ preventScroll: true });
          }
        }}
        ref={dialog}
      >
        <div className="flex flex-col">
          <div className="flex items-center gap-2 px-4">
            <SearchIcon className="text-muted size-3.5 shrink-0" />
            <input
              aria-label="Search machines and pages"
              autoComplete="off"
              className="placeholder:text-muted h-11 min-w-0 flex-1 bg-transparent text-sm outline-none"
              onChange={(event) => {
                palette.onQuery(event.target.value);
              }}
              onKeyDown={palette.handleKeyDown}
              placeholder="Search"
              ref={input}
              spellCheck={false}
              type="text"
              value={palette.query}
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

export const MenuSearch = ({
  children,
  machines,
  now,
  onJump,
}: PropsWithChildren<SearchProps>) => {
  const palette = usePalette(machines, now, onJump, false);
  const input = useRef<HTMLInputElement>(null);

  useSearchKey((event) => {
    if (isShown(input.current)) {
      event.preventDefault();
      input.current?.select();
    }
  });

  const searching = palette.query.trim() !== "";

  return (
    <div>
      <label className="rounded-panel border-line flex h-8 w-full cursor-text items-center gap-2 border bg-(--fill,var(--surface)) pr-1 pl-3 focus-within:[--fill:var(--hover)]">
        <SearchIcon className="text-muted size-3.5 shrink-0" />
        <input
          aria-label="Search machines and pages"
          autoCapitalize="off"
          autoComplete="off"
          autoCorrect="off"
          className="text-fg placeholder:text-muted min-w-0 flex-1 self-stretch bg-transparent text-base outline-none"
          enterKeyHint="go"
          onChange={(event) => {
            palette.onQuery(event.target.value);
          }}
          onKeyDown={palette.handleKeyDown}
          placeholder="Search"
          ref={input}
          spellCheck={false}
          type="text"
          value={palette.query}
        />
        {searching ? (
          <button
            aria-label="Clear search"
            className="text-muted grid size-7 shrink-0 cursor-pointer place-items-center rounded-full"
            onClick={() => {
              palette.onQuery("");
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
