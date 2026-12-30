import { z } from "zod";

// WARNING: import this before any schema. Zod tries `new Function` at its first one, which the hub's policy refuses.
z.config({ jitless: true });
