import { expect, test } from "bun:test";

import { endIn, partAt, tellsByEnd } from "@/lib/keep-end";

const LETTER_PX = 8;

const endOf = (text: string, letters: number) =>
  endIn(text, {
    from: (start) => (text.length - start) * LETTER_PX,
    room: letters * LETTER_PX,
    whole: text.length * LETTER_PX,
  })?.end ?? "";

const painted = (text: string, letters: number) => {
  const end = endOf(text, letters);

  return text.length <= letters
    ? text
    : `${text.slice(0, letters - end.length - 1)}…${end}`;
};

const START = "ci-runner-prod-eu-west-1-arm64-graviton4-ultra-large-edition-";

const ENDS = [
  ["1", "2"],
  ["01", "02"],
  ["01.corp", "02.corp"],
  ["-st", "-db"],
] as const;

test("names that differ only at their end never look the same", () => {
  const same = Array.from({ length: 60 }, (_, more) => 12 + more).flatMap(
    (letters) =>
      Array.from(START, (_, cut) => START.slice(cut)).flatMap((start) =>
        ENDS.flatMap(([one, other]) =>
          painted(`${start}${one}`, letters) ===
          painted(`${start}${other}`, letters)
            ? [{ letters, name: `${start}${one}` }]
            : []
        )
      )
  );

  expect(same).toEqual([]);
});

test("a name that fits, and a sentence, are left as they are", () => {
  expect(endOf("edge-7", 20)).toBe("");
  expect(endOf("Nothing has asked this machine for anything yet.", 20)).toBe(
    ""
  );
});

test("an end takes half of its box at most", () => {
  const name = `${START}0001.corp`;

  expect(endOf(name, 20)).toBe("001.corp");
  expect(endOf(name, 12)).toBe("1.corp");
  expect(endOf(name, 5)).toBe("");
});

test("a name in letters that join up is cut between them", () => {
  const ends = ["ที่", "ชั้น", "น้ำ", "ผู้"].map((end) =>
    endOf(`ห้องประชุมสำนักงานใหญ่อาคาร${end}`, 26)
  );

  expect(ends.filter((end) => end === "" || /^\p{Mark}/u.test(end))).toEqual(
    []
  );
});

test("a name with spaces keeps its number, and right to left text is left alone", () => {
  expect(endOf("Aleksandra’s MacBook Pro (2)", 20)).toBe(" Pro (2)");
  expect(tellsByEnd("خادم-التطبيقات-1")).toBe(false);
});

test("a letter is found in the part it is in, whatever a search cut the name into", () => {
  const parts = ["edge", "-", "", "7.corp"];
  const whole = parts.join("");

  expect(
    Array.from(whole, (_, start) => {
      const found = partAt(parts, start);

      return found?.part[found.at];
    }).join("")
  ).toBe(whole);
  expect(partAt(parts, whole.length)).toBeNull();
});
