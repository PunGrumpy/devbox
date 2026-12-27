---
"@devbox/daemon": patch
---

A deploy from an image no longer fails with `No such image` when another project or database on the machine uses the same image. Removing an old release's image could take away the name the other had just pulled.
