---
"@devbox/daemon": patch
---

A token at the end of a log's last line stays hidden while a run is still writing it. Before, a read at that moment could show up to its first fifteen characters after the prefix that tells what it is, and so could the log of a run that was stopped there.
