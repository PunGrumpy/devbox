"use client";

import {
  Menu,
  MenuContent,
  MenuGroupLabel,
  MenuItemIndicator,
  MenuRadioGroup,
  MenuRadioItem,
  MenuSeparator,
  MenuTrigger,
} from "@ui-sdk/react/menu";
import { useId, useLayoutEffect, useRef } from "react";
import type { KeyboardEvent, PropsWithChildren, ReactNode } from "react";

import { EmptyCard, POPUP, POPUP_ITEM } from "@/components/frame";
import { CheckIcon, SearchIcon, Solid } from "@/components/icons";
import type { SolidName } from "@/components/icons";
import { PageLink } from "@/components/page-link";

/** A link or button in a line of text, such as an `EmptyCard`'s way out of a filter that matches nothing. */
export const TEXT_LINK =
  "text-ink hover:text-soft cursor-pointer underline underline-offset-3 transition-[color] duration-(--speed-quick) ease-out";

interface NoneShownProps extends PropsWithChildren {
  onClear: () => void;
  query: string;
  /** What the search looks in, as its sentence names it, such as `run’s name or machine`. */
  searched: string;
}

/**
 * What a list says when it shows nothing: that nothing it searched holds the words, with a way to
 * clear the search, or, with no search, what the list says of itself, its `children`.
 */
export const NoneShown = ({
  children,
  onClear,
  query,
  searched,
}: NoneShownProps) => (
  <EmptyCard>
    {query.trim() === "" ? (
      children
    ) : (
      <>
        {`No ${searched} holds “${query.trim()}”.`}
        <button className={TEXT_LINK} onClick={onClear} type="button">
          Clear the search
        </button>
      </>
    )}
  </EmptyCard>
);

/** One tab of a `TabRow`. */
export interface Tab {
  /** How many items the tab shows, muted after its label. */
  count?: number;
  /** For tabs that switch a page's panels, the id of the panel this one shows. */
  controls?: string;
  href: string;
  icon?: SolidName;
  /** For tabs that switch a page's panels, the tab's own id, which its panel is labelled by. */
  id?: string;
  key: string;
  label: ReactNode;
  /**
   * A dot that follows the label, such as one that something in the tab failed. It sits in the
   * tab's own padding, so the tabs after it hold still when it comes and goes.
   */
  mark?: ReactNode;
}

const NEXT_TAB_PEEK = 32;

const inView = (box: HTMLElement, chosen: HTMLElement) => {
  const left = chosen.offsetLeft - NEXT_TAB_PEEK;
  const right = chosen.offsetLeft + chosen.offsetWidth + NEXT_TAB_PEEK;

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

    if (list.current) {
      observer.observe(list.current);
    }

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
 * pill with a 16 px solid glyph where it has one, its label and a muted count, washed under the pointer, and the
 * current one underlined in ink at the row's foot. Lists use it for their filters, and a machine's page for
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
            <span className="group-hover:bg-wash inline-flex h-7.5 items-center gap-1.75 rounded-full px-2.5 transition-[background-color] duration-(--speed-quick) group-data-chosen:group-hover:bg-transparent">
              {tab.icon === undefined ? null : (
                <Solid className="size-4 shrink-0" name={tab.icon} />
              )}
              {tab.label}
              {tab.count === undefined ? null : (
                <>
                  {" "}
                  <span className="text-soft tabular-nums">{tab.count}</span>
                </>
              )}
              {tab.mark === undefined ? null : (
                <span className="-mr-2.75 -ml-1.5 inline-flex w-2.5 shrink-0">
                  {tab.mark}
                </span>
              )}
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
 * `ToolSearch`, then a `SortMenu`, and `end` at the right.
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

/** A toolbar's search field, 260 by 32 and narrower where the row has less, with Rex's search glyph. */
export const ToolSearch = ({ label, onChange, value }: ToolSearchProps) => {
  const id = useId();

  return (
    <div className="relative max-w-65 min-w-0 flex-[1_1_9rem]">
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

const TOOL_BUTTON =
  "edge text-nav text-ink inline-flex h-8 shrink-0 cursor-pointer items-center gap-1.5 rounded-full px-3 whitespace-nowrap hover:[--fill:var(--hover)] data-open:[--fill:var(--hover)] transition-[color,background-color,opacity] duration-(--speed-quick)";

type Direction = "ascending" | "descending";

const DIRECTIONS = [
  { key: "ascending", label: "Ascending" },
  { key: "descending", label: "Descending" },
] as const satisfies readonly { key: Direction; label: string }[];

interface SortMenuProps<Key extends string> {
  direction: Direction;
  /** What the list sorts, said before the sort on the button, such as `Sort machines by`. */
  label: string;
  onSort: (sort: { direction: Direction; key: Key }) => void;
  /** Each way the list sorts, and the direction it opens on. */
  sorts: readonly { first: Direction; key: Key; label: string }[];
  value: Key;
}

const RADIO =
  "grid-cols-[minmax(0,1fr)_0.875rem] data-checked:text-ink text-soft";

/**
 * A toolbar's Sort button, which names the sort the list has, as ServerOS's does, and opens a menu
 * of every sort, then the direction. A new sort opens on its own first direction.
 */
export const SortMenu = <Key extends string>({
  direction,
  label,
  onSort,
  sorts,
  value,
}: SortMenuProps<Key>) => {
  const chosen = sorts.find(({ key }) => key === value);

  return (
    <Menu>
      <MenuTrigger className={TOOL_BUTTON}>
        <Solid className="text-soft size-4 shrink-0" name="sort" />
        <span className="sr-only">{`${label} `}</span>
        {chosen?.label}
      </MenuTrigger>
      <MenuContent
        align="start"
        className={`${POPUP} outline-none`}
        sideOffset={4}
      >
        <MenuRadioGroup
          onValueChange={(next) => {
            const sort = sorts.find(({ key }) => key === next);

            if (sort !== undefined) {
              onSort({ direction: sort.first, key: sort.key });
            }
          }}
          value={value}
        >
          <MenuGroupLabel className="text-muted px-2.5 pt-1.5 pb-1 text-xs">
            Sort by
          </MenuGroupLabel>
          {sorts.map((sort) => (
            <MenuRadioItem
              className={`${POPUP_ITEM} ${RADIO}`}
              key={sort.key}
              value={sort.key}
            >
              {sort.label}
              <MenuItemIndicator className="flex">
                <CheckIcon className="size-3.5" />
              </MenuItemIndicator>
            </MenuRadioItem>
          ))}
        </MenuRadioGroup>
        <MenuSeparator className="bg-rule-half mx-1 my-1 h-px" />
        <MenuRadioGroup
          onValueChange={(next) => {
            const chosenWay = DIRECTIONS.find(({ key }) => key === next);

            if (chosenWay !== undefined) {
              onSort({ direction: chosenWay.key, key: value });
            }
          }}
          value={direction}
        >
          {DIRECTIONS.map((way) => (
            <MenuRadioItem
              className={`${POPUP_ITEM} ${RADIO}`}
              key={way.key}
              value={way.key}
            >
              {way.label}
              <MenuItemIndicator className="flex">
                <CheckIcon className="size-3.5" />
              </MenuItemIndicator>
            </MenuRadioItem>
          ))}
        </MenuRadioGroup>
      </MenuContent>
    </Menu>
  );
};

interface FlushTableProps extends PropsWithChildren {
  /** What the table lists, for assistive tech. */
  label: string;
}

/**
 * A list page's table, flush to the main panel's edges with no frame of its own, under a rule:
 * 41 px heads that each carry a glyph, 52 px rows, rules between them. Give it a `FlushHead`
 * and a `tbody`. On a phone it keeps every column and scrolls sideways. It is a size
 * container, so a row's link can reach across the whole row with `after:w-[100cqw]`.
 */
export const FlushTable = ({ children, label }: FlushTableProps) => (
  <div className="border-rule-half @container relative -mx-(--page-x) overflow-x-auto overscroll-x-contain border-t">
    <table aria-label={label} className="flush-table w-full border-collapse">
      {children}
    </table>
  </div>
);

interface ColumnHeadProps extends PropsWithChildren {
  icon: SolidName;
}

const ColumnHead = ({ children, icon }: ColumnHeadProps) => (
  <span className="inline-flex items-center gap-1.75">
    <Solid className="text-muted size-4 shrink-0" name={icon} />
    {children}
  </span>
);

/** A `FlushTable`'s `thead`: each column's 16 px solid glyph and its name. */
export const FlushHead = ({
  heads,
}: {
  heads: readonly { icon: SolidName; label: string }[];
}) => (
  <thead>
    <tr>
      {heads.map(({ icon, label }) => (
        <th key={label} scope="col">
          <ColumnHead icon={icon}>{label}</ColumnHead>
        </th>
      ))}
    </tr>
  </thead>
);
