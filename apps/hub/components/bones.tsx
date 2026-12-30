"use client";

import {
  useEffect,
  useLayoutEffect,
  useRef,
  useState,
  useSyncExternalStore,
} from "react";

import { Retry } from "@/components/list";
import { putBones } from "@/lib/bones";
import type { Part } from "@/lib/bones";
import { useTab } from "@/lib/files-tab";
import { hrefOf, router } from "@/lib/route";

const SLOW_MS = 8000;
const NOTHING = "";

const getServerRoute = () => null;

/**
 * The page at the address as grey blocks, each the size of the real thing. The build draws them from
 * the page itself (`bones/`), so the two cannot come to differ.
 */
export const Bones = ({ part = "all" }: { part?: Part }) => {
  const place = useRef<HTMLDivElement>(null);

  const route = useSyncExternalStore(
    router.subscribe,
    router.getRoute,
    getServerRoute
  );

  const path = route === null ? null : hrefOf(route).replace(/^#\/?/u, "");

  useLayoutEffect(() => {
    if (place.current !== null && path !== null) {
      void putBones(place.current, path, part);
    }
  }, [part, path]);

  return (
    <div className="bones">
      <div
        className={part === "all" ? undefined : "flex flex-col gap-4"}
        data-bones=""
        ref={place}
        suppressHydrationWarning
      >
        {NOTHING}
      </div>
      <span className="bones-light" />
    </div>
  );
};

interface ComingProps {
  /** The page's title, where its bar has it as the name of a step and no more. */
  title?: string;
  /** What the hub was asked for, such as `its projects`. */
  what: string;
}

/** The page's own part while the hub sends what it needs: its blocks, and after a while a way out. */
export const Coming = ({ title, what }: ComingProps) => {
  const isInTab = useTab() !== null;
  const [isSlow, setIsSlow] = useState(false);

  useEffect(() => {
    const slow = setTimeout(setIsSlow, SLOW_MS, true);

    return () => {
      clearTimeout(slow);
    };
  }, []);

  return (
    <div aria-busy="true" className="relative">
      {title === undefined ? null : <h1 className="sr-only">{title}</h1>}
      <div inert>
        <Bones part={isInTab ? "under the tabs" : "under the bar"} />
      </div>
      <output className="absolute inset-x-0 top-0">
        {isSlow ? (
          <Retry
            onRetry={() => {
              window.location.reload();
            }}
          >
            {`The hub has not sent ${what} yet.`}
          </Retry>
        ) : (
          <span className="sr-only">{`Asking the hub for ${what}.`}</span>
        )}
      </output>
    </div>
  );
};
