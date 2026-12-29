"use client";

import { useSyncExternalStore } from "react";
import type { ComponentType, ReactNode } from "react";

import { Retry } from "@/components/list";
import type { createPart } from "@/lib/part";

interface LaterProps<Props> {
  /** What holds its place until it is here. */
  coming: ReactNode;
  name: string;
  part: ReturnType<typeof createPart<ComponentType<Props>>>;
  props: Props;
}

/** A part of the page whose code is in a file of its own, so a page without it pays nothing for it. */
export const Later = <Props extends object>({
  coming,
  name,
  part: { again, getServerState, getState, subscribe },
  props,
}: LaterProps<Props>) => {
  const state = useSyncExternalStore(subscribe, getState, getServerState);

  if (state.kind === "there") {
    return <state.part {...props} />;
  }

  return state.kind === "failed" ? (
    <Retry
      onRetry={() => {
        void again();
      }}
    >
      {`${name} did not load.`}
    </Retry>
  ) : (
    <div aria-busy="true" inert>
      {coming}
    </div>
  );
};
