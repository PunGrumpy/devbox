---
"@devbox/daemon": patch
---

A backup becomes the latest only once restic has read every file, so one that was cut off or missed a file is never what a restore brings back. One that restic could not make the latest is a failed backup, and what the failed ones left goes after the next good one, but for the newest three of the last month.
