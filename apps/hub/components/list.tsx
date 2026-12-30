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
import {
  useEffect,
  useEffectEvent,
  useId,
  useLayoutEffect,
  useRef,
} from "react";
import type {
  ComponentProps,
  ComponentType,
  KeyboardEvent,
  PropsWithChildren,
  ReactNode,
} from "react";

import { EmptyCard, POPUP, POPUP_ITEM, TAP } from "@/components/frame";
import { CheckIcon, SearchIcon, Solid } from "@/components/icons";
import { PageLink } from "@/components/page-link";
import { Clipped } from "@/components/popover";
import { useRowKeys } from "@/components/row-keys";
import type { Show } from "@/components/row-keys";
import { bringClear } from "@/lib/clear";
import { countText } from "@/lib/count";
import { fadesAcross, setFades } from "@/lib/fade";
import type { Filled } from "@/lib/filled";
import { quoted } from "@/lib/search";
import { useMenuOpen } from "@/lib/use-menu-open";

/** A link or button in a line of text, such as an `EmptyCard`'s way out of a filter that matches nothing. */
export const TEXT_LINK =
  "text-fg hover:text-muted cursor-pointer underline underline-offset-3 transition-[color] duration-(--speed-quick) ease-out";

const ROW_LINK =
  "line-lead text-fg outline-none after:absolute after:inset-y-0 after:left-0 after:w-[100cqw] focus-visible:after:outline-2 focus-visible:after:-outline-offset-2 focus-visible:after:outline-(--focus)";

export const NAME_WIDTH =
  "max-w-[max(9rem,min(20rem,24cqw))] @max-[40rem]:max-w-full";

export const LONG_WIDTH =
  "max-w-[max(11rem,min(32rem,34cqw))] @max-[40rem]:max-w-full";

interface RowNameProps {
  /** What the row says of itself beside its name, and under it on a phone. */
  about?: ReactNode;
  href: string | null;
  /** Set where names are long and tell rows apart by their ends, as domains do. */
  isLong?: boolean;
  /** What the row is about, by its own mark, before its name. */
  mark?: ReactNode;
  name: string;
}

/**
 * The first cell of a `FlushTable`'s row: its name, whose link covers the whole row, and in quieter
 * letters what there is to say about it. The row is `relative`.
 */
export const RowName = ({
  about,
  href,
  isLong = false,
  mark,
  name,
}: RowNameProps) => (
  <span className="flex min-w-0 items-center gap-3">
    {mark}
    <span className="row-name">
      {href === null ? (
        <Clipped className={`text-fg ${isLong ? LONG_WIDTH : NAME_WIDTH}`}>
          {name}
        </Clipped>
      ) : (
        <PageLink className={ROW_LINK} href={href}>
          <Clipped className={isLong ? LONG_WIDTH : NAME_WIDTH} under="tr">
            {name}
          </Clipped>
        </PageLink>
      )}
      {about === undefined ? null : (
        <Clipped
          className={`text-muted text-xs @min-[40rem]:@max-[60rem]:hidden ${NAME_WIDTH}`}
          under="tr"
        >
          {about}
        </Clipped>
      )}
    </span>
  </span>
);

interface NoneShownProps extends PropsWithChildren {
  onClear: () => void;
  query: string;
  /** What the search looks in, as its sentence names it, such as `run’s name or machine`. */
  searched: string;
}

const focusSearch = () => {
  if (!matchMedia("(pointer: coarse)").matches) {
    document.querySelector<HTMLInputElement>("[data-tool-search]")?.focus();
  }
};

/**
 * What a list says when it shows nothing: that nothing it searched holds the words, with a way to
 * clear the search, or, with no search, what the list says of itself, its `children`. Clearing it
 * leaves the keyboard in the page's `ToolSearch`, but not on a phone, whose keyboard would cover
 * the list.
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
        {`No ${searched} holds “${quoted(query)}”.`}
        <button
          className={TEXT_LINK}
          onClick={() => {
            onClear();
            focusSearch();
          }}
          type="button"
        >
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
  /** Where the tab leads. A row with `onChoose` needs none. */
  href?: string;
  /** For tabs that switch a page's panels, the tab's own id, which its panel is labelled by. */
  id?: string;
  key: string;
  label: ReactNode;
  /** A status at the tab's corner, read after the label without changing the tab's width. */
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

/** The box a `TabRow` draws its rule under, flush to the page's edges. */
export const TAB_RULE =
  "border-line -mx-(--page-x) border-b first:-mt-(--page-y)";

/** The line of tabs in it, which scrolls sideways where they do not fit. */
export const TAB_LINE =
  "tab-line side:px-3 relative flex h-12 [scrollbar-width:none] items-center gap-1 overflow-x-auto overscroll-x-contain [mask-image:linear-gradient(to_right,transparent,black_10px,black_calc(100%-10px),transparent)] px-1";

/** One tab's pill. */
export const TAB_PILL =
  "tab-pill relative inline-flex h-(--control) items-center gap-2 rounded-full px-3";

/** Keeps the tab called `current` in view in a `TAB_LINE`, by its `data-tab`. */
export const useVisibleTab = (current: string) => {
  const list = useRef<HTMLDivElement>(null);

  useLayoutEffect(() => {
    const place = () => {
      const chosen = list.current?.querySelector<HTMLElement>(
        `[data-tab="${CSS.escape(current)}"]`
      );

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

    return () => {
      observer.disconnect();
    };
  }, [current]);

  return list;
};

interface TabRowProps {
  /** Set where the row stands in a column under its title, with no rule under it. */
  bare?: boolean;
  /** The key of the tab that shows. */
  current: string;
  /** What the row is called for assistive tech, such as `State` or the machine's name. */
  label: string;
  /** Set where the tabs filter a list inside a panel, which the address does not say: each is a button. */
  onChoose?: (key: string) => void;
  /**
   * Set when the tabs switch the panels of one page, as a machine's do: the row is a tablist, each
   * tab says which panel it `controls`, and this moves between them by key. Without it the tabs
   * are links that filter a list, in a `nav`, with the current one marked.
   */
  onKeyDown?: (event: KeyboardEvent<HTMLAnchorElement>) => void;
  tabs: readonly Tab[];
}

/** A scrollable row of panel tabs or filter links. */
export const TabRow = ({
  bare = false,
  current,
  label,
  onChoose,
  onKeyDown,
  tabs,
}: TabRowProps) => {
  const list = useVisibleTab(current);
  const panels = onKeyDown !== undefined;
  const Row = onChoose === undefined ? "nav" : "fieldset";

  const row = (
    <div
      aria-label={panels ? label : undefined}
      className={TAB_LINE}
      ref={list}
      role={panels ? "tablist" : undefined}
    >
      {tabs.map((tab) => {
        const chosen = tab.key === current;

        const pill = (
          <span
            className={`group-hover:bg-fg/4 group-data-chosen:bg-fg/8 ${TAB_PILL}`}
          >
            {tab.label}
            {tab.count === undefined ? null : (
              <>
                {" "}
                <span className="text-muted tabular-nums">
                  {countText(tab.count)}
                </span>
              </>
            )}
            {tab.mark === undefined ? null : (
              <span className="absolute top-1 right-1 inline-flex size-2.5 items-center empty:hidden">
                {tab.mark}
              </span>
            )}
          </span>
        );

        const same = {
          className:
            "group text-muted hover:text-fg data-chosen:text-fg inline-flex h-full shrink-0 items-center text-sm whitespace-nowrap",
          "data-chosen": chosen ? "" : undefined,
          "data-tab": tab.key,
        };

        return onChoose === undefined ? (
          <PageLink
            href={tab.href}
            id={tab.id}
            key={tab.key}
            onKeyDown={onKeyDown}
            {...same}
            {...semanticsOf(panels, chosen, tab)}
          >
            {pill}
          </PageLink>
        ) : (
          <button
            aria-pressed={chosen}
            key={tab.key}
            onClick={() => {
              onChoose(tab.key);
            }}
            type="button"
            {...same}
          >
            {pill}
          </button>
        );
      })}
    </div>
  );

  return (
    <div className={bare ? "-mx-(--page-x)" : TAB_RULE}>
      {panels ? (
        row
      ) : (
        <Row aria-label={label} className="min-w-0">
          {row}
        </Row>
      )}
    </div>
  );
};

interface ListBarProps extends PropsWithChildren {
  /** Set inside a panel, where the bar is as wide as the panel and scrolls with it. */
  inPanel?: boolean;
  /** What the list holds, such as `12 domains`, where it has no tabs to say it. */
  said?: ReactNode;
  /** The tabs that filter the list. */
  tabs?: Pick<TabRowProps, "current" | "label" | "onChoose" | "tabs">;
}

/**
 * The one bar over a list, under the page's own, where both stay while the list scrolls: what shows
 * at the left, and at the right the tools, a `ToolSearch`, then a `SortMenu`, then the page's button.
 */
export const ListBar = ({
  children,
  inPanel = false,
  said,
  tabs,
}: ListBarProps) => (
  <div
    className={`not-pointer-coarse:dense border-line flex items-center gap-2 border-b pr-(--page-x) ${inPanel ? "min-h-12 [--page-x:1rem]" : "list-bar bg-page -mx-(--page-x)"}`}
  >
    {tabs === undefined ? (
      <p className="text-muted min-w-0 flex-auto truncate pl-(--page-x) text-sm tabular-nums">
        {said}
      </p>
    ) : (
      <div className="min-w-0 flex-1 [--page-x:0rem]">
        <TabRow bare {...tabs} />
      </div>
    )}
    <div className="list-tools flex shrink-999 items-center gap-1">
      {children}
    </div>
  </div>
);

interface ToolSearchProps {
  /** What the field finds, which is also its placeholder, such as `Search machines`. */
  label: string;
  onChange: (value: string) => void;
  /** What Enter does, where the page has one best thing to do with the words. */
  onEnter?: () => void;
  value: string;
}

/**
 * A search field, 260 by 32 and narrower where the row has less, with Rex's search glyph. In a
 * `ListBar` it is the glyph alone until a person goes to it or it holds words. Enter in it sends no
 * form.
 */
export const ToolSearch = ({
  label,
  onChange,
  onEnter,
  value,
}: ToolSearchProps) => {
  const id = useId();

  return (
    <div className="tool-search relative max-w-65 min-w-0 flex-[1_1_9rem]">
      <label
        className="absolute inset-0 pointer-coarse:-inset-y-2"
        htmlFor={id}
      >
        <span className="sr-only">{label}</span>
      </label>
      <input
        autoCapitalize="none"
        autoComplete="off"
        autoCorrect="off"
        className="tool-field edge placeholder:text-muted relative h-(--control) w-full rounded-full pr-3 pl-8 text-sm outline-offset-0 [--fill:var(--surface)]"
        data-tool-search
        id={id}
        onChange={(event) => {
          onChange(event.target.value);
        }}
        onKeyDown={(event) => {
          if (event.key === "Enter" && !event.nativeEvent.isComposing) {
            event.preventDefault();
            onEnter?.();
          }
        }}
        placeholder={label}
        spellCheck={false}
        type="search"
        value={value}
      />
      <SearchIcon className="text-muted pointer-events-none absolute top-1/2 left-3 size-4 -translate-y-1/2" />
    </div>
  );
};

const TOOL_BUTTON = `tool-button shadow-[inset_0_0_0_1px_var(--line)] text-sm text-fg inline-flex h-(--control) shrink-0 cursor-pointer items-center gap-2 rounded-full px-4 whitespace-nowrap hover:bg-fg/8 data-open:bg-fg/8 transition-[color,background-color,opacity] duration-(--speed-quick) ${TAP}`;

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
  "grid-cols-[minmax(0,1fr)_0.875rem] data-checked:text-fg text-muted";

/**
 * A `ListBar`'s Sort button, its glyph alone, which opens a menu of every sort, then the direction.
 * A screen reader hears the sort the list has. A new sort opens on its own first direction.
 * It closes on a choice, so the next press lands where it is made.
 */
export const SortMenu = <Key extends string>({
  direction,
  label,
  onSort,
  sorts,
  value,
}: SortMenuProps<Key>) => {
  const menu = useMenuOpen();
  const chosen = sorts.find(({ key }) => key === value);

  return (
    <Menu {...menu}>
      <MenuTrigger className={TOOL_BUTTON}>
        <Solid className="text-muted size-4 shrink-0" name="sort" />
        <span className="sr-only">{`${label} `}</span>
        <span className="tool-word">{chosen?.label}</span>
      </MenuTrigger>
      <MenuContent
        align="end"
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
          <MenuGroupLabel className="text-muted px-3 pt-2 pb-1 text-xs">
            Sort by
          </MenuGroupLabel>
          {sorts.map((sort) => (
            <MenuRadioItem
              className={`${POPUP_ITEM} ${RADIO}`}
              closeOnSelect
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
        <MenuSeparator className="bg-line mx-1 my-1 h-px" />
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
              closeOnSelect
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

const fadeSides = (box: HTMLElement) => {
  setFades(box, fadesAcross(box));
};

const measureRows = (table: HTMLTableElement) => {
  if (table.querySelector("[data-gap]") === null) {
    return;
  }

  const heights = [
    ...table.querySelectorAll(
      "tbody:not([inert]) > tr:not([data-gap], :has(> [colspan]))"
    ),
  ]
    .map((row) => row.getBoundingClientRect().height)
    .toSorted((one, other) => one - other);

  const middle = heights[Math.floor(heights.length / 2)];

  if (middle !== undefined) {
    table.style.setProperty("--drawn-row", `${middle}px`);
  }
};

interface FlushTableProps extends PropsWithChildren {
  /** What the table lists, for assistive tech. */
  label: string;
  /** The `show` of the list's `useFilled`. */
  show: Show;
}

/**
 * A list page's table, flush to the main panel's edges with no frame of its own, under a rule:
 * 41 px heads and rows of 44 px on one line. Its rows are gone through by `useRowKeys`. Where the
 * person has larger letters every row grows alike, and the gaps of a `ListRows` go by the height a drawn one has. Give
 * it a `FlushHead` and a `tbody`. Where it is wider than its box it scrolls sideways, and fades where
 * there is more. It is a size container, so a row's link can reach across the whole row with
 * `after:w-[100cqw]`, as a `RowName` does.
 *
 * On a phone it has no heads, and a row is 60 px, two lines of the cells marked for it by `data-narrow`:
 * `name` and `state`, over `fact` at the right. Where the name says nothing of itself, the cell
 * marked `about` is under it. A `row-act` in the state, which is there to press, has a line of its
 * own. Every other cell is left out, so what a row says there must not need its head.
 */
export const FlushTable = ({ children, label, show }: FlushTableProps) => {
  const box = useRowKeys(show);

  useLayoutEffect(() => {
    const observer = new ResizeObserver(() => {
      if (box.current) {
        fadeSides(box.current);
      }
    });

    const table = box.current?.querySelector("table") ?? null;

    if (table !== null) {
      measureRows(table);
    }

    for (const part of [box.current, table]) {
      if (part) {
        observer.observe(part);
      }
    }

    return () => {
      observer.disconnect();
    };
  }, [box]);

  return (
    <div
      className="flush-box scroll-fade-x border-line @container relative isolate -mx-(--page-x) overflow-x-auto overscroll-x-contain border-t"
      onFocus={({ currentTarget, target }) => {
        if (target.matches(":focus-visible")) {
          bringClear(currentTarget, target);
        }
      }}
      onScroll={(event) => {
        fadeSides(event.currentTarget);
      }}
      ref={box}
    >
      <table aria-label={label} className="flush-table w-full border-collapse">
        {children}
      </table>
    </div>
  );
};

interface GapProps {
  count: number;
  onSeen: (from: number, to: number) => void;
}

/**
 * Tells `onSeen` which rows of a gap of `count` a person has scrolled to. Give the ref to what
 * stands in the place of them.
 */
export const useGap = <Stand extends HTMLElement>({
  count,
  onSeen,
}: GapProps) => {
  const gap = useRef<Stand>(null);

  const seen = useEffectEvent(({ height, top }: DOMRectReadOnly) => {
    const row = height / count;
    const near = window.innerHeight / 4;

    onSeen(
      Math.max(0, Math.floor((-near - top) / row)),
      Math.min(count, Math.ceil((window.innerHeight + near - top) / row))
    );
  });

  useEffect(() => {
    const observer = new IntersectionObserver(
      (entries) => {
        const entry = entries.at(-1);

        if (entry?.isIntersecting === true) {
          seen(entry.boundingClientRect);
        }
      },
      { rootMargin: "10% 0px" }
    );

    if (gap.current !== null) {
      observer.observe(gap.current);
    }

    return () => {
      observer.disconnect();
    };
  }, []);

  return gap;
};

const Gap = ({ count, onSeen }: GapProps) => (
  <tr
    aria-hidden="true"
    data-gap={count}
    ref={useGap<HTMLTableRowElement>({ count, onSeen })}
  >
    <td
      aria-hidden="true"
      style={{ height: `calc(var(--drawn-row, var(--row)) * ${count})` }}
    />
  </tr>
);

interface FilledRowsProps<Item> {
  children: (item: Item) => ReactNode;
  fill: Pick<Filled<Item>, "left" | "show">;
  gap: ComponentType<GapProps & { from: number }>;
  of: readonly Item[];
}

/** The rows of a list that are drawn, with one `gap` in the place of each run that is not yet. */
export const FilledRows = <Item,>({
  children,
  fill: { left, show },
  gap: Stand,
  of,
}: FilledRowsProps<Item>) => {
  const rows: ReactNode[] = [];
  let run: number[] = [];

  const closeGap = () => {
    const [from] = run;

    if (from !== undefined) {
      rows.push(
        <Stand
          count={run.length}
          from={from}
          key={`gap ${from}`}
          onSeen={(start, end) => {
            show(from + start, from + end);
          }}
        />
      );
    }

    run = [];
  };

  for (const item of of) {
    const index = left.get(item);

    if (index === undefined) {
      closeGap();
      rows.push(children(item));
    } else {
      run.push(index);
    }
  }

  closeGap();

  return rows;
};

interface ListRowsProps<Item> extends Omit<
  ComponentProps<"tbody">,
  "children"
> {
  children: (item: Item) => ReactNode;
  fill: Pick<Filled<Item>, "items" | "left" | "show">;
}

/**
 * The `tbody` of a list, each row drawn by `children`. The ones that `fill` has not drawn yet leave
 * a gap as tall as they will be, so the way back finds its place, the scrollbar stays, and nothing
 * moves as they come.
 */
export const ListRows = <Item,>({
  children,
  fill,
  ...tbody
}: ListRowsProps<Item>) => (
  <tbody {...tbody}>
    <FilledRows fill={fill} gap={Gap} of={fill.items}>
      {children}
    </FilledRows>
  </tbody>
);

interface WidestRowsProps<Item> {
  children: (item: Item) => ReactNode;
  of: readonly Item[];
}

/**
 * The rows of a `FlushTable` that decide how wide its columns are, before their turn to be drawn:
 * they take no height, and nobody can see, hear or reach them.
 */
export const WidestRows = <Item,>({ children, of }: WidestRowsProps<Item>) =>
  of.length === 0 ? null : (
    <tbody aria-hidden="true" className="collapse" inert>
      {of.map(children)}
    </tbody>
  );

const PINNED =
  "row-menu bg-page sticky right-0 z-20 transition-[background-color] duration-(--speed-quick)";

/** The head of a table's last column, which holds each row's menu and shows no name. */
export const MenuHead = () => (
  <th className={PINNED} scope="col">
    <span className="sr-only">Actions</span>
  </th>
);

/**
 * The cell of a row's menu, above the link that covers the row. It stays at the table's edge while
 * the other columns scroll under it. The row is a `group`, whose hover it draws for itself.
 */
export const MenuCell = ({ children }: PropsWithChildren) => (
  <td
    className={`${PINNED} group-hover:bg-[color-mix(in_srgb,var(--fg)_6%,var(--page))]`}
  >
    <span className="dense ml-auto flex w-7 justify-end">{children}</span>
  </td>
);

/**
 * What came of what a row asked, across the table under that row. It stays in sight however far the
 * table is scrolled, and ends before the part that fades out at the right.
 */
export const AnswerRow = ({
  children,
  columns,
}: PropsWithChildren<{ columns: number }>) => (
  <tr>
    <td colSpan={columns}>
      <div className="clear-of-fade sticky left-(--page-x) pb-4 whitespace-normal">
        {children}
      </div>
    </td>
  </tr>
);

/** A `FlushTable`'s `thead`: each column's name, and with `menu` the head of its rows' menus. */
export const FlushHead = ({
  heads,
  menu = false,
}: {
  heads: readonly string[];
  menu?: boolean;
}) => (
  <thead>
    <tr>
      {heads.map((label) => (
        <th key={label} scope="col">
          {label}
        </th>
      ))}
      {menu ? <MenuHead /> : null}
    </tr>
  </thead>
);

/** What the hub did not say, in the place of it or over what it last said, and a way to ask again. */
export const Retry = ({
  children,
  onRetry,
}: PropsWithChildren<{ onRetry: () => void }>) => (
  <EmptyCard>
    {children}
    <button className={TEXT_LINK} onClick={onRetry} type="button">
      Try again
    </button>
  </EmptyCard>
);
