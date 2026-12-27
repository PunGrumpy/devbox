import { z } from "zod";

import { leastFor as hubLeast } from "../../../../packages/cli/src/hub/roles.ts";
import { leastFor as pageLeast } from "../../lib/roles.ts";

type Ask = Parameters<typeof hubLeast>[0] & Parameters<typeof pageLeast>[0];

const asked = z
  .array(
    z.object({
      ask: z.custom<Ask>(),
      fields: z.record(z.string(), z.string()),
    })
  )
  .parse(await Bun.stdin.json());

const orNone = (least: () => string) => {
  try {
    return least();
  } catch {
    return null;
  }
};

process.stdout.write(
  JSON.stringify(
    asked.map(({ ask, fields }) => ({
      hub: orNone(() => hubLeast(ask, fields)),
      page: orNone(() => pageLeast(ask, fields)),
    }))
  )
);
