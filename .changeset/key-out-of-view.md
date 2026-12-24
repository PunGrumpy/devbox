---
"@devbox/daemon": patch
---

A private key stays hidden when a read of a log or a journal starts inside it, however long the key is and before its last line comes. Before, a read more than 16 KiB into a key, or of a journal's last lines while a service was still printing one, could show some of its lines.
