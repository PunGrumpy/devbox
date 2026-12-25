---
"@devbox/daemon": minor
---

devboxd runs projects. Give a machine a public repo with a Dockerfile, or an image, and devboxd builds it, checks that it answers, and moves its domains over to it with Caddy. A release that fails its check never gets a visitor, and the one before stays ready for a rollback. It needs docker on the machine, and `project`, `remove-project`, `deploy` and `project-log` in `--ops`.

devboxd backs up the folders a project keeps, each night, to an encrypted restic repository you name in `/etc/devbox/backup/env`. `devboxd backup run`, `verify` and `restore` do it by hand, and `backup-project` in `--ops` lets the hub start one. It needs `restic` and `sqlite3` on the machine.
