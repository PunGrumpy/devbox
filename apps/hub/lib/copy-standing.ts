import { cannotTake, restartsFor } from "@/lib/copy-setup";
import type { NoCopy, SetupCopy } from "@/lib/copy-setup";
import { isCopying } from "@/lib/copying";
import type { Copying } from "@/lib/copying";
import type { Machine } from "@/lib/machines";

/**
 * What a person can do about a copy now, which one place decides for the whole page.
 *
 * - `blocked`: the machine takes none, for the reason `why`.
 * - `busy`: it is setting itself up, and takes one after that.
 * - `going`: a copy runs. `hasMore` says that it goes in parts, and that the page has more to ask for.
 * - `reporting`: it ended well, and the machine has not said yet what it has now.
 * - `settled`: there is nothing that a copy brings.
 * - `ready`: a press starts one. `restarts` names what it installs that ends the agent sessions open
 *   there, `isAgain` says that the last one stopped, and `waits` that it stopped before it would have
 *   ended them, for a person to say yes.
 */
export type CopyStanding =
  | { readonly kind: "blocked"; readonly why: Exclude<NoCopy, "busy"> }
  | { readonly kind: "busy" }
  | { readonly hasMore: boolean; readonly kind: "going" }
  | { readonly kind: "reporting" }
  | { readonly kind: "settled" }
  | {
      readonly isAgain: boolean;
      readonly kind: "ready";
      readonly restarts: readonly string[];
      readonly waits: boolean;
    };

/** How the page stands with `copy` to `to`, where `copying` is what it knows of a run. */
export const standingOf = (
  copy: SetupCopy,
  to: Machine,
  copying: Copying | null
) => {
  if (isCopying(copying)) {
    return { hasMore: copying.hasMore, kind: "going" } satisfies CopyStanding;
  }

  if (copying?.phase === "done") {
    return { kind: "reporting" } satisfies CopyStanding;
  }

  const why = cannotTake(to);

  if (why !== null && why !== "busy") {
    return { kind: "blocked", why } satisfies CopyStanding;
  }

  if (copy.verdict !== "differs") {
    return { kind: "settled" } satisfies CopyStanding;
  }

  if (why === "busy") {
    return { kind: "busy" } satisfies CopyStanding;
  }

  return {
    isAgain: copying?.phase === "refused" || copying?.phase === "stopped",
    kind: "ready",
    restarts: restartsFor(copy, to),
    waits: copying?.phase === "stopped" && copying.waits,
  } satisfies CopyStanding;
};
