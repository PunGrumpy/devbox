import { describe, expect, test } from "bun:test";

import { checkedRows, problemIn } from "@/lib/secret-rows";
import type { Row } from "@/lib/secret-rows";

const row = (id: number, name: string, value: string | null = null) =>
  ({ id, name, problems: { name: null, value } }) satisfies Row;

const checked = (
  rows: readonly Row[],
  typed: Readonly<Record<number, string>>
) =>
  checkedRows(rows, (id) => typed[id] ?? "").map((each) => ({
    id: each.id,
    ...each.problems,
  }));

describe("the rows of new secrets", () => {
  test("say that a name is there twice, so no secret takes the place of another unseen", () => {
    expect(
      checked([row(1, "TOKEN"), row(2, "OTHER"), row(3, "TOKEN")], {
        1: "made-up-a",
        2: "made-up-b",
        3: "made-up-c",
      })
    ).toEqual([
      { id: 1, name: null, value: null },
      { id: 2, name: null, value: null },
      { id: 3, name: "It is here twice.", value: null },
    ]);
  });

  test("leave out a row that holds nothing, and keep one with a value and no name", () => {
    const [kept, ...others] = checked([row(1, ""), row(2, "")], {
      2: "made-up",
    });

    expect(others).toEqual([]);
    expect(kept?.id).toBe(2);
    expect(kept?.name).not.toBeNull();
  });

  test("keep what was wrong with a value a field could not hold, whatever the field shows", () => {
    const [kept] = checkedRows(
      [row(1, "", "It holds a line break.")],
      () => ""
    );

    expect(kept?.problems.value).toBe("It holds a line break.");
    expect(kept === undefined ? null : problemIn(kept)).toBe("name");
  });
});
