import { useEffect, useSyncExternalStore } from "react";

import {
  ACCOUNT_CARD,
  ACCOUNT_CARDS,
  AccountsBox,
} from "@/components/accounts";
import { IconTile } from "@/components/brand";
import { factoryPart } from "@/components/factory-part";
import { CARD } from "@/components/frame";
import { Skeleton, Word } from "@/components/skeleton-parts";
import { floorPreference } from "@/lib/factory-view";
import { FEW, fadeAt } from "@/lib/skeleton";

const LIMITS = ["session", "weekly"];

/** The accounts that have not come, `count` cards of them. */
export const AccountWords = ({ count }: { count: number }) => (
  <AccountsBox>
    <div className={ACCOUNT_CARDS}>
      {Array.from({ length: count }, (_, index) => (
        <div className={ACCOUNT_CARD} key={index}>
          <span className="flex items-center gap-2 text-sm">
            <Skeleton className="size-4" />
            <Word letters={8} />
          </span>
          {LIMITS.map((limit) => (
            <span
              className="grid grid-cols-[3.25rem_minmax(0,1fr)_4ch_5rem] gap-2 text-xs"
              key={limit}
            >
              <Word letters={6} />
              <span className="flex items-center">
                <span className="skeleton h-1 w-full" />
              </span>
            </span>
          ))}
        </div>
      ))}
    </div>
  </AccountsBox>
);

const Head = ({ children }: { children: string }) => (
  <p className="font-heading mb-2 flex min-h-8 items-center text-sm">
    {children}
  </p>
);

const FLOOR_ROOM = { flex: "4 1 32.5rem", minHeight: "28rem" };

/**
 * The Factory page before the hub answers, and before its own code is here: the card, a few rows, and
 * the floor where the page draws it. It asks for that code, so nothing waits for the hub first.
 */
export const FactorySkeleton = () => {
  const floor = useSyncExternalStore(
    floorPreference.subscribe,
    floorPreference.get,
    floorPreference.getServer
  );

  useEffect(() => {
    void factoryPart.ask();
  }, []);

  return (
    <div className="flex flex-wrap gap-6">
      <div
        className="flex min-w-0 flex-col gap-6"
        style={{ flex: "1 1 21rem" }}
      >
        <div>
          <Head>Needs you</Head>
          <div className="border-line rounded-frame flex flex-col gap-2 border p-6">
            <Word letters={14} />
            <span className="text-lg">
              <Word letters={18} />
            </span>
            <Word letters={24} />
            <span className="h-32" />
          </div>
        </div>
        <div>
          <Head>Work</Head>
          <div className={`divide-line divide-y ${CARD}`}>
            {FEW.map((name, index) => (
              <div
                className="flex min-h-14 items-center gap-3 px-3"
                key={name}
                style={fadeAt(index, FEW.length)}
              >
                <IconTile>
                  <Skeleton className="size-4" />
                </IconTile>
                <span className="min-w-0 flex-1 text-sm">
                  <Word letters={name + 14} />
                </span>
              </div>
            ))}
          </div>
        </div>
      </div>
      {floor === "hidden" ? null : (
        <div className="flex min-w-0 flex-col" style={FLOOR_ROOM}>
          <Head>Floor</Head>
          <div className="border-line rounded-panel flex-1 border" />
        </div>
      )}
    </div>
  );
};
