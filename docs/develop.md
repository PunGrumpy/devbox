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

`typecheck`, `test` and `build` run through `turbo`, which skips a package whose inputs have not changed. `check` runs Ultracite once for the repo, and `bun run fix` formats and fixes what a tool can. Add `--filter devbox` or `--filter hub` after `--` to run one package: `bun run test -- --filter devbox`. To run one package's tests without `turbo`, use `bun test` in `packages/cli`, or `bun test --isolate` in `apps/hub`.

`bun run search <name>` looks for a sequence of events that breaks one of devbox's promises: requests that arrive together, a process killed between two steps, a clock that goes back, a write that fails. The names are `signed`, `runs`, `daemon`, `up`, `fields`, `redaction`, `backup`, `cloudflare`, `cloudflare-login`, `auth`, `history`, `hub`, `worker`, `actions`, `workspace`, `proxy`, `setting-up` and `migrate`. It tries 10,000 seeds, for up to 30 minutes, on the fake machine the tests use, and prints each way it broke with the seed and the fewest steps that show it. `--from <seed> --seeds 1` runs one seed again. CI does not run it: `bun run test` tries a few fixed seeds of each.

`bun run bots`, in `apps/hub` after `bun run build`, has headless Chrome use the built page as badly as it can, with a fake hub of its own behind each run. It looks at the page after every step, and prints each way it broke with its seed and its steps. `--from <seed> --seeds 1 --shrink` plays one seed again and finds the fewest steps. It needs Chrome on your machine, and CI does not run it.

`bun run --cwd apps/hub search <name>` does the same for the hub page, with the same flags: answers that come late or out of order, codes that run out, names that hold what a shell reads. The names are `add-machine`, `store`, `setup`, `log`, `command` and `views`.

### Check the models

`bun run verify` runs [tla-ts](https://github.com/aidenybai/tla-ts) over `packages/daemon/models`. A search tries many random orders. A model tries every one, up to the limits it names at its top. `deploy.tla.ts` drives the real `src/deploy/steps.ts`, so a change to the rules of a deploy is checked with no second copy to keep in step, and `database.tla.ts` does the same for `src/databases/steps.ts`. When a rule breaks, it prints the shortest run of events that breaks it.

An exported function that returns true or false is a rule that must hold everywhere. Every other export is something that can happen.

`install.sh` installs only what the CLI needs (`bun install --production --filter devbox`), so a machine does not download the page's dependencies unless `devbox up --hub` builds the page.

## Work on the hub page

To work on the page, run `bun run dev` at the root of this checkout and open `http://localhost:3790`. It starts two things: the hub from source on port 3780, restarted whenever the CLI's code changes, and Next, which serves the page on port 3790 and forwards everything under `/api/` to the hub at `DEVBOX_HUB_URL` (default `http://127.0.0.1:3780`). To sign in, export `HUB_URL=http://localhost:3790`, `GITHUB_CLIENT_ID`, `GITHUB_CLIENT_SECRET` and `HUB_GITHUB_USERS` first, from an OAuth app whose callback URL is `http://localhost:3790/api/auth/callback/github`. Without them the page says GitHub sign-in is not set up. When a hub already listens on port 3780, the page talks to that one. The whole repo is linted and formatted with [Ultracite](https://www.ultracite.dev) from one config at the root, and typechecked with [tsrs](https://github.com/oxc-project/tsrs).

[Design the hub page](design.md) holds the rules a page, a row and a button follow.

The page's line icons come from [Hugeicons](https://hugeicons.com) (MIT) and its Linux mark from [Unicons](https://github.com/Iconscout/unicons) (Apache 2.0).

## Release devboxd

A pull request that changes `packages/daemon` or `packages/machine` adds a changeset with `bun changeset`, which asks what changed. Name `@devbox/daemon` in it, and write it for the person who runs devboxd as root. When nothing in it reaches them, run `bun changeset add --empty`. CI fails a pull request that has neither.

To release, run `bun run version` on a branch and open the result as a pull request. Merging it publishes `devboxd-v<version>` with the notes from the changesets. To build and check a release without publishing it, run `gh workflow run release.yml -f dry_run=true`. Both also install the release that is out now, move it to the new binary, and run the arm64 binary on arm64.
