import { HubUrl } from "@devbox/machine/config.ts";
import { PublicKey, ROOT_OPS } from "@devbox/machine/signed.ts";
import { Schema } from "effect";

import { MachineName } from "../hub/enroll.ts";

// WARNING: these patterns keep `${`, quotes and options out of Terraform's own expressions and out of what root runs at first boot; loosen none without a test in provision.test.ts.
const text = (pattern: RegExp, message: string) =>
  Schema.String.pipe(
    Schema.check(Schema.isPattern(pattern, { message, description: message }))
  );

const Slug = text(
  /^[A-Za-z0-9][A-Za-z0-9._-]{0,62}$/u,
  "use letters, digits, '.', '_' and '-'"
);

const Label = text(
  /^[A-Za-z0-9][A-Za-z0-9 ._()-]{0,126}$/u,
  "use letters, digits, spaces and . _ ( ) -"
);

const Hetzner = Schema.Struct({
  kind: Schema.Literal("hetzner"),
  type: Slug,
  location: Slug,
  image: Slug,
});

const DigitalOcean = Schema.Struct({
  kind: Schema.Literal("digitalocean"),
  size: Slug,
  region: Slug,
  image: Slug,
});

const OpenStack = Schema.Struct({
  kind: Schema.Literal("openstack"),
  flavor: Label,
  image: Label,
  network: Label,
  securityGroups: Schema.optionalKey(Schema.Array(Label)),
});

/** Where a machine is made, and what it is made of there. */
export const Provider = Schema.Union([Hetzner, DigitalOcean, OpenStack]);

export type Provider = typeof Provider.Type;

const Repo = text(
  /^https:\/\/[A-Za-z0-9.-]+(?::\d{1,5})?\/[A-Za-z0-9._~/-]+$/u,
  "expected an https address with no login in it, such as https://github.com/example/dotfiles"
);

const Script = text(
  /^(?!.*\.\.)[A-Za-z0-9_][A-Za-z0-9._/-]{0,126}$/u,
  "expected a path inside the repo, such as install.sh"
);

/** A repo of dotfiles, and what puts them in place: chezmoi, or a script the repo holds. */
export const Dotfiles = Schema.Union([
  Schema.Struct({ kind: Schema.Literal("chezmoi"), repo: Repo }),
  Schema.Struct({
    kind: Schema.Literal("script"),
    repo: Repo,
    run: Script,
  }),
]);

export type Dotfiles = typeof Dotfiles.Type;

const SshKey = text(
  /^(?:ssh-ed25519|ssh-rsa|ecdsa-sha2-nistp\d{3}|sk-ssh-ed25519@openssh\.com) [A-Za-z0-9+/=]+(?: [\w.@ -]*)?$/u,
  "expected a public ssh key, the line in a .pub file"
);

const User = text(
  /^(?!root$)[a-z_][a-z0-9_-]{0,31}$/u,
  "use a lowercase name other than root"
);

const Package = text(
  /^[a-z0-9][a-z0-9+.-]{0,63}$/u,
  "expected a package name such as ripgrep"
);

/**
 * A machine that is not there yet: where it is made, who signs in, what it has from its first boot,
 * and the hub it joins. It holds no secret, so it can sit in a repo.
 */
export const Blueprint = Schema.Struct({
  name: MachineName,
  provider: Provider,
  user: User,
  sshKeys: Schema.NonEmptyArray(SshKey),
  packages: Schema.optionalKey(Schema.Array(Package)),
  dotfiles: Schema.optionalKey(Dotfiles),
  hub: Schema.Struct({
    url: HubUrl,
    trust: PublicKey,
    ops: Schema.optionalKey(Schema.Array(Schema.Literals(ROOT_OPS))),
  }),
});

export type Blueprint = typeof Blueprint.Type;
