---
"@devbox/daemon": minor
---

A project can come from a private repo, which the machine reads with a deploy key of the project's own. It can deploy each push by itself, without a webhook. Up to 5 of its folders can outlive a release, each in a docker volume. Its secrets can be written from the hub's page, sealed so that only the machine opens them, once `project-secret` is in `--ops`.
