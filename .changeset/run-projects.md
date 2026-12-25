---
"@devbox/daemon": minor
---

devboxd runs projects. Give a machine a public repo with a Dockerfile, or an image, and devboxd builds it, checks that it answers, and moves its domains over to it with Caddy. A release that fails its check never gets a visitor, and the one before stays ready for a rollback. It needs docker on the machine, and `project`, `remove-project`, `deploy` and `project-log` in `--ops`.
