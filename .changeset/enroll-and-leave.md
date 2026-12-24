---
"@devbox/daemon": patch
---

An `enroll` and a leave that arrive together no longer undo each other. The second one changes nothing and says so, and works when you run it again.
