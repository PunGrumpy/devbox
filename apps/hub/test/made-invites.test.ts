import { expect, test } from "bun:test";

import type { MadeInvite } from "@/lib/invites";
import { createMadeInvitesStore } from "@/lib/made-invites";

const invite = (id: string) =>
  ({
    id,
    expiresAt: "2026-07-31T00:00:00.000Z",
    for: `person-${id}`,
    link: `https://hub.example.com/#/invite/${id}`,
    role: "viewer",
  }) satisfies MadeInvite;

const copies = ({ getState }: ReturnType<typeof createMadeInvitesStore>) =>
  Object.fromEntries(getState().map(({ copy, id }) => [id, copy]));

test("says of one link at most that the clipboard holds it", () => {
  const store = createMadeInvitesStore();
  store.begin()(invite("1"), true);
  store.begin()(invite("2"), true);

  expect(copies(store)).toEqual({ 1: null, 2: "held" });

  store.begin()(invite("3"), false);

  expect(copies(store)).toEqual({ 1: null, 2: "held", 3: "refused" });

  store.tellCopy("3", true);

  expect(copies(store)).toEqual({ 1: null, 2: null, 3: "held" });
});

test("another account finds no link, not even one that was on its way", () => {
  const store = createMadeInvitesStore();
  store.keepFor("4242");
  store.begin()(invite("1"), true);
  const late = store.begin();
  store.keepFor("4242");

  expect(store.getState()).toHaveLength(1);

  store.keepFor("5151");
  late(invite("2"), true);

  expect(store.getState()).toEqual([]);
});
