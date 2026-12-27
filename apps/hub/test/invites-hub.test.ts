import { beforeAll, expect, test } from "bun:test";
import path from "node:path";

import { z } from "zod";

const invited = { for: "friend@example.com", id: "1", role: "member" };

const time = z.iso.datetime();

const saidSchema = z.object({
  dead: z.unknown(),
  has: z.unknown(),
  left: z.unknown(),
  listed: z.object({ value: z.array(z.looseObject({ expiresAt: time })) }),
  look: z.object({ look: z.looseObject({ expiresAt: time }) }),
  signedOut: z.unknown(),
  taken: z.unknown(),
  used: z.unknown(),
  withdrawn: z.unknown(),
});

let said: z.infer<typeof saidSchema> | null = null;

beforeAll(async () => {
  const ran = Bun.spawn([
    process.execPath,
    path.join(import.meta.dir, "support", "invites.mjs"),
  ]);

  said = saidSchema.parse(await new Response(ran.stdout).json());
});

test("the page reads each answer of the hub's own invites", () => {
  expect(said).toMatchObject({
    dead: { kind: "gone" },
    has: { kind: "in" },
    left: { ok: true, value: [] },
    listed: { value: [invited] },
    look: { look: { by: null, login: null, role: "member" } },
    signedOut: { kind: "signed-out" },
    taken: { kind: "in" },
    used: { kind: "gone" },
    withdrawn: true,
  });
});
