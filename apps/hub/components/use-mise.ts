import { useSyncExternalStore } from "react";

import { hub } from "@/components/has-hub";
import { miseTools } from "@/lib/mise-tools";
import type { MiseTools } from "@/lib/mise-tools";
import type { createPart } from "@/lib/part";

let made: ReturnType<typeof createPart<MiseTools>> | null = null;

const misePart = () => {
  made ??= hub().createPart(async () => {
    const { default: list } = await import("@/registry/tools.json");

    return miseTools(list);
  });

  return made;
};

/** The tools mise knows, which come in a file of their own once Add opens. */
export const useMise = () => {
  const { again, getServerState, getState, subscribe } = misePart();
  const state = useSyncExternalStore(subscribe, getState, getServerState);

  return {
    again,
    isComing: state.kind === "coming",
    isFailed: state.kind === "failed",
    mise: state.kind === "there" ? state.part : null,
  };
};
