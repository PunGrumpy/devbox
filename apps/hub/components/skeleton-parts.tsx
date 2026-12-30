import { SearchIcon } from "@/components/icons";

/** A grey block, for what is not text. `className` gives its size. */
export const Skeleton = ({ className }: { className: string }) => (
  <span className={`skeleton block shrink-0 ${className}`} />
);

/** A bar for text only the hub knows, on a line as tall as the text around it makes it. */
export const Word = ({ letters }: { letters: number }) => (
  <span
    className="flex h-lh max-w-full items-center"
    style={{ width: `${letters}ch` }}
  >
    <span className="skeleton h-2 w-full" />
  </span>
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
