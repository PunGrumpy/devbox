# AGENTS.md

Lints, tests and CI hold this repo's other rules. They cannot undo these:

- Never run `devbox up`, `daemon.sh` or `devboxd enroll` to try a change. They install software and root services on the machine you are on. Drive the fake machine in `packages/cli/test/support`.
- Never deploy the Worker. Workers Builds does that from `main`.
- This repo is public. Keep real hostnames, addresses and tokens out of every file, and secrets out of logs, errors and command lines.
