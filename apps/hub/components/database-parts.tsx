import { Unknown } from "@/components/frame";
import { RunMark, SeverityMark } from "@/components/mark";
import { When } from "@/components/project-releases";
import { Offline } from "@/components/standing";
import {
  backupKind,
  databaseStanding,
  databaseWorkedAt,
  isBackupFailed,
} from "@/lib/databases";
import type { DatabaseStanding, FleetDatabase } from "@/lib/databases";

const STANDING = {
  down: { mark: "failed", text: "Not running" },
  failed: { mark: "failed", text: "Never worked" },
  held: { mark: "failed", text: "Update failed" },
  settling: { mark: "running", text: "On its way" },
  up: { mark: "ok", text: "Running" },
} satisfies Record<DatabaseStanding, { mark: string; text: string }>;

interface DatabaseStandingProps {
  /** Leaves out the space an empty mark keeps, where no other row lines up with this one. */
  alone?: boolean;
  database: FleetDatabase;
}

/**
 * How a database stands, in words beside its mark. Of one whose machine is away the hub knows
 * nothing newer, so that is all this says.
 */
export const DatabaseStandingText = ({
  alone = false,
  database,
}: DatabaseStandingProps) => {
  if (!database.online) {
    return <Offline />;
  }

  const { mark, text } = STANDING[databaseStanding(database)];
  const isQuiet = mark === "ok";

  return (
    <span
      className={`flex items-center gap-2 ${isQuiet ? "text-muted" : "text-fg"}`}
    >
      {alone && isQuiet ? null : <RunMark status={mark} />}
      {text}
    </span>
  );
};

/** When the last backup of a database that worked ended, or why there is none to name. */
export const LastBackup = ({
  database,
  now,
}: {
  database: FleetDatabase;
  now: number;
}) => {
  const kind = backupKind(database);
  const worked = databaseWorkedAt(database);

  if (kind === "old") {
    return <Unknown />;
  }

  if (kind === "none") {
    return <span className="text-muted">Not set up</span>;
  }

  if (database.backup?.running === true && database.online) {
    return (
      <span className="flex items-center gap-2">
        <RunMark status="running" />
        Backing up now
      </span>
    );
  }

  const at = worked === null ? null : <When at={worked} now={now} />;

  if (isBackupFailed(database)) {
    return (
      <span className="flex items-center gap-2">
        <SeverityMark severity="warning" />
        <span>
          The last one failed
          {at === null ? null : (
            <span className="text-muted">
              {", one worked "}
              {at}
            </span>
          )}
        </span>
      </span>
    );
  }

  return <span className="text-muted">{at ?? "None yet"}</span>;
};
