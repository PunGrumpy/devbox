---
"@devbox/daemon": patch
---

A devboxd that stops while it sends visitors to a new version no longer has a later deploy of another project send them to that version after it failed. A change made by hand to the `reverse_proxy` line of a project's site file is put back at the next look.
