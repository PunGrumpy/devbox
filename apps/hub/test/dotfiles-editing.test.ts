import {
  afterAll,
  afterEach,
  beforeAll,
  describe,
  expect,
  test,
} from "bun:test";

import { GlobalRegistrator } from "@happy-dom/global-registrator";

import { applied, NO_EDITS, NOTHING, withFile } from "@/lib/dotfiles-draft";
import type { Edits } from "@/lib/dotfiles-draft";
import { changeFile, letGo } from "@/lib/dotfiles-editing";
import type { Editing } from "@/lib/dotfiles-editing";
import { forgetDrafts } from "@/lib/dotfiles-forget";
import { NEW_SET } from "@/lib/dotfiles-kept";
import { drafts } from "@/lib/dotfiles-store";

const SET = "4a1f0c9e27b3";

const FIRST = { runs: false, text: "one\n" };
const SECOND = { runs: false, text: "two\n" };

beforeAll(() => {
  GlobalRegistrator.register({ url: "https://hub.example.com/" });
});

afterAll(async () => {
  await GlobalRegistrator.unregister();
});

const editingOf = (id: string, from: number | null, edits: Edits) =>
  ({
    base: NOTHING,
    canChange: true,
    content: applied(NOTHING, edits),
    devbox: [],
    edits,
    from,
    id,
  }) satisfies Editing;

const saving = (id: string, from: number | null) => {
  const edits = withFile(NOTHING, NO_EDITS, ".zshrc", FIRST);
  drafts.set(id, { edits, from });

  return editingOf(id, from, edits);
};

afterEach(() => {
  forgetDrafts(null);
});

describe("once the hub has what a person saved", () => {
  test("nothing of it is left to save", () => {
    letGo(saving(SET, 4), SET, 5);

    expect(drafts.get(SET)).toBeNull();
  });

  test.each([
    ["a set", SET, 4],
    ["a new one", NEW_SET, null],
  ])("what they typed since is there, on top of it, in %s", (_, id, from) => {
    const editing = saving(id, from);
    changeFile(editing, ".zshrc", SECOND);
    changeFile(editing, ".vimrc", FIRST);
    letGo(editing, SET, 5);

    const draft = drafts.get(SET);
    expect(draft?.from).toBe(5);
    expect([...(draft?.edits.files ?? [])]).toEqual([
      [".zshrc", SECOND],
      [".vimrc", FIRST],
    ]);
  });

  test("a draft they moved to another version since stays as it is", () => {
    const editing = saving(SET, 4);
    const moved = { edits: editing.edits, from: 6 };
    drafts.set(SET, moved);
    letGo(editing, SET, 5);

    expect(drafts.get(SET)).toEqual(moved);
  });
});
