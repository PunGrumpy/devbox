import { beforeAll, describe, expect, test } from "bun:test";
import path from "node:path";

import { z } from "zod";

import { keptWords, staysName, whyStays } from "@/lib/storage-words";

const saysSchema = z.object({
  kinds: z.array(z.string()),
  reasons: z.array(z.string()),
});

const bun = (why: string) => ({
  count: 1,
  kind: "bun",
  reasons: [{ count: 1, why }],
  size: null,
});

const GOES = [{ back: 2e9, count: 1, kind: "bun" }];

let said: z.infer<typeof saysSchema> = { kinds: [], reasons: [] };

beforeAll(() => {
  const { stdout } = Bun.spawnSync([
    process.execPath,
    path.join(import.meta.dir, "hub-side", "kept.ts"),
  ]);

  said = saysSchema.parse(JSON.parse(String(stdout)));
}, 60_000);

describe("what stays", () => {
  test("is a part of a cache only where the rest of it can go", () => {
    expect(staysName(bun("needed"), GOES)).toBe("Part of bun");
    expect(staysName(bun("in-use"), [])).toBe("bun");

    expect(
      staysName(bun("in-use"), [{ back: 1e9, count: 1, kind: "npm" }])
    ).toBe("bun");

    expect(keptWords({ goes: GOES, stays: [bun("needed")] })).toStartWith(
      "Part of bun stays."
    );

    expect(keptWords({ goes: [], stays: [bun("in-use")] })).toStartWith(
      "Bun stays."
    );
  });

  test.each([
    ["apt", "not-yet", "Packages apt downloaded", "devbox does not clear"],
    [
      "browsers",
      "needed",
      "Playwright’s browsers",
      "devbox cannot tell which ones a project uses",
    ],
  ])("says of %s what the machine means by it", (kind, why, name, because) => {
    const stays = { kind, count: 1, reasons: [{ count: 1, why }], size: null };

    expect(staysName(stays, [])).toBe(name);
    expect(whyStays(stays)).toContain(because);
  });

  test("has words for each kind and reason a machine may name", () => {
    const { kinds, reasons } = said;

    expect(kinds).toContain("worktrees");
    expect(reasons).toContain("unmerged");

    for (const kind of kinds) {
      for (const why of reasons) {
        const words = whyStays({
          kind,
          count: 1,
          reasons: [{ count: 1, why }],
          size: null,
        });

        expect(words).not.toBeNull();
        expect(words).not.toContain("this page does not know");
      }
    }
  });
});
