# Where devbox is going

devbox is becoming a panel for servers you own: make a machine, set it up, deploy to it and keep it running, from one page. This page says what is there, what comes next, and the shapes the page and the daemon agree on. Everything under [Next](#next) is a plan. No command or API for it exists yet.

## What sets it apart

- **A machine starts as a file.** A [blueprint](provision.md) makes it with OpenTofu or Terraform at any provider devbox knows. You hold the state and the credentials.
- **Your own setup from the first boot.** cloud-init brings the user, the packages and the dotfiles, with chezmoi or a script of your own.
- **Coding agents are part of the machine**, as they are today.
- **What must never go wrong is checked, not hoped for.** The rules of a deploy are one pure function, and [`bun run verify`](develop.md#check-the-models) tries every order its failures can fall in.

## What stays

- The hub never holds a cloud provider's credentials, and never runs Terraform.
- The daemon does a fixed list of things, each named, each allowed on the machine itself, each signed and logged. No op runs a command the hub made up.
- You host all of it.

## Next

Each step ships on its own.

1. **Provision.** `devbox provision`, with the page writing the blueprint. The command is there. The page is not.
2. **Deploy.** devboxd builds a project from a repo, an image or a Compose file, and runs it in containers behind a proxy. The rules are in `packages/daemon/src/deploy/steps.ts`. What does each step on the machine is not written.
3. **Domains.** Each project has its own domains, with HTTPS certificates that renew themselves.
4. **Look after it.** Backups of project data, uptime monitors, a status page, and logs across projects.
5. **Work with others.** Teams, roles and workflows.

## Words it adds

| Word | What it is |
| --- | --- |
| blueprint | A file that describes a machine that is not there yet. |
| project | A repo, an image or a Compose file that runs on one machine, with its domains and settings. |
| release | One version of a project, built once. A rollback goes to a release that is on the machine already. |

A project is not an [app](README.md#words), which is what you and your agents work through, and not a service, which here is a systemd one.

## Shapes

The page is built against these before the daemon answers with them.

A blueprint is what [Make a machine at a cloud provider](provision.md#write-a-blueprint) lists. The page makes the code with `POST /api/enroll {"name": "edge-7"}`, which the hub on Cloudflare has today, and shows the file and the command. It never asks for a provider's token.

```ts
interface Project {
  readonly name: string;
  readonly machine: string;
  readonly source:
    | { readonly kind: "repo"; readonly url: string; readonly branch: string }
    | { readonly kind: "image"; readonly image: string }
    | { readonly kind: "compose"; readonly url: string; readonly file: string };
  readonly domains: readonly {
    readonly name: string;
    readonly certificate: "waiting" | "valid" | "failed";
  }[];
  /** Release ids, as devboxd keeps them: what visitors get, the one before it, and the one on its way. */
  readonly deployment: {
    readonly live: string | null;
    readonly kept: string | null;
    readonly next: string | null;
  };
}

interface Release {
  readonly id: string;
  readonly project: string;
  /** The commit or the image digest it was built from. */
  readonly of: string;
  readonly askedAt: string;
  readonly askedBy: string;
  readonly outcome: "deploying" | "deployed" | "failed";
  /** The step it is at, or the one it failed at. Null once it is deployed. */
  readonly step: "build" | "start" | "check" | "switch" | "settle" | null;
}
```

What the page can rely on:

- One deploy at a time for each project. A second one is refused while `next` is set, and so is a deploy of the release that is live.
- While `next` is on its way, `live` goes on serving. A deploy that fails its check changes nothing for visitors.
- `kept` stays on the machine, so going back to it needs no build.

## Other projects

[ServerOS](https://github.com/serveroshq/panel) covers much of the same ground, and shows what people expect of a panel. Its code is AGPL-3.0 and devbox is MIT, so nothing here is copied from it: not code, not text, not its look. Read its docs to learn what a feature is for, and do not open its source while you write ours.
