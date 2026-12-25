# Maintain T3 Code's state

`devbox migrate` edits T3 Code's database, `~/.t3/userdata/statev2.sqlite`, for the jobs the app has no screen for. It moves threads between projects, points a project at a renamed folder, and checks the database.

```sh
devbox migrate doctor
devbox migrate move-threads --to alpha --from beta --from gamma
devbox migrate move-threads --to alpha --from beta --apply
devbox migrate rename-root --project alpha --to ~/Projects/alpha --apply
```

| Command | What it changes |
| --- | --- |
| `doctor [--json] [--check]` | Nothing. It reports whether T3 Code is running, the schema, the event log, each project with its thread count and whether its root exists, mismatches between a thread's column and its payload, session folders missing on disk, and Claude memory left under a symlinked spelling of a project's path. `--check` adds `PRAGMA quick_check`, which reads the whole file. |
| `move-threads --to <project> --from <project>... [--thread <id>]` | The project of each thread, in its column and in its payload. Scheduled tasks on the source projects stay where they are, with a warning. |
| `rename-root --project <project> --to <path>` | The project's workspace root, and every folder at or under the old root that T3 Code keeps for a provider session, a thread's worktree or a checkpoint. T3 Code shows and restores the changes of earlier turns from the checkpoints. With `--apply` it also copies the root's Claude transcripts and memory. |

Name a project by its id or its title. A title that two live projects share is an error that lists both ids.

Every command takes `--db <path>` to work on a copy instead of the live database, and `--claude-home <path>` to say where Claude keeps the files of a provider instance that has no `homePath`.

## What every write does

- A command is a dry run unless you pass `--apply`. With `--apply` it asks `(y/N)` first. `--yes` skips the question. Without a terminal, `--apply` needs `--yes`.
- A write on the live database stops while T3 Code runs, also when T3 Code starts while the question waits or the files are copied. It stops too when anything changed the database since the command read it. It finds T3 Code through `server-runtime.json`, then through the process list on Linux and macOS. Dry runs and `doctor` open the database read-only, so they are safe while T3 Code runs.
- It checks that the tables and columns it touches exist and that `orchestration_v2_events` is empty. Once T3 Code keeps an event log, edits to its projections stop lasting.
- It backs up the database first with `VACUUM INTO`, to `~/.t3/backups/statev2-<stamp>.sqlite` or to `$T3_BACKUP_DIR`. Only you can read it. The copy is in a folder that ends in `.partial` until it is whole, so a run that was killed leaves no half backup under the name of a good one. Delete a `.partial` folder when you see one.
- It writes in one transaction. Then it checks the row counts and that `PRAGMA quick_check` reads the same as before. On a mismatch it prints the command that restores the backup.

## Claude transcripts and memory

Claude Code keeps them in `<home>/projects/<slug>`. The slug is the resolved folder with every character that is not a letter or digit turned into `-`. Claude Code cuts one longer than 200 characters and adds a hash of the path. When a root moves, the files stay under the old slug, so `rename-root --apply` copies them to the new one.

- The Claude homes come from `$T3_HOME/userdata/settings.json`, one for each provider instance with the `claudeAgent` driver. T3 Code has an instance named `claudeAgent` whether that file names it or not, so its home counts too. An instance without a `homePath` uses `~/.claude`, or `--claude-home` when you pass it. `doctor` warns when `CLAUDE_CONFIG_DIR` points somewhere else.
- Files never move from one home to another. The root and every Claude session folder under it are copied. Sessions of other agents are not.
- Slugs come from the real path on this machine, so a symlinked parent gives the slug Claude writes. When the old root now leads to the new one, because you moved the folder and left a symlink, the slug it had before the symlink is copied too.
- The copy is additive. It never changes or deletes a source file. It skips symlinks and counts them.
- When a file is already there, no line of it is lost. If the arriving file starts with every line of the one already there, it replaces that one. That is what a transcript looks like after a rename, a few more turns and a rename back. A transcript that is already the longer of the two stays.
- When the talk went on in both folders, each transcript has lines the other lacks, and Claude Code can go on from only one. `rename-root` then changes neither file, names the thread and both files, and stops with 1 before it writes to the database. Move the one you do not want out of its folder and run the command again.
- Any other file that differs, such as a memory file you edited or cut shorter, stays as it is in the new folder and is listed as a conflict at the end. So is a file that a symlink stands in the way of.
- The copy runs after the question and before the database transaction. If the copy fails, the database stays as it was, and running the command again finishes the job.
- `--db` on a copy is a rehearsal, so no files are copied and a note says so. A `--db` path that names the live database is not a copy.

## Environment

`T3_HOME` replaces `~/.t3` for the live database, the runtime file, the settings, and the backups. `T3_BACKUP_DIR` replaces the backup folder. `NO_COLOR` turns color off.

Output goes to stderr in the style of the Vercel CLI, so a pipe gets only data. `doctor --json` prints one document on stdout. A wrong command line exits with 2, and any other failure exits with 1.
