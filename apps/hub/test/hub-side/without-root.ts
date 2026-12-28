import { WITHOUT_ROOT } from "../../../../packages/cli/src/machine/reporting.ts";
import {
  ROOT_OPS,
  WORKSPACE_ENTRY,
} from "../../../../packages/machine/src/signed.ts";

process.stdout.write(
  JSON.stringify({ ops: [...ROOT_OPS, WORKSPACE_ENTRY], says: WITHOUT_ROOT })
);
