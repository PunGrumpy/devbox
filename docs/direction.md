# Where devbox is going

devbox is becoming a panel for servers you own: make a machine, set it up, deploy to it and keep it running, from one page. This page says what sets it apart, what stays, and what comes next.

## What sets it apart

- **A machine starts as a file.** A [blueprint](provision.md) makes it with OpenTofu or Terraform at any provider devbox knows. You hold the state and the credentials.
- **Your own setup from the first boot.** cloud-init brings the user, the packages and the dotfiles, with chezmoi or a script of your own.
- **Coding agents are part of the machine**, as they are today.
- **Agents ship, within limits you set.** An agent can deploy, read why it failed, fix it and deploy again. It uses a [token that does only that](projects.md#let-an-agent-deploy), and a release that fails its check never reaches a visitor.
- **What must never go wrong is checked, not hoped for.** The rules of a deploy are one pure function, and [`bun run verify`](develop.md#check-the-models) tries every order its failures can fall in.

## What stays

- The hub never holds a cloud provider's credentials, and never runs Terraform.
- The daemon does a fixed list of things, each named, each allowed on the machine itself, each signed and logged. No op runs a command the hub made up.
- You host all of it.

## Next

Each step ships on its own.

1. **Provision.** [`devbox provision`](provision.md) makes a machine. The page that writes the blueprint is not there yet.
2. **Deploy.** [Projects](projects.md) run from a repo or an image, private ones too, on each push if you like, with HTTPS for their domains and folders that outlive a release. Next are Compose files.
3. **Look after it.** devboxd [checks each project](projects.md#know-when-it-is-down) every minute and [backs up its folders](projects.md#back-up-its-data) every night. Next are a status page, and logs across projects.
4. **Work with others.** Teams, roles and workflows.

## Other projects

[ServerOS](https://github.com/serveroshq/panel) covers much of the same ground, and shows what people expect of a panel. Its code is AGPL-3.0 and devbox is MIT, so nothing here is copied from it: not code, not text, not its look. Read its docs to learn what a feature is for, and do not open its source while you write ours.
