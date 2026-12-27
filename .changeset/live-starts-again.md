---
"@devbox/daemon": patch
---

A project whose last deploy was given up, because its release kept exiting, starts its live release again when that container is gone. Until now it stayed down until the next deploy, or until devboxd started again. The hub also hears that it runs as soon as it does, and not half a minute later.
