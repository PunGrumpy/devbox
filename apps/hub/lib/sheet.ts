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
  SSH_PORT,
  TEMPLATES,
  templateSpec,
  toggled,
} from "@/lib/recipe";
import type { Problems, Recipe, Spec, Template, Tick } from "@/lib/recipe";

/** How the new machine gets devbox: a command pasted there, one run over ssh from your computer, or one of your machines installing it. */
export type Where = "paste" | "ssh" | "machine";

export interface SshFields {
  readonly user: string;
  readonly host: string;
  readonly port: string;
  readonly jump: string;
  readonly identity: string;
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
  readonly where: Where;
  readonly ssh: SshFields;
  /** Which of your machines installs it, for the `machine` way. */
  readonly installer: string;
  readonly phase: Phase;
}

/** What the person changes on the sheet. */
type EditEvent =
  | { readonly type: "name"; readonly value: string }
  | { readonly type: "where"; readonly value: Where }
  | {
      readonly type: "ssh";
      readonly field: keyof SshFields;
      readonly value: string;
    }
  | { readonly type: "installer"; readonly value: string }
  | { readonly type: "tick"; readonly tick: Tick }
  | { readonly type: "template"; readonly id: Template["id"] };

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

const [STARTING_TEMPLATE] = TEMPLATES;

const EDITING: Phase = { failure: null, kind: "editing" };

/**
 * A new sheet for the machine `name`. With a machine of yours to install from, that is the way it
 * starts on.
 */
export const startSheet = (name: string, installer = "") => {
  const sheet: Sheet = {
    name,
    installer,
    ...STARTING_TEMPLATE.spec,
    phase: EDITING,
    ssh: { host: "", identity: "", jump: "", port: "", user: "" },
    where: installer === "" ? "paste" : "machine",
  };

  return sheet;
};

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

    case "where": {
      return { ...sheet, where: event.value };
    }

    case "ssh": {
      return { ...sheet, ssh: { ...sheet.ssh, [event.field]: event.value } };
    }

    case "installer": {
      return { ...sheet, installer: event.value };
    }

    case "tick": {
      return { ...sheet, ...toggled(sheet, event.tick) };
    }

    case "template": {
      const spec = templateSpec(event.id);

      return spec === null ? sheet : { ...sheet, ...spec };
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
      return phase.kind === "editing" && sheet.where === "machine"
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
    case "where":
    case "ssh":
    case "installer":
    case "tick":
    case "template": {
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

const optional = (text: string) => (text.trim() === "" ? null : text.trim());

const portOf = (text: string) =>
  text.trim() === "" ? SSH_PORT : Number(text.trim());

const sshAccess = (ssh: SshFields, withKeyFile: boolean) =>
  ({
    host: ssh.host.trim(),
    identity: withKeyFile ? optional(ssh.identity) : null,
    jump: optional(ssh.jump),
    kind: "ssh",
    port: portOf(ssh.port),
    user: ssh.user.trim(),
  }) as const;

const recipeOf = (sheet: Sheet, key: string) => {
  const minted = mintedOf(sheet);

  return {
    access:
      sheet.where === "paste"
        ? { kind: "paste" }
        : sshAccess(sheet.ssh, sheet.where === "ssh"),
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

/** What the Run step can do now. */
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
 * The machine that installs: the one picked, while it can, or else the first that can. Empty when
 * none can.
 */
export const installerOf = (sheet: Sheet, installers: readonly string[]) =>
  installers.includes(sheet.installer)
    ? sheet.installer
    : (installers[0] ?? "");

const installRun = (
  sheet: Sheet,
  key: string,
  installers: readonly string[]
) => {
  const built = commandFor(recipeOf(sheet, key));
  const problems: Problems = built.ok ? {} : { ...built.problems };
  const from = installerOf(sheet, installers);

  if (from === "") {
    problems.installer =
      "None of your machines can install it yet. One needs a devbox spoke that trusts this hub and answers.";
  }

  if (Object.keys(problems).length > 0) {
    return { kind: "fix", problems } satisfies Run;
  }

  const access = sshAccess(sheet.ssh, false);

  return {
    kind: "install",
    request: {
      agents: sheet.agents,
      apps: sheet.apps,
      host: access.host,
      installer: from,
      jump: access.jump,
      name: sheet.name.trim(),
      port: access.port,
      tools: sheet.tools,
      user: access.user,
    },
  } satisfies Run;
};

/**
 * A hub on Cloudflare (`enroll`) makes a one-time code before there is a command. A hub on a
 * machine reaches its spokes over the tailnet, so its command only trusts the hub's key. Installed
 * from one of your machines (`installers`), there is no command: the hub makes any code itself.
 */
export const runOf = (
  sheet: Sheet,
  key: string,
  enroll: boolean,
  installers: readonly string[] = []
) => {
  if (sheet.where === "machine") {
    return installRun(sheet, key, installers);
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
