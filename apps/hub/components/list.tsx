"use client";

import { useId, useLayoutEffect, useRef } from "react";
import type {
  ButtonHTMLAttributes,
  KeyboardEvent,
  PropsWithChildren,
  ReactNode,
} from "react";

import { SearchIcon, Solid } from "@/components/icons";
import type { SolidName } from "@/components/icons";
import { PageLink } from "@/components/page-link";

/** One tab of a `TabRow`. */
export interface Tab {
  /** How many items the tab shows, muted after its label. */
  count?: number;
  /** For tabs that switch a page's panels, the id of the panel this one shows. */
  controls?: string;
  href: string;
  icon: SolidName;
  /** For tabs that switch a page's panels, the tab's own id, which its panel is labelled by. */
  id?: string;
  key: string;
  label: ReactNode;
  /** What follows the label, such as a mark that something in the tab failed. */
  mark?: ReactNode;
}

const inView = (box: HTMLElement, chosen: HTMLElement) => {
  const left = chosen.offsetLeft;
  const right = left + chosen.offsetWidth;

  if (left < box.scrollLeft) {
    return left;
  }

  return right > box.scrollLeft + box.clientWidth
    ? right - box.clientWidth
    : box.scrollLeft;
};

const semanticsOf = (panels: boolean, chosen: boolean, tab: Tab) =>
  panels
    ? {
        "aria-controls": tab.controls,
        "aria-selected": chosen,
        role: "tab",
        tabIndex: chosen ? 0 : -1,
      }
    : { "aria-current": chosen ? ("true" as const) : undefined };

const useUnderline = (current: string) => {
  const list = useRef<HTMLDivElement>(null);
  const line = useRef<HTMLSpanElement>(null);

  useLayoutEffect(() => {
    const place = () => {
      const chosen = list.current?.querySelector<HTMLElement>(
        `[data-tab="${CSS.escape(current)}"]`
      );

      if (chosen && line.current) {
        line.current.style.scale = `${chosen.offsetWidth} 1`;
        line.current.style.translate = `${chosen.offsetLeft}px`;
      }

      if (chosen && list.current) {
        list.current.scrollLeft = inView(list.current, chosen);
      }
    };

    place();
    const observer = new ResizeObserver(place);

    for (const child of list.current?.children ?? []) {
      observer.observe(child);
    }

    const frame = requestAnimationFrame(() => {
      if (line.current) {
        line.current.dataset.moves = "";
      }
    });

    return () => {
      observer.disconnect();
      cancelAnimationFrame(frame);
    };
  }, [current]);

  return { line, list };
};

interface TabRowProps {
  /** The key of the tab that shows. */
  current: string;
  /** What the row is called for assistive tech, such as `State` or the machine's name. */
  label: string;
  /**
   * Set when the tabs switch the panels of one page, as a machine's do: the row is a tablist, each
   * tab says which panel it `controls`, and this moves between them by key. Without it the tabs
   * are links that filter a list, in a `nav`, with the current one marked.
   */
  onKeyDown?: (event: KeyboardEvent<HTMLAnchorElement>) => void;
  tabs: readonly Tab[];
}

/**
 * ServerOS's tab row, 44 px and flush to the main panel's edges over a rule, and to its top bar
 * when it comes first on the page: each tab a 30 px
 * pill with a 16 px solid glyph, its label and a muted count, the current one washed and
 * underlined in ink at the row's foot. Lists use it for their filters, and a machine's page for
 * its tabs. It scrolls sideways when the tabs are wider than the page.
 */
export const TabRow = ({ current, label, onKeyDown, tabs }: TabRowProps) => {
  const { line, list } = useUnderline(current);
  const panels = onKeyDown !== undefined;

  const row = (
    <div
      aria-label={panels ? label : undefined}
      className="relative flex h-11 [scrollbar-width:none] items-center gap-1 overflow-x-auto overscroll-x-contain px-[calc(var(--page-x)-0.625rem)]"
      ref={list}
      role={panels ? "tablist" : undefined}
    >
      {tabs.map((tab) => {
        const chosen = tab.key === current;

        return (
          <PageLink
            className="group text-soft hover:text-ink aria-selected:text-ink aria-[current=true]:text-ink text-nav inline-flex h-full shrink-0 items-center rounded-none whitespace-nowrap transition-[color] duration-(--speed-quick)"
            data-chosen={chosen ? "" : undefined}
            data-tab={tab.key}
            href={tab.href}
            id={tab.id}
            key={tab.key}
            onKeyDown={onKeyDown}
            {...semanticsOf(panels, chosen, tab)}
          >
            <span className="group-data-chosen:bg-wash inline-flex h-7.5 items-center gap-1.75 rounded-full px-2.5 transition-[background-color] duration-(--speed-quick)">
              <Solid className="size-4 shrink-0" name={tab.icon} />
              {tab.label}
              {tab.count === undefined ? null : (
                <>
                  {" "}
                  <span className="text-muted tabular-nums">{tab.count}</span>
                </>
              )}
              {tab.mark}
            </span>
          </PageLink>
        );
      })}
      <span
        aria-hidden="true"
        className="bg-ink pointer-events-none absolute bottom-0 left-0 h-0.5 w-px origin-left scale-x-0 data-moves:duration-(--speed-enter) data-moves:ease-out motion-safe:data-moves:transition-[translate,scale]"
        ref={line}
      />
    </div>
  );

  return (
    <div className="border-rule-half -mx-(--page-x) border-b first:-mt-(--page-y)">
      {panels ? row : <nav aria-label={label}>{row}</nav>}
    </div>
  );
};

interface ToolbarProps extends PropsWithChildren {
  /** What sits at the right end, such as when the list last changed. */
  end?: ReactNode;
}

/**
 * The 56 px row under a `TabRow`, its 32 px controls 12 px clear of the rows on either side: a
 * `ToolSearch`, then `ToolButton`s, and `end` at the right.
 */
export const Toolbar = ({ children, end }: ToolbarProps) => (
  <div className="-my-1 flex min-h-8 flex-wrap items-center gap-2">
    {children}
    {end === undefined ? null : (
      <div className="text-nav text-soft ml-auto flex shrink-0 items-center gap-2">
        {end}
      </div>
    )}
  </div>
);

interface ToolSearchProps {
  /** What the field finds, which is also its placeholder, such as `Search machines`. */
  label: string;
  onChange: (value: string) => void;
  value: string;
}

/** A toolbar's search field, 260 by 32, with Rex's search glyph. */
export const ToolSearch = ({ label, onChange, value }: ToolSearchProps) => {
  const id = useId();

  return (
    <div className="relative w-65 max-w-full min-w-0">
      <label className="sr-only" htmlFor={id}>
        {label}
      </label>
      <SearchIcon className="text-muted pointer-events-none absolute top-1/2 left-3 size-4 -translate-y-1/2" />
      <input
        autoCapitalize="none"
        autoComplete="off"
        autoCorrect="off"
        className="edge text-nav placeholder:text-muted h-8 w-full rounded-full pr-3 pl-8.5 outline-offset-0 [--fill:var(--surface)]"
        id={id}
        onChange={(event) => {
          onChange(event.target.value);
        }}
        placeholder={label}
        spellCheck={false}
        type="search"
        value={value}
      />
    </div>
  );
};

interface ToolButtonProps extends Omit<
  ButtonHTMLAttributes<HTMLButtonElement>,
  "type"
> {
  icon: SolidName;
}

/** A toolbar's button, 32 px tall with a 16 px solid glyph, such as Sort or Filter. */
export const ToolButton = ({
  children,
  className = "",
  icon,
  ...props
}: ToolButtonProps) => (
  <button
    className={`edge text-nav text-ink press inline-flex h-8 shrink-0 cursor-pointer items-center gap-1.5 rounded-full px-3 whitespace-nowrap hover:[--fill:var(--hover)] ${className}`}
    type="button"
    {...props}
  >
    <Solid className="text-soft size-4 shrink-0" name={icon} />
    {children}
  </button>
);

interface FlushTableProps extends PropsWithChildren {
  /** What the table lists, for assistive tech. */
  label: string;
}

/**
 * A list page's table, flush to the main panel's edges with no frame of its own, under a rule:
 * 41 px heads that each carry a `ColumnHead` glyph, 52 px rows, rules between them. Give it a
 * `thead` and a `tbody`. On a phone it keeps every column and scrolls sideways.
 */
export const FlushTable = ({ children, label }: FlushTableProps) => (
  <div className="border-rule-half -mx-(--page-x) overflow-x-auto overscroll-x-contain border-t">
    <table aria-label={label} className="flush-table w-full border-collapse">
      {children}
    </table>
  </div>
);

interface ColumnHeadProps extends PropsWithChildren {
  icon: SolidName;
}

/** What a `FlushTable` column's `th` holds: its 16 px solid glyph and its name. */
export const ColumnHead = ({ children, icon }: ColumnHeadProps) => (
  <span className="inline-flex items-center gap-1.75">
    <Solid className="text-muted size-4 shrink-0" name={icon} />
    {children}
  </span>
);
