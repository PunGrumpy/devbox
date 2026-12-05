import {
  appendChunk,
  EMPTY_LOG,
  failureReason,
  missedRead,
  outcomeOf,
  reports,
} from "@/lib/install";
import type { InstallRequest, Job, Log, LogChunk } from "@/lib/install";
import type { Machine } from "@/lib/machines";
import {
  commandFor,
  DEFAULTS,
  SSH_PORT,
  targetProblems,
  toggled,
} from "@/lib/recipe";
import type { Problems, Recipe, Spec, Target, Tick } from "@/lib/recipe";

/**
 * How the new machine gets devbox: one of your machines installs it over ssh, or you paste a
 * command on the machine itself.
 */
export type Way = "install" | "paste";

/** How one of your machines reaches the new one over ssh, as typed. */
export interface TargetFields {
  readonly user: string;
  readonly host: string;
  readonly port: string;
  readonly jump: string;
}

/** A one-time code the hub made for the machine `name`, and the hub's address. */
export interface Minted {
  readonly code: string;
  readonly expiresAt: string;
  readonly name: string;
  readonly url: string;
}

/**
 * What the dialog has seen of a machine by the new machine's name reporting to this hub since the
 * install began: one that already reported then and has not stopped (`old`), none (`none`), or one
 * that started to report after a list showed none (`new`). Only a `new` report shows that this
 * install's machine reports.
 */
export type Report = "old" | "none" | "new";

/**
 * Where the dialog is. While the person edits, a command may have its code (`minted`). An install
 * starts, then runs while the page reads its log, then fails with a reason, or ends well and waits
 * for a new report from the new machine, which it then leads to.
 */
export type Phase =
  | { readonly kind: "editing"; readonly failure: string | null }
  | { readonly kind: "minting" }
  | { readonly kind: "minted"; readonly minted: Minted }
  | { readonly kind: "starting" }
  | {
      readonly kind: "installing";
      readonly job: Job;
      readonly log: Log;
      readonly report: Report;
    }
  | {
      readonly kind: "waiting";
      readonly job: Job;
      readonly log: Log;
      readonly report: Report;
    }
  | { readonly kind: "joined"; readonly job: Job; readonly log: Log }
  | {
      readonly kind: "failed";
      readonly job: Job;
      readonly log: Log;
      readonly reason: string;
    };

export interface Sheet extends Spec {
  readonly name: string;
  /** The way the person chose. With no machine of yours that can install, it is `paste` whatever this says. */
  readonly way: Way;
  readonly target: TargetFields;
  /** Which of your machines installs it. */
  readonly installer: string;
  readonly phase: Phase;
}

/** What the person changes on the sheet. */
type EditEvent =
  | { readonly type: "name"; readonly value: string }
  | { readonly type: "way"; readonly value: Way }
  | {
      readonly type: "target";
      readonly field: keyof TargetFields;
      readonly value: string;
    }
  | { readonly type: "installer"; readonly value: string }
  | { readonly type: "tick"; readonly tick: Tick }
  | { readonly type: "defaults" };

/** How making a command's one-time code goes. */
type MintEvent =
  | { readonly type: "minting" }
  | { readonly type: "minted"; readonly minted: Minted }
  | { readonly type: "expired"; readonly code: string }
  | { readonly type: "failed"; readonly message: string };

/** How an install from one of your machines goes. */
type InstallEvent =
  | { readonly type: "starting" }
  | {
      readonly type: "started";
      readonly job: Job;
      readonly machines: readonly Machine[];
    }
  | { readonly type: "refused"; readonly message: string }
  | { readonly type: "logged"; readonly chunk: LogChunk }
  | { readonly type: "unread"; readonly message: string }
  | { readonly type: "listed"; readonly machines: readonly Machine[] }
  | { readonly type: "back" };

export type SheetEvent = EditEvent | MintEvent | InstallEvent;

const EDITING: Phase = { failure: null, kind: "editing" };

/**
 * A new sheet for the machine `name`, with devbox's defaults ticked, installed from `installer`
 * when one of your machines can.
 */
export const startSheet = (name: string, installer = "") => {
  const sheet: Sheet = {
    name,
    installer,
    ...DEFAULTS,
    phase: EDITING,
    target: { host: "", jump: "", port: "", user: "" },
    way: "install",
  };

  return sheet;
};

/** The way the sheet takes: the one chosen, or pasting on the machine when none of yours can install. */
export const wayOf = (sheet: Sheet, installers: readonly string[]) =>
  installers.length === 0 ? ("paste" satisfies Way) : sheet.way;

/** The phases in which an install has a run and a log to show. */
export type Progress = Exclude<
  Phase,
  | { kind: "editing" }
  | { kind: "minting" }
  | { kind: "minted" }
  | { kind: "starting" }
>;

const PROGRESS: ReadonlySet<Phase["kind"]> = new Set([
  "installing",
  "waiting",
  "joined",
  "failed",
]);

/** Whether the dialog shows an install's progress rather than the button that starts one. */
export const hasProgress = (phase: Phase): phase is Progress =>
  PROGRESS.has(phase.kind);

/** Whether the person can still change the sheet: not while an install starts or runs. */
export const editable = ({ phase }: Sheet) =>
  phase.kind === "editing" ||
  phase.kind === "minting" ||
  phase.kind === "minted";

const edited = (sheet: Sheet, event: EditEvent) => {
  switch (event.type) {
    case "name": {
      return { ...sheet, name: event.value, phase: EDITING };
    }

    case "way": {
      return { ...sheet, way: event.value };
    }

    case "target": {
      return {
        ...sheet,
        target: { ...sheet.target, [event.field]: event.value },
      };
    }

    case "installer": {
      return { ...sheet, installer: event.value };
    }

    case "tick": {
      return { ...sheet, ...toggled(sheet, event.tick) };
    }

    case "defaults": {
      return { ...sheet, ...DEFAULTS };
    }

    default: {
      return event satisfies never;
    }
  }
};

const withPhase = (sheet: Sheet, phase: Phase) => ({ ...sheet, phase });

const minting = (sheet: Sheet, event: MintEvent) => {
  const { phase } = sheet;

  switch (event.type) {
    case "minting": {
      return phase.kind === "editing"
        ? withPhase(sheet, { kind: "minting" })
        : sheet;
    }

    case "minted": {
      if (phase.kind !== "minting") {
        return sheet;
      }

      return withPhase(
        sheet,
        event.minted.name === sheet.name.trim()
          ? { kind: "minted", minted: event.minted }
          : EDITING
      );
    }

    case "expired": {
      return phase.kind === "minted" && phase.minted.code === event.code
        ? withPhase(sheet, EDITING)
        : sheet;
    }

    case "failed": {
      return phase.kind === "minting"
        ? withPhase(sheet, { failure: event.message, kind: "editing" })
        : sheet;
    }

    default: {
      return event satisfies never;
    }
  }
};

const reportOf = (
  report: Report,
  machines: readonly Machine[],
  name: string
) => {
  if (!reports(machines, name)) {
    return "none" satisfies Report;
  }

  return report === "old" ? report : ("new" satisfies Report);
};

const listed = (sheet: Sheet, machines: readonly Machine[]) => {
  const { phase } = sheet;

  if (phase.kind !== "installing" && phase.kind !== "waiting") {
    return sheet;
  }

  const report = reportOf(phase.report, machines, phase.job.name);

  if (phase.kind === "waiting" && report === "new") {
    return withPhase(sheet, { job: phase.job, kind: "joined", log: phase.log });
  }

  return report === phase.report
    ? sheet
    : withPhase(sheet, { ...phase, report });
};

const logged = (
  sheet: Sheet,
  phase: Extract<Phase, { kind: "installing" }>,
  chunk: LogChunk
) => {
  const log = appendChunk(phase.log, chunk);

  if (log === phase.log) {
    return sheet;
  }

  const outcome = outcomeOf(chunk);

  switch (outcome) {
    case "running": {
      return withPhase(sheet, { ...phase, log });
    }

    case "ok": {
      return withPhase(
        sheet,
        phase.report === "new"
          ? { job: phase.job, kind: "joined", log }
          : { job: phase.job, kind: "waiting", report: phase.report, log }
      );
    }

    case "failed": {
      const reason = failureReason(chunk, log, phase.job);

      return withPhase(sheet, { job: phase.job, kind: "failed", log, reason });
    }

    default: {
      return outcome satisfies never;
    }
  }
};

const installing = (sheet: Sheet, event: InstallEvent) => {
  const { phase } = sheet;

  switch (event.type) {
    case "starting": {
      return editable(sheet) && sheet.way === "install"
        ? withPhase(sheet, { kind: "starting" })
        : sheet;
    }

    case "started": {
      return phase.kind === "starting"
        ? withPhase(sheet, {
            job: event.job,
            kind: "installing",
            log: EMPTY_LOG,
            report: reports(event.machines, event.job.name) ? "old" : "none",
          })
        : sheet;
    }

    case "refused": {
      return phase.kind === "starting"
        ? withPhase(sheet, { failure: event.message, kind: "editing" })
        : sheet;
    }

    case "logged": {
      return phase.kind === "installing"
        ? logged(sheet, phase, event.chunk)
        : sheet;
    }

    case "unread": {
      return phase.kind === "installing"
        ? withPhase(sheet, {
            ...phase,
            log: missedRead(phase.log, event.message),
          })
        : sheet;
    }

    case "listed": {
      return listed(sheet, event.machines);
    }

    case "back": {
      return phase.kind === "failed" ||
        phase.kind === "waiting" ||
        phase.kind === "joined"
        ? withPhase(sheet, EDITING)
        : sheet;
    }

    default: {
      return event satisfies never;
    }
  }
};

/**
 * The one state machine of the Add a machine dialog. Edits change the sheet only while it is
 * editable; each other event moves the phase only from the phases it names, and is ignored in any
 * other, so a late answer to an earlier request changes nothing.
 */
export const sheetReducer: (sheet: Sheet, event: SheetEvent) => Sheet = (
  sheet,
  event
) => {
  switch (event.type) {
    case "name":
    case "way":
    case "target":
    case "installer":
    case "tick":
    case "defaults": {
      return editable(sheet) ? edited(sheet, event) : sheet;
    }

    case "minting":
    case "minted":
    case "expired":
    case "failed": {
      return minting(sheet, event);
    }

    case "starting":
    case "started":
    case "refused":
    case "logged":
    case "unread":
    case "listed":
    case "back": {
      return installing(sheet, event);
    }

    default: {
      return event satisfies never;
    }
  }
};

/** The code the command carries, once the hub made one for this name. */
export const mintedOf = ({ phase }: Sheet) =>
  phase.kind === "minted" ? phase.minted : null;

/** Why the last try failed, while the sheet is being edited. */
export const failureOf = ({ phase }: Sheet) =>
  phase.kind === "editing" ? phase.failure : null;

const targetOf = (sheet: Sheet) => {
  const { host, jump, port, user } = sheet.target;

  return {
    host: host.trim(),
    jump: jump.trim() === "" ? null : jump.trim(),
    name: sheet.name.trim(),
    port: port.trim() === "" ? SSH_PORT : Number(port.trim()),
    user: user.trim(),
  } satisfies Target;
};

const recipeOf = (sheet: Sheet, key: string) => {
  const minted = mintedOf(sheet);

  return {
    agents: sheet.agents,
    apps: sheet.apps,
    tools: sheet.tools,
    hub: {
      join: minted === null ? null : { code: minted.code, url: minted.url },
      key,
    },
    name: sheet.name.trim(),
  } satisfies Recipe;
};

/** What the sheet's button can do now. */
export type Run =
  | { readonly kind: "fix"; readonly problems: Problems }
  | { readonly kind: "mint" }
  | {
      readonly kind: "ready";
      readonly command: string;
      readonly expiresAt: string | null;
    }
  | { readonly kind: "install"; readonly request: InstallRequest };

/**
 * The machine that installs: the one picked, while it can, or else the first that can, which is the
 * hub's own machine when it can. Empty when none can.
 */
export const installerOf = (sheet: Sheet, installers: readonly string[]) =>
  installers.includes(sheet.installer)
    ? sheet.installer
    : (installers[0] ?? "");

const installRun = (sheet: Sheet, installers: readonly string[]) => {
  const target = targetOf(sheet);
  const problems = targetProblems(target);

  if (Object.keys(problems).length > 0) {
    return { kind: "fix", problems } satisfies Run;
  }

  return {
    kind: "install",
    request: {
      agents: sheet.agents,
      apps: sheet.apps,
      host: target.host,
      installer: installerOf(sheet, installers),
      jump: target.jump,
      name: target.name,
      port: target.port,
      tools: sheet.tools,
      user: target.user,
    },
  } satisfies Run;
};

/**
 * Installed from one of your machines (`installers`), there is no command: the hub makes any code
 * itself. Pasted on the machine, a hub on Cloudflare (`enroll`) makes a one-time code before there
 * is a command, and a hub on a machine reaches its spokes over the tailnet, so its command only
 * trusts the hub's key.
 */
export const runOf = (
  sheet: Sheet,
  key: string,
  enroll: boolean,
  installers: readonly string[] = []
) => {
  if (wayOf(sheet, installers) === "install") {
    return installRun(sheet, installers);
  }

  const built = commandFor(recipeOf(sheet, key));

  if (!built.ok) {
    return { kind: "fix", problems: built.problems } satisfies Run;
  }

  const minted = mintedOf(sheet);

  if (enroll && minted === null) {
    return { kind: "mint" } satisfies Run;
  }

  return {
    command: built.command,
    expiresAt: minted?.expiresAt ?? null,
    kind: "ready",
  } satisfies Run;
};
