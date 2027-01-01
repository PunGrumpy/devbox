# What devbox is and is not

devbox is a panel for servers you own: make a machine, set it up, deploy to it and keep it running, from one page.

## What sets it apart

- **A machine starts as a file.** A [blueprint](provision.md) makes it with OpenTofu or Terraform. You hold the state and the credentials.
- **Coding agents are part of the machine.** It has their CLIs, their skills and the apps they work through.
- **Agents ship, within limits you set.** An agent can deploy, read why it failed, fix it and deploy again, with a [token that does only that](hub.md#give-an-agent-a-token-of-its-own). A release that fails its check never reaches a visitor.
- **The rules of a deploy are checked.** They are one pure function, and [`bun run verify`](develop.md#check-the-models) tries every order its failures can fall in.

## What a change must keep

- The hub never holds a cloud provider's credentials, and never runs Terraform.
- The daemon does a fixed list of things, each allowed on the machine itself, each signed and logged. No op runs a command the hub made up. A hub you allow `workspace` can still open a terminal, by publishing the machine and pairing with it. Allow it only to a hub you would give your shell.
- A file a person keeps on the hub is code too. A machine takes one only from a hub its own user allowed there, or from a line they pasted there. The request names a version a person saved, by its hash. The machine checks each path itself, says what changed, and keeps what was there.
- A setup is a list of names. The hub gives a machine what is in it only after an owner pressed for exactly those things. It may do that up to 14 days later, when the machine is back, and then it never ends an agent session.
- devbox deletes only what the machine itself put on a list, and looks at it again right before. A hub names lines of that list, never a path. What cannot be told apart from work stays.
- You host all of it.

## Other projects

[ServerOS](https://github.com/serveroshq/panel) covers much of the same ground. Its code is AGPL-3.0 and devbox is MIT, so nothing here is copied from it: not code, not text, not its look. Read its docs to learn what a feature is for, and do not open its source while you write ours.
