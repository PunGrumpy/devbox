import { beforeAll, describe, expect, test } from "bun:test";
import path from "node:path";

import { z } from "zod";

import { leastFor, may, roleSentence } from "@/lib/roles";

import { entriesOf, HUB } from "./support/table";

const namesOf = (file: URL) =>
  entriesOf(file, "LEAST")
    .map(([name]) => name)
    .toSorted();

const HUB_ASKS = namesOf(new URL("roles.ts", HUB));
const PAGE_ASKS = namesOf(new URL("../lib/roles.ts", import.meta.url));

const FIELDS = [
  {},
  { act: "dump" },
  { act: "restore" },
  { act: "run" },
  { act: "turn-off" },
  { act: "turn-on" },
  { unit: "caddy.service" },
  { unit: "devbox.service" },
  { unit: "t3code.service" },
  { unit: "user@1000.service" },
  { unit: "user@.service" },
  { unit: "devbox-hub.service" },
  { unit: "user-runtime-dir@1000.service" },
];

const saidSchema = z.array(
  z.object({ hub: z.string().nullable(), page: z.string().nullable() })
);

const ASKED = HUB_ASKS.flatMap((ask) =>
  FIELDS.map((fields) => ({ ask, fields }))
);

let said: z.infer<typeof saidSchema> = [];

beforeAll(async () => {
  const ran = Bun.spawn(
    [process.execPath, path.join(import.meta.dir, "hub-side", "roles.ts")],
    { stdin: Response.json(ASKED) }
  );

  said = saidSchema.parse(await new Response(ran.stdout).json());
});

describe("the role each ask takes", () => {
  test("the page knows every ask the hub decides, and no other", () => {
    expect(HUB_ASKS.length).toBeGreaterThan(20);
    expect(PAGE_ASKS).toEqual(HUB_ASKS);
  });

  test("is the one the hub asks for, whatever the ask is about", () => {
    expect(said).toHaveLength(ASKED.length);
    expect(said.filter(({ hub }) => hub === null)).toEqual([]);
    expect(
      ASKED.filter((_, index) => said[index]?.hub !== said[index]?.page)
    ).toEqual([]);
  });

  test("reaches what the roles before it do, and everything where the hub said no role", () => {
    expect(may("viewer", "deploy")).toBe(false);
    expect(may("member", "deploy")).toBe(true);
    expect(may("member", "reboot")).toBe(false);
    expect(may("owner", "reboot")).toBe(true);
    expect(may(null, "reboot")).toBe(true);
    expect(may(undefined, "reboot")).toBe(true);
  });

  test("is said with the person's own, as the hub says it", () => {
    expect(
      roleSentence("Rebooting a machine", leastFor("reboot"), "member")
    ).toBe(
      "Rebooting a machine takes the role of owner, and yours is member. An owner of this hub can change it."
    );
  });
});
