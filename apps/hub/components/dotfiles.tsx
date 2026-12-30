"use client";

import { useSyncExternalStore } from "react";

import { Coming } from "@/components/bones";
import type { DotfilesPage } from "@/components/dotfiles-page";
import { DotColumn } from "@/components/dotfiles-tab";
import { Retry } from "@/components/list";
import { createPart } from "@/lib/part";

const page = createPart(async () => await import("@/components/dotfiles-page"));

/**
 * The files of a setup. What draws a prompt, and the editor, come in a file of their own, so a visitor
 * of any other page pays nothing for them.
 */
export const Dotfiles = (props: Parameters<typeof DotfilesPage>[0]) => {
  const state = useSyncExternalStore(
    page.subscribe,
    page.getState,
    page.getServerState
  );

  if (state.kind === "failed") {
    return (
      <DotColumn>
        <Retry
          onRetry={() => {
            void page.again();
          }}
        >
          The files did not load.
        </Retry>
      </DotColumn>
    );
  }

  return state.kind === "there" ? (
    <state.part.DotfilesPage {...props} />
  ) : (
    <Coming what="these files" />
  );
};
