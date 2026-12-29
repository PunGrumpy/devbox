"use client";

import type { ReactNode } from "react";

import { DatabaseMending, RefusedOr } from "@/components/database-acts";
import {
  EmptyCard,
  PANEL,
  Section,
  SMALL_ACTION,
  SMALL_ACTION_LINK,
  WHOLE_LINK,
} from "@/components/frame";
import { TickMark } from "@/components/icons";
import { TEXT_LINK } from "@/components/list";
import { SeverityMark } from "@/components/mark";
import { INSTALLED_ROW } from "@/components/market-list";
import { AskedProgress, useAsked } from "@/components/market-machines";
import { FirstRows } from "@/components/market-rows";
import { EntryTile } from "@/components/market-tile";
import { MemoryMending, useMemoryActs } from "@/components/memory-acts";
import { PageLink } from "@/components/page-link";
import {
  SignInActs,
  SignInBody,
  useSettledSignIns,
  useSignIn,
  useSigningIns,
} from "@/components/sign-in";
import { memoryMendOf } from "@/lib/backups";
import type { OneTick } from "@/lib/copy-setup";
import { listed } from "@/lib/count";
import { countWords } from "@/lib/host";
import { databaseTabFor } from "@/lib/look";
import type { Account, Machine } from "@/lib/machines";
import { install, startAgain } from "@/lib/market-asks";
import { entryName } from "@/lib/market-ids";
import type { EntryId } from "@/lib/market-ids";
import {
  canChange,
  installStand,
  onMachine,
  tickOf,
  versionOn,
} from "@/lib/market-standing";
import type { Need, Standing } from "@/lib/market-standing";
import { useMay } from "@/lib/my-role";
import { hrefOf } from "@/lib/route";
import { signInDriver } from "@/lib/sign-ins";
import { isDoneHere } from "@/lib/signing-in";

interface RowProps {
  act?: ReactNode;
  children: ReactNode;
  id: EntryId;
  more?: ReactNode;
}

const Row = ({ act, children, id, more }: RowProps) => (
  <li
    className={`hover:bg-fg/4 transition-[background-color] duration-(--speed-quick) ${INSTALLED_ROW}`}
  >
    <EntryTile id={id} size={32} />
    <h3 className="font-heading min-w-0">
      <PageLink
        className={WHOLE_LINK}
        href={hrefOf({ entry: id, kind: "marketplace" })}
      >
        {entryName(id)}
      </PageLink>
    </h3>
    <div className="min-w-0 wrap-anywhere @max-2xl:col-span-2 @max-2xl:col-start-2 @max-2xl:row-start-2">
      {children}
    </div>
    <div className="relative z-1 flex items-center justify-end @max-2xl:col-start-3 @max-2xl:row-start-1">
      {act}
    </div>
    {more === undefined || more === null ? null : (
      <div className="relative z-1 col-span-full min-w-0">{more}</div>
    )}
  </li>
);

const Said = ({ children }: { children: string }) => (
  <span className="flex items-start gap-2">
    <SeverityMark severity="warning" />
    <span className="min-w-0">{children}</span>
  </span>
);

const EntryLink = ({ children, id }: { children: string; id: EntryId }) => (
  <PageLink
    aria-label={`${children}, ${entryName(id)}`}
    className={SMALL_ACTION_LINK}
    href={hrefOf({ entry: id, kind: "marketplace" })}
  >
    {children}
  </PageLink>
);

type Of<Kind extends Need["kind"]> = Extract<Need, { readonly kind: Kind }>;

const SignInHere = ({
  account,
  need: { id, machine, said },
}: {
  account: Account;
  need: Of<"sign-in">;
}) => {
  const signingIns = useSigningIns();
  const signIn = useSignIn(machine, account, signingIns);

  const isDone =
    signIn.turn === null && isDoneHere(signingIns, machine.name, account.id);

  return isDone ? (
    <Row id={id}>
      <span className="flex items-center gap-2">
        <TickMark className="size-3 shrink-0" />
        {`${account.name} is signed in on ${machine.name}.`}
      </span>
    </Row>
  ) : (
    <Row
      act={<SignInActs account={account} machine={machine} signIn={signIn} />}
      id={id}
      more={<SignInBody account={account} machine={machine} signIn={signIn} />}
    >
      <Said>{said}</Said>
    </Row>
  );
};

const SignInNeed = ({ need }: { need: Of<"sign-in"> }) => {
  const may = useMay();
  const { accounts, id, machine, said } = need;
  const [only] = accounts;

  if (
    only !== undefined &&
    accounts.length === 1 &&
    may("sign-in") &&
    signInDriver(machine, only) !== null
  ) {
    return <SignInHere account={only} need={need} />;
  }

  return (
    <Row
      act={may("sign-in") ? <EntryLink id={id}>Sign in</EntryLink> : null}
      id={id}
    >
      <Said>{said}</Said>
    </Row>
  );
};

const AgainNeed = ({
  need: { id, machine, said },
  now,
  tick,
}: {
  need: Of<"again">;
  now: number;
  tick: OneTick;
}) => {
  const may = useMay();
  const asked = useAsked(tick, machine);
  const isStopped = onMachine(tick, machine).kind === "stopped";

  const canAsk = isStopped
    ? canChange(machine)
    : may("copy") && installStand(tick, machine, null).kind === "open";

  const label = isStopped ? "Start it" : "Try again";

  return (
    <Row
      act={
        asked.shown === null && canAsk ? (
          <button
            aria-label={`${label}, ${entryName(id)} on ${machine.name}`}
            className={SMALL_ACTION}
            disabled={asked.isBusy}
            onClick={() => {
              if (isStopped) {
                startAgain(tick, machine);
              } else {
                install(tick, machine, false);
              }
            }}
            type="button"
          >
            {label}
          </button>
        ) : null
      }
      id={id}
      more={
        asked.shown === null ? null : (
          <AskedProgress
            asked={asked}
            machine={machine}
            now={now}
            tick={tick}
          />
        )
      }
    >
      <Said>{said}</Said>
    </Row>
  );
};

const BackupNeed = ({ need }: { need: Of<"backup"> }) => {
  const { id, machine, said, state } = need;
  const acts = useMemoryActs(machine);

  return (
    <Row
      act={
        <MemoryMending
          acts={acts}
          machine={machine}
          mend={memoryMendOf(state, machine)}
        />
      }
      id={id}
      more={
        acts.refused === null ? null : (
          <RefusedOr refused={acts.refused}>{null}</RefusedOr>
        )
      }
    >
      <Said>{said}</Said>
    </Row>
  );
};

const NeedRow = ({ need, now }: { need: Need; now: number }) => {
  const may = useMay();

  switch (need.kind) {
    case "again": {
      const tick = tickOf(need.id);

      return tick === null ? null : (
        <AgainNeed need={need} now={now} tick={tick} />
      );
    }

    case "backup": {
      return <BackupNeed need={need} />;
    }

    case "database": {
      const { look } = need;

      return (
        <Row
          act={
            <DatabaseMending
              className="flex empty:hidden"
              database={look.database}
              mend={look.mend}
              tab={databaseTabFor(look.trouble)}
            />
          }
          id={need.id}
        >
          <Said>{need.said}</Said>
        </Row>
      );
    }

    case "place": {
      return (
        <Row
          act={
            may("change-notice-place") ? (
              <EntryLink id={need.id}>Replace address</EntryLink>
            ) : null
          }
          id={need.id}
        >
          <Said>{need.said}</Said>
        </Row>
      );
    }

    case "sign-in": {
      return <SignInNeed need={need} />;
    }

    case "token": {
      return (
        <Row
          act={
            may("replace-agent-token") ? (
              <EntryLink id={need.id}>Replace</EntryLink>
            ) : null
          }
          id={need.id}
        >
          <Said>{need.said}</Said>
        </Row>
      );
    }

    default: {
      return need satisfies never;
    }
  }
};

const FEW_NAMES = 3;

const whereText = ({ on, said }: Standing) => {
  if (said !== null) {
    return said;
  }

  if (on.length === 0) {
    return "On its way";
  }

  return on.length > FEW_NAMES ? countWords(on.length, "machine") : listed(on);
};

const versionsOf = ({ id, on }: Standing, machines: readonly Machine[]) => {
  const tick = tickOf(id);
  const there = new Set(on);

  const versions =
    tick === null
      ? []
      : machines.flatMap((machine) =>
          there.has(machine.name) ? [versionOn(tick, machine)] : []
        );

  const [first, ...more] = [
    ...new Set(versions.filter((version) => version !== null)),
  ];

  if (first === undefined) {
    return null;
  }

  return more.length === 0 ? first : `${more.length + 1} versions`;
};

const keyOf = (need: Need) => {
  if (need.kind === "place") {
    return need.place.id;
  }

  if (need.kind === "token") {
    return need.token.id;
  }

  return need.kind === "database"
    ? `${need.look.database.machine}/${need.look.database.name}`
    : need.machine.name;
};

const ROWS = `${PANEL} divide-line divide-y overflow-hidden`;

interface InstalledProps {
  machines: readonly Machine[];
  now: number;
  standings: readonly Standing[];
}

/** What this hub has: first what needs a person, each with the one act that mends it, then what works. */
export const Installed = ({ machines, now, standings }: InstalledProps) => {
  const needs = standings.flatMap((standing) => standing.needs);

  const works = standings.filter(
    ({ isIn, needs: wanting, on, said }) =>
      isIn && (on.length > 0 || said !== null || wanting.length === 0)
  );

  useSettledSignIns(machines);

  if (needs.length === 0 && works.length === 0) {
    return (
      <EmptyCard>
        Nothing is added yet.
        <PageLink className={TEXT_LINK} href={hrefOf({ kind: "marketplace" })}>
          See what there is
        </PageLink>
      </EmptyCard>
    );
  }

  return (
    <>
      {needs.length === 0 ? null : (
        <FirstRows count={needs.length} rows={needs} title="Needs you">
          {(shown) => (
            <ul className={ROWS}>
              {shown.map((need) => (
                <NeedRow
                  key={`${need.id} ${need.kind} ${keyOf(need)}`}
                  need={need}
                  now={now}
                />
              ))}
            </ul>
          )}
        </FirstRows>
      )}
      {works.length === 0 ? null : (
        <Section count={works.length} title="Works">
          <ul className={ROWS}>
            {works.map((standing) => (
              <Row
                act={
                  <span className="text-muted text-xs tabular-nums">
                    {versionsOf(standing, machines)}
                  </span>
                }
                id={standing.id}
                key={standing.id}
              >
                <span className="text-muted">{whereText(standing)}</span>
              </Row>
            ))}
          </ul>
        </Section>
      )}
    </>
  );
};
