"use client";

import {
  useEffect,
  useLayoutEffect,
  useMemo,
  useSyncExternalStore,
} from "react";
import type { ComponentProps, PropsWithChildren } from "react";

import { SidebarIcon } from "@/components/icons";
import { Tip } from "@/components/tip";
import { useListed } from "@/components/use-listed";
import { needCount } from "@/lib/agents";
import { FOLD_KEY } from "@/lib/chords";
import type { Snapshot } from "@/lib/machines";
import { waitsOf } from "@/lib/nav";
import { keepFocus } from "@/lib/page-focus";
import type { Route } from "@/lib/route";
import {
  isFolded,
  isOver,
  isShown,
  isStill,
  mouseOn,
  sidebar,
  toggleSide,
} from "@/lib/side";
import type { Side } from "@/lib/side";

/** A round 28 px button that holds one glyph, as the two at the head of Linear's sidebar are. */
export const ROUND =
  "text-muted hover:text-fg hover:bg-fg/4 active:bg-fg/8 focus-visible:text-fg size-7 shrink-0 cursor-pointer place-items-center rounded-full";

const FoldButton = ({ className = "", ...props }: ComponentProps<"button">) => (
  <button
    aria-keyshortcuts={FOLD_KEY}
    className={`${ROUND} ${className}`}
    type="button"
    {...props}
  />
);

/** Folds the sidebar away or brings it back, as the `[` key does. A touch screen has neither: its sidebar stays. */
export const SideToggle = () => {
  const folded = useSyncExternalStore(sidebar.subscribe, isFolded, () => false);

  const label = folded ? "Show sidebar" : "Hide sidebar";

  return (
    <Tip keys={[FOLD_KEY]} label={label}>
      <FoldButton
        aria-label={label}
        className="hidden pointer-fine:grid"
        onClick={toggleSide}
      >
        <SidebarIcon className="size-4" />
      </FoldButton>
    </Tip>
  );
};

const FACTORY = { kind: "agents", machine: null } satisfies Route;

const ON_BUTTON = mouseOn("button");
const ON_EDGE = mouseOn("edge");

interface SideOpenerProps extends Pick<Snapshot, "machines"> {
  looks: number;
  route: Route;
  /** How many of `looks` need the person now. */
  urgent: number;
}

/**
 * The button in the top bar that brings a folded sidebar back. A mouse that rests on it has the
 * sidebar slide over the page. A dot says that something in there waits, in red when that needs the
 * person now, and the button's name says what. Agents wait in the Factory's row, so they say nothing
 * here while that row is taken out.
 */
export const SideOpener = ({
  looks,
  machines,
  route,
  urgent,
}: SideOpenerProps) => {
  const waiting = useMemo(() => needCount({ machines }), [machines]);
  const agents = useListed(route)(FACTORY) ? waiting : 0;
  const { isUrgent, waits } = waitsOf({ agents, looks, urgent });

  const label = ["Show sidebar", ...waits].join(", ");

  return (
    <Tip keys={[FOLD_KEY]} label={label} side="right">
      <FoldButton
        {...ON_BUTTON}
        aria-label={label}
        className="pointer-fine:side:group-data-[side=folded]/shell:grid relative -ml-2 hidden"
        onClick={toggleSide}
      >
        <SidebarIcon className="size-4" />
        {waits.length === 0 ? null : (
          <span
            className={`absolute top-1 right-1 size-1.5 rounded-full [outline:2px_solid_var(--page)] ${isUrgent ? "bg-destructive" : "bg-muted"}`}
          />
        )}
      </FoldButton>
    </Tip>
  );
};

/**
 * The window's left edge while the sidebar is folded. A mouse that rests on it has the sidebar
 * slide back over the page, and one that only passes brings nothing. It dims the page under it too,
 * and reaches as far as the sidebar will while that is on its way.
 */
export const SideEdge = () => (
  <div aria-hidden="true" className="side-edge" {...ON_EDGE} />
);

const FOLDS = "(width >= 60rem) and (pointer: fine)";

const onVisibility = () => {
  if (document.hidden) {
    sidebar.send("hide");
  }
};

const onFocusIn = ({ target }: FocusEvent) => {
  if (target instanceof Element && target.matches("main :focus-visible")) {
    sidebar.send("hide");
  }
};

const followWindow = () => {
  const room = matchMedia(FOLDS);

  const onRoom = () => {
    if (!room.matches) {
      sidebar.send("narrow");
    }
  };

  room.addEventListener("change", onRoom);
  document.addEventListener("visibilitychange", onVisibility);
  document.addEventListener("focusin", onFocusIn);

  return () => {
    room.removeEventListener("change", onRoom);
    document.removeEventListener("visibilitychange", onVisibility);
    document.removeEventListener("focusin", onFocusIn);
    sidebar.send("narrow");
  };
};

const FOLDS_IT = `[aria-keyshortcuts="${FOLD_KEY}"]`;

const handFocus = (from: string, to: string) => {
  if (document.querySelector(`${from}:focus`) !== null) {
    document.querySelector<HTMLElement>(to)?.focus();
  }
};

const useFocusOnFold = (isBeside: boolean, isIn: boolean) => {
  useLayoutEffect(() => {
    if (isBeside) {
      handFocus(`main ${FOLDS_IT}`, `.side ${FOLDS_IT}`);
    } else if (!isIn) {
      handFocus(".side ", `main ${FOLDS_IT}`);
    }
  }, [isBeside, isIn]);
};

const peekOf = (side: Side) => {
  if (isOver(side)) {
    return "open";
  }

  return side === "shutting" ? "shut" : undefined;
};

/**
 * What holds the sidebar and the page beside it. It says how the sidebar stands, for the stylesheet
 * to slide it, and a change of that renders nothing inside again.
 */
export const Shell = ({ children }: PropsWithChildren) => {
  const side = useSyncExternalStore(
    sidebar.subscribe,
    sidebar.get,
    sidebar.getServer
  );

  const isBeside = isShown(side);

  useFocusOnFold(isBeside, isBeside || isOver(side));
  useEffect(followWindow, []);
  useEffect(keepFocus, []);

  return (
    <div
      className="group/shell shell min-h-dvh"
      data-peek={peekOf(side)}
      data-side={isBeside ? "shown" : "folded"}
      data-still={isStill(side) ? "" : undefined}
    >
      {children}
    </div>
  );
};
