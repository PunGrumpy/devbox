import type { ComponentType, ReactNode } from "react";

import { PANEL, Section, WHOLE_LINK } from "@/components/frame";
import { TickMark } from "@/components/icons";
import { TabRow, TEXT_LINK } from "@/components/list";
import { SeverityMark } from "@/components/mark";
import { PageLink } from "@/components/page-link";
import { Clipped } from "@/components/popover";
import { SearchBox, Skeleton } from "@/components/skeleton-parts";
import {
  entryLine,
  entryName,
  isLow,
  MARKET_KINDS,
  MARKET_SHOWS,
} from "@/lib/market-ids";
import type { EntryId, MarketKind, MarketShow } from "@/lib/market-ids";
import { hrefOf } from "@/lib/route";

/** The Marketplace's column, as wide as three cards and a size container for all that is in it. */
export const MARKET_COLUMN =
  "@container mx-auto flex w-full max-w-272 flex-col side:pt-2";

export const MARKET_SEARCH = "Search the Marketplace";

/** What a card says of how this hub stands with its entry, or null where nobody added it. */
export interface CardMark {
  readonly isWell: boolean;
  readonly text: string;
}

type TileOf = ComponentType<{ id: EntryId; size: number }>;

const GreyTile: TileOf = ({ size }) => (
  <span
    className="bg-fg/8 shrink-0 rounded-(--radius-icon)"
    style={{ height: size, width: size }}
  />
);

const showHref = (show: MarketShow) =>
  hrefOf(
    show === "all" ? { kind: "marketplace" } : { kind: "marketplace", show }
  );

interface HeadProps {
  /** The page's search, in its own place at the title's right. */
  children: ReactNode;
  /** How many entries this hub has, or null while the page does not know. */
  count: number | null;
  /** Whether one of them waits for a person. */
  hasNeeds: boolean;
  /** What the list shows, or null while it shows what a search found. */
  show: MarketShow | null;
}

/** The Marketplace's title, its search, and one row of what it can show, each at an address. */
export const MarketHead = ({ children, count, hasNeeds, show }: HeadProps) => (
  <div className="flex flex-col gap-3">
    <div className="flex flex-wrap items-center gap-x-4 gap-y-3">
      <h1 className="font-heading flex-1 text-lg">Marketplace</h1>
      <div className="flex flex-[0_1_16.25rem] @max-sm:flex-[1_0_100%] @max-sm:*:max-w-none">
        {children}
      </div>
    </div>
    <TabRow
      bare
      current={show ?? ""}
      label="Show"
      tabs={MARKET_SHOWS.map(({ key, label }) => ({
        key,
        href: showHref(key),
        label:
          key === "installed" ? (
            <>
              {label}{" "}
              <span className="text-muted min-w-[2ch] tabular-nums">
                {count}
              </span>
            </>
          ) : (
            label
          ),
        mark:
          key === "installed" && hasNeeds ? (
            <>
              <SeverityMark severity="warning" />
              <span className="sr-only">, something needs you</span>
            </>
          ) : undefined,
      }))}
    />
  </div>
);

const Mark = ({ mark: { isWell, text } }: { mark: CardMark }) => (
  <span
    className={`flex items-center gap-1 text-xs ${isWell ? "text-muted" : ""}`}
  >
    {isWell ? (
      <TickMark className="size-3 shrink-0" />
    ) : (
      <SeverityMark severity="warning" />
    )}
    <Clipped className={isWell ? "@max-2xl:sr-only" : ""} under="li">
      {text}
    </Clipped>
  </span>
);

const CARDS = `${PANEL} divide-line divide-y overflow-hidden @2xl:grid @2xl:grid-cols-2 @2xl:divide-y-0 @2xl:overflow-visible @2xl:border-0 @2xl:[--fill:transparent] @4xl:grid-cols-3`;

const ROW =
  "group hover:bg-fg/4 relative flex min-h-16 min-w-0 items-center gap-3 p-3 transition-[background-color,border-color] duration-(--speed-quick)";

const HIGH_CARD =
  "@2xl:rounded-panel @2xl:hover:bg-surface @2xl:border-line @2xl:hover:border-muted @2xl:flex-col @2xl:items-stretch @2xl:gap-4 @2xl:border @2xl:p-4";

const LOW_CARD = "@2xl:rounded-panel";

interface CardProps {
  id: EntryId;
  low: boolean;
  mark: CardMark | null;
  tile: TileOf;
}

const Card = ({ id, low, mark, tile: Tile }: CardProps) => (
  <li className={`${ROW} ${low ? LOW_CARD : HIGH_CARD}`}>
    <Tile id={id} size={40} />
    <div className="flex min-w-0 flex-1 flex-col text-sm">
      <h3 className="font-heading">
        <PageLink
          className={WHOLE_LINK}
          href={hrefOf({ entry: id, kind: "marketplace" })}
        >
          {entryName(id)}
        </PageLink>
      </h3>
      <p className="text-muted">{entryLine(id)}</p>
    </div>
    {mark === null ? null : (
      <span
        className={`max-w-32 shrink-0 ${low ? "" : "@2xl:absolute @2xl:top-4 @2xl:right-4 @2xl:max-w-1/2"}`}
      >
        <Mark mark={mark} />
      </span>
    )}
  </li>
);

interface CardsProps {
  ids: readonly EntryId[];
  /** Whether the cards are the low ones, with the words beside the mark. */
  low: boolean;
  /** How this hub stands with each, or nothing while the page does not know. */
  markOf?: (id: EntryId) => CardMark | null;
  tile?: TileOf;
}

const NO_MARK = () => null;

/** Entries as cards, three in a row where there is room, and as rows of one list on a phone. */
export const Cards = ({
  ids,
  low,
  markOf = NO_MARK,
  tile = GreyTile,
}: CardsProps) => (
  <ul
    className={`${CARDS} ${low ? "@2xl:gap-x-3 @2xl:gap-y-1" : "@2xl:gap-3"}`}
  >
    {ids.map((id) => (
      <Card id={id} key={id} low={low} mark={markOf(id)} tile={tile} />
    ))}
  </ul>
);

type Known = Pick<CardsProps, "markOf" | "tile">;

const FEW = 6;

/** Every kind under its title, with the first few of each and a way to the rest. */
export const Kinds = (known: Known) =>
  MARKET_KINDS.map(({ entries, id, title }) => (
    <Section
      action={
        entries.length > FEW ? (
          <PageLink
            aria-label={`All ${entries.length} under ${title}`}
            className={`${TEXT_LINK} text-muted text-sm`}
            href={showHref(id)}
          >
            {`All ${entries.length}`}
          </PageLink>
        ) : undefined
      }
      key={id}
      title={title}
    >
      <Cards {...known} ids={entries.slice(0, FEW)} low={isLow(id)} />
    </Section>
  ));

/** One kind, whole. */
export const OneKind = ({ kind, ...known }: Known & { kind: MarketKind }) => (
  <Cards
    {...known}
    ids={MARKET_KINDS.find(({ id }) => id === kind)?.entries ?? []}
    low={isLow(kind)}
  />
);

/** Where the two large pictures stand, one beside the other where there is room. */
export const FIRST_GRID =
  "grid gap-4 @2xl:grid-cols-2 @4xl:grid-cols-[minmax(0,2fr)_minmax(0,1fr)]";

/** One of them: a card of one height, whatever is in it. */
export const FIRST_CARD =
  "edge rounded-frame relative flex h-80 min-w-0 flex-col overflow-hidden @4xl:h-105";

/** One of the two large pictures, before the page knows whose. */
export const FirstWaiting = () => (
  <div className={FIRST_CARD}>
    <Skeleton className="w-full flex-1 rounded-none" />
    <div className="border-line flex items-center gap-3 border-t p-4">
      <Skeleton className="size-10 rounded-(--radius-icon)" />
      <span className="flex h-10 items-center">
        <Skeleton className="h-2 w-32" />
      </span>
    </div>
  </div>
);

/** One entry this hub has, or something it needs, on a line of its own. */
export const INSTALLED_ROW =
  "relative grid min-h-14 grid-cols-[auto_minmax(0,1fr)_auto] items-center gap-x-4 gap-y-1 px-4 py-3 text-sm @2xl:grid-cols-[auto_minmax(0,2fr)_minmax(0,3fr)_minmax(9rem,auto)]";

const INSTALLED_LETTERS = [11, 7, 9, 5, 8, 4];

/** The rows of what this hub has, before it said. */
export const InstalledWords = () => (
  <ul className={`${PANEL} divide-line divide-y`}>
    {INSTALLED_LETTERS.map((letters, index) => (
      <li
        className={INSTALLED_ROW}
        key={letters}
        style={{ opacity: 1 - index / INSTALLED_LETTERS.length }}
      >
        <Skeleton className="size-8 rounded-(--radius-icon)" />
        <span className="skeleton h-2" style={{ width: `${letters}ch` }} />
      </li>
    ))}
  </ul>
);

const ListBody = ({ show }: { show: MarketShow }) => {
  if (show === "installed") {
    return <InstalledWords />;
  }

  return show === "all" ? (
    <>
      <div className={FIRST_GRID}>
        <FirstWaiting />
        <FirstWaiting />
      </div>
      <Kinds />
    </>
  ) : (
    <OneKind kind={show} />
  );
};

const FACTS = [9, 14, 8, 12];

/** An entry's page: its head, then the main column with what is true of it beside that. */
export const ENTRY_COLUMNS =
  "grid items-start gap-x-12 gap-y-8 @4xl:grid-cols-[minmax(0,1fr)_15rem]";

/** The head of an entry's page: its tile, its name over what it does, and what can be done. */
export const EntryHead = ({
  acts,
  id,
  said,
  tile: Tile = GreyTile,
}: {
  acts?: ReactNode;
  id: EntryId;
  said: ReactNode;
  tile?: TileOf;
}) => (
  <header className="flex flex-wrap items-center gap-x-4 gap-y-4">
    <Tile id={id} size={56} />
    <div className="min-w-0 flex-[1_1_0]">
      <h1 className="font-heading text-lg">{entryName(id)}</h1>
      <div className="text-muted min-h-10 text-sm @md:min-h-5">{said}</div>
    </div>
    <div className="flex min-h-9 items-center gap-2 empty:hidden @max-md:basis-full @max-md:*:flex-1">
      {acts}
    </div>
  </header>
);

/** The height of the picture on an entry's page. */
export const ENTRY_PICTURE = "h-64 @xl:h-96";

const EntryBody = ({ id }: { id: EntryId }) => (
  <>
    <EntryHead
      id={id}
      said={
        <span className="flex h-5 items-center">
          <Skeleton className="h-2 w-48" />
        </span>
      }
    />
    <div className={ENTRY_COLUMNS}>
      <Skeleton className={`rounded-frame w-full ${ENTRY_PICTURE}`} />
      <div className="flex flex-col gap-6 @max-4xl:hidden">
        {FACTS.map((letters) => (
          <span
            className="skeleton h-2"
            key={letters}
            style={{ width: `${letters}ch` }}
          />
        ))}
      </div>
    </div>
  </>
);

interface MarketSkeletonProps {
  entry?: EntryId | undefined;
  show?: MarketShow | undefined;
}

/**
 * The Marketplace before it has come. It is laid out by the page's own parts, and the names and
 * what each entry does are known without the hub, so nothing moves once the rest arrives.
 */
export const MarketSkeleton = ({
  entry,
  show = "all",
}: MarketSkeletonProps) => (
  <div className={`${MARKET_COLUMN} gap-8`}>
    {entry === undefined ? (
      <>
        <MarketHead count={null} hasNeeds={false} show={show}>
          <SearchBox>{MARKET_SEARCH}</SearchBox>
        </MarketHead>
        <ListBody show={show} />
      </>
    ) : (
      <EntryBody id={entry} />
    )}
  </div>
);
