---
"@devbox/daemon": patch
---

devboxd goes on reporting when the machine's clock is set back. Before, a clock set back between a report and the hub's answer to it, as time sync does just after a boot, stopped the reports for as long as the socket stayed open, and the hub showed the machine as offline.
