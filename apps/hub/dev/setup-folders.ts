import type { Dataset } from "./datasets";
import type { FakeMachine } from "./fake-hub";
import { keepList, listOf, readable, summaryOf } from "./skills-lists";

interface Aside {
  readonly byHand?: readonly string[];
  readonly elsewhere?: readonly string[];
  readonly gone?: readonly string[];
  readonly knowsSources?: boolean;
  readonly retold?: readonly string[];
  readonly saysNothing?: boolean;
}

const WHOLE = new Map([
  ["northwind/runbooks", ["on-call", "roll-back", "post-mortem", "drill"]],
  [
    "a-very-long-organisation-name-here/runbooks-of-every-team-in-it",
    ["on-call", "roll-back", "post-mortem", "drill"],
  ],
]);

const LONGEST = "review-and-everything-that-goes-with-it-for-the-whole-tea-00";

const OWN = [
  "garden",
  "home-network",
  "invoice-words",
  "printer",
  "reading-list",
  "recipe-scaler",
  "standup-notes",
  "workout-log",
];

const many = (count: number) =>
  Array.from({ length: count }, (_, at) =>
    at % 3 === 0
      ? `own-${at}-that-somebody-wrote-by-hand-for-one-team-and-kept-here`
          .slice(0, 60)
          .replace(/-$/u, "x")
      : `own-${at}`
  );

const ASIDES = new Map<string, Aside>([
  ["alone/desk-1", { byHand: OWN }],
  ["apart/desk-1", { byHand: [...OWN, ...many(55)] }],
  ["apart/laptop", { byHand: OWN.slice(0, 2) }],
  ["apart/studio", { saysNothing: true }],
  ["dozen/desk-1", { byHand: many(500) }],
  ["dozen/studio", { byHand: many(12), saysNothing: true }],
  ["dozen/laptop", { retold: ["skill-1", "skill-4"] }],
  ["dozen/edge-8", { knowsSources: false }],
  [
    "dozen/j",
    { byHand: ["skill-2"], elsewhere: ["example-labs/skills@skill-7"] },
  ],
  ["folders/desk-1", { byHand: many(1284) }],
  ["folders/laptop", { retold: ["skill-1", "skill-4"] }],
  [
    "folders/ci-runner-prod-eu-west-1-arm64-graviton4-ultra-large-000123",
    { gone: ["drill", "on-call"] },
  ],
  ["folders/mini", { byHand: ["skill-7", LONGEST] }],
  ["folders/lab", { knowsSources: false }],
  ["folders/j", { byHand: ["x"], saysNothing: true }],
  ["folders/spare-1", { byHand: many(131) }],
  ["odd/elder-1", { gone: ["triage", "tidy-css"] }],
  ["odd/old-1", { saysNothing: true }],
  ["odd/silent-1", { saysNothing: true }],
  ["together/desk-1", { byHand: OWN }],
  ["together/laptop", { gone: ["drill"], retold: ["grill-me"] }],
]);

const nameOf = (ref: string) => ref.split("@")[1] ?? ref;

const skillsFor = (
  refs: readonly string[],
  { byHand = [], elsewhere = [], gone = [], retold = [] }: Aside
) => {
  const isGone = new Set(gone);
  const isRetold = new Set(retold);
  const others = new Set([...byHand, ...elsewhere.map(nameOf)]);

  const chosen = refs.flatMap((ref) => {
    const [source = "", name] = ref.split("@");

    return (name === undefined ? (WHOLE.get(source) ?? []) : [name]).flatMap(
      (each) =>
        isGone.has(each) || others.has(each) ? [] : [{ name: each, source }]
    );
  });

  const told = [
    ...chosen,
    ...elsewhere.map((ref) => ({
      name: nameOf(ref),
      source: ref.split("@")[0] ?? null,
    })),
    ...byHand.map((name) => ({ name, source: null })),
  ];

  return [...new Map(told.map((each) => [each.name, each])).values()].map(
    (each) =>
      readable(
        {
          ...each,
          description: `Helps with ${each.name.replaceAll("-", " ")}.`,
        },
        [],
        isRetold.has(each.name) ? "b" : "a",
        ["claudeAgent"]
      )
  );
};

/**
 * `machine` with the skills folder that goes with the skills chosen for it, once a copy brought more
 * of them, and with what the machines of `dataset` have beside those.
 */
export const withFolderOf = (dataset: Dataset, machine: FakeMachine) => {
  const aside = ASIDES.get(`${dataset}/${machine.name}`) ?? {};

  if (aside.saysNothing === true || machine.spoke === "untrusted") {
    return machine;
  }

  const now = new Date(Date.now()).toISOString();
  const refs = (machine.chosen?.skillRefs ?? []).filter((ref) => ref !== null);

  const { knowsSources = true } = aside;
  const skills = skillsFor(refs, aside);

  const told = knowsSources
    ? skills
    : skills.map((skill) => ({ ...skill, source: null }));

  const list = listOf(told, {
    knowsSources,
    accounts: ["claudeAgent"],
    readAt: machine.state === "offline" ? (machine.lastHeard ?? now) : now,
  });

  keepList(list);

  return { ...machine, skills: summaryOf(list) } satisfies FakeMachine;
};
