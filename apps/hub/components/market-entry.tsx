"use client";

import type { ReactNode } from "react";

import { useAddings } from "@/components/adding";
import {
  ACTION,
  PRIMARY,
  Section,
  SMALL_ACTION,
  UNDERLINED_LINK,
} from "@/components/frame";
import { ChevronIcon, LinkOutIcon, Outline } from "@/components/icons";
import { TEXT_LINK } from "@/components/list";
import { Refusal, RunMark, SeverityMark } from "@/components/mark";
import { EntryAdded } from "@/components/market-added";
import {
  Cards,
  ENTRY_COLUMNS,
  ENTRY_PICTURE,
  EntryHead,
  MARKET_COLUMN,
} from "@/components/market-list";
import type { CardMark } from "@/components/market-list";
import { EntryMachines, useAskedOn } from "@/components/market-machines";
import { EntryPicture } from "@/components/market-pictures";
import { EntryTile } from "@/components/market-tile";
import { PageLink } from "@/components/page-link";
import { RoleText } from "@/components/role";
import { Skeleton } from "@/components/skeleton-parts";
import { addingStore } from "@/lib/adding";
import type { Adding } from "@/lib/adding";
import type { HubSettings } from "@/lib/hub-settings";
import type { Machine, Snapshot } from "@/lib/machines";
import { addTitle, hasForm } from "@/lib/market-ids";
import type { EntryId } from "@/lib/market-ids";
import {
  canAdd,
  isNotice,
  isUntold,
  ownMachines,
  standingText,
  tickOf,
} from "@/lib/market-standing";
import type { Known, Standing } from "@/lib/market-standing";
import { addingOf, entryOf, removalText, similarTo } from "@/lib/marketplace";
import type { Part } from "@/lib/marketplace";
import { useMay } from "@/lib/my-role";
import { hrefOf } from "@/lib/route";

const Gets = ({ parts }: { parts: readonly Part[] }) => (
  <ul className="flex flex-col">
    {parts.map(({ at, icon, text, to }) => (
      <li
        className="grid min-h-10 grid-cols-[auto_minmax(0,1fr)_auto] items-center gap-x-3 py-2 text-sm"
        key={text}
      >
        <Outline className="text-muted size-4" name={icon} />
        <span>{text}</span>
        <PageLink
          className="text-muted hover:text-fg relative flex items-center gap-1 transition-[color] duration-(--speed-quick) after:absolute after:-inset-2"
          href={hrefOf(to)}
        >
          {at}
          <ChevronIcon className="size-3 rotate-90" />
        </PageLink>
      </li>
    ))}
  </ul>
);

const Fact = ({ children, title }: { children: ReactNode; title: string }) => (
  <div className="flex flex-col gap-1">
    <dt className="text-muted text-xs">{title}</dt>
    <dd className="text-sm">{children}</dd>
  </div>
);

const Facts = ({ id }: { id: EntryId }) => {
  const { by, doc, facts, removal } = entryOf(id);

  return (
    <dl className="grid gap-6 @md:grid-cols-2 @4xl:grid-cols-1">
      {facts.map(({ text, title }) => (
        <Fact key={title} title={title}>
          {text}
        </Fact>
      ))}
      <Fact title="If you remove it">{removalText(removal)}</Fact>
      {by === undefined ? null : <Fact title="Made by">{by}</Fact>}
      <Fact title="Read more">
        <a
          className={`${UNDERLINED_LINK} inline-flex items-center gap-1`}
          href={doc}
          rel="noreferrer"
          target="_blank"
        >
          Docs
          <LinkOutIcon className="size-3" />
        </a>
      </Fact>
    </dl>
  );
};

const HIDDEN = {
  going: { act: "Show it", said: "Waiting for an answer." },
  held: { act: "Show it", said: "Its token is made, and shown only once." },
  stopped: { act: "Show it", said: "It was not added." },
} as const;

const Waiting = ({ adding, id }: { adding: Adding; id: EntryId }) => {
  const { phase } = adding;

  if (phase === "done" || phase === "idle") {
    return null;
  }

  const { act, said } = HIDDEN[phase];

  return (
    <div className="edge rounded-panel flex flex-wrap items-center gap-x-4 gap-y-2 px-4 py-3 text-sm">
      <output className="flex min-w-0 flex-1 items-center gap-2">
        {phase === "stopped" ? (
          <Refusal>{said}</Refusal>
        ) : (
          <>
            {phase === "going" ? (
              <RunMark status="running" />
            ) : (
              <SeverityMark severity="warning" />
            )}
            {said}
          </>
        )}
      </output>
      <button
        className={SMALL_ACTION}
        onClick={() => {
          addingStore.open(id);
        }}
        type="button"
      >
        {act}
      </button>
    </div>
  );
};

const againTitle = (id: EntryId, { isIn }: Standing) => {
  if (!isIn || id === "postgres" || tickOf(id) !== null) {
    return addTitle(id);
  }

  return entryOf(id).facts.length > 0 && addingOf(id).ask === "add-notice-place"
    ? "Add another place"
    : addTitle(id);
};

interface ActProps {
  id: EntryId;
  isAfter: boolean;
  machines: readonly Machine[];
  standing: Standing;
}

const Act = ({ id, isAfter, machines, standing }: ActProps) => {
  const may = useMay();
  const tick = tickOf(id);
  const isOnce = id === "cloudflare" || id === "mcp" || tick !== null;
  const isDone = isAfter && isOnce;
  const isStuck = (isAfter || tick !== null) && !canAdd(id, machines);

  if (isDone || isStuck || !may(addingOf(id).ask)) {
    return null;
  }

  return (
    <button
      className={isAfter ? ACTION : PRIMARY}
      onClick={() => {
        addingStore.open(id);
      }}
      type="button"
    >
      {againTitle(id, standing)}
    </button>
  );
};

/** One entry while the hub has yet to say how it stands: what is known without that. */
export const EntryWaiting = ({ id }: { id: EntryId }) => (
  <div className={`${MARKET_COLUMN} gap-8`}>
    <EntryHead id={id} said={entryOf(id).say} tile={EntryTile} />
    <div className={ENTRY_COLUMNS}>
      <div aria-busy="true" inert>
        <Skeleton className={`rounded-frame w-full ${ENTRY_PICTURE}`} />
      </div>
      <div className="@max-4xl:hidden">
        <Facts id={id} />
      </div>
    </div>
  </div>
);

interface MarketEntryProps {
  canSave: boolean;
  id: EntryId;
  known: Known;
  markOf: (id: EntryId) => CardMark | null;
  /** What stands in the place of what the hub did not say. */
  notSaid: ReactNode;
  now: number;
  settings: HubSettings | null;
  snapshot: Snapshot;
  standing: Standing;
}

/**
 * One entry at its one address: before it is added, a picture of what it gives, and after, where it
 * is, how it stands there, and what can be done about it.
 */
export const MarketEntry = ({
  canSave,
  id,
  known,
  markOf,
  notSaid,
  now,
  settings,
  snapshot,
  standing,
}: MarketEntryProps) => {
  const { ask, what } = addingOf(id);
  const { gets, say } = entryOf(id);
  const may = useMay();
  const adding = useAddings().get(id);
  const machines = ownMachines(snapshot.machines);
  const tick = tickOf(id);
  const isGoing = useAskedOn(tick, machines).size > 0;
  const isAfter = standing.isIn || isGoing;
  const isUnknown = isUntold(id, known);
  const isUnsaid = isUnknown && notSaid !== null;
  const isRead = !may(ask);
  const like = similarTo(id);

  const isStuck = tick !== null && !isAfter && !isRead && !canAdd(id, machines);

  const main = () => {
    if (isAfter && tick !== null) {
      return (
        <EntryMachines id={id} machines={machines} now={now} tick={tick} />
      );
    }

    const isLeftUp = id === "cloudflare" && (snapshot.tunnels ?? []).length > 0;
    const hasOwn = hasForm(id) && (isAfter || isLeftUp || isNotice(id));
    const isListed = isStuck && machines.length > 0;

    return (
      <>
        {isAfter ? null : (
          <div
            className={`edge rounded-frame overflow-hidden ${ENTRY_PICTURE}`}
          >
            <EntryPicture id={id} />
          </div>
        )}
        {isListed ? (
          <EntryMachines id={id} machines={machines} now={now} tick={tick} />
        ) : null}
        {hasOwn ? (
          <EntryAdded
            canSave={canSave}
            id={id}
            looks={known.looks}
            places={known.places}
            settings={settings}
            snapshot={snapshot}
          />
        ) : null}
      </>
    );
  };

  return (
    <div className={`${MARKET_COLUMN} gap-8`}>
      <EntryHead
        acts={
          isUnknown ? null : (
            <Act
              id={id}
              isAfter={isAfter}
              machines={machines}
              standing={standing}
            />
          )
        }
        id={id}
        said={isAfter ? (standingText(standing) ?? say) : say}
        tile={EntryTile}
      />
      {adding?.at === "hidden" ? <Waiting adding={adding} id={id} /> : null}
      <div className={ENTRY_COLUMNS}>
        <div className="flex min-w-0 flex-col gap-8">
          {isRead ? (
            <p className="text-muted text-sm">
              <RoleText ask={ask} what={what} />
            </p>
          ) : null}
          {isStuck && machines.length === 0 ? (
            <p className="text-sm">
              This hub has no machine yet.{" "}
              <PageLink
                className={TEXT_LINK}
                href={hrefOf({ kind: "provision", way: "code" })}
              >
                Add one
              </PageLink>{" "}
              first.
            </p>
          ) : null}
          {isUnsaid ? notSaid : main()}
          <Section title={isAfter ? "Where it shows" : "What you get"}>
            <Gets parts={gets} />
          </Section>
        </div>
        <Facts id={id} />
      </div>
      {like.length === 0 ? null : (
        <Section title="Similar">
          <Cards ids={like} low markOf={markOf} tile={EntryTile} />
        </Section>
      )}
    </div>
  );
};
