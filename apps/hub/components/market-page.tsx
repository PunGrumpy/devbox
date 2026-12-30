"use client";

import { useMemo, useSyncExternalStore } from "react";

import { WHOLE_LINK } from "@/components/frame";
import { useHubSettings } from "@/components/hub-settings";
import { NoneShown, ToolSearch } from "@/components/list";
import { useNoticePlaces } from "@/components/looks";
import { EntryWaiting, MarketEntry } from "@/components/market-entry";
import { Installed } from "@/components/market-installed";
import {
  Cards,
  FIRST_CARD,
  FIRST_GRID,
  FirstWaiting,
  InstalledWords,
  Kinds,
  MARKET_COLUMN,
  MARKET_SEARCH,
  MarketHead,
  OneKind,
} from "@/components/market-list";
import { EntryPicture } from "@/components/market-pictures";
import { EntryTile } from "@/components/market-tile";
import { PageLink } from "@/components/page-link";
import { Refresh } from "@/components/pages";
import { agentTokensStore } from "@/lib/agent-tokens-store";
import { useKeptWords } from "@/lib/kept";
import type { Look } from "@/lib/look";
import type { Snapshot } from "@/lib/machines";
import { entryName } from "@/lib/market-ids";
import type { EntryId, MarketShow } from "@/lib/market-ids";
import {
  cardMark,
  firstShown,
  isComing,
  ownMachines,
  standingsOf,
} from "@/lib/market-standing";
import type { FirstShown, Known } from "@/lib/market-standing";
import { entriesFound, entryOf } from "@/lib/marketplace";
import { noticePlacesStore } from "@/lib/notice-places-store";
import { hrefOf } from "@/lib/route";
import type { Route } from "@/lib/route";

const useKnown = (snapshot: Snapshot, looks: readonly Look[]) => {
  const { canSave, places, why } = useNoticePlaces(snapshot.generatedAt);
  const { answer } = useHubSettings();

  const tokens = useSyncExternalStore(
    agentTokensStore.subscribe,
    agentTokensStore.getState,
    agentTokensStore.getServerState
  );

  const settings = answer.kind === "read" ? answer.settings : null;
  const told = answer.kind === "asked" ? null : places;

  const known = useMemo(
    () =>
      ({
        places: told,
        tokens: tokens.rows,
        looks,
        settings,
        snapshot,
      }) satisfies Known,
    [looks, settings, snapshot, told, tokens.rows]
  );

  const isAsking = [
    answer.kind === "asked",
    places === null && why === null,
    tokens.rows === null && tokens.why === null,
  ].some(Boolean);

  const whyNoTokens = tokens.rows === null ? tokens.why : null;

  return {
    canSave,
    known,
    settings,
    isWaiting: isAsking,
    why: (places === null ? why : null) ?? whyNoTokens,
  };
};

const handleRetry = async () => {
  await Promise.all([noticePlacesStore.refresh(), agentTokensStore.refresh()]);
};

const NotSaid = ({ why }: { why: string }) => (
  <div className="flex flex-col items-start gap-3" role="alert">
    <p className="text-muted text-sm">{why}</p>
    <Refresh label="Try again" onRefresh={handleRetry} />
  </div>
);

const First = ({ id }: { id: EntryId }) => (
  <article
    className={`${FIRST_CARD} transition-[border-color] duration-(--speed-quick) hover:[--edge-line:var(--muted)]`}
  >
    <div className="min-h-0 flex-1">
      <EntryPicture id={id} />
    </div>
    <div className="border-line flex items-center gap-3 border-t p-4">
      <EntryTile id={id} size={40} />
      <div className="min-w-0 text-sm">
        <h2 className="font-heading">
          <PageLink
            className={WHOLE_LINK}
            href={hrefOf({ entry: id, kind: "marketplace" })}
          >
            {entryName(id)}
          </PageLink>
        </h2>
        <p className="text-muted">{entryOf(id).say}</p>
      </div>
    </div>
  </article>
);

const FirstTwo = ({ shown }: { shown: readonly FirstShown[] }) => {
  const known = shown.filter((id) => id !== null);
  const waiting = shown.length - known.length;

  return shown.length === 0 ? null : (
    <div className={FIRST_GRID}>
      {known.map((id) => (
        <First id={id} key={id} />
      ))}
      {waiting > 1 ? <FirstWaiting /> : null}
      {waiting > 0 ? <FirstWaiting /> : null}
    </div>
  );
};

interface MarketPageProps {
  looks: readonly Look[];
  now: number;
  route: Extract<Route, { kind: "marketplace" }>;
  snapshot: Snapshot;
}

/** The Marketplace at one of its addresses: all it has, one filter of that, or one entry. */
export const MarketPage = ({
  looks,
  now,
  route,
  snapshot,
}: MarketPageProps) => {
  const { entry } = route;
  const show: MarketShow = route.show ?? "all";

  const { canSave, isWaiting, known, settings, why } = useKnown(
    snapshot,
    looks
  );

  const standings = useMemo(() => standingsOf(known), [known]);
  const [query, setQuery] = useKeptWords("search", "");
  const machines = ownMachines(snapshot.machines);

  const markOf = (id: EntryId) => {
    const standing = standings.get(id);

    return standing === undefined ? null : cardMark(standing, machines.length);
  };

  const notSaid = why === null ? null : <NotSaid why={why} />;
  const standing = entry === undefined ? undefined : standings.get(entry);

  if (entry !== undefined && standing !== undefined) {
    return isWaiting && isComing(entry, known) ? (
      <EntryWaiting id={entry} />
    ) : (
      <MarketEntry
        canSave={canSave}
        id={entry}
        key={entry}
        known={known}
        markOf={markOf}
        notSaid={notSaid}
        now={now}
        settings={settings}
        snapshot={snapshot}
        standing={standing}
      />
    );
  }

  const all = [...standings.values()];
  const drawn = { markOf, tile: EntryTile };

  const body = () => {
    if (query.trim() !== "") {
      const found = entriesFound(query);

      return found.length === 0 ? (
        <NoneShown
          onClear={() => {
            setQuery("");
          }}
          query={query}
          searched="name, maker or kind"
        >
          {null}
        </NoneShown>
      ) : (
        <Cards {...drawn} ids={found} low />
      );
    }

    if (show === "installed") {
      return isWaiting ? (
        <div aria-busy="true" inert>
          <InstalledWords />
        </div>
      ) : (
        <>
          <Installed machines={machines} now={now} standings={all} />
          {notSaid}
        </>
      );
    }

    return show === "all" ? (
      <>
        <FirstTwo shown={firstShown(known, standings, isWaiting)} />
        <Kinds {...drawn} />
      </>
    ) : (
      <OneKind {...drawn} kind={show} />
    );
  };

  return (
    <>
      <MarketHead
        count={isWaiting ? null : all.filter(({ isIn }) => isIn).length}
        hasNeeds={all.some(({ needs }) => needs.length > 0)}
        show={query.trim() === "" ? show : null}
      >
        <ToolSearch label={MARKET_SEARCH} onChange={setQuery} value={query} />
      </MarketHead>
      <div className={`${MARKET_COLUMN} gap-8`}>{body()}</div>
    </>
  );
};
