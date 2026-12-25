import { z } from "zod";

import type { IconName } from "@/lib/brand-icons";
import { BLUEPRINT_OPS } from "@/lib/host";
import type { BlueprintOp } from "@/lib/host";

// WARNING: `devbox provision` refuses a blueprint by its own copy of these rules; test/blueprint.test.ts holds the two to the same samples.
const SLUG = z
  .string()
  .regex(
    /^[A-Za-z0-9][A-Za-z0-9._-]{0,62}$/u,
    "Use letters, digits, dots, dashes and underscores."
  );

const LABEL = z
  .string()
  .regex(
    /^[A-Za-z0-9][A-Za-z0-9 ._()-]{0,126}$/u,
    "Use letters, digits, spaces and . _ ( ) -"
  );

const REPO = z
  .string()
  .regex(
    /^https:\/\/[A-Za-z0-9.-]+(?::\d{1,5})?\/[A-Za-z0-9._~/-]+$/u,
    "Use an https address with no login in it."
  );

const SCRIPT = z
  .string()
  .regex(
    /^(?!.*\.\.)[A-Za-z0-9_][A-Za-z0-9._/-]{0,126}$/u,
    "Use a path inside the repo, such as install.sh."
  );

const SSH_KEY = z
  .string()
  .regex(
    /^(?:ssh-ed25519|ssh-rsa|ecdsa-sha2-nistp\d{3}|sk-ssh-ed25519@openssh\.com) [A-Za-z0-9+/=]+(?: [\w.@ -]*)?$/u,
    "Paste public keys, each the line in a .pub file."
  );

const USER = z
  .string()
  .regex(
    /^(?!root$)[a-z_][a-z0-9_-]{0,31}$/u,
    "Use a lowercase name other than root."
  );

const PACKAGE = z
  .string()
  .regex(
    /^[a-z0-9][a-z0-9+.-]{0,63}$/u,
    "Use package names, such as ripgrep, with a space between."
  );

const MACHINE_NAME = z
  .string()
  .regex(
    /^[A-Za-z0-9][A-Za-z0-9.-]{0,62}$/u,
    "Use letters, digits, dots and dashes."
  );

const HUB_URL = z
  .string()
  .regex(
    /^(?:https:\/\/[^/\s?#@:]+(?::\d+)?|http:\/\/(?:127\.0\.0\.1|localhost)(?::\d+)?)\/?$/u,
    "A new machine can join this hub only at an https address."
  );

const KEY = /^[A-Za-z0-9_-]{43}$/u;

const LAST_OF_KEY = /[AEIMQUYcgkosw048]$/u;

const PUBLIC_KEY = z
  .string()
  .refine((key) => KEY.test(key) && LAST_OF_KEY.test(key), {
    error: "This hub's key is not one a machine can trust.",
  });

const providerSchema = z.discriminatedUnion("kind", [
  z.strictObject({
    kind: z.literal("hetzner"),
    type: SLUG,
    location: SLUG,
    image: SLUG,
  }),
  z.strictObject({
    kind: z.literal("digitalocean"),
    size: SLUG,
    region: SLUG,
    image: SLUG,
  }),
  z.strictObject({
    kind: z.literal("openstack"),
    flavor: LABEL,
    image: LABEL,
    network: LABEL,
    securityGroups: z.array(LABEL).optional(),
  }),
]);

const dotfilesSchema = z.discriminatedUnion("kind", [
  z.strictObject({ kind: z.literal("chezmoi"), repo: REPO }),
  z.strictObject({ kind: z.literal("script"), repo: REPO, run: SCRIPT }),
]);

/** What `devbox provision` takes, by the rules it refuses a file by. */
export const blueprintSchema = z.strictObject({
  name: MACHINE_NAME,
  provider: providerSchema,
  user: USER,
  sshKeys: z.array(SSH_KEY).min(1),
  packages: z.array(PACKAGE).optional(),
  dotfiles: dotfilesSchema.optional(),
  hub: z.strictObject({
    url: HUB_URL,
    trust: PUBLIC_KEY,
    ops: z.array(z.enum(BLUEPRINT_OPS)).optional(),
  }),
});

export const PROVIDER_KINDS = ["hetzner", "digitalocean", "openstack"] as const;

export type ProviderKind = (typeof PROVIDER_KINDS)[number];

interface ProviderField {
  /** The command of the provider's own that lists what the field takes. */
  readonly from: string;
  readonly key: string;
  readonly label: string;
  /** Whether the field holds several, with commas between, and may be left out. */
  readonly many?: true;
  readonly placeholder: string;
}

interface Provider {
  readonly fields: readonly ProviderField[];
  readonly icon: IconName;
  readonly name: string;
  /** How a person gives their own shell the provider's credentials, which the page never asks for. */
  readonly signIn: { readonly command: string; readonly note: string };
}

/** Each provider `devbox provision` makes a machine at, as `docs/provision.md` gives it. */
export const PROVIDERS = {
  digitalocean: {
    fields: [
      {
        from: "doctl compute size list",
        key: "size",
        label: "Size",
        placeholder: "s-2vcpu-4gb",
      },
      {
        from: "doctl compute region list",
        key: "region",
        label: "Region",
        placeholder: "fra1",
      },
      {
        from: "doctl compute image list --public",
        key: "image",
        label: "Image",
        placeholder: "ubuntu-24-04-x64",
      },
    ],
    icon: "digitalocean",
    name: "DigitalOcean",
    signIn: {
      command: "read -rs DIGITALOCEAN_TOKEN && export DIGITALOCEAN_TOKEN",
      note: "The command waits for a DigitalOcean API token: paste it and press Enter. This page never asks for one.",
    },
  },
  hetzner: {
    fields: [
      {
        from: "hcloud server-type list",
        key: "type",
        label: "Server type",
        placeholder: "cx23",
      },
      {
        from: "hcloud location list",
        key: "location",
        label: "Location",
        placeholder: "nbg1",
      },
      {
        from: "hcloud image list",
        key: "image",
        label: "Image",
        placeholder: "ubuntu-24.04",
      },
    ],
    icon: "hetzner",
    name: "Hetzner",
    signIn: {
      command: "read -rs HCLOUD_TOKEN && export HCLOUD_TOKEN",
      note: "The command waits for a Hetzner Cloud API token: paste it and press Enter. This page never asks for one.",
    },
  },
  openstack: {
    fields: [
      {
        from: "openstack flavor list",
        key: "flavor",
        label: "Flavor",
        placeholder: "m1.small",
      },
      {
        from: "openstack image list",
        key: "image",
        label: "Image",
        placeholder: "Ubuntu 24.04",
      },
      {
        from: "openstack network list",
        key: "network",
        label: "Network",
        placeholder: "private",
      },
      {
        from: "openstack security group list",
        key: "securityGroups",
        label: "Security groups, if any",
        many: true,
        placeholder: "default, web",
      },
    ],
    icon: "openstack",
    name: "OpenStack",
    signIn: {
      command: "export OS_CLOUD=mycloud",
      note: "Put your cloud's name from clouds.yaml in place of mycloud, or source your RC file instead. This page never asks for your password.",
    },
  },
} satisfies Record<ProviderKind, Provider>;

/** The fields one provider asks for. */
export const providerFields: (
  kind: ProviderKind
) => readonly ProviderField[] = (kind) => PROVIDERS[kind].fields;

export const DOTFILES = [
  { key: "none", label: "None" },
  { key: "chezmoi", label: "chezmoi" },
  { key: "script", label: "A script" },
] as const;

export type DotfilesKind = (typeof DOTFILES)[number]["key"];

/** A blueprint as the person types it. */
export interface Draft {
  readonly dotfiles: DotfilesKind;
  /** What each provider's fields hold, so a look at another provider loses nothing. */
  readonly at: Readonly<Record<ProviderKind, Readonly<Record<string, string>>>>;
  readonly name: string;
  readonly ops: readonly BlueprintOp[];
  readonly packages: string;
  readonly provider: ProviderKind;
  readonly repo: string;
  readonly run: string;
  /** One public key on each line. */
  readonly sshKeys: string;
  readonly user: string;
}

export const EMPTY_DRAFT: Draft = {
  at: { digitalocean: {}, hetzner: {}, openstack: {} },
  dotfiles: "none",
  name: "",
  ops: [],
  packages: "",
  provider: "hetzner",
  repo: "",
  run: "",
  sshKeys: "",
  user: "dev",
};

/** The hub a new machine joins. */
export interface JoinedHub {
  readonly trust: string;
  readonly url: string;
}

const partsOf = (text: string, between: RegExp) =>
  text
    .split(between)
    .map((part) => part.trim())
    .filter((part) => part !== "");

const heldBy = (typed: string, many = false) => {
  if (!many) {
    return typed.trim();
  }

  const parts = partsOf(typed, /,/u);

  return parts.length === 0 ? undefined : parts;
};

const providerOf = ({ at, provider }: Draft) => ({
  kind: provider,
  ...Object.fromEntries(
    providerFields(provider).map(({ key, many }) => [
      key,
      heldBy(at[provider][key] ?? "", many),
    ])
  ),
});

const dotfilesOf = (
  kind: Exclude<DotfilesKind, "none">,
  { repo, run }: Draft
) =>
  kind === "chezmoi"
    ? { kind, repo: repo.trim() }
    : { kind, repo: repo.trim(), run: run.trim() };

const orLeftOut = <Item>(items: readonly Item[]) =>
  items.length === 0 ? undefined : items;

/** The blueprint a draft comes to so far, its fields in the order the docs give them. */
export const fileOf = (draft: Draft, hub: JoinedHub) => ({
  name: draft.name.trim(),
  provider: providerOf(draft),
  user: draft.user.trim(),
  sshKeys: partsOf(draft.sshKeys, /\n/u),
  packages: orLeftOut(partsOf(draft.packages, /[\s,]+/u)),
  dotfiles:
    draft.dotfiles === "none" ? undefined : dotfilesOf(draft.dotfiles, draft),
  hub: { url: hub.url, trust: hub.trust, ops: orLeftOut(draft.ops) },
});

/** The file's text, as it is saved and as the page draws it. */
export const textOfFile = (draft: Draft, hub: JoinedHub) =>
  `${JSON.stringify(fileOf(draft, hub), null, 2)}\n`;

/** Why no new machine could join `hub`, or null when one can. */
export const hubProblem = (hub: JoinedHub) =>
  z
    .object({ trust: PUBLIC_KEY, url: HUB_URL })
    .safeParse(hub)
    .error?.issues.at(0)?.message ?? null;

/** What the file is called: the machine's name, once it has one. */
export const fileNameOf = ({ name }: Draft) =>
  `${MACHINE_NAME.safeParse(name.trim()).success ? name.trim() : "machine"}.json`;

const FILL_IN = "Fill this in.";

const NESTED: ReadonlySet<PropertyKey> = new Set(["provider", "dotfiles"]);

const placeOf = ([field = "", key = ""]: readonly PropertyKey[]) =>
  NESTED.has(field) ? `${String(field)}.${String(key)}` : String(field);

/** What is wrong with a draft, by the field that has to change: `name`, `provider.type`, `dotfiles.repo`. */
export type Problems = ReadonlyMap<string, string>;

/** Every field of a draft that `devbox provision` would refuse, with what to do about each. */
export const problemsOf = (draft: Draft, hub: JoinedHub) => {
  const parsed = blueprintSchema.safeParse(fileOf(draft, hub), {
    reportInput: true,
  });

  const problems = new Map<string, string>();

  for (const { code, input, message, path } of parsed.error?.issues ?? []) {
    const place = placeOf(path);

    if (!problems.has(place)) {
      problems.set(
        place,
        input === "" || code === "too_small" ? FILL_IN : message
      );
    }
  }

  return problems satisfies Problems;
};

/**
 * The line that makes the machine. `read` takes the code without drawing it or keeping it in the
 * shell's history. It is one line, since `read` would take a second pasted line as the code.
 */
export const applyCommand = (file: string) =>
  `read -rs DEVBOX_JOIN && export DEVBOX_JOIN && devbox provision apply ${file}; unset DEVBOX_JOIN`;
