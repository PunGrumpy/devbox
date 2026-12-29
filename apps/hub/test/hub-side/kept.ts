import { KEPT, REASONS } from "../../../../packages/machine/src/storage.ts";

process.stdout.write(JSON.stringify({ kinds: KEPT, reasons: REASONS }));
