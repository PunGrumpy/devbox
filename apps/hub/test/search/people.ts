import { allowedAbout, DOOR_ABOUT } from "@/lib/access";
import { ROLE_LABEL } from "@/lib/roles";

import type { ModelHub } from "./page/model-hub";
import { YOU } from "./page/model-hub";
import { pageSearch } from "./page/page";
import type { Seen } from "./page/page";
import { answer, hubIs, press, somebody, type, wait } from "./page/steps";

const INVITED = "GitHub login or email";
const ALLOWED = "GitHub login, email or domain";
const PEOPLE = "#/settings/people";

const DAY_MS = 24 * 60 * 60 * 1000;

const SOMEBODY = {
  "adds one": (hub: ModelHub) => {
    const { people } = hub.held();
    const id = `${1 + Math.max(...people.map((each) => Number(each.id)))}`;

    hub.change({
      people: [...people, { id, login: `new-${id}`, role: "viewer" }],
    });
  },
  "allows the domain": (hub: ModelHub) => {
    const { allowed } = hub.held();

    if (!allowed.some((each) => each.for === "example.com")) {
      hub.change({
        allowed: [
          ...allowed,
          {
            for: "example.com",
            id: "88",
            kind: "domain",
            people: 2,
            role: "viewer",
          },
        ],
      });
    }
  },
  "asks to join": (hub: ModelHub) => {
    const { people, requests } = hub.held();

    if (![...people, ...requests].some(({ id }) => id === "8181")) {
      hub.change({
        requests: [
          ...requests,
          {
            askedAt: new Date(Date.now()).toISOString(),
            expiresAt: new Date(Date.now() + 14 * DAY_MS).toISOString(),
            id: "8181",
            login: "octo-friend",
            note: "Jo from the web team",
          },
        ],
      });
    }
  },
  "answers the request": (hub: ModelHub) => {
    hub.change({ requests: [] });
  },
  "changes the switch": (hub: ModelHub) => {
    hub.change({
      door: hub.held().door === "invited" ? "requests" : "invited",
    });
  },
  "takes the domain off": (hub: ModelHub) => {
    hub.change({
      allowed: hub.held().allowed.filter((each) => each.for !== "example.com"),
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
  "Accept octo-friend",
  "Add to list",
  "Cancel",
  "Copy a new link for octocat",
  "Copy invite link",
  "Done with the link for octocat",
  "Invited people and requests",
  "Invited people only",
  "Let them in",
  "Make me a viewer",
  "Member",
  "New link",
  "Owner",
  "Remove",
  "Remove example-dev",
  "Remove made-up-user",
  "Say no",
  "Say no to octo-friend",
  "Take example.com off the list",
  "Take octocat off the list",
  "Take off",
  "Try again",
  "Viewer",
  "What octo-friend may do once in",
  "What they may do once in",
  "What example-dev may do",
  "What made-up-user may do",
  "Who may sign in",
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
    type(ALLOWED, "example.com"),
    press("Add to list"),
    press("Let them in"),
    press("Take example.com off the list"),
    press("Take off"),
  ],
  [
    type(ALLOWED, "octocat"),
    press("Add to list"),
    press("Take octocat off the list"),
    press("Take off"),
  ],
  [press("Who may sign in"), press("Invited people and requests")],
  [
    somebody("asks to join"),
    wait(15),
    press("What octo-friend may do once in"),
    press("Member"),
    press("Accept octo-friend"),
  ],
  [
    somebody("asks to join"),
    wait(15),
    press("Say no to octo-friend"),
    press("Say no"),
  ],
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

const rowsIn = (of: "access" | "people") =>
  [...document.querySelectorAll("li")].flatMap((row) => {
    const isOfAccess = row.closest("section section") !== null;

    return row.querySelector("form") === null &&
      isOfAccess === (of === "access")
      ? [row.textContent]
      : [];
  });

const wrongAccess = (hub: ModelHub, isOwner: boolean) => {
  const { allowed, door, requests } = hub.held();
  const rows = rowsIn("access");

  if (!isOwner) {
    return rows.length === 0
      ? null
      : "somebody who is no owner sees who may come in";
  }

  const isRight =
    rows.some((row) => row.includes(DOOR_ABOUT[door])) &&
    requests.every(({ id }) =>
      rows.some((row) => row.includes(`GitHub id ${id}`))
    ) &&
    allowed.every((each) =>
      rows.some(
        (row) =>
          row.includes(each.for) &&
          row.includes(allowedAbout(each)) &&
          row.includes(ROLE_LABEL[each.role])
      )
    );

  return isRight && rows.length === 1 + requests.length + allowed.length
    ? null
    : "the page shows another switch, allow list or requests than the hub has";
};

const wrongPeople = ({ hash, hub, text }: Seen) => {
  const isHeld =
    document.querySelector("section [aria-expanded=true]") !== null;

  if (hash !== PEOPLE || isHeld || text.includes("Signed out")) {
    return null;
  }

  const rows = rowsIn("people");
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
    ? wrongAccess(hub, isOwner)
    : "the page lists other people, invites or roles than the hub has";
};

/**
 * Who may use the hub, with an owner who invites and removes people, changes roles, their own too,
 * keeps the allow list and answers who asked to join, while another owner does the same and answers are late, lost or refused.
 */
export const people = pageSearch({
  doings: {
    plans,
    buttons: BUTTONS,
    labels: [ALLOWED, INVITED],
    places: [PEOPLE, "#/settings/agents"],
    start: PEOPLE,
    texts: ["octocat", "example-dev", "example.com", "", "no body"],
  },
  atRest: wrongPeople,
  keepsRefusals: /^$/u,
  somebody: SOMEBODY,
});
