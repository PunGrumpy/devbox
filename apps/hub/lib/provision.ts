import { EMPTY_DRAFT } from "@/lib/blueprint";
import type { DotfilesKind, Draft, ProviderKind } from "@/lib/blueprint";
import { listed as inWords } from "@/lib/count";
import type { RootOp } from "@/lib/host";
import { machineNamed } from "@/lib/machines";
import type { Machine } from "@/lib/machines";

/** What reports under a name: devboxd, or the spoke of a machine someone codes on. */
type Holder = "daemon" | "spoke";

interface Watched {
  /** What reported under the name when its code was made and has not stopped since, if anything did. */
  readonly held?: Holder;
  readonly name: string;
}

interface Minted extends Watched {
  readonly code: string;
  readonly expiresAt: string;
}

/**
 * Where making the machine stands. While the person edits there is no code. Once there is one
 * (`minted`) the page watches for the machine to report, and goes on watching after the code runs
 * out (`expired`), since a machine that spent it in time may still be on its first boot.
 */
export type Phase =
  | { readonly kind: "editing"; readonly failure: string | null }
  | { readonly kind: "minting"; readonly ask: number }
  | { readonly kind: "minted"; readonly minted: Minted }
  | ({ readonly kind: "expired" } & Watched)
  | { readonly kind: "arrived"; readonly name: string };

export interface Provision {
  readonly draft: Draft;
  readonly phase: Phase;
  /** Whether the page just refused to keep a private key. */
  readonly refusedKey: boolean;
}

type TextField = "name" | "packages" | "repo" | "run" | "sshKeys" | "user";

export type ProvisionEvent =
  | {
      readonly type: "typed";
      readonly field: TextField;
      readonly value: string;
    }
  | { readonly type: "at"; readonly key: string; readonly value: string }
  | { readonly type: "provider"; readonly value: ProviderKind }
  | { readonly type: "dotfiles"; readonly value: DotfilesKind }
  | { readonly type: "op"; readonly op: RootOp }
  | { readonly type: "minting"; readonly ask: number }
  | { readonly type: "minted"; readonly ask: number; readonly minted: Minted }
  | { readonly type: "failed"; readonly ask: number; readonly message: string }
  | { readonly type: "expired"; readonly code: string }
  | { readonly type: "listed"; readonly machines: readonly Machine[] }
  | { readonly type: "again" };

const EDITING: Phase = { failure: null, kind: "editing" };

export const START: Provision = {
  draft: EMPTY_DRAFT,
  phase: EDITING,
  refusedKey: false,
};

const PRIVATE_KEY = /PRIVATE KEY/u;

const typed = (
  state: Provision,
  { field, value }: Extract<ProvisionEvent, { type: "typed" }>
) => {
  if (field === "sshKeys" && PRIVATE_KEY.test(value)) {
    return { ...state, refusedKey: true };
  }

  return {
    draft: { ...state.draft, [field]: value },
    phase: field === "name" ? EDITING : state.phase,
    refusedKey: field === "sshKeys" ? false : state.refusedKey,
  };
};

const withDraft = (state: Provision, draft: Partial<Draft>) => ({
  ...state,
  draft: { ...state.draft, ...draft },
});

/** `ops` with `op` ticked or unticked. */
export const toggledOp = (ops: readonly RootOp[], op: RootOp) =>
  ops.includes(op) ? ops.filter((each) => each !== op) : [...ops, op];

/** What reports to this hub under `name` now, or null when nothing does. */
export const holderOf = (machines: readonly Machine[], name: string) => {
  const machine = machineNamed(machines, name);

  if (
    machine === null ||
    machine.spoke !== "trusted" ||
    machine.state === "offline"
  ) {
    return null;
  }

  return (machine.host === undefined ? "spoke" : "daemon") satisfies Holder;
};

/** The name the page waits for, with what held it before, or null while it waits for none. */
export const watchedOf: (phase: Phase) => Watched | null = (phase) => {
  if (phase.kind === "minted") {
    return phase.minted;
  }

  return phase.kind === "expired" ? phase : null;
};

const letGo = (phase: Phase) => {
  if (phase.kind === "minted") {
    const { code, expiresAt, name } = phase.minted;

    return {
      kind: "minted",
      minted: { code, expiresAt, name },
    } satisfies Phase;
  }

  return phase.kind === "expired"
    ? ({ kind: "expired", name: phase.name } satisfies Phase)
    : phase;
};

const listed = (state: Provision, machines: readonly Machine[]) => {
  const watched = watchedOf(state.phase);

  if (watched === null) {
    return state;
  }

  const { held, name } = watched;
  const now = holderOf(machines, name);

  if (now === null) {
    return held === undefined ? state : { ...state, phase: letGo(state.phase) };
  }

  return held === undefined || (held === "spoke" && now === "daemon")
    ? { ...state, phase: { kind: "arrived", name } satisfies Phase }
    : state;
};

const expiredFrom = ({ held, name }: Minted) =>
  held === undefined
    ? ({ kind: "expired", name } satisfies Phase)
    : ({ kind: "expired", held, name } satisfies Phase);

/** Whether the person can still change the blueprint: not once its machine reported. */
export const editable = ({ phase }: Provision) => phase.kind !== "arrived";

/**
 * The state of the New machine page. A code belongs to the name it was made for, so a new name
 * drops it, and an answer to an earlier try changes nothing.
 */
export const provisionReducer: (
  state: Provision,
  event: ProvisionEvent
) => Provision = (state, event) => {
  const { draft, phase } = state;

  switch (event.type) {
    case "typed": {
      return typed(state, event);
    }

    case "at": {
      return withDraft(state, {
        at: {
          ...draft.at,
          [draft.provider]: {
            ...draft.at[draft.provider],
            [event.key]: event.value,
          },
        },
      });
    }

    case "provider": {
      return withDraft(state, { provider: event.value });
    }

    case "dotfiles": {
      return withDraft(state, { dotfiles: event.value });
    }

    case "op": {
      return withDraft(state, { ops: toggledOp(draft.ops, event.op) });
    }

    case "minting": {
      return phase.kind === "editing" || phase.kind === "expired"
        ? { ...state, phase: { ask: event.ask, kind: "minting" } }
        : state;
    }

    case "minted": {
      return phase.kind === "minting" && phase.ask === event.ask
        ? { ...state, phase: { kind: "minted", minted: event.minted } }
        : state;
    }

    case "failed": {
      return phase.kind === "minting" && phase.ask === event.ask
        ? { ...state, phase: { failure: event.message, kind: "editing" } }
        : state;
    }

    case "expired": {
      return phase.kind === "minted" && phase.minted.code === event.code
        ? { ...state, phase: expiredFrom(phase.minted) }
        : state;
    }

    case "listed": {
      return listed(state, event.machines);
    }

    case "again": {
      return {
        ...state,
        draft: { ...draft, name: "" },
        phase: EDITING,
      };
    }

    default: {
      return event satisfies never;
    }
  }
};

/** What is wrong with a name some machine on this hub already has, or null when none does. */
export const takenName = (machines: readonly Machine[], name: string) => {
  const wanted = name.trim().toLowerCase();

  const taken = machines.find(
    (machine) => machine.name.toLowerCase() === wanted
  );

  return taken === undefined
    ? null
    : `${taken.name} is on this hub already. Pick another name, or remove that machine first.`;
};

/** What the page is for, under its title. */
export const SUMMARY =
  "Make a machine at a cloud provider from one file. You run it on your own computer, so your provider's credentials stay there and this hub never sees them.";

/** The steps that fill in the file, in order. */
export const STEP_TITLES = [
  "Where it is made",
  "Who signs in",
  "What it has from its first boot",
  "What this hub may ask root there to do",
] as const;

/**
 * The root ops a new machine can allow from its first boot, as the page offers them. It downloads
 * the released devboxd, whose `enroll` refuses the whole list over a name it does not know, so
 * `backup-database` stays out until a release does it.
 */
export const OPS = [
  {
    label: "Restart a service",
    op: "restart-unit",
    why: "One that runs a process, or that failed.",
  },
  {
    label: "Read the journal",
    op: "journal",
    why: "Up to 500 of a service's last lines.",
  },
  {
    label: "Install security updates",
    op: "updates",
    why: "With apt or dnf, one run at a time.",
  },
  {
    label: "Reboot",
    op: "reboot",
    why: "A moment after the machine answers.",
  },
  {
    label: "Set up projects",
    op: "project",
    why: "Runs code the hub chooses, in Docker.",
  },
  {
    label: "Deploy and roll back",
    op: "deploy",
    why: "Only a project that is set up already.",
  },
  {
    label: "Read a project's logs",
    op: "project-log",
    why: "What a deploy and its container said.",
  },
  {
    label: "Set a project's secrets",
    op: "project-secret",
    why: "Writes or removes one, and never reads one.",
  },
  {
    label: "Back up a project's data",
    op: "backup-project",
    why: "Once root there has set backups up.",
  },
  {
    label: "Remove projects",
    op: "remove-project",
    why: "Leaves the project's secrets and data there.",
  },
  {
    label: "Make databases",
    op: "database",
    why: "Updates them, and connects projects to them.",
  },
  {
    label: "Remove databases",
    op: "remove-database",
    why: "Leaves the data in its volume there.",
  },
] as const satisfies readonly {
  label: string;
  op: RootOp;
  why: string;
}[];

/** What a hub may ask of root on a machine someone has, until they choose: all of {@link OPS} but a reboot. */
export const SERVER_OPS: readonly RootOp[] = OPS.flatMap(({ op }) =>
  op === "reboot" ? [] : [op]
);

/** Where a server someone has starts, with {@link SERVER_OPS}. */
export const SERVER_START: Provision = {
  ...START,
  draft: { ...EMPTY_DRAFT, ops: SERVER_OPS },
};

const RUNS = [
  { lead: "project", ops: ["deploy", "project-log", "backup-project"] },
  { lead: "database", ops: [] },
] as const satisfies readonly { lead: RootOp; ops: readonly RootOp[] }[];

const NOUNS = {
  database: "databases",
  project: "projects",
  "remove-database": "databases",
  "remove-project": "projects",
} as const;

/**
 * What a hub that may ask for `ops` can do on a server, in a few plain sentences. A deploy, a log
 * and a backup come with running projects and go unnamed beside it. What takes something away, or
 * writes a secret, is always said.
 */
export const opsSaid = (
  ops: readonly RootOp[],
  place: "server" | "machine" = "server"
) => {
  if (ops.length === 0) {
    return place === "server"
      ? "The hub reads this server, and changes nothing on it."
      : "The hub reads this machine, and asks root there to change nothing.";
  }

  const has = new Set(ops);

  const verb = (word: string, over: readonly (keyof typeof NOUNS)[]) => {
    const nouns = over.flatMap((op) => (has.has(op) ? [NOUNS[op]] : []));

    return nouns.length === 0 ? [] : [`${word} ${inWords(nouns)}`];
  };

  const unsaid = new Set<RootOp>([
    "project-secret",
    "remove-database",
    "remove-project",
    ...RUNS.flatMap(({ lead, ops: rest }) =>
      has.has(lead) ? [lead, ...rest] : []
    ),
  ]);

  const does = [
    ...verb("run", ["project", "database"]),
    ...OPS.flatMap(({ label, op }) =>
      has.has(op) && !unsaid.has(op) ? [label.toLowerCase()] : []
    ),
  ];

  const also = [
    ...verb("remove", ["remove-project", "remove-database"]),
    ...(has.has("project-secret") ? ["set a project's secrets"] : []),
  ];

  const runsCode = has.has("project")
    ? " That includes running code it chooses, in Docker."
    : "";

  if (does.length === 0) {
    return `On this ${place} the hub may ${inWords(also)}.`;
  }

  const more = also.length === 0 ? "" : ` It may also ${inWords(also)}.`;

  return `On this ${place} the hub may ${inWords(does)}.${runsCode}${more}`;
};
