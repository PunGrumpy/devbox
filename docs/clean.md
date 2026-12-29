# Get disk space back

`devbox clean` shows what can go from a Linux machine and what stays, asks once, and clears it. It takes finished Git worktrees and package caches, for the user who runs it. It does [not work on a Mac](machine.md#what-a-mac-does-not-have) yet.

```sh
devbox clean                    # look, ask, clear
devbox clean --list             # name each thing, and clear nothing
devbox clean --keep worktrees   # leave a kind alone
```

| Flag | What it does |
| --- | --- |
| `--list` | Names each thing that goes, and each that stays with the reason. It clears nothing. |
| `--keep <kind>` | Leaves a kind alone: `worktrees`, `bun`, `pnpm`, `npm`, `uv`, `pip`, `go`, or `caches` for all but the worktrees. Give it more than once, or with commas. |
| `--yes` | Clears without asking. |
| `--json` | Prints the same for a program, and asks nothing. |

The answer to the question is no, unless you type `y`. Without a terminal and without `--yes`, the command prints what it found and stops with exit code 2.

## What goes

| Kind | What clears it | What brings it back |
| --- | --- | --- |
| Finished worktrees | devbox | `git worktree add`, or T3 Code when you write in the thread again |
| bun's packages that no project links to | devbox | The next install |
| The caches of pnpm, npm, uv and pip | `pnpm store prune`, `npm cache clean`, `uv cache prune` and `pip cache purge` | The next install |
| Go's builds | `go clean -cache` | The next build |

A cache stays while its owner runs. uv does not say how much its cache would give back, so that line has no size, and it comes back on the list a day after it was cleared.

The size is what the disk gets back, and not what `du` says. A file that a project shares with a cache counts only when both go. When devbox cannot read all of it within five minutes, it says "At least".

## When a worktree is finished

A worktree goes only when all ten are true. What devbox cannot tell counts as no.

1. Its repo and its folder name each other, and no link leads there.
2. Git is not in the middle of a merge or a rebase in it, and it is not locked.
3. Nobody used it in the last day.
4. It has no change, no new file and no stash on its branch.
5. Each file in it that Git ignores is one a build makes again, such as `node_modules` or `dist`, or the project's own folder has the same file. An `.env`, a key or a database keeps the worktree.
6. Its work is in the default branch, as the remote has it now: merged, rebased or squashed.
7. It has no commit that is on no branch.
8. It has no submodule with files in it.
9. No process is at work in it, and nothing is mounted in it.
10. Its T3 Code thread is settled, archived or deleted.

devbox looks for worktrees in the repos of T3 Code's projects, in T3 Code's own folder of worktrees, and in repos up to three folders below your home folder.

It never deletes a branch. When you go on with a thread whose worktree went, T3 Code makes the worktree again on that branch.

## What stays

Sessions of agents, their logins, T3 Code's database and Playwright's browsers stay, and so does each folder in `~/.cache` that devbox does not know. The list names them with their size. devbox does not clear Docker, apt's downloads or the system's journal yet.

## What happens to each thing

devbox judges each worktree again right before it goes. It locks the worktree so that Git keeps it on its list, moves the folder aside, looks once more, has Git forget it, and then deletes it. When something changed in the meantime, the folder goes back under its name without the lock, and the command says why.

Each step is first written to `<data>/.devbox-logs/clean/record.jsonl`, where `<data>` is `--data` of `devbox up`, `$HOME` by default. It has the command that makes each worktree again. When a run is stopped halfway, the next `devbox clean` puts back or finishes what it had begun, also with `--list`.

## From the hub

A machine with a [hub](manage-machines.md) looks by itself, so the hub can say what fills it. Its workspace agent, `devbox workspace`, starts each look. Without devboxd, `devbox spoke` does.

| When |  |
| --- | --- |
| Once a night | At a random moment between 3 and 5 of the machine's own clock. One that was off then looks when it is back, and one that has never looked does so five minutes after the agent starts. |
| When the disk of the home folder passes 80% | Only when the list is over an hour old |
| After a clear was stopped halfway | Within a minute, to put back or finish what it had begun |
| When the hub asks | At most once in 10 minutes |

A look is a process of its own, and gives way to everything else that wants the processor or the disk. When memory runs out, the kernel stops it first. It never starts beside another one, or while an update or a change goes. One that fails or is stopped leaves the last list as it was, and the machine tries again an hour later. After 30 minutes the agent stops it. The first two kinds wait until 10 minutes after the hub last read the list, so the list does not change under somebody who reads it.

With each report the machine sends the hub a summary of at most 1 KB: how much can go and what stays, by kind, and how the last clear ended, with the names of up to five things that stayed. It says that a look or a clear began or ended within a minute.

A hub can ask for three things, and for nothing else:

- **Look now.**
- **Send the list**, 50 things at a time. Each has the name of its branch, its repo and its thread, and no path.
- **Clear lines of that list**, by their numbers or a whole kind.

A request to clear names the list it means. The machine refuses it when it has a newer list, or when one word of the request is not exactly right, and then clears nothing. How old the list is does not matter: the machine judges each thing again right before it goes, as `devbox clean` does. A folder, a path or an option cannot be in a request. While the machine looks or clears, or while another run goes, it takes no clear.

The log of a clear is a run on the machine's page. It names each worktree by its repo and branch, and says of each that stayed why.
