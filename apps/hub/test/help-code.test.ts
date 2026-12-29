import { expect, test } from "bun:test";

import { reachedFrom } from "./support/reached";

const WORDS = [
  "components/help-code.tsx",
  "components/unread-lines.tsx",
  "lib/sign-in-settings.ts",
  "lib/worker-secrets.ts",
];

test("what to do about something most visitors never meet comes later, and shares no file with what every page loads", () => {
  const others = reachedFrom("components/hub.tsx");
  const own = reachedFrom("components/help-code.tsx");

  expect([...own].toSorted()).toEqual(WORDS);
  expect(WORDS.filter((file) => others.has(file))).toEqual([]);
});
