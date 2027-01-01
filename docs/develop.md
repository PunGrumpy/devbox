# Develop

This repo is a [Turborepo](https://turborepo.dev) workspace on Bun, with one lockfile.

| Package | Where | What it is |
| --- | --- | --- |
| `devbox` | `packages/cli` | The command-line tool, on Bun and Effect. |
| `@devbox/daemon` | `packages/daemon` | `spoke` and `devboxd`, the daemons a hub talks to. |
| `@devbox/machine` | `packages/machine` | What the command line and the daemons share. |
| `hub` | `apps/hub` | The hub page, a Next.js app that exports static files. |
| `site` | `apps/site` | The project's site, a Next.js app that exports static files. It says only what the README and these docs say. |

```sh
bun install          # every package
bun run dev          # the hub on port 3780, its page on port 3790 and the site on port 3800, all restarting on a change
bun run check        # lint and format, for the whole repo
bun run typecheck    # tsrs --noEmit
bun run test         # the commands in-process against fixture databases, and the page's helpers
bun run verify       # the daemon's models, in every order their events can fall
bun run build        # packages/cli/dist/devbox, apps/hub/out and apps/site/out
```

`check`, `typecheck`, `test` and `build` must all pass before a change is done. `bun run fix` formats and fixes what a tool can. `bun run test -- --filter devbox` runs one package. Without `turbo`, use `bun test` in `packages/cli`, or `bun test --isolate` in `apps/hub`.

A change to a command, a flag, a setting, a request or a label on the hub page changes these docs too. [`docs.test.ts`](../packages/cli/test/docs.test.ts) fails on one the docs get wrong.

### Search for a break

`bun run search <name>` looks for a sequence of events that breaks one of devbox's promises: requests that arrive together, a process killed between two steps, a clock that goes back, a write that fails. The names are `signed`, `runs`, `daemon`, `joining`, `up`, `fields`, `redaction`, `backup`, `backup-setup`, `cloudflare`, `cloudflare-login`, `auth`, `history`, `hub`, `worker`, `actions`, `workspace`, `projects`, `databases`, `restore`, `proxy`, `setting-up`, `kept`, `migrate`, `people`, `places`, `record`, `disks`, `repo`, `storage`, `connections`, `visitors`, `dotfiles`, `tools`, `skill-folders`, `skill-lists`, `skill-presses`, `skill-asides` and `setup-waits`. It tries 10,000 seeds, for up to 30 minutes, on the fake machine the tests use, and prints each way it broke with the seed and the fewest steps that show it. `--from <seed> --seeds 1` runs one seed again. CI does not run it: `bun run test` tries a few fixed seeds of each.

`bun run --cwd apps/hub search <name>` does the same for the hub page. The names are `add`, `add-machine`, `store`, `setup`, `setup-folders`, `log`, `command`, `views`, `databases`, `projects`, `people`, `notice-places`, `topology`, `sidebar`, `night-market`, `headquarters`, `factory-line`, `restaurant` and `launch-site`.

`bun run --cwd apps/hub bots` has headless Chrome use the built page as badly as it can, each time with a fake hub of its own. The page has the headers a hub sends it, so what the policy stops is a break too. It looks at the page after every step, and prints each way it broke with its seed and its steps. `--from <seed> --seeds 1 --shrink` plays one seed again and finds the fewest steps, `--at storage` opens every seed at that address, `--setups` at a setup, and `--data worst` gives every seed the longest and the strangest values a hub can send. It needs `bun run build` first and Chrome on your machine, and CI does not run it.

`bun run --cwd apps/hub blocks` opens every page twice in headless Chrome, once as it is and once as the blocks that stand in for it while it loads, and prints each block that is not at the size of its page at 1440, 768 and 390 px. `--at storage` looks at one page, `--out <folder>` keeps a picture of each, and `--theme dark` takes the dark theme. It needs the same as the bots, and CI does not run it.

### Check the models

`bun run verify` runs [tla-ts](https://github.com/aidenybai/tla-ts) over `packages/daemon/models`. A search tries many random orders. A model tries every one, up to the limits it names at its top. `deploy.tla.ts` drives the real `src/deploy/steps.ts`, and `database.tla.ts` the real `src/databases/steps.ts`, so there is no second copy of the rules to keep in step. When a rule breaks, it prints the shortest run of events that breaks it.

An exported function that returns true or false is a rule that must hold everywhere. Every other export is something that can happen.

## Work on the hub page

Run `bun run dev` and open `http://localhost:3790`. It draws the blocks of every page first, which takes about ten seconds, and `bun run --cwd apps/hub bones` draws them again after a page changed. Next serves the page there and forwards everything under `/api/` to the hub at `DEVBOX_HUB_URL`, by default the one on port 3780. To sign in, export `HUB_URL=http://localhost:3790`, `GITHUB_CLIENT_ID`, `GITHUB_CLIENT_SECRET` and `HUB_GITHUB_USERS` first, from an OAuth app whose callback URL is `http://localhost:3790/api/auth/callback/github`.

To work without a real hub, start `bun run fake-hub` in `apps/hub` first. It serves made-up machines on port 3780, with you signed in. [Design the hub page](design.md) holds the rules a page, a row and a button follow.

The page's line icons come from [Hugeicons](https://hugeicons.com) (MIT) and its Linux mark from [Unicons](https://github.com/Iconscout/unicons) (Apache 2.0).

### Write the list of tools again

Add on the hub page finds a tool in [`registry/tools.json`](../apps/hub/registry/tools.json), which is made of what `mise registry --json` prints and names the version of mise it came from. `bun run --cwd apps/hub registry` writes it again with the `mise` on your `PATH`, in a home of its own, so nothing you have set in mise changes it. The same mise gives the same file. It leaves out what devbox installs itself, and a tool that mise installs only with a plugin, since no machine takes one. Nothing writes the list by itself. Do it when a tool is missing, and read what changed before you commit it.

## Release devboxd

A pull request that changes `packages/daemon` or `packages/machine` adds a changeset with `bun changeset`, which asks what changed. Name `@devbox/daemon` in it, and write it for the person who runs devboxd as root. When nothing in it reaches them, run `bun changeset add --empty`. CI fails a pull request that has neither.

To release, run `bun run version` on a branch and open the result as a pull request. Merging it publishes `devboxd-v<version>` with the notes from the changesets. To build and check a release without publishing it, run `gh workflow run release.yml -f dry_run=true`. Both also move an install of the current release to the new binary.
