import type { PropsWithChildren, ReactNode } from "react";

import { IconTile } from "@/components/brand";
import { PILL } from "@/components/frame";
import {
  MenuCell,
  MenuHead,
  TAB_LINE,
  TAB_PILL,
  TAB_RULE,
  useVisibleTab,
} from "@/components/list";
import { TOOL_SELECT } from "@/components/tab-parts";

/** A grey block, for what is not text: an icon, a gauge, a picture. `className` gives its size. */
export const Skeleton = ({ className }: { className: string }) => (
  <span className={`skeleton block shrink-0 ${className}`} />
);

interface WordProps extends PropsWithChildren {
  /** How long the text is, in letters, where only the hub knows what it says. */
  letters?: number;
}

/**
 * Text that has not come, as a bar on each line it would take. Words the page knows before the hub
 * answers go in as `children`, unseen, so the bar is as wide as they are and wraps where they
 * would. Either way the line is as tall as the text around it makes it.
 */
export const Word = ({ children, letters }: WordProps) => (
  <span className="min-w-0">
    <span
      className="skeleton box-decoration-clone text-transparent"
      style={
        letters === undefined
          ? undefined
          : { paddingInlineStart: `${letters}ch` }
      }
    >
      {children}
    </span>
  </span>
);

/** A `PILL` button, its ring drawn and its words a bar. */
export const PillWord = ({
  children,
  icon = false,
}: PropsWithChildren<{ icon?: boolean }>) => (
  <span className={PILL}>
    {icon ? <Skeleton className="size-3.5" /> : null}
    <Word>{children}</Word>
  </span>
);

/** A round button that is only its glyph until it is hovered. */
export const Glyph = ({ className }: { className: string }) => (
  <span className={`grid shrink-0 place-items-center ${className}`}>
    <Skeleton className="size-3.5" />
  </span>
);

/** A `ToolSearch`, its edge drawn and its placeholder a bar. */
export const SearchBox = ({ children }: { children: string }) => (
  <span className="relative max-w-65 min-w-0 flex-[1_1_9rem]">
    <span className="edge flex h-8 w-full items-center overflow-hidden rounded-full pr-3 pl-8 text-sm whitespace-nowrap [--fill:var(--surface)]">
      <Word>{children}</Word>
    </span>
  </span>
);

/** A row's logo tile, empty but for a block. */
export const TileMark = () => (
  <IconTile>
    <Skeleton className="size-5" />
  </IconTile>
);

interface TabWordsProps {
  /** Whether each tab says how many it holds after its name. */
  counted?: boolean;
  current: string;
  tabs: readonly { readonly key: string; readonly label: string }[];
}

/** A `TabRow` with the address's own tab marked. */
export const TabWords = ({ counted = false, current, tabs }: TabWordsProps) => {
  const line = useVisibleTab(current);

  return (
    <div className={TAB_RULE}>
      <div className={TAB_LINE} ref={line}>
        {tabs.map(({ key, label }) => (
          <span
            className="inline-flex h-full shrink-0 items-center text-sm whitespace-nowrap"
            data-tab={key}
            key={key}
          >
            <span className={`${TAB_PILL} ${key === current ? "bg-fg/8" : ""}`}>
              <Word>{label}</Word>
              {counted ? <Word letters={1} /> : null}
            </span>
          </span>
        ))}
      </div>
    </div>
  );
};

/** One column of a table: its head's words, and what stands in for its cell in a row. */
export interface Column {
  /** The cell, given how many letters name its row. */
  cell: (name: number) => ReactNode;
  /** Classes for the head and every cell, such as the ones that hide a narrow table's column. */
  className?: string;
  head: string;
}

interface TableWordsProps {
  columns: readonly Column[];
  /** A row over the others, such as the day they are from. */
  lead?: ReactNode;
  /** Whether each row ends in a menu. */
  menu?: boolean;
  names: readonly number[];
  rowClassName?: string;
}

/** The head and rows of a table, for a `FlushTable` or a `FrameTable`: a row for each of `names`. */
export const TableWords = ({
  columns,
  lead,
  menu = false,
  names,
  rowClassName,
}: TableWordsProps) => (
  <>
    <thead>
      <tr>
        {columns.map(({ className = "", head }) => (
          <th className={`text-left ${className}`} key={head} scope="col">
            <Word>{head}</Word>
          </th>
        ))}
        {menu ? <MenuHead /> : null}
      </tr>
    </thead>
    <tbody>
      {lead}
      {names.map((name) => (
        <tr className={rowClassName} key={name}>
          {columns.map(({ cell, className = "", head }) => (
            <td className={className} key={head}>
              {cell(name)}
            </td>
          ))}
          {menu ? (
            <MenuCell>
              <Skeleton className="size-[1.8rem] rounded-full" />
            </MenuCell>
          ) : null}
        </tr>
      ))}
    </tbody>
  </>
);

interface LineOfProps {
  children: string;
  /** Whether the field takes several lines. */
  tall?: boolean;
}

/** A labelled field of a form, with the line under it that says what is wrong. */
export const LineOf = ({ children, tall = false }: LineOfProps) => (
  <span className="flex flex-col gap-2 text-sm">
    <span>
      <Word>{children}</Word>
    </span>
    <span
      className={`edge rounded-panel [--fill:var(--surface)] ${tall ? "h-19.5" : "h-9.5"}`}
    />
    <span className="h-4" />
  </span>
);

/** A pick in a tool row, such as which log to read. */
export const PickWord = ({ children }: { children: string }) => (
  <span className={TOOL_SELECT}>
    <Word>{children}</Word>
    <Skeleton className="size-3.5" />
  </span>
);
