import { withheldOf } from "@/lib/host";
import type { Machine } from "@/lib/machines";
import { compareVersions } from "@/lib/version";

/** The last devboxd that cannot tell what a machine talks to. */
export const SILENT_UNTIL = "0.2.0";

/**
 * Why the hub is not asked what `machine` talks to, or null where it is. `too-old` comes before what
 * the machine allows, since an older devboxd refuses an `enroll` that names an op it does not know.
 */
export const untoldOf = (machine: Machine) => {
  const withheld = withheldOf(machine, ["connections"]);
  const version = machine.daemon?.version ?? "";
  const order = compareVersions(version, SILENT_UNTIL);

  return withheld?.why === "not-allowed" && order !== null && order <= 0
    ? ({ version, why: "too-old" } as const)
    : withheld;
};

/** Why a machine's connections are not known. */
export type Untold = NonNullable<ReturnType<typeof untoldOf>>;
