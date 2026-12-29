"use client";

import { AgentTokens } from "@/components/agent-tokens";
import { SystemMark } from "@/components/brand";
import { CloudflareCard, Tunnels } from "@/components/cloudflare";
import { DatabaseMending, RefusedOr } from "@/components/database-acts";
import { DatabaseStandingText } from "@/components/database-parts";
import { Section } from "@/components/frame";
import { TEXT_LINK } from "@/components/list";
import { SeverityMark } from "@/components/mark";
import { McpCommand } from "@/components/mcp-command";
import {
  MemoryMending,
  MemoryMenu,
  useMemoryActs,
  useMemoryRestore,
} from "@/components/memory-acts";
import { NoticePlaces } from "@/components/notice-places";
import { PageLink } from "@/components/page-link";
import { Setting, SettingCard } from "@/components/setting";
import { addingStore } from "@/lib/adding";
import { BACKUP_TEXT, memoryMendOf } from "@/lib/backups";
import type { BackupState } from "@/lib/backups";
import { databasesIn, engineText } from "@/lib/databases";
import type { FleetDatabase } from "@/lib/databases";
import type { HubSettings } from "@/lib/hub-settings";
import { MCP_ADD } from "@/lib/integrations";
import { databaseTabFor } from "@/lib/look";
import type { Look } from "@/lib/look";
import type { Machine, Snapshot } from "@/lib/machines";
import type { FormEntryId } from "@/lib/market-ids";
import { backupsAt } from "@/lib/market-standing";
import type { NoticePlace } from "@/lib/notice-places";
import { hrefOf } from "@/lib/route";

type DatabaseLook = Extract<Look, { kind: "database" }>;

const FEW = 6;

const DatabaseRow = ({
  database,
  look,
}: {
  database: FleetDatabase;
  look: DatabaseLook | undefined;
}) => {
  const { machine, name } = database;

  return (
    <Setting
      about={`${engineText(database)} on ${machine}`}
      more={
        look === undefined ? undefined : (
          <DatabaseMending
            className="flex empty:hidden"
            database={database}
            mend={look.mend}
            tab={databaseTabFor(look.trouble)}
          />
        )
      }
      name={
        <PageLink
          className={TEXT_LINK}
          href={hrefOf({ machine, name, kind: "database", tab: "overview" })}
        >
          {name}
        </PageLink>
      }
    >
      <DatabaseStandingText alone database={database} />
    </Setting>
  );
};

const DatabasesHere = ({
  looks,
  machines,
}: {
  looks: readonly Look[];
  machines: readonly Machine[];
}) => {
  const troubled = new Map(
    looks.flatMap((look) =>
      look.kind === "database"
        ? [[`${look.database.machine}/${look.database.name}`, look] as const]
        : []
    )
  );

  const lookAt = ({ machine, name }: FleetDatabase) =>
    troubled.get(`${machine}/${name}`);

  const databases = databasesIn(machines).toSorted(
    (one, other) =>
      Number(lookAt(other) !== undefined) - Number(lookAt(one) !== undefined)
  );

  return (
    <Section
      action={
        databases.length > FEW ? (
          <PageLink
            className={`${TEXT_LINK} text-muted text-sm`}
            href={hrefOf({ kind: "databases" })}
          >
            {`All ${databases.length}`}
          </PageLink>
        ) : undefined
      }
      title="Your databases"
    >
      <SettingCard>
        {databases.slice(0, FEW).map((database) => (
          <DatabaseRow
            database={database}
            key={`${database.machine}/${database.name}`}
            look={lookAt(database)}
          />
        ))}
      </SettingCard>
    </Section>
  );
};

const BackupRow = ({
  machine,
  state,
}: {
  machine: Machine;
  state: BackupState;
}) => {
  const acts = useMemoryActs(machine);
  const { open, panel } = useMemoryRestore(machine);
  const mend = memoryMendOf(state, machine);
  const isTrouble = state === "failed" || state === "stale";

  return (
    <Setting
      about={
        isTrouble ? (
          <span className="text-fg flex items-center gap-2">
            <SeverityMark severity="warning" />
            {BACKUP_TEXT[state]}
          </span>
        ) : (
          BACKUP_TEXT[state]
        )
      }
      mark={<SystemMark machine={machine} />}
      more={
        acts.refused === null && panel === null ? undefined : (
          <>
            {acts.refused === null ? null : (
              <RefusedOr refused={acts.refused}>{null}</RefusedOr>
            )}
            {panel}
          </>
        )
      }
      name={machine.name}
    >
      <MemoryMending acts={acts} machine={machine} mend={mend} />
      <MemoryMenu
        acts={acts}
        isAnswering={panel !== null}
        machine={machine}
        onRestore={open}
        shown={mend}
      />
    </Setting>
  );
};

interface EntryAddedProps {
  canSave: boolean;
  id: FormEntryId;
  looks: readonly Look[];
  /** Where the hub sends its notices, or null while it has not said. */
  places: readonly NoticePlace[] | null;
  /** How the hub is set up, or null when it did not say. */
  settings: HubSettings | null;
  snapshot: Snapshot;
}

/** What this hub has of an entry that a form added: its state, its settings, and what can be done. */
export const EntryAdded = ({
  canSave,
  id,
  looks,
  places,
  settings,
  snapshot,
}: EntryAddedProps) => {
  switch (id) {
    case "postgres": {
      return <DatabasesHere looks={looks} machines={snapshot.machines} />;
    }

    case "b2":
    case "r2":
    case "s3": {
      return (
        <Section title="Agent memory">
          <SettingCard>
            {backupsAt(id, snapshot).map((row) => (
              <BackupRow key={row.machine.name} {...row} />
            ))}
          </SettingCard>
        </Section>
      );
    }

    case "discord":
    case "ntfy":
    case "slack":
    case "webhook": {
      return (
        <NoticePlaces
          canSave={canSave}
          places={places ?? []}
          service={id}
          settings={settings}
        />
      );
    }

    case "cloudflare": {
      const { cloudflare, tunnels = [] } = snapshot;

      return (
        <>
          {cloudflare === null ? null : (
            <CloudflareCard cloudflare={cloudflare} />
          )}
          {tunnels.length === 0 ? null : <Tunnels tunnels={tunnels} />}
        </>
      );
    }

    case "mcp": {
      return (
        <>
          <AgentTokens
            onNew={() => {
              addingStore.open("mcp");
            }}
          />
          <Section title="Add it to an agent">
            <div className="flex flex-col gap-3">
              <p className="text-muted text-sm">{MCP_ADD}</p>
              <McpCommand />
            </div>
          </Section>
        </>
      );
    }

    default: {
      return id satisfies never;
    }
  }
};
