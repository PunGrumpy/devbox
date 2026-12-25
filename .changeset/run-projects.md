---
"@devbox/daemon": minor
---

devboxd runs projects. Give a machine a public repo with a Dockerfile, or an image, and devboxd builds it, checks that it answers, and moves its domains over to it with Caddy. A release that fails its check never gets a visitor, and the one before stays ready for a rollback. About once a minute devboxd asks each live release its health path, tells the hub when a project stops answering and when it answers again, and keeps 30 days of what it found. It needs docker on the machine, and `project`, `remove-project`, `deploy` and `project-log` in `--ops`.
