import { WITHOUT_ROOT } from "../../../../packages/cli/src/machine/reporting.ts";
import {
  ROOT_OPS,
  WORKSPACE_ENTRY,
} from "../../../../packages/machine/src/signed.ts";
import { MAX_HOST_FRAME_BYTES } from "../../../../packages/machine/src/wire.ts";

process.stdout.write(
  JSON.stringify({
    most: MAX_HOST_FRAME_BYTES,
    ops: [...ROOT_OPS, WORKSPACE_ENTRY],
    says: WITHOUT_ROOT,
  })
);
