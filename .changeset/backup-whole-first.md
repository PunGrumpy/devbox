---
"@devbox/daemon": patch
---

A backup becomes the latest only once restic has read every file, so one that was cut off or missed a file is never what a restore brings back.
