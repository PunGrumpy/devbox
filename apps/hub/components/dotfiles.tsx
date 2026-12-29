"use client";

import { useSyncExternalStore } from "react";

import { DOT_COLUMN, DotfilesSkeleton } from "@/components/dotfiles-frame";
import type { DotfilesPage } from "@/components/dotfiles-page";
import { Retry } from "@/components/list";
import { useMay } from "@/lib/my-role";
import { createPart } from "@/lib/part";

const page = createPart(async () => await import("@/components/dotfiles-page"));

/**
 * The dotfiles this hub keeps, or one set of them. What draws a prompt, and the editor, come in a file
 * of their own, so a visitor of any other page pays nothing for them.
 */
export const Dotfiles = (props: Parameters<typeof DotfilesPage>[0]) => {
  const may = useMay();

  const state = useSyncExternalStore(
    page.subscribe,
    page.getState,
    page.getServerState
  );

  if (state.kind === "failed") {
    return (
      <div className={DOT_COLUMN}>
        <Retry
          onRetry={() => {
            void page.again();
          }}
        >
          The dotfiles page did not load.
        </Retry>
      </div>
    );
  }

  return state.kind === "there" ? (
    <state.part.DotfilesPage {...props} />
  ) : (
    <div aria-busy="true" inert>
      <DotfilesSkeleton {...props.route} isOwner={may("read-dotfiles")} />
    </div>
  );
};
