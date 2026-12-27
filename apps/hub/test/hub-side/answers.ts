import { z } from "zod";

import {
  SIGNED_IN,
  SIGNED_OUT,
} from "../../../../packages/cli/test/support/callers.ts";
import {
  received,
  workerHub,
} from "../../../../packages/cli/test/support/hubs.ts";
import { memoryKv } from "../../../../packages/cli/test/support/kv.ts";
import { BOTH_TOKENS } from "../../../../packages/cli/test/support/tokens.ts";

const asked = z
  .array(
    z.object({
      body: z.unknown().optional(),
      method: z.string(),
      path: z.string(),
      role: z.enum(["viewer", "member", "owner", "nobody"]),
    })
  )
  .parse(await Bun.stdin.json());

const hub = workerHub(memoryKv(), BOTH_TOKENS, []);

const answered = async ({
  body,
  method,
  path,
  role,
}: (typeof asked)[number]) => {
  const { reply } = await hub({
    ...received(
      method,
      path,
      { "content-type": "application/json" },
      body === undefined ? "" : JSON.stringify(body)
    ),
    caller: role === "nobody" ? SIGNED_OUT : { ...SIGNED_IN, role },
  });

  return { body: String(reply.body), status: reply.status };
};

process.stdout.write(JSON.stringify(await Promise.all(asked.map(answered))));
