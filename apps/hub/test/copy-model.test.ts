import { expect, test } from "bun:test";

import type { CopyAsk } from "@/lib/copy-ask";
import { asksOf, pickedKeys, setupCopy } from "@/lib/copy-setup";
import type { Machine } from "@/lib/machines";
import { AGENTS, APPS, TOOLS } from "@/lib/recipe";
import { refsOf } from "@/lib/skills";

import { seeded } from "../../../packages/cli/test/search/search";
import type { Random } from "../../../packages/cli/test/search/search";
import { account, setUp } from "./support/copying";

const SKILLS = refsOf([
  "acme/skills",
  "vercel/turborepo@turborepo",
  "vercel/turborepo@deploy",
  "acme/review@tests",
]);

const some = <Item>(random: Random, items: readonly Item[]) =>
  items.filter(() => random.chance(0.4));

const accountsOf = (random: Random) =>
  some(random, ["_1", "_2", "_3", "_four"]).flatMap((end) => [
    random.chance(0.6)
      ? account(`claudeAgent${end}`, `Work ${end}`)
      : account(`claudeAgent${end}`, `Work ${end}`, { driver: "codex" }),
  ]);

const drawn = (random: Random, name: string) =>
  setUp(
    name,
    {
      agents: some(random, AGENTS).map(({ id }) => id),
      apps: some(random, APPS).map(({ id }) => id),
      skills: some(random, SKILLS),
      tools: some(random, TOOLS).map(({ id }) => id),
    },
    {
      accounts: accountsOf(random),
      kind: random.chance(0.2) ? "mac" : "vm",
    }
  );

const both = <Item>(has: readonly Item[], more: readonly Item[]) => [
  ...new Set([...has, ...more]),
];

const heldBy = ({ accounts = [], chosen }: Machine) => [
  ...accounts.map(({ driver, id, name }) => `${id} ${driver} ${name}`),
  ...(chosen?.agents ?? []),
  ...(chosen?.apps ?? []),
  ...(chosen?.skills ?? []),
  ...(chosen?.tools ?? []),
];

const given = (to: Machine, ask: CopyAsk) =>
  setUp(
    to.name,
    {
      agents: both(to.chosen?.agents ?? [], ask.agents),
      apps: both(to.chosen?.apps ?? [], ask.apps),
      skills: both(to.chosen?.skills ?? [], ask.skills),
      tools: both(to.chosen?.tools ?? [], ask.tools),
    },
    {
      accounts: [
        ...(to.accounts ?? []),
        ...ask.accounts.flatMap(({ driver, id, name }) =>
          to.accounts?.some((there) => there.id === id) === true
            ? []
            : [account(id, name, { driver })]
        ),
      ],
      kind: to.kind,
    }
  );

test("a copy that ran leaves nothing of what it asked for, and loses nothing that was there", () => {
  for (let seed = 1; seed <= 400; seed += 1) {
    const random = seeded(seed);
    const from = drawn(random, "edge-7");
    const to = drawn(random, "build-2");
    const all = pickedKeys(setupCopy(from, to));
    const leftOut = new Set(some(random, all));

    const asks = asksOf(setupCopy(from, to, leftOut), false);
    let after = to;

    for (const ask of asks) {
      after = given(after, ask);
    }

    const again = setupCopy(from, after, leftOut);

    expect({ left: pickedKeys(again), seed }).toEqual({ left: [], seed });
    expect(heldBy(to).filter((each) => !heldBy(after).includes(each))).toEqual(
      []
    );
    expect(
      pickedKeys(setupCopy(from, after)).filter(
        (key) => !leftOut.has(key) && !key.startsWith("accounts/")
      )
    ).toEqual([]);
  }
});
