import { EMPTY_DRAFT } from "@/lib/blueprint";
import type { DotfilesKind, Draft, ProviderKind } from "@/lib/blueprint";
import type { RootOp } from "@/lib/host";
import { reports } from "@/lib/install";
import type { Machine } from "@/lib/machines";

interface Minted {
  readonly code: string;
  readonly expiresAt: string;
  readonly name: string;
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
  | { readonly kind: "expired"; readonly name: string }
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

const toggledOp = ({ ops }: Draft, op: RootOp) =>
  ops.includes(op) ? ops.filter((each) => each !== op) : [...ops, op];

const watchedName = (phase: Phase) => {
  if (phase.kind === "minted") {
    return phase.minted.name;
  }

  return phase.kind === "expired" ? phase.name : null;
};

const listed = (state: Provision, machines: readonly Machine[]) => {
  const name = watchedName(state.phase);

  return name !== null && reports(machines, name)
    ? { ...state, phase: { kind: "arrived", name } satisfies Phase }
    : state;
};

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
      return withDraft(state, { ops: toggledOp(draft, event.op) });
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
        ? { ...state, phase: { kind: "expired", name: phase.minted.name } }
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
