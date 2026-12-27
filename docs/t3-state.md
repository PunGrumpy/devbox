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

- A command is a dry run unless you pass `--apply`. With `--apply` it asks first. `--yes` skips the question, and without a terminal it is needed.
- A write on the live database stops while T3 Code runs, or when anything changed the database meanwhile. Dry runs and `doctor` only read, so they are safe while T3 Code runs.
- It stops when the database is not one it knows, such as one whose event log T3 Code has begun to use.
- It backs up the database first, to `~/.t3/backups/statev2-<stamp>.sqlite`. A folder there that ends in `.partial` is half a backup, so delete it.
- It writes all or nothing, and then checks the database. On a mismatch it prints the command that restores the backup.

## Claude transcripts and memory

Claude Code keeps them in `<home>/projects/<slug>`, where the slug is made from the project's path. When a root moves, `rename-root --apply` copies the files of the root and of every Claude session folder under it to the new slug, in every Claude home T3 Code's settings name. Sessions of other agents are not copied.

- The copy never changes or deletes a source file, and never moves one from one home to another.
- When a transcript is already there, the longer one stays.
- When each of two transcripts has lines the other lacks, `rename-root` changes neither, names the thread and both files, and stops before it writes to the database. Move the one you do not want out of its folder and run the command again.
- Any other file that differs, such as a memory file you edited, stays as it is in the new folder and is listed as a conflict at the end.
- If the copy fails, the database stays as it was, and running the command again finishes the job.
- `--db` on a copy copies no files.

## Environment

`T3_HOME` replaces `~/.t3`, and `T3_BACKUP_DIR` the backup folder. `NO_COLOR` turns color off.

`doctor --json` prints one document on stdout, and all other output goes to stderr. A wrong command line exits with 2, and any other failure exits with 1.
