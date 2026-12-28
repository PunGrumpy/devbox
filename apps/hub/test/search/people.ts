import { ROLE_LABEL } from "@/lib/roles";

import type { ModelHub } from "./page/model-hub";
import { YOU } from "./page/model-hub";
import { pageSearch } from "./page/page";
import type { Seen } from "./page/page";
import { answer, hubIs, press, type, wait } from "./page/steps";

const INVITED = "GitHub login or email";
const PEOPLE = "#/settings/people";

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

const plans = () => [
  [type(INVITED, "octocat"), press("Copy invite link"), wait(1)],
  [
    type(INVITED, "octocat"),
    press("Copy invite link"),
    press("Done with the link for octocat"),
    press("Copy a new link for octocat"),
    press("New link"),
    press("Withdraw the invite for octocat"),
    press("Withdraw"),
  ],
  [press("What example-dev may do"), press("Viewer")],
  [
    press("What made-up-user may do"),
    press("Member"),
    press("Make me a member"),
  ],
  [press("Remove example-dev"), press("Remove")],
  [
    hubIs("slow"),
    type(INVITED, "example-dev"),
    press("Copy invite link"),
    press("What example-dev may do"),
    press("Viewer"),
    answer(0),
    answer(0),
  ],
];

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
  doings: {
    plans,
    buttons: BUTTONS,
    labels: [INVITED],
    places: [PEOPLE, "#/settings/agents"],
    start: PEOPLE,
    texts: ["octocat", "example-dev", "", "no body"],
  },
  atRest: wrongPeople,
  keepsRefusals: /^$/u,
  somebody: SOMEBODY,
});
