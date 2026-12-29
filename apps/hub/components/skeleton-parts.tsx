import { SearchIcon } from "@/components/icons";
import {
  MenuCell,
  MenuHead,
  TAB_LINE,
  TAB_PILL,
  TAB_RULE,
  useVisibleTab,
} from "@/components/list";
import { FEW, fadeAt } from "@/lib/skeleton";

/** A grey block, for what is not text. `className` gives its size. */
export const Skeleton = ({ className }: { className: string }) => (
  <span className={`skeleton block shrink-0 ${className}`} />
);

interface WordProps {
  letters: number;
  /** How wide what comes is, in letters, where that is more than the bar shows. */
  room?: number;
}

/** A bar for text only the hub knows, on a line as tall as the text around it makes it. */
export const Word = ({ letters, room = letters }: WordProps) => (
  <span
    className="flex h-lh max-w-full items-center"
    style={{ width: `${room}ch` }}
  >
    <span
      className="skeleton h-2"
      style={{ width: `${(letters / room) * 100}%` }}
    />
  </span>
);

/** Lines of a list, a bar on each. */
export const Lines = ({
  className = "min-h-8 text-sm",
  names = FEW.slice(0, 3),
}: {
  className?: string;
  names?: readonly number[];
}) => (
  <>
    {names.map((name, index) => (
      <span
        className={`flex items-center ${className}`}
        key={name}
        style={fadeAt(index, names.length)}
      >
        <Word letters={name + 8} />
      </span>
    ))}
  </>
);

/** A `ToolSearch` that takes no text yet. */
export const SearchBox = ({ children }: { children: string }) => (
  <span className="text-muted relative max-w-65 min-w-0 flex-[1_1_9rem]">
    <SearchIcon className="absolute top-1/2 left-3 size-4 -translate-y-1/2" />
    <span className="edge flex h-8 w-full items-center overflow-hidden rounded-full pr-3 pl-8 text-sm whitespace-nowrap [--fill:var(--surface)]">
      {children}
    </span>
  </span>
);

interface TabWordsProps {
  /** Whether each tab counts what is on it. */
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
            <span
              className={`${TAB_PILL} ${key === current ? "bg-fg/8 text-fg" : "text-muted"}`}
            >
              {label}
            </span>
            {counted ? <span className="ml-1 w-[1ch]" /> : null}
          </span>
        ))}
      </div>
    </div>
  );
};

const PLACES = ["name", "state", "about", "fact"] as const;

/** One column of a table. */
export interface Column {
  /** Classes for the head and every cell, such as the ones that hide a narrow table's column. */
  className?: string;
  head: string;
  /** How long its bar is. A column without one stays empty. */
  letters?: number;
  /** Where its cells stand in a narrow `FlushTable`, as its rows mark them. */
  narrow?: (typeof PLACES)[number];
  /** How wide its cells are, in letters, so that its head stays where it is. */
  room?: number;
}

interface TableWordsProps {
  columns: readonly Column[];
  /** Whether the rows come under a day. */
  dated?: boolean;
  /** Whether each row ends in a menu. */
  menu?: boolean;
  /** Which column has each row's name, by its place. The first when left out. */
  named?: number;
  names?: readonly number[];
}

interface CellProps {
  column: Column;
  name?: number;
}

const Cell = ({ column: { letters, room }, name }: CellProps) => {
  const shown = name ?? letters;

  return shown === undefined ? (
    <span className="block" style={{ width: `${room ?? 0}ch` }} />
  ) : (
    <Word letters={shown} room={room} />
  );
};

/** The head of a table and a few of its rows, for a `FlushTable` or a `FrameTable`. */
export const TableWords = ({
  columns,
  dated = false,
  menu = false,
  named = 0,
  names = FEW,
}: TableWordsProps) => (
  <>
    <thead>
      <tr>
        {columns.map(({ className = "", head }) => (
          <th className={`text-left ${className}`} key={head} scope="col">
            {head}
          </th>
        ))}
        {menu ? <MenuHead /> : null}
      </tr>
    </thead>
    <tbody>
      {dated ? (
        <tr>
          <td className="bg-fg/4 h-8! text-sm" colSpan={columns.length}>
            <Word letters={8} />
          </td>
        </tr>
      ) : null}
      {names.map((name, index) => (
        <tr
          className={dated ? "[&>td]:h-11.25" : ""}
          key={name}
          style={fadeAt(index, names.length)}
        >
          {columns.map((column, place) => (
            <td
              className={column.className}
              data-narrow={column.narrow}
              key={column.head}
            >
              <Cell column={column} name={place === named ? name : undefined} />
            </td>
          ))}
          {menu ? (
            <MenuCell>
              <span className="block size-[1.8rem]" />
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

/** A labelled field of a form that takes no text yet, with the line under it. */
export const LineOf = ({ children, tall = false }: LineOfProps) => (
  <span className="flex flex-col gap-2 text-sm">
    <span className="text-muted">{children}</span>
    <span
      className={`edge rounded-panel [--fill:var(--surface)] ${tall ? "h-19.5" : "h-9.5"}`}
    />
    <span className="h-4" />
  </span>
);
