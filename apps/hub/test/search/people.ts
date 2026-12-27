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
      people: [...people, { id, login: `new-${id}`, role: "viewer" }],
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
  "invites one": (hub: ModelHub) => {
    const { invites } = hub.held();

    if (!invites.some((each) => each.for === "hubot")) {
      hub.change({
        invites: [
          ...invites,
          {
            expiresAt: "2026-12-05T10:00:00Z",
            for: "hubot",
            id: "77",
            role: "viewer",
          },
        ],
      });
    }
  },
  "removes one": (hub: ModelHub) => {
    hub.change({
      people: hub.held().people.filter(({ login }) => login !== "example-dev"),
    });
  },
  "takes the invite": (hub: ModelHub) => {
    const { invites, people } = hub.held();
    const taken = invites.find((each) => each.for === "octocat");

    if (taken !== undefined) {
      hub.change({
        invites: invites.filter((each) => each !== taken),
        people: [
          ...people,
          { id: `4${taken.id}`, login: "octocat", role: taken.role },
        ],
      });
    }
  },
  "withdraws octocat": (hub: ModelHub) => {
    hub.change({
      invites: hub.held().invites.filter((each) => each.for !== "octocat"),
    });
  },
  "removes you": (hub: ModelHub) => {
    hub.change({ people: hub.held().people.filter(({ id }) => id !== YOU) });
  },
} satisfies Record<string, (hub: ModelHub) => void>;

const OTHERS = [
  "adds one",
  "changes a role",
  "invites one",
  "removes one",
  "removes you",
  "takes the invite",
  "withdraws octocat",
] as const satisfies readonly (keyof typeof SOMEBODY)[];

const BUTTONS = [
  "Cancel",
  "Copy a new link for octocat",
  "Copy invite link",
  "Done with the link for octocat",
  "Make me a viewer",
  "Member",
  "New link",
  "Owner",
  "Remove",
  "Remove example-dev",
  "Remove made-up-user",
  "Try again",
  "Viewer",
  "What example-dev may do",
  "What made-up-user may do",
  "Withdraw",
  "Withdraw the invite for hubot",
  "Withdraw the invite for octocat",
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
      label: "GitHub login or email",
      text: random.pick(["octocat", "example-dev", "", "no body"]),
    }),
  ])();

const plan = (random: Random) =>
  random.pick<readonly PageStep[]>([
    [
      { do: "type", label: "GitHub login or email", text: "octocat" },
      { do: "press", name: "Copy invite link" },
      { do: "wait", ms: SECOND },
    ],
    [
      { do: "type", label: "GitHub login or email", text: "octocat" },
      { do: "press", name: "Copy invite link" },
      { do: "press", name: "Done with the link for octocat" },
      { do: "press", name: "Copy a new link for octocat" },
      { do: "press", name: "New link" },
      { do: "press", name: "Withdraw the invite for octocat" },
      { do: "press", name: "Withdraw" },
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
      { do: "type", label: "GitHub login or email", text: "example-dev" },
      { do: "press", name: "Copy invite link" },
      { do: "press", name: "What example-dev may do" },
      { do: "press", name: "Viewer" },
      { at: 0, do: "answer", lost: false },
      { at: 0, do: "answer", lost: false },
    ],
  ]);

const wrongPeople = ({ hash, hub, text }: Seen) => {
  const isHeld =
    document.querySelector("section [aria-expanded=true]") !== null;

  if (hash !== PEOPLE || isHeld || text.includes("Signed out")) {
    return null;
  }

  const rows = [...document.querySelectorAll("li")].flatMap((row) =>
    row.querySelector("form") === null ? [row.textContent] : []
  );

  const { invites, people } = hub.held();
  const isOwner = people.some(({ id, role }) => id === YOU && role === "owner");
  const shown = isOwner ? invites : [];

  const isRight =
    people.every(({ id, role }) =>
      rows.some(
        (row) =>
          row.includes(`GitHub id ${id}`) && row.includes(ROLE_LABEL[role])
      )
    ) &&
    shown.every((each) =>
      rows.some(
        (row) =>
          row.includes(`${each.for}Invited`) &&
          row.includes(ROLE_LABEL[each.role])
      )
    );

  return isRight && rows.length === people.length + shown.length
    ? null
    : "the page lists other people, invites or roles than the hub has";
};

/**
 * Who may use the hub, with an owner who invites and removes people and changes roles, their own too,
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
