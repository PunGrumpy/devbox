import { useAsyncOptions } from "@ui-sdk/react/async-options";
import { useEffect, useMemo, useState, useSyncExternalStore } from "react";

import { hub } from "@/components/has-hub";
import { askLists } from "@/components/skill-lists";
import { listsIn } from "@/lib/add-fleet";
import type { ToldLists } from "@/lib/add-fleet";
import type { FoundSkill } from "@/lib/skill-search";
import {
  SEARCH_CHARS,
  SEARCH_PAUSE_MS,
  SearchFailedError,
} from "@/lib/skill-search";

const NO_LISTS: ToldLists = new Map();

const NONE: readonly FoundSkill[] = [];

const doNothing = () => null;

const stay = () => doNothing;

/**
 * The lists of skills the hub keeps of every machine, asked for once by the name of one, `name`, or
 * not at all where that is null.
 */
export const useAddLists = (name: string | null) => {
  const { createListStore, markSignedOut } = hub();

  const store = useMemo(
    () =>
      createListStore(async () => await askLists(name ?? ""), markSignedOut),
    [createListStore, markSignedOut, name]
  );

  const { rows, why } = useSyncExternalStore(
    name === null ? stay : store.subscribe,
    store.getState,
    store.getServerState
  );

  const lists = useMemo(
    () => (rows === null || name === null ? NO_LISTS : listsIn(name, rows)),
    [name, rows]
  );

  return {
    lists,
    again: store.refresh,
    isComing: name !== null && rows === null && why === null,
    isFailed: rows === null && why !== null,
  };
};

const SLOW_MS = 4000;

const useIsSlow = (isWaiting: boolean) => {
  const [isSlow, setIsSlow] = useState(false);

  useEffect(() => {
    if (!isWaiting) {
      return doNothing;
    }

    const timer = setTimeout(() => {
      setIsSlow(true);
    }, SLOW_MS);

    return () => {
      clearTimeout(timer);
      setIsSlow(false);
    };
  }, [isWaiting]);

  return isWaiting && isSlow;
};

/** How the question to skills.sh goes. */
export type SearchPhase =
  | "answered"
  | "down"
  | "idle"
  | "searching"
  | "signed-out"
  | "slow";

/** What skills.sh has for `query`, and how the question goes. An answer to other words is none. */
export const useSkillSearch = (query: string) => {
  const search = useAsyncOptions(hub().askSkills, {
    debounce: SEARCH_PAUSE_MS,
    minLength: SEARCH_CHARS.min,
  });

  const isAsked = query.trim().length >= SEARCH_CHARS.min;
  const isCurrent = search.query.trim() === query.trim();
  const isAnswered = isAsked && isCurrent && search.status === "idle";
  const isFailed = isAsked && isCurrent && search.status === "error";
  const isSlow = useIsSlow(isAsked && !isAnswered && !isFailed);

  const phase: () => SearchPhase = () => {
    if (!isAsked) {
      return "idle";
    }

    if (isFailed) {
      return search.error instanceof SearchFailedError && search.error.signedOut
        ? "signed-out"
        : "down";
    }

    if (isAnswered) {
      return "answered";
    }

    return isSlow ? "slow" : "searching";
  };

  return {
    ask: search.setQuery,
    found: isAnswered ? search.items : NONE,
    phase: phase(),
  };
};
