import { ROLE_LABEL } from "@/lib/roles";

import type { Random } from "../../../../packages/cli/test/search/search";
import type { ModelHub } from "./model-hub";
import { YOU } from "./model-hub";
import { pageSearch } from "./page";
import type { PageStep, Seen } from "./page";

const PEOPLE = "#/settings/people";
const SECOND = 1000;

const SOMEBODY = {
  "adds one": (hub: ModelHub) => {
    const { people } = hub.held();
    const id = `${1 + Math.max(...people.map((each) => Number(each.id)))}`;

    hub.change({
      people: [
        ...people,
        { id, isFixed: false, login: `new-${id}`, role: "viewer" },
      ],
    });
  },
  "changes a role": (hub: ModelHub) => {
    hub.change({
      people: hub
        .held()
        .people.map((each) =>
          each.login === "example-dev" ? { ...each, role: "viewer" } : each
        ),
    });
  },
  "removes octocat": (hub: ModelHub) => {
    hub.change({
      people: hub.held().people.filter(({ login }) => login !== "octocat"),
    });
  },
  "removes one": (hub: ModelHub) => {
    hub.change({
      people: hub.held().people.filter(({ login }) => login !== "example-dev"),
    });
  },
  "removes you": (hub: ModelHub) => {
    hub.change({ people: hub.held().people.filter(({ id }) => id !== YOU) });
  },
} satisfies Record<string, (hub: ModelHub) => void>;

const OTHERS = [
  "adds one",
  "changes a role",
  "removes octocat",
  "removes one",
  "removes you",
] as const satisfies readonly (keyof typeof SOMEBODY)[];

const BUTTONS = [
  "Add",
  "Cancel",
  "Make me a viewer",
  "Member",
  "Owner",
  "Remove",
  "Remove example-dev",
  "Remove made-up-user",
  "Try again",
  "Viewer",
  "What example-dev may do",
  "What made-up-user may do",
] as const;

const step = (random: Random) =>
  random.pick<() => PageStep>([
    () => ({ do: "press", name: random.pick(BUTTONS) }),
    () => ({ do: "press", name: random.pick(BUTTONS) }),
    () => ({ do: "somebody", what: random.pick(OTHERS) }),
    () => ({ do: "wait", ms: random.pick([SECOND, 16 * SECOND]) }),
    () => ({ do: "hub", now: random.pick(["down", "quick", "slow"]) }),
    () => ({ at: random.int(3), do: "answer", lost: random.chance(0.2) }),
    () => ({ do: "go", to: random.pick([PEOPLE, "#/settings/agents"]) }),
    () => ({ do: "role", role: random.pick(["viewer", "member", "owner"]) }),
    () => ({
      do: "type",
      label: "GitHub login",
      text: random.pick(["octocat", "example-dev", "", "no body"]),
    }),
  ])();

const plan = (random: Random) =>
  random.pick<readonly PageStep[]>([
    [
      { do: "type", label: "GitHub login", text: "octocat" },
      { do: "press", name: "Add" },
      { do: "wait", ms: SECOND },
    ],
    [
      { do: "press", name: "What example-dev may do" },
      { do: "press", name: "Viewer" },
    ],
    [
      { do: "press", name: "What made-up-user may do" },
      { do: "press", name: "Member" },
      { do: "press", name: "Make me a member" },
    ],
    [
      { do: "press", name: "Remove example-dev" },
      { do: "press", name: "Remove" },
    ],
    [
      { do: "hub", now: "slow" },
      { do: "type", label: "GitHub login", text: "example-dev" },
      { do: "press", name: "Add" },
      { do: "press", name: "What example-dev may do" },
      { do: "press", name: "Viewer" },
      { at: 0, do: "answer", lost: false },
      { at: 0, do: "answer", lost: false },
    ],
  ]);

const wrongPeople = ({ hash, hub, text }: Seen) => {
  if (hash !== PEOPLE || text.includes("Signed out")) {
    return null;
  }

  const rows = [...document.querySelectorAll("li")].map(
    ({ textContent }) => textContent
  );

  const { people } = hub.held();

  const isRight = people.every(({ id, role }) =>
    rows.some(
      (row) => row.includes(`GitHub id ${id}`) && row.includes(ROLE_LABEL[role])
    )
  );

  if (
    text.includes("octocat may use this hub now") &&
    !people.some(({ login }) => login === "octocat")
  ) {
    return "the page says somebody may use the hub, and they may not";
  }

  return isRight && rows.length === people.length
    ? null
    : "the page lists other people or roles than the hub has";
};

/**
 * Who may use the hub, with an owner who adds and removes people and changes roles, their own too,
 * while another owner does the same and answers are late, lost or refused.
 */
export const people = pageSearch({
  atRest: wrongPeople,
  keepsRefusals: /^$/u,
  somebody: SOMEBODY,
  steps: (random) => [
    { do: "go", to: PEOPLE },
    { do: "wait", ms: SECOND },
    ...Array.from({ length: 1 + random.int(3) }, () =>
      plan(random).flatMap((each) =>
        random.chance(0.4) ? [step(random), each] : [each]
      )
    ).flat(),
  ],
});
