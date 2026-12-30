"use client";

import { use, useLayoutEffect, useRef } from "react";
import type { PropsWithChildren, ReactNode } from "react";

import { ChevronIcon } from "@/components/icons";
import { TabRow } from "@/components/list";
import { RunMark, SeverityMark } from "@/components/mark";
import { PageLink } from "@/components/page-link";
import { Clipped } from "@/components/popover";
import { Tip } from "@/components/tip";
import type { PlaceMark } from "@/lib/places";
import { PlacesContext } from "@/lib/places-around";
import { hrefOf } from "@/lib/route";
import { besideOf } from "@/lib/siblings";
import type { Sibling } from "@/lib/siblings";
import { placeIdOf, useKeepPlace, useScrollPadding } from "@/lib/tabs";

/** How a place stands, as a mark that says it in words to a screen reader. */
export const PlaceSign = ({ mark: { look, said } }: { mark: PlaceMark }) => (
  <>
    {look === "waiting" ? (
      <SeverityMark severity="warning" />
    ) : (
      <RunMark status={look === "failed" ? "failed" : "running"} />
    )}
    <span className="sr-only">{`, ${said}`}</span>
  </>
);

type Way = "Next" | "Previous";

let stepped: Way | null = null;

const StepLink = ({ to, way }: { to: Sibling; way: Way }) => {
  const link = useRef<HTMLAnchorElement>(null);
  const label = `${way}, ${to.label}`;

  useLayoutEffect(() => {
    if (stepped === way) {
      stepped = null;
      link.current?.focus({ preventScroll: true });
    }
  }, [way]);

  return (
    <Tip label={label}>
      <PageLink
        aria-label={label}
        className="text-muted hover:text-fg hover:bg-fg/4 relative grid size-7 place-items-center rounded-full pointer-coarse:w-11 pointer-coarse:after:absolute pointer-coarse:after:inset-x-0 pointer-coarse:after:-inset-y-2"
        href={hrefOf(to.to)}
        onClick={() => {
          stepped = way;
        }}
        ref={link}
      >
        <ChevronIcon
          className={`size-3 ${way === "Next" ? "rotate-180" : ""}`}
        />
      </PageLink>
    </Tip>
  );
};

const Steps = ({ siblings }: { siblings: readonly Sibling[] }) => {
  const beside = besideOf(siblings);

  return beside === null ? null : (
    <div className="-mr-3 ml-auto flex shrink-0 items-center pointer-coarse:-mr-4">
      <span className="text-muted mr-2 text-xs tabular-nums">
        {`${beside.nth} / ${siblings.length}`}
      </span>
      <StepLink to={beside.before} way="Previous" />
      <StepLink to={beside.after} way="Next" />
    </div>
  );
};

interface PlaceTopProps extends PropsWithChildren {
  /** What it is, in one line, after how it stands. */
  about: string;
  current: string;
  /** How it stands, by a mark and a word. */
  state: ReactNode;
}

/**
 * The bar under a machine's, a project's or a database's own: how it stands and what it is, and at
 * the right the way to the one before it and the one after. Its places are in the sidebar, or, where
 * the window has none, in a bar of their own over this. What an act answers goes in it as `children`
 * and stays while the page scrolls.
 */
export const PlaceTop = ({
  about,
  children,
  current,
  state,
}: PlaceTopProps) => {
  const around = use(PlacesContext);
  const top = useRef<HTMLDivElement>(null);
  const bar = useRef<HTMLDivElement>(null);

  useKeepPlace(placeIdOf(current), top, bar);
  useScrollPadding(top, bar);

  return (
    <div
      className="page-top side:sticky side:top-11 side:z-20 side:bg-page side:-mx-(--page-x) max-side:contents"
      ref={top}
    >
      {around === null ? null : (
        <div
          className="list-bar bg-page border-line side:hidden -mx-(--page-x) border-b"
          ref={bar}
        >
          <div className="[--page-x:0rem]">
            <TabRow
              bare
              current={around.shown.current}
              label={around.shown.name}
              tabs={around.shown.places.map(({ key, label, mark, to }) => ({
                key,
                label,
                href: hrefOf(to),
                mark: mark === null ? undefined : <PlaceSign mark={mark} />,
              }))}
            />
          </div>
        </div>
      )}
      <div className="side:h-11 side:px-(--page-x) side:border-line side:border-b max-side:flex-wrap flex items-center gap-x-3 gap-y-1 text-sm">
        <div className="side:shrink-0 [&>.text-muted:only-child]:text-fg flex min-w-0 items-center gap-2 whitespace-nowrap">
          {state}
        </div>
        <p className="text-muted max-side:order-last max-side:w-full flex min-w-0">
          <Clipped>{about}</Clipped>
        </p>
        {around === null ? null : <Steps siblings={around.siblings} />}
      </div>
      {children}
    </div>
  );
};

interface PlacePanelProps extends PropsWithChildren {
  current: string;
  label: string;
  place: string;
}

/**
 * What one place shows. It stays in the page while another shows, so what was typed or ticked in it
 * is still there on the way back.
 */
export const PlacePanel = ({
  children,
  current,
  label,
  place,
}: PlacePanelProps) => (
  <section
    aria-label={label}
    className="side:pt-2 flex flex-col gap-6"
    hidden={place !== current}
    id={placeIdOf(place)}
    tabIndex={-1}
  >
    {children}
  </section>
);
