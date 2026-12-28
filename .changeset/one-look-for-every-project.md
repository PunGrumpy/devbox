---
"@devbox/daemon": patch
---

devboxd asks docker about all its projects at once, so a machine with 50 of them starts about 20 processes a minute at rest and not 800.
