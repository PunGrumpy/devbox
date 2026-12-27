"use client";

import { useEffect, useState } from "react";
import type { ReactNode } from "react";

import {
  Ask,
  useAnchor,
  useFocusBack,
  useFocusNext,
} from "@/components/actions";
import {
  ACTION,
  BusyLabel,
  SMALL_ACTION,
  SMALL_ACTION_LINK,
  UNDERLINED_LINK,
} from "@/components/frame";
import { SeverityMark } from "@/components/mark";
import { PageLink } from "@/components/page-link";
import { requestDump, requestUpdate } from "@/lib/database-ops";
import { databaseNamed } from "@/lib/databases";
import type { DatabaseName, FleetDatabase } from "@/lib/databases";
import type { DatabaseMend } from "@/lib/look";
import type { Snapshot } from "@/lib/machines";
import { ACT_WORDS } from "@/lib/project-acts";
import { hrefOf } from "@/lib/route";
import type { DatabaseTab } from "@/lib/route";
import {
  getHubState,
  markSignedOut,
  refreshAfterChange,
  subscribe,
  until,
} from "@/lib/store";

type Acting =
  | { readonly message: string; readonly of: string; readonly phase: "refused" }
  | { readonly of: string; readonly phase: "sending" }
  | {
      readonly message: string;
      readonly of: string;
      readonly phase: "unseen";
      readonly shows: Asked["shows"];
    };

type Outcome = Awaited<ReturnType<typeof requestDump>>;

interface Asked {
  readonly ask: () => Promise<Outcome>;
  readonly of: string;
  readonly shows: (snapshot: Snapshot) => boolean;
  readonly unseen?: string;
}

/**
 * What a page asks a machine to do to its databases, one act at a time. `of` tells
 * it from the others that share the hook. `act` waits until the machines show it, by `shows`, and
 * answers whether the machine took it, and showed it. `refused` says why it did not, for `refusedOf`,
 * or `unseen` where the machine took it and did not show it in time. `standOf` tells a form that would
 * ask for `of` whether that is what the machine took then, which is not to be asked for again until
 * the machines show it, and what to say of the last one.
 */
export const useAct = () => {
  const [acting, setActing] = useState<Acting | null>(null);

  const act = async ({ ask, of, shows, unseen }: Asked) => {
    setActing({ of, phase: "sending" });

    const outcome = await ask();

    if (outcome.ok) {
      const isShown = await until(shows);

      setActing(
        isShown || unseen === undefined
          ? null
          : { message: unseen, phase: "unseen", of, shows }
      );

      return isShown ? "shown" : "taken";
    }

    if (outcome.signedOut) {
      setActing(null);
      markSignedOut();
    } else {
      setActing({ of, message: outcome.message, phase: "refused" });
      void refreshAfterChange();
    }

    return "refused";
  };

  useEffect(
    () =>
      acting?.phase === "unseen"
        ? subscribe(() => {
            const { snapshot } = getHubState();

            if (snapshot !== null && acting.shows(snapshot)) {
              setActing(null);
            }
          })
        : undefined,
    [acting]
  );

  const refused = acting === null || acting.phase === "sending" ? null : acting;

  return {
    act,
    busy: acting?.phase === "sending" ? acting.of : null,
    forget: () => {
      setActing((was) => (was?.phase === "refused" ? null : was));
    },
    refused: refused?.message ?? null,
    refusedOf: refused?.of ?? null,
    standOf: (of: string) => {
      const isTaken = acting?.phase === "unseen" && acting.of === of;

      return {
        isTaken,
        refused: acting?.phase === "refused" || isTaken ? acting.message : null,
      };
    },
  };
};

const lastOf = (snapshot: Snapshot, database: DatabaseName) =>
  databaseNamed(snapshot.machines, database)?.last ?? null;

type Backup = NonNullable<FleetDatabase["backup"]>;

type Going = Backup["last"] | FleetDatabase["last"] | null | undefined;

const isSame = (one: Going, other: Going) =>
  JSON.stringify(one) === JSON.stringify(other);

/** Brings `database` to its newest image, which is also how one that failed or stopped tries again. */
export const useUpdate = (database: FleetDatabase) => {
  const { act, busy, refused, refusedOf } = useAct();
  const before = JSON.stringify(database.last);

  return {
    busy: busy !== null,
    refused: refusedOf === before ? refused : null,
    start: () => {
      void act({
        ask: async () => await requestUpdate(database),
        of: before,
        shows: (snapshot) => !isSame(lastOf(snapshot, database), database.last),
      });
    },
  };
};

/** Backs `database` up now: whether one is on its way, and why its machine did not start it. */
export const useDump = (database: FleetDatabase) => {
  const { act, busy, refused, refusedOf } = useAct();
  const running = database.backup?.running === true;
  const before = JSON.stringify(database.backup?.last);

  return {
    busy: busy !== null || running,
    refused: running || refusedOf !== before ? null : refused,
    start: () => {
      void act({
        ask: async () => await requestDump(database),
        of: before,
        shows: ({ machines }) => {
          const backup = databaseNamed(machines, database)?.backup;

          return (
            backup?.running === true ||
            !isSame(backup?.last, database.backup?.last)
          );
        },
      });
    },
  };
};

interface ActButtonProps {
  busy: boolean;
  className?: string;
  describedBy?: string;
  disabled?: boolean;
  /** What the button says, and what a question it asks confirms. */
  idle: string;
  /** What a screen reader hears, where several buttons on the page say the same. */
  label?: string;
  onAct: () => void;
  /** What it asks first, or null when it asks nothing. */
  question?: string | null;
  working: string;
}

/** A button for one act, which asks first where that is hard to take back. */
export const ActButton = ({
  busy,
  className = ACTION,
  describedBy,
  disabled = false,
  idle,
  label,
  onAct,
  question = null,
  working,
}: ActButtonProps) => {
  const { attach, element, ref } = useAnchor();
  const [asking, setAsking] = useState(false);
  const isOff = busy || disabled;

  if (isOff && asking) {
    setAsking(false);
  }

  useFocusBack(busy);
  useFocusNext(ref, question !== null && (asking || busy));

  return (
    <>
      <button
        aria-busy={busy}
        aria-describedby={describedBy}
        aria-expanded={question === null ? undefined : asking}
        aria-label={label}
        className={className}
        disabled={isOff}
        onClick={() => {
          if (question === null) {
            onAct();
          } else {
            setAsking(!asking);
          }
        }}
        ref={attach}
        type="button"
      >
        <BusyLabel busy={busy} idle={idle} working={working} />
      </button>
      {question === null ? null : (
        <Ask
          anchor={element}
          confirmLabel={idle}
          message={question}
          onCancel={() => {
            setAsking(false);
          }}
          onConfirm={() => {
            setAsking(false);
            onAct();
          }}
          open={asking}
          sending={busy}
        />
      )}
    </>
  );
};

/** Why a machine did not do what was asked of it, or what stands there while it says nothing. */
export const RefusedOr = ({
  children,
  id,
  refused,
}: {
  children: ReactNode;
  id?: string;
  refused: string | null;
}) =>
  refused === null ? (
    <span className="wrap-anywhere" id={id}>
      {children}
    </span>
  ) : (
    <span className="text-fg flex items-start gap-2" role="alert">
      <SeverityMark severity="urgent" />
      <span className="min-w-0 wrap-anywhere">{refused}</span>
    </span>
  );

const LEADS = new Map<DatabaseMend | null, string>([
  ["allow", "Let the hub act"],
  ["leave-out", "Restore the rest"],
  ["rename", "Correct the name"],
]);

interface MendingProps {
  className?: string;
  database: FleetDatabase;
  mend: DatabaseMend | null;
  /** The tab that mends it, where no act does. */
  tab: DatabaseTab;
}

/**
 * What mends what a row says is wrong with a database, as the row's one button, over why its
 * machine did not do it. Where no act mends it, it leads to the page that does.
 */
export const DatabaseMending = ({
  className = "flex",
  database,
  mend,
  tab,
}: MendingProps) => {
  const dump = useDump(database);
  const update = useUpdate(database);
  const { machine, name } = database;

  const lead = LEADS.get(mend);

  if (lead !== undefined) {
    return (
      <div className={className}>
        <PageLink
          className={SMALL_ACTION_LINK}
          href={hrefOf({ machine, name, tab, kind: "database" })}
        >
          {lead}
        </PageLink>
      </div>
    );
  }

  const isDump = mend === "back-up";
  const { busy, refused, start } = isDump ? dump : update;
  const again = mend === "start" ? "Start it" : "Try again";

  return mend === null ? null : (
    <>
      <div className={className}>
        <ActButton
          busy={busy}
          className={SMALL_ACTION}
          idle={isDump ? ACT_WORDS["back-up"].idle : again}
          onAct={start}
          working={isDump ? ACT_WORDS["back-up"].busy : "Asking…"}
        />
      </div>
      {refused === null ? null : (
        <p className="relative z-1 mt-2 text-sm">
          <RefusedOr refused={refused}>{null}</RefusedOr>
        </p>
      )}
    </>
  );
};

const DOCS = "https://github.com/PunGrumpy/devbox/blob/main/docs";

interface DocsLinkProps {
  children: string;
  /** The page of the docs and the part of it, such as `databases.md#back-it-up`. */
  to: string;
}

/** A way to the part of the docs that says the rest. */
export const DocsLink = ({ children, to }: DocsLinkProps) => (
  <a
    className={UNDERLINED_LINK}
    href={`${DOCS}/${to}`}
    rel="noreferrer"
    target="_blank"
  >
    {children}
  </a>
);
