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
  AGENTS,
  APPS,
  commandFor,
  DEFAULTS,
  SSH_PORT,
  targetProblems,
  toggled,
  TOOLS,
} from "@/lib/recipe";
import type { Problems, Recipe, Spec, Target, Tick } from "@/lib/recipe";
import { repoOf, skillOf } from "@/lib/skills";
import type { SkillRef } from "@/lib/skills";

/**
 * How the new machine gets devbox: you paste a command on the machine itself, which works for any
 * machine, or one of your machines installs it over ssh.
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

/** The machine a copied command adds, by the name it will report as, and what the page has seen of it. */
export interface Watch {
  readonly name: string;
  readonly report: Report;
}

/**
 * Where the dialog is. While the person edits, a command may have its code (`minted`). Once the
 * command is copied, the dialog watches for the machine to report (`watching`) and then leads to it
 * (`arrived`). A code that runs out first leaves the command `expired`, still watching for a machine
 * that redeemed the code in time and is still installing. An install starts, then runs while the
 * page reads its log, then fails with a reason, or ends well and waits for a new report from the
 * new machine, which it then leads to.
 */
export type Phase =
  | { readonly kind: "editing"; readonly failure: string | null }
  | { readonly kind: "minting" }
  | { readonly kind: "minted"; readonly minted: Minted }
  | {
      readonly kind: "watching";
      readonly minted: Minted | null;
      readonly watch: Watch;
    }
  | { readonly kind: "arrived"; readonly name: string }
  | { readonly kind: "expired"; readonly watch: Watch | null }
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

/** How the page hears from the new machine, whichever way it got devbox. */
type ReportEvent =
  | { readonly type: "copied"; readonly machines: readonly Machine[] }
  | { readonly type: "listed"; readonly machines: readonly Machine[] }
  | { readonly type: "back" };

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
  | { readonly type: "unread"; readonly message: string };

export type SheetEvent = EditEvent | MintEvent | ReportEvent | InstallEvent;

const EDITING: Phase = { failure: null, kind: "editing" };

/**
 * A new sheet for the machine `name`, with devbox's defaults ticked, that gives a command to paste
 * there. `installer` is the machine of yours that installs it if the person picks ssh instead.
 */
export const startSheet = (name: string, installer = "") => {
  const sheet: Sheet = {
    name,
    installer,
    ...DEFAULTS,
    phase: EDITING,
    target: { host: "", jump: "", port: "", user: "" },
    way: "paste",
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
  | { kind: "watching" }
  | { kind: "arrived" }
  | { kind: "expired" }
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

const EDITABLE: ReadonlySet<Phase["kind"]> = new Set([
  "editing",
  "minting",
  "minted",
  "watching",
  "expired",
]);

/** Whether the person can still change the sheet: not while an install starts or runs, nor once a machine arrived. */
export const editable = ({ phase }: Sheet) => EDITABLE.has(phase.kind);

const unwatched = (phase: Phase) => {
  if (phase.kind !== "watching") {
    return phase;
  }

  return phase.minted === null
    ? EDITING
    : ({ kind: "minted", minted: phase.minted } satisfies Phase);
};

const edited = (sheet: Sheet, event: EditEvent) => {
  switch (event.type) {
    case "name": {
      return { ...sheet, name: event.value, phase: EDITING };
    }

    case "way": {
      return { ...sheet, phase: unwatched(sheet.phase), way: event.value };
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
      return {
        ...sheet,
        ...toggled(sheet, event.tick),
        phase: unwatched(sheet.phase),
      };
    }

    case "defaults": {
      return { ...sheet, ...DEFAULTS, phase: unwatched(sheet.phase) };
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
      return phase.kind === "editing" || phase.kind === "expired"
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
      if (phase.kind === "minted" && phase.minted.code === event.code) {
        return withPhase(sheet, { kind: "expired", watch: null });
      }

      return phase.kind === "watching" && phase.minted?.code === event.code
        ? withPhase(sheet, { kind: "expired", watch: phase.watch })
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

const watched = (sheet: Sheet, watch: Watch, machines: readonly Machine[]) => {
  const { phase } = sheet;
  const report = reportOf(watch.report, machines, watch.name);

  if (report === "new") {
    return withPhase(sheet, { kind: "arrived", name: watch.name });
  }

  if (report === watch.report) {
    return sheet;
  }

  const next: Watch = { ...watch, report };

  return withPhase(
    sheet,
    phase.kind === "watching"
      ? { ...phase, watch: next }
      : { kind: "expired", watch: next }
  );
};

const listed = (sheet: Sheet, machines: readonly Machine[]) => {
  const { phase } = sheet;

  if (phase.kind === "watching" || phase.kind === "expired") {
    return phase.watch === null ? sheet : watched(sheet, phase.watch, machines);
  }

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

    default: {
      return event satisfies never;
    }
  }
};

const BACK_FROM: ReadonlySet<Phase["kind"]> = new Set([
  "failed",
  "waiting",
  "joined",
  "watching",
  "arrived",
]);

const reported = (sheet: Sheet, event: ReportEvent) => {
  const { phase } = sheet;

  switch (event.type) {
    case "copied": {
      if (phase.kind !== "editing" && phase.kind !== "minted") {
        return sheet;
      }

      const name = sheet.name.trim();

      return withPhase(sheet, {
        kind: "watching",
        minted: phase.kind === "minted" ? phase.minted : null,
        watch: { name, report: reports(event.machines, name) ? "old" : "none" },
      });
    }

    case "listed": {
      return listed(sheet, event.machines);
    }

    case "back": {
      return BACK_FROM.has(phase.kind) ? withPhase(sheet, EDITING) : sheet;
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
    case "unread": {
      return installing(sheet, event);
    }

    case "copied":
    case "listed":
    case "back": {
      return reported(sheet, event);
    }

    default: {
      return event satisfies never;
    }
  }
};

/** The code the command carries, once the hub made one for this name and until it runs out. */
export const mintedOf = ({ phase }: Sheet) =>
  phase.kind === "minted" || phase.kind === "watching" ? phase.minted : null;

/** How long a code still works at `now`, as minutes and seconds: `9:41`. */
export const timeLeft = (expiresAt: string, now: number) => {
  const seconds = Math.max(0, Math.floor((Date.parse(expiresAt) - now) / 1000));

  return `${Math.floor(seconds / 60)}:${String(seconds % 60).padStart(2, "0")}`;
};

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
    skills: sheet.skills,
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
      skills: sheet.skills,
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

/**
 * What the dialog's second step says of the new machine, whichever way it got devbox: nothing yet
 * (`idle`), that the page waits for its first report (`waiting`), that a machine by its name
 * already reports so the page cannot tell (`unsure`), or that it reported (`arrived`).
 */
export type Arrival =
  | { readonly kind: "idle" }
  | { readonly kind: "waiting"; readonly name: string }
  | { readonly kind: "unsure"; readonly name: string }
  | { readonly kind: "arrived"; readonly name: string };

const IDLE: Arrival = { kind: "idle" };

const byWatch = (watch: Watch | null) => {
  if (watch === null) {
    return IDLE;
  }

  return {
    kind: watch.report === "old" ? "unsure" : "waiting",
    name: watch.name,
  } satisfies Arrival;
};

/** Where the new machine is in reporting to this hub, for the step that waits for it. */
export const arrivalOf = ({ phase }: Sheet) => {
  switch (phase.kind) {
    case "watching":
    case "expired": {
      return byWatch(phase.watch);
    }

    case "arrived": {
      return { kind: "arrived", name: phase.name } satisfies Arrival;
    }

    case "installing": {
      return { kind: "waiting", name: phase.job.name } satisfies Arrival;
    }

    case "waiting": {
      return byWatch({ name: phase.job.name, report: phase.report });
    }

    case "joined": {
      return { kind: "arrived", name: phase.job.name } satisfies Arrival;
    }

    case "editing":
    case "minting":
    case "minted":
    case "starting":
    case "failed": {
      return IDLE;
    }

    default: {
      return phase satisfies never;
    }
  }
};

const FEW_NAMES = 3;

const namesPhrase = (names: readonly string[]) => {
  const [first, second] = names;

  if (first === undefined) {
    return null;
  }

  if (second === undefined) {
    return first;
  }

  if (names.length <= FEW_NAMES) {
    return `${names.slice(0, -1).join(", ")} and ${names.at(-1) ?? ""}`;
  }

  return `${first}, ${second} and ${names.length - 2} more`;
};

const skillsPhrase = (refs: readonly SkillRef[]) => {
  const single = refs.filter((ref) => skillOf(ref) !== null).length;

  const repos = refs.flatMap((ref) =>
    skillOf(ref) === null ? [repoOf(ref)] : []
  );

  const parts: string[] = [];

  if (single > 0) {
    parts.push(`${single} ${single === 1 ? "skill" : "skills"}`);
  }

  if (repos.length === 1) {
    parts.push(`every skill in ${repos[0] ?? ""}`);
  } else if (repos.length > 1) {
    parts.push(`every skill in ${repos.length} repos`);
  }

  return parts.length === 0 ? null : parts.join(", ");
};

/**
 * What a machine gets, in one line: its apps, agents and tools by name, the first two and a count
 * of the rest, then its skills. `T3 Code, Claude Code and 3 more, 2 skills`.
 */
export const getsOf = (spec: Spec) => {
  const ticked = new Set<string>([...spec.apps, ...spec.agents, ...spec.tools]);

  const names = [...APPS, ...AGENTS, ...TOOLS].flatMap(({ id, name }) =>
    ticked.has(id) ? [name] : []
  );

  const parts = [namesPhrase(names), skillsPhrase(spec.skills)].filter(
    (part) => part !== null
  );

  return parts.length === 0 ? "devbox alone" : parts.join(", ");
};
