"use client";

import { useSyncExternalStore } from "react";

import { Retry } from "@/components/list";
import { MARKET_COLUMN, MarketSkeleton } from "@/components/market-list";
import type { MarketPage } from "@/components/market-page";
import { createPart } from "@/lib/part";

const page = createPart(async () => await import("@/components/market-page"));

/**
 * The Marketplace, or one entry of it. Its catalogue, its pictures and its brands' colours come in a
 * file of their own, so a visitor of any other page pays nothing for them.
 */
export const Marketplace = (props: Parameters<typeof MarketPage>[0]) => {
  const state = useSyncExternalStore(
    page.subscribe,
    page.getState,
    page.getServerState
  );

  if (state.kind === "failed") {
    return (
      <div className={MARKET_COLUMN}>
        <Retry
          onRetry={() => {
            void page.again();
          }}
        >
          The Marketplace did not load.
        </Retry>
      </div>
    );
  }

  return state.kind === "there" ? (
    <state.part.MarketPage {...props} />
  ) : (
    <div aria-busy="true" inert>
      <MarketSkeleton {...props.route} />
    </div>
  );
};
