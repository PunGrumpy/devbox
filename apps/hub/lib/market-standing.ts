import type { AgentToken } from "@/lib/agent-tokens";
import { appOf } from "@/lib/agents";
import { appsOf, appsWithT3Of } from "@/lib/apps";
import { BACKUP_TEXT, backupRows } from "@/lib/backups";
import type { BackupState } from "@/lib/backups";
import { keyOfTick, oneCopy } from "@/lib/copy-one";
import type { OneTick } from "@/lib/copy-one";
import { notReady, restartsFor } from "@/lib/copy-setup";
import type { NoCopy } from "@/lib/copy-setup";
import { isCopying } from "@/lib/copying";
import type { Copying } from "@/lib/copying";
import { countText, listed } from "@/lib/count";
import { databasesOn } from "@/lib/databases";
import { driftOf, isSettingUp } from "@/lib/drift";
import { allowedOps, countWords } from "@/lib/host";
import type { HubSettings } from "@/lib/hub-settings";
import type { Look } from "@/lib/look";
import { isTailscaleOnly } from "@/lib/machines";
import type { Account, Machine, Snapshot } from "@/lib/machines";
import { ENTRY_IDS } from "@/lib/market-ids";
import type { EntryId } from "@/lib/market-ids";
import { setupStand } from "@/lib/memory-backups";
import {
  NOTICE_SERVICES,
  placesText,
  serviceAt,
  troubleOf,
} from "@/lib/notice-places";
import type { NoticePlace, NoticeService } from "@/lib/notice-places";
import { AGENTS, APPS, TOOLS } from "@/lib/recipe";
import { may } from "@/lib/roles";
import { waitingSignIns } from "@/lib/sign-ins";

const TICKS: ReadonlyMap<string, OneTick> = new Map<string, OneTick>([
  ...AGENTS.map(({ id }) => [id, { id, kind: "agents" }] as const),
  ...APPS.map(({ id }) => [id, { id, kind: "apps" }] as const),
  ...TOOLS.map(({ id }) => [id, { id, kind: "tools" }] as const),
]);

/** What a machine's lists call the entry, or null for one that has a form of its own. */
export const tickOf = (id: EntryId) => TICKS.get(id) ?? null;

type Plain =
  | "coming"
  | "has"
  | "lacks"
  | "missing"
  | "stopped"
  | "unkept"
  | "unknown";

/**
 * How one agent, app or tool stands on one machine. `missing` is chosen there and not installed,
 * `stopped` is an app that is installed and does not run, `coming` is on its way with a run that
 * goes, and `unkept` is there although devbox does not keep it.
 */
export type OnMachine =
  | { readonly accounts: readonly Account[]; readonly kind: "signed-out" }
  | { readonly kind: "cannot"; readonly why: string }
  | { readonly kind: Plain };

const isThere = ({ id, kind }: OneTick, machine: Machine) => {
  switch (kind) {
    case "agents": {
      return machine.installed?.agents.includes(id) === true;
    }

    case "apps": {
      return id === "t3"
        ? machine.t3 !== null
        : appsOf(machine).some((app) => app.id === id);
    }

    case "tools": {
      return machine.installed?.tools?.includes(id) === true;
    }

    default: {
      return id satisfies never;
    }
  }
};

const isChosen = ({ id, kind }: OneTick, { chosen }: Machine) => {
  const chose: readonly string[] = chosen?.[kind] ?? [];

  return chose.includes(id);
};

const isMissing = ({ id, kind }: OneTick, machine: Machine) => {
  const missing: readonly string[] = driftOf(machine)?.missing[kind] ?? [];

  return missing.includes(id);
};

const lacking = (tick: OneTick, machine: Machine) => {
  const [group] = oneCopy(tick, machine).groups;
  const stand = group?.rows[0]?.stand;

  return stand?.kind === "cannot"
    ? ({ kind: "cannot", why: stand.why } satisfies OnMachine)
    : ({ kind: "lacks" } satisfies OnMachine);
};

const isStopped = ({ id }: OneTick, machine: Machine) =>
  appsWithT3Of(machine).some((app) => app.id === id && app.state === "stopped");

/** How `tick` stands on `machine`, by what the machine reports now. */
export const onMachine = (tick: OneTick, machine: Machine) => {
  const there = isThere(tick, machine);

  if (!isChosen(tick, machine)) {
    if (there) {
      return {
        kind: tick.id === "t3" ? "has" : "unkept",
      } satisfies OnMachine;
    }

    return machine.chosen === null
      ? ({ kind: "unknown" } satisfies OnMachine)
      : lacking(tick, machine);
  }

  const stopped = isStopped(tick, machine);

  if (stopped || isMissing(tick, machine)) {
    if (isSettingUp(machine)) {
      return { kind: "coming" } satisfies OnMachine;
    }

    return {
      kind: stopped && there ? "stopped" : "missing",
    } satisfies OnMachine;
  }

  const accounts =
    tick.kind === "agents"
      ? waitingSignIns(machine).filter(
          ({ driver }) => appOf(driver) === tick.id
        )
      : [];

  return accounts.length === 0
    ? ({ kind: "has" } satisfies OnMachine)
    : ({ accounts, kind: "signed-out" } satisfies OnMachine);
};

const NOT_TAKEN = {
  busy: "It is setting itself up now. It can take this once that is done.",
  "not-set-up": "devbox is not set up on it yet.",
  offline: "Offline. It can take this once it answers again.",
  old: "Its devbox is too old for this. Update it first.",
  silent: "devbox there has not told this hub what it has.",
  untrusted: "It does not trust this hub yet, so the hub cannot ask.",
} as const satisfies Record<Exclude<NoCopy, "role">, string>;

/**
 * What the add dialog can do about one machine: `open` takes the entry, with what of it restarts T3
 * Code there, `going` was asked for it by this page, and the others say why they are not offered.
 */
export type InstallStand =
  | { readonly copying: Copying; readonly kind: "going" }
  | { readonly kind: "cannot" | "has"; readonly note: string }
  | {
      readonly kind: "open";
      readonly note: string | null;
      readonly restarts: readonly string[];
    };

/** Whether `copying` is a run this page asked for to bring `tick`, or to take it off. */
export const isAbout = (
  tick: OneTick,
  copying: Copying | null
): copying is Copying => copying?.keys.has(keyOfTick(tick)) === true;

/**
 * How `machine` stands with adding `tick`, whoever asks, where `copying` is what the page knows of a
 * run there.
 */
export const installStand = (
  tick: OneTick,
  machine: Machine,
  copying: Copying | null
) => {
  if (isAbout(tick, copying)) {
    return { copying, kind: "going" } satisfies InstallStand;
  }

  const { kind } = onMachine(tick, machine);

  if (kind === "has" || kind === "signed-out" || kind === "stopped") {
    return { kind: "has", note: "Has it already" } satisfies InstallStand;
  }

  if (kind === "coming") {
    return { kind: "cannot", note: "On its way" } satisfies InstallStand;
  }

  const why = isCopying(copying) ? "busy" : notReady(machine);

  if (why !== null) {
    return { kind: "cannot", note: NOT_TAKEN[why] } satisfies InstallStand;
  }

  const copy = oneCopy(tick, machine);
  const stand = copy.groups[0]?.rows[0]?.stand;

  if (stand?.kind === "cannot") {
    return { kind: "cannot", note: stand.why } satisfies InstallStand;
  }

  return {
    kind: "open",
    note: stand?.kind === "gets" ? stand.note : null,
    restarts: restartsFor(copy, machine),
  } satisfies InstallStand;
};

const AGAIN = "again";

/** The keys of a run that has a machine start `tick` once more, by the list it has. */
export const againKeys = (tick: OneTick) => [keyOfTick(tick), AGAIN];

/** Whether a run through a machine's list takes something off it, and does not start it again. */
export const isRemoval = ({ keys }: Pick<Copying, "keys">) => !keys.has(AGAIN);

/** Whether the hub can have `machine` set itself up with another list now. */
export const canChange = (machine: Machine) => {
  const { chosen, role, spoke, state } = machine;
  const canAsk = chosen !== null && may(role, "apply");
  const isHeard = spoke === "trusted" && state !== "offline";

  return canAsk && isHeard && !isSettingUp(machine);
};

/** Why the hub can ask nothing of `machine` now, or null when it can. */
export const whyNot = (machine: Machine) => {
  const why = notReady(machine);

  return why === null ? null : NOT_TAKEN[why];
};

/** Whether the hub can take `tick` off `machine` now. */
export const canRemove = (tick: OneTick, machine: Machine) =>
  canChange(machine) && isChosen(tick, machine);

/** The version of an app a machine reports, or null for what says none. */
export const versionOn = ({ id }: OneTick, machine: Machine) =>
  appsWithT3Of(machine).find((app) => app.id === id)?.version ?? null;

/** The machines devbox can change: a device that is only on the tailnet is none of them. */
export const ownMachines = (machines: readonly Machine[]) =>
  machines.filter((machine) => !isTailscaleOnly(machine));

type DatabaseLook = Extract<Look, { kind: "database" }>;

type Wanting =
  | {
      readonly accounts: readonly Account[];
      readonly kind: "sign-in";
      readonly machine: Machine;
    }
  | { readonly kind: "again"; readonly machine: Machine }
  | {
      readonly kind: "backup";
      readonly machine: Machine;
      readonly state: BackupState;
    }
  | { readonly kind: "database"; readonly look: DatabaseLook }
  | { readonly kind: "place"; readonly place: NoticePlace }
  | { readonly kind: "token"; readonly token: AgentToken };

/** One thing about an entry that a person has to mend, and what it is about. */
export type Need = Wanting & {
  readonly id: EntryId;
  readonly said: string;
};

/** How this hub stands with one entry. */
export interface Standing {
  readonly id: EntryId;
  /** Whether there is nowhere left to add it. */
  readonly isEverywhere: boolean;
  /** Whether somebody added it, on a machine or to the hub. */
  readonly isIn: boolean;
  readonly needs: readonly Need[];
  /** The machines it works on, by name. Empty for what the hub itself is connected to. */
  readonly on: readonly string[];
  /** What it is connected to, or null where its machines say it all. */
  readonly said: string | null;
}

/** What the page has read of what this hub has. Null is what the hub did not say. */
export interface Known {
  readonly looks: readonly Look[];
  readonly places: readonly NoticePlace[] | null;
  readonly settings: Pick<HubSettings, "notices"> | null;
  readonly snapshot: Pick<
    Snapshot,
    "backupTroubles" | "cloudflare" | "machines"
  >;
  readonly tokens: readonly AgentToken[] | null;
}

const accountsText = (accounts: readonly Account[], name: string) =>
  accounts.length === 1
    ? `${accounts[0]?.name ?? "An account"} is signed out on ${name}.`
    : `${accounts.length} accounts are signed out on ${name}.`;

const needOf: (
  id: EntryId,
  machine: Machine,
  stand: OnMachine
) => readonly Need[] = (id, machine, stand) => {
  const { name } = machine;

  if (stand.kind === "signed-out") {
    const { accounts } = stand;

    return [
      {
        accounts,
        id,
        machine,
        kind: "sign-in",
        said: accountsText(accounts, name),
      },
    ];
  }

  if (stand.kind !== "missing" && stand.kind !== "stopped") {
    return [];
  }

  const said =
    stand.kind === "missing"
      ? `${name} chose it, and does not have it.`
      : `It does not run on ${name}.`;

  return [{ id, machine, said, kind: "again" }];
};

const WORKS: ReadonlySet<OnMachine["kind"]> = new Set(["has", "unkept"]);
const OFFERED: ReadonlySet<OnMachine["kind"]> = new Set(["lacks", "unknown"]);

const recipeStanding = (
  id: EntryId,
  tick: OneTick,
  machines: readonly Machine[]
) => {
  const stands = machines.map((machine) => ({
    machine,
    stand: onMachine(tick, machine),
  }));

  const needs = stands.flatMap(({ machine, stand }) =>
    needOf(id, machine, stand)
  );

  const on = stands.flatMap(({ machine, stand }) =>
    WORKS.has(stand.kind) ? [machine.name] : []
  );

  return {
    id,
    needs,
    on,
    isEverywhere: !stands.some(({ stand }) => OFFERED.has(stand.kind)),
    isIn:
      needs.length > 0 ||
      stands.some(
        ({ stand }) => WORKS.has(stand.kind) || stand.kind === "coming"
      ),
    said: null,
  } satisfies Standing;
};

const databaseStanding = (
  looks: readonly Look[],
  machines: readonly Machine[]
) => {
  const needs = looks.flatMap((look) =>
    look.kind === "database"
      ? [
          {
            look,
            id: "postgres",
            kind: "database",
            said: `${look.database.name} on ${look.database.machine}: ${look.sentence}`,
          } satisfies Need,
        ]
      : []
  );

  const on = machines.flatMap((machine) =>
    (databasesOn(machine) ?? []).length > 0 ? [machine.name] : []
  );

  return {
    needs,
    on,
    id: "postgres",
    isEverywhere: on.length === machines.length,
    isIn: on.length > 0,
    said: null,
  } satisfies Standing;
};

const PLACE_OF: Partial<Record<EntryId, (place: string) => boolean>> = {
  r2: (place) => place === "r2",
  s3: (place) => place !== "r2",
};

const TROUBLED: ReadonlySet<BackupState> = new Set(["failed", "stale"]);

/** The machines that back up to the kind of place `id` is, and how that goes, what failed first. */
export const backupsAt = (id: EntryId, snapshot: Known["snapshot"]) =>
  backupRows([], { ...snapshot, projectTroubles: {} }).flatMap(
    ({ machine, state, subject }) => {
      const place = machine?.backupSetup?.place ?? null;

      if (machine === null || place === null || subject.kind !== "machine") {
        return [];
      }

      return PLACE_OF[id]?.(place) === true ? [{ machine, state }] : [];
    }
  );

const isBacked = ({ backupSetup }: Machine) =>
  (backupSetup?.place ?? null) !== null;

const backupStanding = (id: EntryId, { snapshot }: Known) => {
  const rows = backupsAt(id, snapshot);

  const needs = rows.flatMap(({ machine, state }) =>
    TROUBLED.has(state)
      ? [
          {
            id,
            machine,
            state,
            kind: "backup",
            said: `${machine.name}: ${BACKUP_TEXT[state]}.`,
          } satisfies Need,
        ]
      : []
  );

  return {
    id,
    needs,
    isEverywhere: ownMachines(snapshot.machines).every(isBacked),
    isIn: rows.length > 0,
    on: rows.flatMap(({ machine, state }) =>
      TROUBLED.has(state) ? [] : [machine.name]
    ),
    said: null,
  } satisfies Standing;
};

const FEW_NAMES = 3;

const SETTINGS_WEBHOOK = "the webhook in the hub’s settings";

const firstSentence = (said: string) =>
  /^.*?\.(?=\s|$)/u.exec(said)?.[0] ?? said;

const noticeStanding = (id: NoticeService, { places, settings }: Known) => {
  const own = (places ?? []).filter(({ service }) => service === id);
  const host = settings?.notices?.host;

  const names = [
    ...own.flatMap((place) => (troubleOf(place) === null ? [place.name] : [])),
    ...(host !== undefined && serviceAt(host) === id ? [SETTINGS_WEBHOOK] : []),
  ];

  const needs = own.flatMap((place) => {
    const trouble = troubleOf(place);

    return trouble === null
      ? []
      : [
          {
            id,
            place,
            kind: "place",
            said: `${place.name}: ${firstSentence(trouble)}`,
          } satisfies Need,
        ];
  });

  return {
    id,
    needs,
    isEverywhere: names.length > 0,
    isIn: names.length > 0 || needs.length > 0,
    on: [],
    said:
      names.length === 0
        ? null
        : `Sends to ${names.length > FEW_NAMES ? placesText(names.length) : listed(names)}`,
  } satisfies Standing;
};

const cloudflareStanding = ({ snapshot: { cloudflare } }: Known) =>
  ({
    id: "cloudflare",
    isEverywhere: cloudflare !== null,
    isIn: cloudflare !== null,
    needs: [],
    on: [],
    said: cloudflare === null ? null : `Publishes under ${cloudflare.zone}`,
  }) satisfies Standing;

const tokensText = (count: number) =>
  count === 1
    ? "1 agent has a token"
    : `${countText(count)} agents have a token`;

const mcpStanding = ({ tokens }: Known) => {
  const live = (tokens ?? []).filter(({ ended }) => !ended);

  const needs = (tokens ?? []).flatMap((token) =>
    token.ended
      ? [
          {
            token,
            id: "mcp",
            kind: "token",
            said: `The token of ${token.name} ended, and opens nothing.`,
          } satisfies Need,
        ]
      : []
  );

  return {
    needs,
    id: "mcp",
    isEverywhere: live.length > 0,
    isIn: live.length > 0 || needs.length > 0,
    on: [],
    said: live.length === 0 ? null : tokensText(live.length),
  } satisfies Standing;
};

/** Whether an entry is a service the hub sends its notices to. */
export const isNotice = (id: EntryId): id is NoticeService =>
  NOTICE_SERVICES.some((service) => service === id);

/** How this hub stands with the entry `id`. */
export const standingOf: (id: EntryId, known: Known) => Standing = (
  id,
  known
) => {
  const machines = ownMachines(known.snapshot.machines);
  const tick = tickOf(id);

  if (tick !== null) {
    return recipeStanding(id, tick, machines);
  }

  if (isNotice(id)) {
    return noticeStanding(id, known);
  }

  if (id === "postgres") {
    return databaseStanding(known.looks, machines);
  }

  if (id === "cloudflare") {
    return cloudflareStanding(known);
  }

  return id === "mcp" ? mcpStanding(known) : backupStanding(id, known);
};

/** How this hub stands with every entry, by its id. */
export const standingsOf = (known: Known) =>
  new Map(ENTRY_IDS.map((id) => [id, standingOf(id, known)] as const));

/** Whether the hub has yet to say what `id` depends on. */
export const isUntold = (
  id: EntryId,
  { places, tokens }: Pick<Known, "places" | "tokens">
) => (isNotice(id) && places === null) || (id === "mcp" && tokens === null);

/** Whether an answer the page still waits for may change how this hub stands with `id`. */
export const isComing = (
  id: EntryId,
  known: Pick<Known, "places" | "settings" | "tokens">
) => isUntold(id, known) || (isNotice(id) && known.settings === null);

/** What the corner of a card says, or null for an entry nobody added. */
export const cardMark = (
  { isEverywhere, isIn, needs, on, said }: Standing,
  machines: number
) => {
  const [first] = needs;

  if (first !== undefined) {
    return {
      isWell: false,
      text: first.kind === "sign-in" ? "Sign in" : "Needs a look",
    };
  }

  if (!isIn) {
    return null;
  }

  if (said !== null) {
    return { isWell: true, text: "Connected" };
  }

  const [only] = on;

  if (only === undefined) {
    return { isWell: true, text: "On its way" };
  }

  if (isEverywhere && machines > 1 && on.length === machines) {
    return { isWell: true, text: "Every machine" };
  }

  return {
    isWell: true,
    text: on.length === 1 ? only : countWords(on.length, "machine"),
  };
};

const takesOne = (tick: OneTick, machine: Machine) => {
  const why = notReady(machine);

  return (
    (why === null || why === "busy") &&
    onMachine(tick, machine).kind === "lacks"
  );
};

/** Whether this hub can add `id` somewhere now, whoever asks. */
export const canAdd = (id: EntryId, machines: readonly Machine[]) => {
  const own = ownMachines(machines);
  const tick = tickOf(id);

  if (tick !== null) {
    return own.some((machine) => takesOne(tick, machine));
  }

  if (id === "postgres") {
    return own.some(
      (machine) =>
        machine.state === "online" && allowedOps(machine).has("database")
    );
  }

  return id === "r2" || id === "b2" || id === "s3"
    ? own.some((machine) => {
        const { can, isNew } = setupStand(machine);

        return can && isNew;
      })
    : true;
};

const FIRST: readonly EntryId[] = [
  "postgres",
  "r2",
  "slack",
  "cloudflare",
  "claude",
  "mcp",
  "codex",
  "t3",
  "agent-browser",
  "discord",
];

const SHOWN_FIRST = 2;

/** One of the two large pictures: an entry, or null while the hub has not said which it is. */
export type FirstShown = EntryId | null;

/**
 * The two entries whose pictures open the page: what nobody added yet and this hub can add, then
 * what only some machines have, never what is everywhere. One that waits for an answer of the hub is
 * null, and so is each after it, so that no picture takes the place of another.
 */
export const firstShown = (
  known: Known,
  standings: ReadonlyMap<EntryId, Standing>,
  isWaiting: boolean
) => {
  const { machines } = known.snapshot;

  const open = FIRST.filter(
    (id) => standings.get(id)?.isEverywhere === false && canAdd(id, machines)
  );

  const isLacking = (id: EntryId) => standings.get(id)?.isIn !== true;

  const ordered = [
    ...open.filter((id) => isLacking(id)),
    ...open.filter((id) => !isLacking(id)),
  ].slice(0, SHOWN_FIRST);

  const untold = isWaiting
    ? ordered.findIndex((id) => isComing(id, known))
    : -1;

  return ordered.map((id, at) =>
    untold !== -1 && at >= untold ? null : id
  ) satisfies FirstShown[];
};

/** What an entry's page says under its name once somebody added it. */
export const standingText = ({ isEverywhere, needs, on, said }: Standing) => {
  if (said !== null) {
    return `${said}.`;
  }

  const there = [
    ...on,
    ...needs.flatMap((need) =>
      need.kind === "sign-in" ? [need.machine.name] : []
    ),
  ].toSorted((one, other) => one.localeCompare(other));

  if (there.length === 0) {
    return null;
  }

  return isEverywhere && there.length > FEW_NAMES
    ? "On every machine."
    : `On ${there.length > FEW_NAMES ? countWords(there.length, "machine") : listed(there)}.`;
};
