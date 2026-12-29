import { eligibleActions } from "@/lib/actions";
import { newestRun } from "@/lib/activity";
import { appsOf } from "@/lib/apps";
import { fullestDisk, mountNamed, storageOf } from "@/lib/disks";
import type { MachineDisk } from "@/lib/disks";
import { countOf, driftOf, driftSentences, isSettingUp } from "@/lib/drift";
import {
  allowedOps,
  countWords,
  glanceOf,
  MAKE_SHORTER,
  mayReadJournal,
  TOO_LONG,
} from "@/lib/host";
import { lastSeenAt, span, workedAt } from "@/lib/machines";
import type { Level, Machine, Snapshot } from "@/lib/machines";
import { vitalsMeters } from "@/lib/meters";
import { whyText } from "@/lib/projects";
import { hrefOf } from "@/lib/route";
import type { MachineTab } from "@/lib/route";
import { remember } from "@/lib/same";
import { canApply, reportOf, setupStart } from "@/lib/setup";
import { roomOn } from "@/lib/storage-brief";
import type { Room } from "@/lib/storage-brief";
import { diskForecast } from "@/lib/usage";
import { compareVersions, needsUpdate } from "@/lib/version";

export type Severity = "urgent" | "warning" | "info";

/**
 * What the page can do about an update: send it, nothing while one runs, nothing until the run the
 * machine has going ends, or nothing from here at all.
 */
type UpdateOffer = "update" | "updating" | "waiting" | "off";

type Fact =
  | {
      readonly kind: "run";
      readonly lastLine: string | null;
      readonly what: string;
    }
  | {
      readonly kind: "agent";
      readonly key: string;
      readonly sentence: string;
    }
  | {
      readonly kind: "usage";
      /** Where the disk is mounted, on a machine that has more than one. Null otherwise. */
      readonly mount: string | null;
      readonly percent: string;
      /** What the hub can clear on that disk, or null where that is nothing to speak of. */
      readonly room: Room | null;
      readonly size: string;
      readonly usage: "disk" | "memory";
    }
  | { readonly kind: "load"; readonly percent: string }
  | {
      readonly kind: "filling";
      readonly days: number;
      /** As `usage` has it, for the disk the forecast is about. */
      readonly mount: string | null;
      readonly now: number;
      readonly perDay: number;
      /** As `usage` has it. */
      readonly room: Room | null;
    }
  | {
      readonly kind: "missing";
      readonly count: number;
      readonly detail: string | null;
      readonly retry: boolean;
    }
  | { readonly kind: "offline"; readonly for: string | null }
  | {
      readonly kind: "update";
      readonly latest: string;
      readonly offer: UpdateOffer;
      readonly version: string;
    }
  | {
      /** Whether the hub reads the unit's journal. */
      readonly journal: boolean;
      readonly kind: "unit";
      readonly unit: string;
    }
  | {
      /** Whether the hub reads the journal of the first of them. */
      readonly journal: boolean;
      readonly kind: "failed";
      readonly units: readonly [string, ...string[]];
    }
  | { readonly kind: "reboot" }
  | {
      readonly kind: "backup";
      /** Whether the hub can have the machine make another, as its row on Backups does. */
      readonly isAskable: boolean;
      readonly trouble: "failed" | "stale";
      /** Why the last one failed, as the machine says it, or null where it does not. */
      readonly why: string | null;
      /** How long since a backup worked, or null when none has. */
      readonly worked: string | null;
    }
  | {
      readonly kind: "too-long";
      /** Whether the hub has an older report to show in its place. */
      readonly hasOlder: boolean;
    }
  | { readonly kind: "untrusted" };

/**
 * One thing on a machine that needs the person, with only what its sentence and its action need.
 * `at` is when it happened, when the snapshot says.
 */
export type Item = {
  readonly at: string | null;
  readonly machine: string;
  readonly severity: Severity;
} & Fact;

type ItemKind = Item["kind"];

const SEVERITY = {
  agent: "urgent",
  backup: "warning",
  failed: "urgent",
  missing: "warning",
  offline: "warning",
  reboot: "warning",
  run: "urgent",
  "too-long": "warning",
  unit: "warning",
  untrusted: "info",
  update: "info",
} satisfies Record<Exclude<ItemKind, "filling" | "load" | "usage">, Severity>;

const LEVEL_SEVERITY = {
  high: "urgent",
  ok: null,
  warning: "warning",
} satisfies Record<Level, Severity | null>;

const about = (
  { name }: Machine,
  kind: keyof typeof SEVERITY,
  at: string | null = null
) => ({ at, machine: name, severity: SEVERITY[kind] });

const reading = ({ name }: Machine, level: "high" | "warning") => ({
  at: null,
  machine: name,
  severity: LEVEL_SEVERITY[level],
});

const DAY_MS = 24 * 60 * 60 * 1000;

const SETTLED = new Map<
  string,
  (machine: Machine, latest: string | null) => boolean
>([
  [
    "apply",
    (machine) => {
      const drift = driftOf(machine);

      return drift !== null && countOf(drift.missing) === 0;
    },
  ],
  [
    "update",
    (machine, latest) => {
      const version = machine.t3?.version ?? null;

      if (latest === null || version === null) {
        return false;
      }

      const order = compareVersions(latest, version);

      return order !== null && order <= 0;
    },
  ],
]);

const failedRun = (machine: Machine, latest: string | null, now: number) => {
  const run = newestRun(machine);

  if (run?.status !== "failed") {
    return [];
  }

  const at = run.endedAt ?? run.startedAt;
  const recent = now - Date.parse(at) < DAY_MS;
  const settled = SETTLED.get(run.what)?.(machine, latest) ?? false;

  if (settled || !recent) {
    return [];
  }

  return [
    {
      ...about(machine, "run", at),
      kind: "run",
      lastLine: run.tail.at(-1) ?? null,
      what: run.what,
    } satisfies Item,
  ];
};

const agents = (machine: Machine) =>
  appsOf(machine).flatMap(({ attention }) =>
    attention.map(
      ({ key, sentence }) =>
        ({
          ...about(machine, "agent"),
          key,
          kind: "agent",
          sentence,
        }) satisfies Item
    )
  );

const readsJournal = (machine: Machine, unit: string) =>
  allowedOps(machine).has("journal") &&
  mayReadJournal(machine, unit) &&
  machine.host?.services.some((service) => service.unit === unit) === true;

const restarting = (machine: Machine, looping: readonly string[] = []) =>
  looping.map(
    (unit) =>
      ({
        ...about(machine, "unit"),
        journal: readsJournal(machine, unit),
        kind: "unit",
        unit,
      }) satisfies Item
  );

const backups = (
  machine: Machine,
  trouble: Trouble | undefined,
  now: number
) => {
  const { backup, backupSetup } = machine;

  if (trouble === undefined || backup === null || backup === undefined) {
    return [];
  }

  const worked = workedAt(backup);

  return [
    {
      ...about(machine, "backup", backup.last === "failed" ? backup.at : null),
      isAskable: backupSetup !== undefined,
      kind: "backup",
      trouble,
      why: backup.last === "failed" ? (backupSetup?.why ?? null) : null,
      worked: worked === null ? null : span(now - Date.parse(worked)),
    } satisfies Item,
  ];
};

const hosted = (machine: Machine) => {
  if (machine.host === undefined) {
    return [];
  }

  const { failed, reboot } = glanceOf(machine.host);
  const [first, ...others] = failed;

  return [
    ...(first === undefined
      ? []
      : [
          {
            ...about(machine, "failed"),
            journal: readsJournal(machine, first),
            kind: "failed",
            units: [first, ...others],
          } satisfies Item,
        ]),
    ...(reboot
      ? [{ ...about(machine, "reboot"), kind: "reboot" } satisfies Item]
      : []),
  ];
};

const tooLong = (machine: Machine) =>
  machine.hostPassedOver === undefined
    ? []
    : [
        {
          ...about(machine, "too-long", machine.hostPassedOver),
          hasOlder: machine.host !== undefined,
          kind: "too-long",
        } satisfies Item,
      ];

const vitals = (machine: Machine) => {
  if (machine.vitals === null) {
    return [];
  }

  return vitalsMeters(machine.vitals).flatMap<Item>(
    ({ key, level, percent, value }) => {
      if (level === "ok" || key === "cpu" || key === "disk") {
        return [];
      }

      return key === "load"
        ? [{ ...reading(machine, level), kind: "load", percent } satisfies Item]
        : [
            {
              ...reading(machine, level),
              kind: "usage",
              mount: null,
              percent,
              room: null,
              size: value,
              usage: key,
            } satisfies Item,
          ];
    }
  );
};

const diskReadings = (
  machine: Machine,
  disks: readonly MachineDisk[],
  now: number
) =>
  disks.flatMap((disk) => {
    const { level, percent, value } = disk.meter;

    return level === "ok"
      ? []
      : [
          {
            disk,
            item: {
              ...reading(machine, level),
              kind: "usage",
              mount: mountNamed(disks, disk),
              percent,
              room: roomOn(machine, disk, now),
              size: value,
              usage: "disk",
            } satisfies Item,
          },
        ];
  });

const diskNamed = (mount: string | null) =>
  mount === null ? "Disk" : `The disk at ${mount}`;

const URGENT_DAYS = 3;

const forecastOf = remember(
  ({ disk }: Snapshot["history"]["vitals"][string], sampleSeconds: number) =>
    diskForecast(disk, sampleSeconds)
);

const filling = (
  machine: Machine,
  { day, sampleSeconds }: Pick<Heard, "day" | "sampleSeconds">,
  { mount, room }: Pick<Of<"filling">, "mount" | "room">
) => {
  const forecast = day === undefined ? null : forecastOf(day, sampleSeconds);

  if (forecast === null) {
    return [];
  }

  return [
    {
      mount,
      room,
      at: null,
      kind: "filling",
      machine: machine.name,
      severity: forecast.days <= URGENT_DAYS ? "urgent" : "warning",
      ...forecast,
    } satisfies Item,
  ];
};

const missing = (machine: Machine) => {
  const drift = driftOf(machine);

  if (drift === null || isSettingUp(machine) || countOf(drift.missing) === 0) {
    return [];
  }

  return [
    {
      ...about(machine, "missing"),
      count: countOf(drift.missing),
      detail: driftSentences(machine, drift).missing,
      kind: "missing",
      retry: canApply(machine, setupStart(reportOf(machine))),
    } satisfies Item,
  ];
};

const offerOf = (machine: Machine, latest: string) => {
  const run = newestRun(machine);
  let offer: UpdateOffer = isSettingUp(machine) ? "waiting" : "off";

  if (run?.status === "running" && run.what === "update") {
    offer = "updating";
  } else if (eligibleActions(machine, latest, null).includes("update")) {
    offer = "update";
  }

  return offer;
};

const update = (machine: Machine, latest: string | null) => {
  const version = machine.t3?.version ?? null;

  if (latest === null || version === null || !needsUpdate(machine, latest)) {
    return [];
  }

  return [
    {
      ...about(machine, "update"),
      kind: "update",
      latest,
      offer: offerOf(machine, latest),
      version,
    } satisfies Item,
  ];
};

type Trouble = NonNullable<Snapshot["backupTroubles"]>[string];

interface Heard {
  readonly day: Snapshot["history"]["vitals"][string] | undefined;
  readonly sampleSeconds: number;
}

const itemsOf = remember(
  (
    machine: Machine,
    now: number,
    latest: string | null,
    sampleSeconds: number,
    day: Heard["day"],
    looping: readonly string[] | undefined,
    trouble: Trouble | undefined
  ) => {
    if (machine.state === "offline") {
      const seen = lastSeenAt(machine);

      return [
        {
          ...about(machine, "offline", seen),
          for: seen === null ? null : span(now - Date.parse(seen)),
          kind: "offline",
        } satisfies Item,
      ];
    }

    const disks = storageOf(machine)?.disks ?? [];
    const fullest = fullestDisk(disks);
    const drawn = diskReadings(machine, disks, now);

    const urgent = drawn.some(
      ({ disk, item }) => disk === fullest && item.severity === "urgent"
    );

    const forecast =
      fullest === null || urgent
        ? []
        : filling(
            machine,
            { day, sampleSeconds },
            {
              mount: mountNamed(disks, fullest),
              room: roomOn(machine, fullest, now),
            }
          );

    const readings = [
      ...vitals(machine),
      ...(forecast.length === 0
        ? drawn
        : drawn.filter(({ disk }) => disk !== fullest)
      ).map(({ item }) => item),
    ];

    return [
      ...failedRun(machine, latest, now),
      ...agents(machine),
      ...restarting(machine, looping),
      ...hosted(machine),
      ...tooLong(machine),
      ...backups(machine, trouble, now),
      ...readings,
      ...forecast,
      ...missing(machine),
      ...update(machine, latest),
      ...(machine.spoke === "untrusted"
        ? [{ ...about(machine, "untrusted"), kind: "untrusted" } satisfies Item]
        : []),
    ];
  }
);

const SEVERITY_RANK = {
  info: 2,
  urgent: 0,
  warning: 1,
} satisfies Record<Severity, number>;

const collator = new Intl.Collator("en", { numeric: true });

const newer = (a: string | null, b: string | null) => {
  if (a === null || b === null) {
    return (a === null ? 1 : 0) - (b === null ? 1 : 0);
  }

  return Date.parse(b) - Date.parse(a);
};

const order = (a: Item, b: Item) =>
  SEVERITY_RANK[a.severity] - SEVERITY_RANK[b.severity] ||
  newer(a.at, b.at) ||
  collator.compare(a.machine, b.machine);

/**
 * What needs the person across the fleet, most urgent first, then newest first, then by machine
 * name and in the order each machine raises them. Each item is only
 * there when the snapshot says it is true, so a field an older spoke does not send raises nothing.
 * An offline machine raises only that it is offline, since the rest of what the hub knows of it is
 * old. A machine that is setting itself up raises nothing about what it chose and lacks, since that
 * may be on its way. Each disk the machine reports raises its own item, named by where it is
 * mounted on a machine that has more than one. What its devboxd reports raises the services that
 * failed and a reboot its updates wait for, and one whose reports the hub passes over for their
 * length raises that. Backups are raised while the hub says they fail or have stopped. A failed run
 * is shown for 24 hours after it ended, and not once what it was for is evidently done: an update
 * when no update is out, an apply when nothing chosen is missing. After that, what is still wrong
 * raises its own item.
 */
export const attention = (
  { backupTroubles, history, latest, looping, machines }: Snapshot,
  now: number
) =>
  machines
    .flatMap<Item>((machine) =>
      itemsOf(
        machine,
        now,
        latest.t3,
        history.sampleSeconds,
        history.vitals[machine.name],
        looping[machine.name],
        backupTroubles?.[machine.name]
      )
    )
    .toSorted(order);

/** `held` with the most urgent first, and those as urgent as each other in the order they came. */
export const worstFirst = <Held extends Pick<Item, "severity">>(
  held: readonly Held[]
) =>
  held.toSorted(
    (a, b) => SEVERITY_RANK[a.severity] - SEVERITY_RANK[b.severity]
  );

/**
 * The most urgent item each machine has, by machine name: the first it raises at that severity,
 * which in the order `attention` gives is the newest.
 */
export const worstOf = (items: readonly Item[]) => {
  const worst = new Map<string, Item>();

  for (const item of items) {
    const seen = worst.get(item.machine);

    if (
      seen === undefined ||
      SEVERITY_RANK[item.severity] < SEVERITY_RANK[seen.severity]
    ) {
      worst.set(item.machine, item);
    }
  }

  return worst;
};

const whereOf = (mount: string | null) =>
  mount === null || mount === "/" ? "" : `/${mount}`;

/** A key for an item that stays the same from one snapshot to the next. */
export const keyOf = (item: Item) => {
  if (item.kind === "agent") {
    return `${item.machine}/agent/${item.key}`;
  }

  if (item.kind === "usage") {
    return `${item.machine}/usage/${item.usage}${whereOf(item.mount)}`;
  }

  if (item.kind === "filling") {
    return `${item.machine}/filling${whereOf(item.mount)}`;
  }

  if (item.kind === "unit") {
    return `${item.machine}/unit/${item.unit}`;
  }

  return `${item.machine}/${item.kind}`;
};

export const SEVERITY_LABEL = {
  info: "For your information",
  urgent: "Needs you now",
  warning: "Warning",
} satisfies Record<Severity, string>;

const FAILED = new Map([
  ["apply", "Could not change its agents, apps, tools and skills."],
  ["clean", "Could not clear space."],
  ["copy", "Could not add everything the other machine has."],
  ["leave", "Could not leave the hub."],
  ["tunnel", "Could not go public."],
  ["untunnel", "Could not leave the internet."],
  ["update", "Could not update devbox."],
]);

type ItemAction =
  | { readonly kind: "clear" }
  | { readonly href: string; readonly kind: "link"; readonly label: string }
  | { readonly kind: "retry" }
  | { readonly kind: "update" };

const link = (
  machine: string,
  label = "View machine",
  tab: MachineTab = "overview"
) =>
  ({
    href: hrefOf({ kind: "machine", name: machine, tab }),
    kind: "link",
    label,
  }) satisfies ItemAction;

const journalLink = (machine: string, unit: string) =>
  ({
    href: hrefOf({ kind: "machine", name: machine, tab: "logs", unit }),
    kind: "link",
    label: "View log",
  }) satisfies ItemAction;

interface Said {
  readonly action: ItemAction;
  readonly detail: string | null;
  readonly sentence: string;
}

const UPDATE_DETAIL = {
  off: (runs) => runs,
  update: (runs) => runs,
  updating: (runs) => `${runs} An update is running.`,
  waiting: (runs) => `${runs} It can update once it is done setting itself up.`,
} satisfies Record<UpdateOffer, (runs: string) => string>;

const updateAction = (machine: string, offer: UpdateOffer) => {
  if (offer === "update") {
    return { kind: "update" } satisfies ItemAction;
  }

  return offer === "updating" ? link(machine, "View log") : link(machine);
};

const thingsChosen = (count: number) =>
  count === 1
    ? "One thing it chose is missing."
    : `${count} things it chose are missing.`;

type Of<K extends ItemKind> = Extract<Item, { readonly kind: K }>;

/** What is said of backups that stopped working, where `worked` is how long since one did, or null when none has. */
export const staleText = (worked: string | null) =>
  worked === null
    ? "No backup has worked yet."
    : `No backup has worked for ${worked}.`;

const backupNext = ({ isAskable, machine, why }: Of<"backup">) => {
  if (why !== null) {
    return whyText(why);
  }

  return isAskable
    ? "Make another one now on the Backups page."
    : `Run devbox backup run on ${machine} to see why.`;
};

const backupSays = ({ trouble, worked }: Of<"backup">) =>
  trouble === "failed" ? "Its last backup failed." : staleText(worked);

const spaceAction = ({ machine, room }: Of<"filling" | "usage">) =>
  room === null ? link(machine) : ({ kind: "clear" } satisfies ItemAction);

type Sayings = { readonly [K in ItemKind]: (item: Of<K>) => Said };

const SAID: Sayings = {
  agent: (item) => ({
    action: {
      href: hrefOf({ kind: "agents", machine: item.machine }),
      kind: "link",
      label: "View factory",
    },
    detail: "In a Rex session.",
    sentence: `${item.sentence}.`,
  }),
  backup: (item) => ({
    action: item.isAskable
      ? {
          href: hrefOf({ kind: "backups" }),
          kind: "link",
          label: "View backups",
        }
      : link(item.machine),
    detail: `${
      item.trouble === "failed" && item.worked !== null
        ? `The last one that worked was ${item.worked} ago. `
        : ""
    }${backupNext(item)}`,
    sentence: backupSays(item),
  }),
  failed: (item) => ({
    action:
      item.journal && item.units.length === 1
        ? journalLink(item.machine, item.units[0])
        : link(item.machine, "View services", "services"),
    detail: item.units.join(", "),
    sentence: `${countWords(item.units.length, "service")} failed.`,
  }),
  filling: (item) => {
    const { days } = item;
    const points = Math.round(item.perDay);

    return {
      action: spaceAction(item),
      detail: [
        `Now ${item.now}%, rising about ${points} ${points === 1 ? "point" : "points"} a day.`,
        item.room?.offer ?? null,
      ]
        .filter((part) => part !== null)
        .join(" "),
      sentence: `${diskNamed(item.mount)} will be full in about ${days} ${days === 1 ? "day" : "days"}.`,
    };
  },
  load: (item) => ({
    action: link(item.machine),
    detail: null,
    sentence:
      item.severity === "urgent"
        ? `Load is ${item.percent}, more than its cores keep up with.`
        : `Load is ${item.percent}, close to all of its cores.`,
  }),
  missing: (item) => ({
    action: item.retry
      ? { kind: "retry" }
      : link(item.machine, "View what is missing", "users"),
    detail: item.detail,
    sentence: thingsChosen(item.count),
  }),
  offline: (item) => ({
    action: link(item.machine),
    detail:
      item.for === null
        ? "The tailnet does not say when it was last seen."
        : null,
    sentence: item.for === null ? "Offline." : `Offline for ${item.for}.`,
  }),
  reboot: (item) => ({
    action: link(item.machine, "View updates", "updates"),
    detail: null,
    sentence: "Waits for a reboot to finish its updates.",
  }),
  run: (item) => ({
    action: link(item.machine, "View log", "activity"),
    detail: item.lastLine,
    sentence: FAILED.get(item.what) ?? "A run of devbox up failed.",
  }),
  "too-long": (item) => ({
    action: {
      href: hrefOf({ kind: "projects" }),
      kind: "link",
      label: "View projects",
    },
    detail: `${
      item.hasOlder
        ? "Its services, processes, projects and databases here are the last the hub read."
        : "The hub has read nothing yet of its services, processes, projects or databases."
    } What runs there goes on. ${MAKE_SHORTER}`,
    sentence: `Its report is ${TOO_LONG}.`,
  }),
  unit: (item) => ({
    action: item.journal
      ? journalLink(item.machine, item.unit)
      : link(item.machine),
    detail: "systemd restarted it 3 times or more in 15 minutes.",
    sentence: `${item.unit} keeps restarting.`,
  }),
  untrusted: (item) => ({
    action: link(item.machine, "Show how", "users"),
    detail: `One command on ${item.machine} fixes it.`,
    sentence: "Does not trust this hub, so changes from here are off.",
  }),
  update: (item) => ({
    action: updateAction(item.machine, item.offer),
    detail: UPDATE_DETAIL[item.offer](`${item.machine} runs ${item.version}.`),
    sentence: `T3 Code ${item.latest} is out.`,
  }),
  usage: (item) => ({
    action: spaceAction(item),
    detail: item.room?.offer ?? `${item.size}.`,
    sentence:
      item.usage === "disk"
        ? `${diskNamed(item.mount)} is ${item.percent} full.`
        : `Memory is ${item.percent} used.`,
  }),
};

const say = <K extends ItemKind>(item: Of<K>, kind: K) => SAID[kind](item);

/**
 * What an item says, as a sentence that ends with its full stop, a quieter detail that reads as
 * its own sentence after it, and the one thing to do about it.
 */
export const saidOf = (item: Item) => say(item, item.kind);

/**
 * Whether a row has a button for `item`: something the hub does, or a page that shows more of it
 * than the machine's own, where the row leads by itself.
 */
export const hasAct = (item: Item) => {
  const { action } = saidOf(item);

  return action.kind !== "link" || action.href !== link(item.machine).href;
};
