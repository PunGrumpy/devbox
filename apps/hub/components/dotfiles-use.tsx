"use client";

import { useEffect, useRef, useState, useSyncExternalStore } from "react";

import { useFocusNext } from "@/components/actions";
import { Command } from "@/components/command";
import { BESIDE } from "@/components/dotfiles-frame";
import { PageHead, VersionOf } from "@/components/dotfiles-head";
import { Ground, Terminal } from "@/components/dotfiles-shell";
import { DotColumn } from "@/components/dotfiles-tab";
import { SetMachines } from "@/components/dotfiles-versions";
import { ARRIVE, Countdown, Expiry } from "@/components/form";
import {
  ACTION,
  BusyLabel,
  CARD,
  CardFoot,
  PRIMARY,
  Section,
} from "@/components/frame";
import { Solid } from "@/components/icons";
import { Retry, TEXT_LINK } from "@/components/list";
import { Refusal, SeverityMark } from "@/components/mark";
import { useOrigin } from "@/components/origin";
import { PageLink } from "@/components/page-link";
import { Clipped } from "@/components/popover";
import { Skeleton } from "@/components/skeleton-parts";
import { listed } from "@/lib/count";
import { requestCode } from "@/lib/dotfiles";
import type { Code, SetRow, Shelf, VersionRow, Whole } from "@/lib/dotfiles";
import { listChanges } from "@/lib/dotfiles-changes";
import { contentOf, isEdited, NOTHING } from "@/lib/dotfiles-draft";
import { firstOf, homePath } from "@/lib/dotfiles-files";
import { shelfStore, versions } from "@/lib/dotfiles-store";
import { arrivedIn, holdersOf, reachOf, takenIn } from "@/lib/dotfiles-taking";
import { linesOf } from "@/lib/line-diff";
import type { Machine } from "@/lib/machines";
import { machineNamed } from "@/lib/machines";
import { getServerRecord, recordStore } from "@/lib/record-store";
import { hrefOf } from "@/lib/route";
import { markSignedOut } from "@/lib/store";
import { hostOf, useDraft, useVersion } from "@/lib/use-dotfiles";

import { visible } from "../../../packages/machine/src/dotfiles";
import type { DotFile } from "../../../packages/machine/src/dotfiles";

const LOOK_MS = 3000;
const MOST_FILES = 8;

type Has = Shelf["machines"][number];

type Phase =
  | { readonly kind: "idle" }
  | { readonly kind: "making"; readonly version: VersionRow }
  | {
      readonly before: readonly Has[];
      readonly code: Code;
      readonly isOver: boolean;
      readonly kind: "made";
      readonly since: number;
      readonly version: VersionRow;
    }
  | { readonly kind: "refused"; readonly why: string };

interface UseProps {
  machines: readonly Machine[];
  now: number;
  row: SetRow;
  shelf: Shelf;
  /** The version to use, or the newest where it is left out. */
  version: number | undefined;
}

const lookOften = () => {
  const timer = setInterval(() => {
    if (!document.hidden) {
      void recordStore.refresh();
      void shelfStore.refresh();
    }
  }, LOOK_MS);

  return () => {
    clearInterval(timer);
  };
};

const useTaking = (row: SetRow, shelf: Shelf, asked: VersionRow) => {
  const [phase, setPhase] = useState<Phase>({ kind: "idle" });

  const version =
    phase.kind === "made" || phase.kind === "making" ? phase.version : asked;

  const { rows } = useSyncExternalStore(
    recordStore.subscribe,
    recordStore.getState,
    getServerRecord
  );

  const holders = holdersOf(shelf, row.id, version);

  const taken =
    phase.kind === "made"
      ? takenIn(rows ?? [], {
          n: version.n,
          name: row.name,
          since: phase.since,
        })
      : null;

  const arrived =
    phase.kind === "made" ? arrivedIn(holders, phase.before, taken) : null;

  const isLooking = phase.kind === "made" && !phase.isOver && arrived === null;

  useEffect(() => (isLooking ? lookOften() : undefined), [isLooking]);

  const make = async () => {
    setPhase({ version, kind: "making" });
    const since = recordStore.getState().rows?.[0]?.id ?? 0;
    const outcome = await requestCode(row.id, version.n);

    if (outcome.ok) {
      setPhase({
        since,
        version,
        before: holders,
        code: outcome.value,
        isOver: false,
        kind: "made",
      });

      return;
    }

    setPhase({ kind: "refused", why: outcome.message });

    if (outcome.signedOut) {
      markSignedOut();
    }
  };

  const end = (code: string) => {
    setPhase((held) =>
      held.kind === "made" && held.code.code === code
        ? { ...held, isOver: true }
        : held
    );
  };

  return { arrived, end, make, phase, taken, version };
};

type Taking = ReturnType<typeof useTaking>;

const Arrived = ({ name, title }: { name: string; title: string }) => (
  <div className={`flex flex-col gap-1 text-sm ${ARRIVE}`}>
    <p className="font-heading flex min-w-0 items-center gap-2">
      <Solid className="size-4 shrink-0" name="online" />
      <span className="min-w-0 wrap-anywhere">{`${visible(name)} has ${title}`}</span>
    </p>
    <p className="text-muted">
      Open a new shell there to see it.{" "}
      <code className="font-mono text-xs">devbox dotfiles back</code> puts back
      what was there.
    </p>
  </div>
);

const Taken = ({ on }: { on: string | null }) => (
  <div className={`flex flex-col gap-1 text-sm ${ARRIVE}`}>
    <p className="font-heading wrap-anywhere">
      {on === null ? "A machine took the code" : `${visible(on)} took the code`}
    </p>
    <p className="text-muted">
      It asks in its terminal now, and changes nothing before you say yes. Once
      it has them it shows here, if it reports to this hub.
    </p>
  </div>
);

const REACH = {
  anywhere: null,
  here: "This page is open at an address that only this machine reaches, so the line works here alone.",
  tailnet:
    "This hub is not on https, so a machine takes them from it only over your tailnet.",
} as const;

const Line = ({ code, origin }: { code: string | null; origin: string }) => {
  const reach = REACH[reachOf(origin)];

  return (
    <div className="flex flex-col gap-3">
      {code === null ? (
        <p className="edge rounded-panel text-muted flex h-8 items-center px-4 font-mono text-xs">
          <Clipped>{`DEVBOX_DOTFILES=… devbox dotfiles use ${origin}`}</Clipped>
        </p>
      ) : (
        <Command
          text={`DEVBOX_DOTFILES=${code} devbox dotfiles use ${origin}`}
        />
      )}
      {reach === null ? null : (
        <p className="flex items-start gap-2 text-sm">
          <SeverityMark severity="warning" />
          <span className="min-w-0">{reach}</span>
        </p>
      )}
    </div>
  );
};

const noteOf = ({ arrived, end, phase, taken }: Taking) => {
  if (phase.kind !== "made" || arrived !== null || taken !== null) {
    return null;
  }

  const { code, isOver } = phase;

  return isOver ? (
    <span className="text-fg" role="alert">
      The code ran out. Each works once, for 10 minutes.
    </span>
  ) : (
    <span className="flex items-center gap-2">
      <Solid className="size-3.5 shrink-0" name="clock" />
      <span>
        Works once, for <Countdown expiresAt={code.expiresAt} /> more
      </span>
      <Expiry code={code.code} expiresAt={code.expiresAt} onExpired={end} />
    </span>
  );
};

const HERE = "Its code works once, for 10 minutes.";

const buttonOf = ({ phase }: Taking) =>
  phase.kind === "made" ? "Make another" : "Make the line";

const Taker = ({ taking, title }: { taking: Taking; title: string }) => {
  const origin = useOrigin();
  const button = useRef<HTMLButtonElement>(null);
  const { arrived, make, phase, taken } = taking;
  const isMaking = phase.kind === "making";
  const isLive = phase.kind === "made" && !phase.isOver && taken === null;

  useFocusNext(button, isMaking);

  return (
    <div className={CARD}>
      <div className="flex flex-col gap-3 p-4">
        <div className="text-sm">
          <h2 className="font-heading">Run a line on the machine</h2>
          <p className="text-muted">
            In a terminal there, as the user you work as. The machine needs{" "}
            <PageLink
              className={TEXT_LINK}
              href={hrefOf({ kind: "provision" })}
            >
              devbox on it
            </PageLink>
            .
          </p>
        </div>
        <output className="flex flex-col gap-3 empty:hidden">
          {arrived === null ? null : <Arrived name={arrived} title={title} />}
          {arrived === null && taken !== null ? <Taken on={taken.on} /> : null}
        </output>
        {taken === null && arrived === null ? (
          <Line code={isLive ? phase.code.code : null} origin={origin} />
        ) : null}
        {phase.kind === "refused" ? (
          <p className="text-sm">
            <Refusal>{phase.why}</Refusal>
          </p>
        ) : null}
      </div>
      <CardFoot note={phase.kind === "made" ? noteOf(taking) : HERE}>
        <button
          aria-busy={isMaking}
          aria-disabled={isMaking}
          className={phase.kind === "made" && isLive ? ACTION : PRIMARY}
          onClick={() => {
            if (!isMaking) {
              void make();
            }
          }}
          ref={button}
          type="button"
        >
          <BusyLabel
            busy={isMaking}
            idle={buttonOf(taking)}
            working="Making it…"
          />
        </button>
      </CardFoot>
    </div>
  );
};

const FileLines = ({ files }: { files: readonly DotFile[] }) => {
  const first = firstOf(files.length, MOST_FILES);

  return (
    <div className="dot-table">
      <p className="dot-line dot-quiet">File</p>
      {files.slice(0, first).map(({ path, text }) => (
        <p className="dot-line" key={path}>
          <span>{visible(homePath(path))}</span>
          <span className="dot-quiet">{`new, +${linesOf(text).length} −0`}</span>
        </p>
      ))}
      {files.length > first ? (
        <p className="dot-line dot-quiet">{`and ${files.length - first} more`}</p>
      ) : null}
    </div>
  );
};

const MOST_ADDS = 4;

const Adds = ({ whole }: { whole: Whole }) => {
  const names = listChanges(NOTHING, contentOf(whole)).map(({ name }) => name);
  const left = names.length - MOST_ADDS;

  const said =
    left > 0 ? [...names.slice(0, MOST_ADDS), `${left} more`] : names;

  return names.length === 0 ? null : (
    <p className="dot-line dot-quiet dot-inset">{`Adds ${listed(said)}`}</p>
  );
};

interface AsksProps {
  host: string;
  id: string;
  n: number;
  title: string;
}

const Asks = ({ host, id, n, title }: AsksProps) => {
  const read = useVersion(id, n);

  if (read?.kind === "failed") {
    return (
      <Retry
        onRetry={() => {
          versions.again(id, n);
        }}
      >
        {read.why}
      </Retry>
    );
  }

  return (
    <figure className="flex min-w-0 flex-col gap-3">
      <Ground
        className="rounded-frame min-h-74 overflow-hidden p-4 @2xl:p-8"
        id={id}
      >
        {read?.kind === "there" ? (
          <Terminal host={host}>
            <p className="dot-line">
              <span className="dot-quiet">$ DEVBOX_DOTFILES=… </span>
              devbox dotfiles use …
            </p>
            <p className="dot-line dot-strong">{title}</p>
            <FileLines files={read.whole.files} />
            <Adds whole={read.whole} />
            <p className="dot-line">
              {`? Put ${title} on this machine? `}
              <span className="dot-quiet">(y/N, d shows the lines)</span>{" "}
              <i className="dot-caret" />
            </p>
          </Terminal>
        ) : (
          <div data-coming="">
            <Skeleton className="rounded-panel h-58 w-full" />
          </div>
        )}
      </Ground>
      {read?.kind === "there" ? (
        <figcaption className="text-muted text-sm">
          This is a machine that has none of these files. One of your own stays
          there unless you tick it, and <kbd className="font-mono">d</kbd> shows
          each line that changes.
        </figcaption>
      ) : null}
    </figure>
  );
};

const Not = ({ n, row }: { n: number; row: SetRow }) => {
  const draft = useDraft(row.id);
  const [newest] = row.versions;

  if (n !== newest.n) {
    return (
      <>
        {`. Version ${newest.n} is the newest. `}
        <PageLink
          className={TEXT_LINK}
          href={hrefOf({
            kind: "dotfiles",
            part: "use",
            set: row.id,
            version: newest.n,
          })}
        >
          Use that one
        </PageLink>
      </>
    );
  }

  return draft !== null && isEdited(draft.edits)
    ? ". What you changed since is not saved, and does not go with it"
    : null;
};

/** The line that puts a version on a machine, what the machine asks then, and who has it. */
export const UsePage = ({ machines, now, row, shelf, version }: UseProps) => {
  const { id, name, versions: all } = row;
  const asked = all.find(({ n }) => n === version) ?? all[0];
  const taking = useTaking(row, shelf, asked);
  const { version: shown } = taking;
  const title = `${name}, version ${shown.n}`;
  const known = machineNamed(machines, taking.arrived ?? "");

  return (
    <DotColumn>
      <PageHead
        meta={
          <>
            <VersionOf now={now} row={row} version={shown} />
            <Not n={shown.n} row={row} />
          </>
        }
        title={`Use ${name}`}
      />
      <div className={BESIDE}>
        <div className="flex min-w-0 flex-col gap-8">
          <Taker taking={taking} title={title} />
          <Section title="What it asks there">
            <Asks
              host={known?.name ?? hostOf(row, shelf, machines)}
              id={id}
              n={shown.n}
              title={title}
            />
          </Section>
        </div>
        <div className="min-w-0">
          <SetMachines machines={machines} now={now} row={row} shelf={shelf} />
        </div>
      </div>
    </DotColumn>
  );
};
