import {
  AGENTS,
  APPS,
  commandFor,
  SSH_PORT,
  TEMPLATES,
  TOOLS,
} from "@/lib/recipe";
import type {
  AgentId,
  AppId,
  Problems,
  Recipe,
  Spec,
  Template,
  ToolId,
} from "@/lib/recipe";

export type Where = "paste" | "ssh";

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

export interface Sheet extends Spec {
  readonly name: string;
  readonly where: Where;
  readonly ssh: SshFields;
  readonly minting: boolean;
  readonly minted: Minted | null;
  readonly failure: string | null;
}

export type SheetEvent =
  | { readonly type: "name"; readonly value: string }
  | { readonly type: "where"; readonly value: Where }
  | {
      readonly type: "ssh";
      readonly field: keyof SshFields;
      readonly value: string;
    }
  | { readonly type: "agent"; readonly id: AgentId }
  | { readonly type: "app"; readonly id: AppId }
  | { readonly type: "tool"; readonly id: ToolId }
  | { readonly type: "template"; readonly id: Template["id"] }
  | { readonly type: "minting" }
  | { readonly type: "minted"; readonly minted: Minted }
  | { readonly type: "expired"; readonly code: string }
  | { readonly type: "failed"; readonly message: string };

const [STARTING_TEMPLATE] = TEMPLATES;

export const startSheet = (name: string) => {
  const sheet: Sheet = {
    name,
    ...STARTING_TEMPLATE.spec,
    failure: null,
    minted: null,
    minting: false,
    ssh: { host: "", identity: "", jump: "", port: "", user: "" },
    where: "paste",
  };

  return sheet;
};

const AGENT_ORDER = AGENTS.map(({ id }) => id);
const APP_ORDER = APPS.map(({ id }) => id);
const TOOL_ORDER = TOOLS.map(({ id }) => id);

const toggled = <Id extends string>(
  list: readonly Id[],
  id: Id,
  order: readonly Id[]
) => {
  const on = new Set(list);

  if (on.has(id)) {
    on.delete(id);
  } else {
    on.add(id);
  }

  return order.filter((item) => on.has(item));
};

export const sheetReducer: (sheet: Sheet, event: SheetEvent) => Sheet = (
  sheet,
  event
) => {
  switch (event.type) {
    case "name": {
      return { ...sheet, failure: null, minted: null, name: event.value };
    }

    case "where": {
      return { ...sheet, where: event.value };
    }

    case "ssh": {
      return { ...sheet, ssh: { ...sheet.ssh, [event.field]: event.value } };
    }

    case "agent": {
      return {
        ...sheet,
        agents: toggled(sheet.agents, event.id, AGENT_ORDER),
      };
    }

    case "app": {
      return { ...sheet, apps: toggled(sheet.apps, event.id, APP_ORDER) };
    }

    case "tool": {
      return { ...sheet, tools: toggled(sheet.tools, event.id, TOOL_ORDER) };
    }

    case "template": {
      const template = TEMPLATES.find(({ id }) => id === event.id);

      return template === undefined ? sheet : { ...sheet, ...template.spec };
    }

    case "minting": {
      return { ...sheet, failure: null, minting: true };
    }

    case "minted": {
      return {
        ...sheet,
        minted: event.minted.name === sheet.name.trim() ? event.minted : null,
        minting: false,
      };
    }

    case "expired": {
      return sheet.minted?.code === event.code
        ? { ...sheet, minted: null }
        : sheet;
    }

    case "failed": {
      return { ...sheet, failure: event.message, minting: false };
    }

    default: {
      return event satisfies never;
    }
  }
};

const optional = (text: string) => (text.trim() === "" ? null : text.trim());

const portOf = (text: string) =>
  text.trim() === "" ? SSH_PORT : Number(text.trim());

const recipeOf = (sheet: Sheet, key: string) =>
  ({
    access:
      sheet.where === "paste"
        ? { kind: "paste" }
        : {
            host: sheet.ssh.host.trim(),
            identity: optional(sheet.ssh.identity),
            jump: optional(sheet.ssh.jump),
            kind: "ssh",
            port: portOf(sheet.ssh.port),
            user: sheet.ssh.user.trim(),
          },
    agents: sheet.agents,
    apps: sheet.apps,
    tools: sheet.tools,
    hub: {
      join:
        sheet.minted === null
          ? null
          : { code: sheet.minted.code, url: sheet.minted.url },
      key,
    },
    name: sheet.name.trim(),
  }) satisfies Recipe;

/** What the Run step can do now. */
export type Run =
  | { readonly kind: "fix"; readonly problems: Problems }
  | { readonly kind: "mint" }
  | {
      readonly kind: "ready";
      readonly command: string;
      readonly expiresAt: string | null;
    };

/**
 * A hub on Cloudflare (`enroll`) makes a one-time code before there is a command. A hub on a
 * machine reaches its spokes over the tailnet, so its command only trusts the hub's key.
 */
export const runOf = (sheet: Sheet, key: string, enroll: boolean) => {
  const built = commandFor(recipeOf(sheet, key));

  if (!built.ok) {
    return { kind: "fix", problems: built.problems } satisfies Run;
  }

  if (enroll && sheet.minted === null) {
    return { kind: "mint" } satisfies Run;
  }

  return {
    command: built.command,
    expiresAt: sheet.minted?.expiresAt ?? null,
    kind: "ready",
  } satisfies Run;
};
