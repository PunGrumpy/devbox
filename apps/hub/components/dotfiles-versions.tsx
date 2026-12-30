"use client";

import { useState } from "react";

import { Ask, useAnchor, useFocusBack } from "@/components/actions";
import { SavedBy } from "@/components/dotfiles-head";
import {
  Section,
  SMALL_ACTION,
  SMALL_ACTION_LINK,
  WHOLE_LINK,
} from "@/components/frame";
import { TEXT_LINK } from "@/components/list";
import { Refusal, SeverityMark, StateMark } from "@/components/mark";
import { PageLink } from "@/components/page-link";
import { Clipped } from "@/components/popover";
import { requestSave, requestVersion } from "@/lib/dotfiles";
import type { SetRow, Shelf, VersionRow } from "@/lib/dotfiles";
import { contentOf } from "@/lib/dotfiles-draft";
import { firstOf, homePath, whatOf } from "@/lib/dotfiles-files";
import { refreshFiles } from "@/lib/dotfiles-refresh";
import { isBehind, standingsOf, standingText } from "@/lib/dotfiles-standing";
import type { Standing } from "@/lib/dotfiles-standing";
import { saves, shelfStore, versions } from "@/lib/dotfiles-store";
import { useTab } from "@/lib/files-tab";
import type { Machine } from "@/lib/machines";
import { lastSeen, machineNamed } from "@/lib/machines";
import { useMay } from "@/lib/my-role";
import { hrefOf, router } from "@/lib/route";
import { markSignedOut } from "@/lib/store";

import { visible } from "../../../packages/machine/src/dotfiles";

const FIRST = 5;

const LIST = "border-line divide-line divide-y border-y text-sm";

const ShowAll = ({
  count,
  isWhole,
  onPress,
}: {
  count: number;
  isWhole: boolean;
  onPress: () => void;
}) =>
  firstOf(count, FIRST) < count ? (
    <button
      aria-expanded={isWhole}
      className={`${TEXT_LINK} mt-3 text-sm`}
      onClick={onPress}
      type="button"
    >
      {isWhole ? "Show fewer" : `Show all ${count}`}
    </button>
  ) : null;

const MachineRow = ({ now, standing }: { now: number; standing: Standing }) => {
  const { changed, machine, more, name } = standing;
  const isOffline = machine?.state === "offline";

  return (
    <li className="min-w-0 py-3">
      <p className="flex min-w-0 items-center gap-2">
        {machine === null ? (
          <Clipped className="font-heading">{name}</Clipped>
        ) : (
          <>
            {isOffline ? <StateMark state="offline" /> : null}
            <PageLink
              className="font-heading min-w-0 hover:underline"
              href={hrefOf({ name, kind: "machine", tab: "overview" })}
            >
              <Clipped>{name}</Clipped>
            </PageLink>
          </>
        )}
      </p>
      <p className="text-muted flex items-start gap-2 text-xs">
        {isBehind(standing) ? <SeverityMark severity="warning" /> : null}
        <span className="min-w-0 wrap-anywhere">
          {standingText(standing)}
          {isOffline && machine !== null
            ? `. Offline, seen ${lastSeen(machine, now)}`
            : ""}
        </span>
      </p>
      {changed.length === 0 ? null : (
        <p className="text-muted mt-1 text-xs wrap-anywhere">
          {changed.map((path) => visible(homePath(path))).join(", ")}
          {more > 0 ? ` and ${more} more` : ""}
        </p>
      )}
    </li>
  );
};

const Without = ({ id, name }: { id: string; name: string }) => {
  const may = useMay()("read-dotfiles");

  return (
    <li className="flex min-w-0 items-center gap-3 py-3">
      <span className="min-w-0 flex-1">
        <PageLink
          className="font-heading block w-fit max-w-full hover:underline"
          href={hrefOf({ name, kind: "machine", tab: "overview" })}
        >
          <Clipped>{name}</Clipped>
        </PageLink>
        <span className="text-muted block text-xs">Does not have them</span>
      </span>
      {may ? (
        <PageLink
          aria-label={`See how to put the files on ${name}`}
          className={SMALL_ACTION_LINK}
          href={hrefOf({ kind: "dotfiles", part: "use", set: id })}
        >
          See how
        </PageLink>
      ) : null}
    </li>
  );
};

interface SetMachinesProps {
  machines: readonly Machine[];
  now: number;
  row: SetRow;
  shelf: Shelf;
}

const useWithout = (
  standings: readonly Standing[],
  machines: readonly Machine[]
) => {
  const tab = useTab();
  const has = new Set(standings.map(({ name }) => name.toLowerCase()));

  return (tab?.machines ?? []).flatMap(({ name }) => {
    const machine = machineNamed(machines, name);

    return machine === null || has.has(name.toLowerCase())
      ? []
      : [machine.name];
  });
};

/**
 * The machines that have the files of a set, and how each stands to its newest version. Under the tabs
 * of a setup, the ones that share it and have none of them come after.
 */
export const SetMachines = ({
  machines,
  now,
  row,
  shelf,
}: SetMachinesProps) => {
  const [isWhole, setIsWhole] = useState(false);
  const standings = standingsOf(row, shelf, machines);
  const without = useWithout(standings, machines);
  const count = standings.length + without.length;
  const first = isWhole ? count : firstOf(count, FIRST);

  return (
    <Section count={count === 0 ? undefined : count} title="Machines">
      {count === 0 ? (
        <p className="text-muted text-sm">None uses it yet.</p>
      ) : (
        <ul className={LIST}>
          {standings.slice(0, first).map((standing) => (
            <MachineRow key={standing.name} now={now} standing={standing} />
          ))}
          {without
            .slice(0, Math.max(0, first - standings.length))
            .map((name) => (
              <Without id={row.id} key={name} name={name} />
            ))}
        </ul>
      )}
      <ShowAll
        count={count}
        isWhole={isWhole}
        onPress={() => {
          setIsWhole(!isWhole);
        }}
      />
    </Section>
  );
};

type Going =
  | { readonly kind: "asking" | "idle" | "sending" }
  | { readonly kind: "refused"; readonly why: string };

interface GoBackProps {
  onSaved: (id: string, n: number) => void;
  row: SetRow;
  shelf: Shelf;
  to: VersionRow;
}

/** Saves what an older version holds as the newest one, so nothing that was saved since is lost. */
export const GoBack = ({ onSaved, row, shelf, to }: GoBackProps) => {
  const [going, setGoing] = useState<Going>({ kind: "idle" });
  const { attach, element } = useAnchor();
  const [newest] = row.versions;
  const isSending = going.kind === "sending";

  useFocusBack(isSending);

  const refuse = (why: string, isOut: boolean) => {
    setGoing({ why, kind: "refused" });

    if (isOut) {
      markSignedOut();
    }
  };

  const go = async () => {
    setGoing({ kind: "sending" });

    const isHere = router.stay();
    const old = await requestVersion(row.id, to.n);

    if (!old.ok) {
      refuse(old.message, old.signedOut);

      return;
    }

    const { name: _name, ...set } = contentOf(old.value);

    const outcome = await requestSave({
      set,
      from: { id: row.id, n: newest.n },
      had: set.files,
      name: null,
      notSecret: [],
      what: `Back to version ${to.n}`,
    });

    if (!outcome.ok) {
      refuse(outcome.message, outcome.signedOut);

      return;
    }

    if (outcome.value.kind !== "saved") {
      refuse(
        outcome.value.kind === "newer"
          ? outcome.value.error
          : `The hub does not take what version ${to.n} holds any more. Open it, and copy what you want from it.`,
        false
      );
      void shelfStore.refresh();

      return;
    }

    const { id, name, version } = outcome.value;
    versions.put({ ...old.value, name, n: version.n });
    saves.add(shelf, { id, name, version });
    setGoing({ kind: "idle" });

    if (isHere()) {
      onSaved(id, version.n);
    }

    void refreshFiles();
  };

  return (
    <>
      <button
        aria-busy={isSending}
        aria-label={`Go back to version ${to.n}`}
        className={SMALL_ACTION}
        disabled={isSending}
        onClick={() => {
          setGoing({ kind: going.kind === "asking" ? "idle" : "asking" });
        }}
        ref={attach}
        type="button"
      >
        {isSending ? "Saving…" : "Go back"}
      </button>
      {going.kind === "refused" ? (
        <span className="basis-full text-xs">
          <Refusal>{going.why}</Refusal>
        </span>
      ) : null}
      <Ask
        anchor={element}
        confirmLabel="Go back"
        message={`Save what version ${to.n} holds as version ${newest.n + 1}? The versions between stay, and no machine changes by it.`}
        onCancel={() => {
          setGoing({ kind: "idle" });
        }}
        onConfirm={() => {
          void go();
        }}
        open={going.kind === "asking"}
        sending={isSending}
      />
    </>
  );
};

interface SetVersionsProps {
  /** The version the page is about, where it is about one. */
  current?: number;
  /** Whether a version can be opened, which shows what files say. */
  isOwner: boolean;
  now: number;
  row: SetRow;
}

/** The versions of a set, the newest first, each with a way to what it changed. */
export const SetVersions = ({
  current,
  isOwner,
  now,
  row,
}: SetVersionsProps) => {
  const { versions: all } = row;
  const first = firstOf(all.length, FIRST);

  const [isWhole, setIsWhole] = useState(() =>
    all.slice(first).some(({ n }) => n === current)
  );

  return (
    <Section count={all.length} title="Versions">
      <ul className={LIST}>
        {(isWhole ? all : all.slice(0, first)).map((version) => (
          <li
            className={`relative flex min-w-0 items-baseline gap-3 py-3 ${isOwner ? "hover:before:bg-fg/4 before:rounded-row before:absolute before:-inset-x-2 before:inset-y-0 before:transition-[background-color] before:duration-(--speed-quick)" : ""}`}
            key={version.n}
          >
            <span className="text-muted w-6 shrink-0 text-xs tabular-nums">
              {version.n}
            </span>
            <span className="min-w-0 flex-1">
              {isOwner ? (
                <PageLink
                  aria-current={version.n === current ? "page" : undefined}
                  className={`${WHOLE_LINK} aria-[current=page]:font-heading wrap-anywhere`}
                  href={hrefOf({
                    kind: "dotfiles",
                    part: "changes",
                    set: row.id,
                    version: version.n,
                  })}
                >
                  {whatOf(version)}
                </PageLink>
              ) : (
                <span className="wrap-anywhere">{whatOf(version)}</span>
              )}
              <span className="text-muted block text-xs">
                <SavedBy now={now} version={version} />
              </span>
            </span>
          </li>
        ))}
      </ul>
      <ShowAll
        count={all.length}
        isWhole={isWhole}
        onPress={() => {
          setIsWhole(!isWhole);
        }}
      />
    </Section>
  );
};
