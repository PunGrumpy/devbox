import { z } from "zod";

// Zod tries `new Function` before its first schema, which the hub's policy refuses and reports.
z.config({ jitless: true });
