---
"@devbox/daemon": minor
---

devboxd runs projects. Give a machine a repo with a Dockerfile, or an image, and devboxd builds it, checks that it answers, and moves its domains over to it with Caddy. A release that fails its check never gets a visitor, and the one before stays ready for a rollback. A private repo is read with a deploy key of the project's own, a project can deploy each push by itself, its folders can outlive a release, and its secrets can be written from the hub's page, sealed so that only the machine opens them. It needs docker on the machine, and `project`, `remove-project`, `deploy`, `project-log` and `project-secret` in `--ops`.
