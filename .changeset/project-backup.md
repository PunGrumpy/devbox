---
"@devbox/daemon": minor
---

devboxd backs up the folders a project keeps, each night, to an encrypted restic repository you name in `/etc/devbox/backup/env`. `devboxd backup run`, `verify` and `restore` do it by hand, and `backup-project` in `--ops` lets the hub start one. It needs `restic` and `sqlite3` on the machine.
