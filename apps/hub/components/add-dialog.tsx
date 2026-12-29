"use client";

import { use, useEffect, useRef, useState, useSyncExternalStore } from "react";
import type { PropsWithChildren } from "react";

import { useFocusNext } from "@/components/actions";
import type { AddAbout } from "@/components/adding";
import { AddToken } from "@/components/agent-tokens";
import { BackupSetup } from "@/components/backup-setup";
import { SystemMark } from "@/components/brand";
import { ConnectCloudflare } from "@/components/cloudflare";
import { Progress, useCopying } from "@/components/copy-progress";
import { DatabaseForm } from "@/components/database-form";
import { ACTION, CardFoot, PRIMARY, SMALL_ACTION } from "@/components/frame";
import { TEXT_LINK, ToolSearch } from "@/components/list";
import { useNoticePlaces } from "@/components/looks";
import { AddPlace } from "@/components/notice-places";
import { PageLink } from "@/components/page-link";
import { Pick, PickList, Settled } from "@/components/pick-list";
import { Clipped } from "@/components/popover";
import { RoleText } from "@/components/role";
import { AroundContext } from "@/lib/around";
import type { OneTick } from "@/lib/copy-setup";
import {
  copyingStore,
  copyingTo,
  getServerCopyings,
  isCopying,
} from "@/lib/copying";
import type { Copying } from "@/lib/copying";
import { listed } from "@/lib/count";
import { countWords, daemonHubOf } from "@/lib/host";
import type { Machine } from "@/lib/machines";
import { install } from "@/lib/market-asks";
import { entryName, hasForm } from "@/lib/market-ids";
import type { EntryId } from "@/lib/market-ids";
import { installStand, ownMachines, tickOf } from "@/lib/market-standing";
import type { InstallStand } from "@/lib/market-standing";
import { addingOf } from "@/lib/marketplace";
import { useMay } from "@/lib/my-role";
import { hrefOf } from "@/lib/route";

export { EntryTile } from "@/components/market-tile";

const Name = ({ machine }: { machine: Machine }) => (
  <span className="flex min-w-0 items-baseline gap-2">
    <span className="flex self-center">
      <SystemMark machine={machine} />
    </span>
    <Clipped>{machine.name}</Clipped>
  </span>
);

const Going = ({
  copying,
  machine,
  now,
  tick,
}: {
  copying: Copying;
  machine: Machine;
  now: number;
  tick: OneTick;
}) => {
  const isHeldBack = copying.phase === "refused" || copying.phase === "stopped";
  const waits = copying.phase === "stopped" && copying.waits;

  return (
    <li className="flex flex-col pt-2">
      <span className="flex items-center gap-3 px-3 text-sm">
        <span aria-hidden="true" className="w-3 shrink-0" />
        <Name machine={machine} />
      </span>
      <Progress copying={copying} now={now} to={machine} work="install">
        {isHeldBack ? (
          <button
            aria-label={
              waits
                ? `Restart T3 Code on ${machine.name} and go on`
                : `Try again on ${machine.name}`
            }
            className={SMALL_ACTION}
            onClick={() => {
              install(tick, machine, waits);
            }}
            type="button"
          >
            {waits ? "Restart and go on" : "Try again"}
          </button>
        ) : null}
      </Progress>
    </li>
  );
};

interface MachineRowProps {
  isPicked: boolean;
  isPutThere: boolean;
  machine: Machine;
  now: number;
  onToggle: () => void;
  stand: InstallStand;
  tick: OneTick;
}

const MachineRow = ({
  isPicked,
  isPutThere,
  machine,
  now,
  onToggle,
  stand,
  tick,
}: MachineRowProps) => {
  const { name } = machine;

  useCopying(machine);

  useEffect(
    () => () => {
      copyingStore.forgetRefused(name);
    },
    [name]
  );

  if (stand.kind === "going") {
    return (
      <Going copying={stand.copying} machine={machine} now={now} tick={tick} />
    );
  }

  if (stand.kind === "open") {
    return (
      <Pick on={isPicked} onToggle={onToggle}>
        <Name machine={machine} />
        {stand.note === null ? null : (
          <span className="text-muted text-xs">{stand.note}</span>
        )}
      </Pick>
    );
  }

  return (
    <Settled on={stand.kind === "has"}>
      <Name machine={machine} />
      <span className="text-xs">
        {isPutThere && stand.kind === "has" ? "Installed" : stand.note}
      </span>
    </Settled>
  );
};

const whatItRuns = (
  id: EntryId,
  picked: readonly { machine: Machine; restarts: readonly string[] }[]
) => {
  const [first] = picked;
  const name = entryName(id);

  if (first === undefined) {
    return null;
  }

  const who = picked.length === 1 ? first.machine.name : "Each of them";
  const ended = picked.filter(({ restarts }) => restarts.length > 0);

  return (
    <>
      {who} runs <code className="font-mono text-xs">devbox up</code> with{" "}
      {`${name} added to what it has. Nothing comes off.`}
      {ended.length === 0
        ? null
        : ` T3 Code restarts on ${listed(ended.map(({ machine }) => machine.name))}, which ends the agent sessions open in it.`}
    </>
  );
};

const LEAST_SEARCHED = 8;

const firstPick = (
  tick: OneTick,
  machines: readonly Machine[],
  asked: string | null
) => {
  const open = machines.filter(
    (machine) => installStand(tick, machine, null).kind === "open"
  );

  const first = open.find(({ name }) => name === asked) ?? open.at(0);

  return new Set(first === undefined ? [] : [first.name]);
};

const noteOf = (
  id: EntryId,
  stands: readonly InstallStand[],
  { hasPicked, isOffering }: { hasPicked: boolean; isOffering: boolean }
) => {
  const isGoing = stands.some(
    (stand) => stand.kind === "going" && isCopying(stand.copying)
  );

  if (isGoing) {
    return "You can close this. It goes on by itself.";
  }

  if (stands.some(({ kind }) => kind === "open")) {
    return isOffering && !hasPicked ? "Pick a machine first." : null;
  }

  return stands.every(({ kind }) => kind === "has")
    ? `Every machine has ${entryName(id)}.`
    : null;
};

interface InstallProps {
  asked: string | null;
  id: EntryId;
  machines: readonly Machine[];
  now: number;
  onClose: () => void;
  tick: OneTick;
}

const Install = ({ asked, id, machines, now, onClose, tick }: InstallProps) => {
  const copyings = useSyncExternalStore(
    copyingStore.subscribe,
    copyingStore.getCopyings,
    getServerCopyings
  );

  const [picks, setPicks] = useState<ReadonlySet<string>>(() =>
    firstPick(tick, machines, asked)
  );

  const [sent, setSent] = useState<ReadonlySet<string>>(new Set());
  const [typed, setTyped] = useState("");
  const close = useRef<HTMLButtonElement>(null);
  const isSearched = machines.length >= LEAST_SEARCHED;
  const word = isSearched ? typed.trim().toLowerCase() : "";

  const rows = machines.map((machine) => ({
    machine,
    stand: installStand(
      tick,
      machine,
      copyingTo(copyings.get(machine.name), machine)
    ),
  }));

  const picked = rows.flatMap(({ machine, stand }) =>
    stand.kind === "open" && picks.has(machine.name)
      ? [{ machine, restarts: stand.restarts }]
      : []
  );

  const shown = rows.filter(({ machine }) =>
    machine.name.toLowerCase().includes(word)
  );

  const hasOpen = rows.some(({ stand }) => stand.kind === "open");
  const isAsked = sent.size > 0 && picked.length === 0;
  const isOffering = hasOpen && !isAsked;

  useFocusNext(close, isOffering);

  return (
    <form
      onSubmit={(event) => {
        event.preventDefault();

        for (const { machine, restarts } of picked) {
          install(tick, machine, restarts.length > 0);
        }

        setSent(
          new Set([...sent, ...picked.map(({ machine }) => machine.name)])
        );
        setPicks(new Set());
      }}
    >
      <div className="flex flex-col gap-3 p-4">
        {isSearched ? (
          <div className="flex">
            <ToolSearch
              label="Find a machine"
              onChange={setTyped}
              value={typed}
            />
          </div>
        ) : null}
        {machines.length === 0 ? (
          <p className="text-sm">
            This hub has no machine yet.{" "}
            <PageLink
              className={TEXT_LINK}
              href={hrefOf({ kind: "provision", way: "code" })}
            >
              Add one
            </PageLink>
            .
          </p>
        ) : (
          <PickList full={!isSearched}>
            {shown.map(({ machine, stand }) => (
              <MachineRow
                isPicked={picks.has(machine.name)}
                isPutThere={sent.has(machine.name)}
                key={machine.name}
                machine={machine}
                now={now}
                onToggle={() => {
                  const next = new Set(picks);

                  if (!next.delete(machine.name)) {
                    next.add(machine.name);
                  }

                  setPicks(next);
                }}
                stand={stand}
                tick={tick}
              />
            ))}
          </PickList>
        )}
        <p className="text-muted text-sm leading-normal wrap-anywhere empty:hidden">
          {whatItRuns(id, picked)}
        </p>
      </div>
      <CardFoot
        note={
          <output>
            {noteOf(
              id,
              rows.map(({ stand }) => stand),
              { isOffering, hasPicked: picked.length > 0 }
            )}
          </output>
        }
      >
        <button className={ACTION} onClick={onClose} ref={close} type="button">
          {isOffering && sent.size === 0 ? "Cancel" : "Close"}
        </button>
        {isOffering ? (
          <button
            className={PRIMARY}
            disabled={picked.length === 0}
            type="submit"
          >
            <span className="block max-w-48 truncate">
              {picked.length > 1
                ? `Install on ${countWords(picked.length, "machine")}`
                : `Install on ${picked[0]?.machine.name ?? "a machine"}`}
            </span>
          </button>
        ) : null}
      </CardFoot>
    </form>
  );
};

const Places = ({
  id,
  snapshot,
}: Pick<AddAbout, "snapshot"> & {
  id: Parameters<typeof AddPlace>[0]["service"];
}) => {
  const { canSave, places } = useNoticePlaces(snapshot.generatedAt);

  return <AddPlace canSave={canSave} places={places} service={id} />;
};

interface AddFormProps extends AddAbout {
  id: EntryId;
  machine: string | null;
}

const FORM_ROUTE = { kind: "database-form" } as const;

const Padded = ({ children }: PropsWithChildren) => (
  <div className="p-4">{children}</div>
);

const Fields = ({ id, machine, now, projects, snapshot }: AddFormProps) => {
  const around = use(AroundContext);
  const tick = tickOf(id);
  const { enroll, key, machines } = snapshot;
  const onClose = around?.close ?? (() => null);

  if (!hasForm(id)) {
    return tick === null ? null : (
      <Install
        asked={machine}
        id={id}
        machines={ownMachines(machines)}
        now={now}
        onClose={onClose}
        tick={tick}
      />
    );
  }

  switch (id) {
    case "postgres": {
      return (
        <Padded>
          <DatabaseForm
            heading="h3"
            hub={daemonHubOf(enroll, key)}
            machines={machines}
            projects={projects.projects}
            route={machine === null ? FORM_ROUTE : { ...FORM_ROUTE, machine }}
          />
        </Padded>
      );
    }

    case "b2":
    case "r2":
    case "s3": {
      return (
        <Padded>
          <BackupSetup
            heading="h3"
            machine={machine ?? undefined}
            machines={machines}
            place={id === "r2" ? "r2" : "s3"}
          />
        </Padded>
      );
    }

    case "discord":
    case "ntfy":
    case "slack":
    case "webhook": {
      return <Places id={id} snapshot={snapshot} />;
    }

    case "cloudflare": {
      return <ConnectCloudflare />;
    }

    case "mcp": {
      return <AddToken onClose={onClose} />;
    }

    default: {
      return id satisfies never;
    }
  }
};

/** What the add dialog holds for one entry: its form, or why the person may not add it. */
export const AddForm = (props: AddFormProps) => {
  const { ask, what } = addingOf(props.id);
  const may = useMay();

  return may(ask) ? (
    <Fields {...props} />
  ) : (
    <p className="p-4 text-sm">
      <RoleText ask={ask} what={what} />
    </p>
  );
};
