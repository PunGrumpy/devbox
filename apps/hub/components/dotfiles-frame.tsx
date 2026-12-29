import type { ReactNode } from "react";

import { PANEL } from "@/components/frame";
import { NoSuch } from "@/components/no-such";
import { Skeleton, Word } from "@/components/skeleton-parts";
import type { Route } from "@/lib/route";
import { hrefOf } from "@/lib/route";
import { fadeAt } from "@/lib/skeleton";

/** The column of the dotfiles pages, a size container for all that is in it. */
export const DOT_COLUMN =
  "@container mx-auto flex w-full max-w-256 flex-col gap-8 side:pt-2";

/** The picture of a prompt with what changes it beside it, or under it on a phone. */
export const STAGE =
  "edge rounded-frame grid min-w-0 overflow-hidden @3xl:min-h-94 @3xl:grid-cols-[minmax(0,1fr)_16.5rem]";

/**
 * What a set holds, with its machines and its versions beside it. Under it, on a phone, they wait for
 * what carries `data-coming` in it, since they would move once that has its height.
 */
export const BESIDE =
  "dot-beside grid min-w-0 items-start gap-x-12 gap-y-8 @3xl:grid-cols-[minmax(0,1fr)_16.5rem]";

export const SETS = "grid gap-4 @2xl:grid-cols-2";

export const SET_CARD =
  "edge rounded-frame relative flex min-w-0 flex-col overflow-hidden";

/** The picture on a set's card, as high whatever it shows. */
export const SET_PICTURE = "h-62 overflow-hidden";

/** What a card says of its set, under the picture. */
export const SET_FOOT =
  "border-line flex min-h-17 grow flex-wrap content-center items-center gap-x-4 gap-y-2 border-t px-4 py-3";

/** The room of one control of a prompt. */
export const PART_ROW = "flex h-9 pointer-coarse:h-11 items-center gap-3";

const CARDS = [12, 9];
const PARTS = [12, 6, 6, 7, 19, 14, 9, 15];
const LINES = [28, 9, 24, 12, 15, 27, 13];
const ROWS = [8, 11, 7];

const TerminalWords = () => (
  <span className="flex flex-col gap-1 p-8 font-mono text-xs">
    {LINES.map((letters) => (
      <Word key={letters} letters={letters} />
    ))}
  </span>
);

const Cards = ({ hasPictures }: { hasPictures: boolean }) => (
  <div className={SETS}>
    {CARDS.map((letters, index) => (
      <div
        className={SET_CARD}
        key={letters}
        style={fadeAt(index, CARDS.length)}
      >
        {hasPictures ? (
          <Skeleton className={`w-full rounded-none ${SET_PICTURE}`} />
        ) : null}
        <div className={SET_FOOT}>
          <span className="flex flex-col text-sm">
            <Word letters={letters} />
            <Word letters={18} />
          </span>
        </div>
      </div>
    ))}
  </div>
);

const Stage = () => (
  <div className={STAGE}>
    <div className="bg-fg/4 min-w-0">
      <TerminalWords />
    </div>
    <div className="border-line max-@3xl:border-t px-4 pt-3 pb-2 text-sm @3xl:border-l">
      <p className="font-heading flex h-8 items-center">Prompt</p>
      {PARTS.map((letters, index) => (
        <div className={PART_ROW} key={`${PARTS.length - index} from the end`}>
          <Word letters={letters} />
        </div>
      ))}
    </div>
  </div>
);

const RowWords = ({ names }: { names: readonly number[] }) => (
  <div className={`${PANEL} divide-line divide-y`}>
    {names.map((letters, index) => (
      <div
        className="flex min-h-12 items-center px-3 text-sm"
        key={letters}
        style={fadeAt(index, names.length)}
      >
        <Word letters={letters} />
      </div>
    ))}
  </div>
);

interface DotfilesSkeletonProps extends Omit<
  Extract<Route, { kind: "dotfiles" }>,
  "kind"
> {
  /** The head of the page, where that is known before the rest. */
  head?: ReactNode;
  /** Whether whoever reads the page reads files, and so sees pictures of them. */
  isOwner?: boolean;
}

/** The dotfiles pages before the hub said what it keeps. */
export const DotfilesSkeleton = ({
  head,
  isOwner = true,
  part,
  set,
}: DotfilesSkeletonProps) => {
  if (set === undefined) {
    return (
      <div className={DOT_COLUMN}>
        <h1 className="font-heading text-lg">Dotfiles</h1>
        <Cards hasPictures={isOwner} />
      </div>
    );
  }

  return (
    <div className={DOT_COLUMN}>
      {head ?? (
        <div className="flex min-h-12 flex-col">
          <span className="font-heading text-lg">
            <Word letters={8} />
          </span>
          <span className="text-sm">
            <Word letters={20} />
          </span>
        </div>
      )}
      {isOwner && part === undefined ? <Stage /> : null}
      <div className={BESIDE}>
        <RowWords names={ROWS} />
        <RowWords names={ROWS.slice(1)} />
      </div>
    </div>
  );
};

/** What an address that names no set of this hub shows, or one that a person did not start. */
export const NoSuchSet = ({ isNew = false }: { isNew?: boolean }) => (
  <div className={DOT_COLUMN}>
    <NoSuch
      list={{ href: hrefOf({ kind: "dotfiles" }), label: "See all dotfiles" }}
      title={isNew ? "New dotfiles" : "No such dotfiles"}
    >
      {isNew
        ? "There is nothing here that is not saved."
        : "This hub keeps no dotfiles at this address."}
    </NoSuch>
  </div>
);
