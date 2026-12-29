"use client";

import { useEffect } from "react";

import { PANEL } from "@/components/frame";
import { Lines, Skeleton, Word } from "@/components/skeleton-parts";
import { storagePart } from "@/components/storage-part";
import { fadeAt } from "@/lib/skeleton";

const ask = () => {
  void storagePart.ask();
};

const HALVES = ["Goes", "Stays"] as const;

const CARDS = [9, 7] as const;

/**
 * Storage before the hub has answered, and before its own code is here: the headline, and two machines
 * that fade out. It asks for that code, so nothing waits for the hub first.
 */
export const StorageSkeleton = () => {
  useEffect(ask, []);

  return (
    <div className="side:pt-2 mx-auto flex w-full max-w-256 flex-col gap-4 sm:gap-6">
      <div className="flex flex-col gap-4 sm:flex-row sm:items-center sm:justify-between sm:gap-6">
        <div className="min-w-0">
          <span className="block text-2xl">
            <Word letters={17} />
          </span>
          <span className="block min-h-10 text-sm sm:min-h-5">
            <Word letters={38} />
          </span>
        </div>
        <Skeleton className="h-11 w-full rounded-full sm:w-36" />
      </div>
      {CARDS.map((letters, index) => (
        <div
          className={`${PANEL} flex flex-col gap-4 p-4 sm:p-6`}
          key={letters}
          style={fadeAt(index, CARDS.length)}
        >
          <Word letters={letters} />
          <Skeleton className="h-3 w-full" />
          <div className="grid gap-4 sm:grid-cols-2">
            {HALVES.map((title) => (
              <div key={title}>
                <p className="text-muted pb-2 text-xs">{title}</p>
                <Lines className="min-h-14 text-sm" />
              </div>
            ))}
          </div>
        </div>
      ))}
    </div>
  );
};
