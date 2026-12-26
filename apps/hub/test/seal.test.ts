import { beforeAll, expect, test } from "bun:test";
import path from "node:path";

import { z } from "zod";

import { canSeal, seal } from "@/lib/seal";

const keySchema = z.object({ key: z.string(), sealTo: z.string() });

const openedSchema = z.array(z.string().nullable());

const SECRET = { name: "DATABASE_URL", project: "shop" };

const OTHERS = [
  { ...SECRET, name: "OTHER" },
  { ...SECRET, project: "docs" },
];

const VALUES = ["made-up", "ä 値 = '\" #", "a".repeat(2500)];

const TAKEN_BY_A_HUB = /^B[A-Za-z0-9_-]{123,3499}$/u;

interface Asked {
  readonly key: z.infer<typeof keySchema> | null;
  readonly sealed: readonly {
    readonly at: typeof SECRET;
    readonly value: string | undefined;
  }[];
}

const machine = async (asked: Asked) => {
  const ran = Bun.spawn(
    [process.execPath, path.join(import.meta.dir, "support", "seal.mjs")],
    { stdin: Response.json(asked) }
  );

  const answer: unknown = await new Response(ran.stdout).json();

  return answer;
};

let sealed: readonly string[] = [];
let opened: z.infer<typeof openedSchema> = [];

beforeAll(async () => {
  const key = keySchema.parse(await machine({ key: null, sealed: [] }));

  sealed = await Promise.all(
    VALUES.map(async (value) => await seal(key.sealTo, SECRET, value))
  );

  opened = openedSchema.parse(
    await machine({
      sealed: [
        ...sealed.map((value) => ({ at: SECRET, value })),
        ...OTHERS.map((at) => ({ at, value: sealed[0] })),
      ],
      key,
    })
  );
});

test("a machine opens what the page seals for it, for that secret alone", () => {
  expect(opened).toEqual([...VALUES, null, null]);
});

test("a hub takes each for a sealed one", () => {
  expect(sealed).toHaveLength(VALUES.length);

  for (const each of sealed) {
    expect(each).toMatch(TAKEN_BY_A_HUB);
  }
});

test("seals nothing for a key that is none", async () => {
  const outcome = await seal("not-a-key", SECRET, "made-up").catch(() => null);

  expect(canSeal()).toBe(true);
  expect(outcome).toBeNull();
});
