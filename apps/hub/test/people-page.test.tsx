import {
  afterAll,
  afterEach,
  beforeEach,
  describe,
  expect,
  jest,
  test,
} from "bun:test";

import { GlobalRegistrator } from "@happy-dom/global-registrator";
import type { ReactNode } from "react";
import type { Root } from "react-dom/client";
import { z } from "zod";

import type { Invite } from "@/lib/invites";
import { RoleContext } from "@/lib/my-role";
import type { Person } from "@/lib/people";
import type { Role } from "@/lib/roles";

import { settledStep } from "./support/step";
import { endVisits, visit } from "./support/visit";

const YOU = {
  id: "4242",
  image: null,
  login: "made-up-user",
  name: "Made Up",
};

const PEOPLE: readonly Person[] = [
  { id: "6262", login: null, role: "owner" },
  { id: "4242", login: "made-up-user", role: "owner" },
  { id: "5151", login: "example-dev", role: "member" },
];

const REFUSED =
  "This takes the role of owner, and yours is viewer. An owner of this hub can change it.";

const ONLY_OWNER =
  "This is the only owner of this hub. Make somebody else an owner first.";

const FRIEND = {
  expiresAt: new Date(Date.now() + 71 * 3_600_000).toISOString(),
  for: "friend@example.com",
  id: "1",
  role: "member",
} satisfies Invite;

const LINK = "https://hub.example.com/#/invite/";

let people = PEOPLE;
let invites: readonly Invite[] = [];
let made = 0;
let refusal: { readonly error: string; readonly status: number } | null = null;
let changes: string[] = [];
let lowered = false;
let reads: string[] = [];
let unread: string | null = null;

const askedSchema = z.object({
  for: z.string(),
  role: z.enum(["viewer", "member", "owner"]),
});

let held: Promise<null> | null = null;

GlobalRegistrator.register({
  settings: {
    fetch: {
      interceptor: {
        beforeAsyncRequest: async ({ request, window }) => {
          const { pathname } = new URL(request.url);

          const body = request.method === "GET" ? "" : await request.text();

          if (request.method === "GET") {
            reads.push(pathname);
          } else {
            changes.push(`${request.method} ${pathname} ${body}`.trim());
          }

          if (pathname === "/api/login" && lowered) {
            return new window.Response(
              JSON.stringify({
                signIn: "ready",
                user: { ...YOU, role: "viewer" },
              })
            );
          }

          if (request.method !== "GET") {
            await held;
          }

          if (request.method === "GET" && unread !== null) {
            return new window.Response(JSON.stringify({ error: unread }), {
              status: 503,
            });
          }

          if (
            refusal !== null &&
            (request.method !== "GET" || refusal.status === 503)
          ) {
            return new window.Response(
              JSON.stringify({ error: refusal.error }),
              { status: refusal.status }
            );
          }

          if (pathname === "/api/invites" && request.method === "POST") {
            made += 1;

            const { for: invited, role } = askedSchema.parse(JSON.parse(body));

            const invite = {
              ...FRIEND,
              role,
              for: invited,
              expiresAt: new Date(Date.now() + 72 * 3_600_000).toISOString(),
              id:
                invites.find((each) => each.for === invited)?.id ??
                String(100 + made),
            };

            invites = [
              ...invites.filter((each) => each.for !== invited),
              invite,
            ];

            return new window.Response(
              JSON.stringify({ ...invite, link: `${LINK}${made}` }),
              { status: 201 }
            );
          }

          if (request.method === "DELETE") {
            invites = invites.filter(({ id }) => !pathname.endsWith(`/${id}`));
          }

          return new window.Response(
            JSON.stringify(
              pathname === "/api/invites" ? { invites } : { people }
            )
          );
        },
      },
    },
  },
  url: "https://hub.example.com/",
});

Object.assign(globalThis, { IS_REACT_ACT_ENVIRONMENT: true });

const { createRoot } = await import("react-dom/client");
const { People } = await import("@/components/people");
const { madeInvitesStore } = await import("@/lib/made-invites");
const { peopleStore } = await import("@/lib/people-store");
const { SignedInRole } = await import("./support/signed-in");

let root: Root | null = null;

const render = async (page: ReactNode) => {
  if (root === null) {
    const host = document.createElement("div");

    document.body.append(host);
    root = createRoot(host);
  }

  const shown = root;

  await settledStep(() => {
    shown.render(page);
  });
  await settledStep();
};

const show = async (role: Role) => {
  await render(
    <RoleContext value={role}>
      <People note="Where the settings are." user={{ ...YOU, role }} />
    </RoleContext>
  );
};

beforeEach(() => {
  people = PEOPLE;
  invites = [];
  made = 0;
  refusal = null;
  changes = [];
  reads = [];
  unread = null;
  held = null;
});

afterEach(async () => {
  jest.useRealTimers();
  setClipboard("granted");
  await settledStep(() => {
    root?.unmount();
  });
  root = null;
  document.body.replaceChildren();

  for (const { id } of madeInvitesStore.getState()) {
    madeInvitesStore.drop(id);
  }

  endVisits();
});

afterAll(async () => {
  await GlobalRegistrator.unregister();
});

const rows = () =>
  [...document.querySelectorAll("li")].flatMap((row) =>
    row.querySelector("form") === null ? [row.textContent] : []
  );

const button = (name: string) =>
  [...document.querySelectorAll("button")].find(
    (each) => (each.getAttribute("aria-label") ?? each.textContent) === name
  );

const press = async (name: string) => {
  await settledStep(() => {
    button(name)?.click();
  });
  await settledStep();
};

const question = () => document.querySelector("[role=dialog]");

const agree = async () => {
  await settledStep(() => {
    [...(question()?.querySelectorAll("button") ?? [])].at(-1)?.click();
  });
  await settledStep();
};

const picker = () =>
  [
    ...document.querySelectorAll<HTMLButtonElement>(
      "button[aria-haspopup=listbox]"
    ),
  ].at(-1);

const add = async (login: string) => {
  const input = document.querySelector("input");

  await settledStep(() => {
    if (input !== null) {
      Object.getOwnPropertyDescriptor(
        HTMLInputElement.prototype,
        "value"
      )?.set?.call(input, login);
      input.dispatchEvent(new Event("input", { bubbles: true }));
    }
  });
  await settledStep(() => {
    document.querySelector("form")?.requestSubmit();
  });
  await settledStep();
};

const alerts = () =>
  [...document.querySelectorAll("[role=alert]")].map(
    ({ textContent }) => textContent
  );

describe("who may use the hub", () => {
  test("shows each person with what they may do, and an owner with no known login by id alone", async () => {
    await show("viewer");

    const [unnamed, you, other] = rows();

    expect(unnamed).toContain("GitHub id 6262");
    expect(you).toContain("You");
    expect(other).toContain("example-dev");
    expect(other).toEndWith("Member");
    expect(document.body.textContent).toContain("Where the settings are.");
  });

  test.each(["viewer", "member"] as const)(
    "gives a %s nothing to change, and says why",
    async (role) => {
      await show(role);

      expect(document.querySelectorAll("button, input, form")).toHaveLength(0);
      expect(reads).not.toContain("/api/invites");
      expect(document.body.textContent).toContain(
        `Letting people in takes the role of owner, and yours is ${role}.`
      );
    }
  );

  test("lets an owner change every person, an owner known by id alone too", async () => {
    await show("owner");

    expect(button("Remove GitHub id 6262")).toBeDefined();
    expect(button("Remove example-dev")).toBeDefined();
    expect(button("Remove made-up-user")).toBeDefined();
  });

  test("says what the hub says when it cannot read the list, and asks again", async () => {
    refusal = { error: "Its disk may be full.", status: 503 };
    await show("owner");

    expect(alerts()).toEqual(["Its disk may be full.Try again"]);
    expect(rows()).toEqual([]);

    refusal = null;
    await press("Try again");

    expect(alerts()).toEqual([]);
    expect(rows()).toHaveLength(3);

    refusal = { error: "Its disk may be full.", status: 503 };
    await settledStep(() => {
      void peopleStore.refresh();
    });
    await settledStep();

    expect(alerts()).toEqual([]);
    expect(document.querySelector("output")?.textContent).toBe(
      "Its disk may be full."
    );
    expect(rows()).toHaveLength(3);
  });
});

const copied = async () => await navigator.clipboard.readText();

const field = () => document.querySelector("input");

const clipboardWrite: PermissionDescriptor = { name: "notifications" };

Object.assign(clipboardWrite, { name: "clipboard-write" });

const permission = await navigator.permissions.query(clipboardWrite);

const setClipboard = (state: PermissionState) => {
  Object.assign(permission, { state });
  Object.assign(document, { execCommand: () => state === "granted" });
};

describe("inviting somebody", () => {
  test("one press makes the invite and copies its link, and the field is ready for the next", async () => {
    await show("owner");
    people = [...PEOPLE, { id: "7171", login: "octocat", role: "viewer" }];
    await add("@octocat");

    expect(changes).toEqual([
      'POST /api/invites {"for":"octocat","role":"viewer"}',
    ]);
    expect(await copied()).toBe(`${LINK}1`);
    expect(field()?.value).toBe("");
    expect(document.activeElement).toBe(field());
    expect(rows()[0]).toContain("Invited · 3d left");
    expect(rows()[0]).toContain("Copied. Only octocat can use it, once.");
  });

  test("says of an email that whoever opens the link first gets in", async () => {
    await show("owner");
    await add("A Friend <friend@example.com>");

    expect(changes).toEqual([
      'POST /api/invites {"for":"friend@example.com","role":"viewer"}',
    ]);
    expect(rows()[0]).toContain("Whoever opens it first gets in, once.");
  });

  test("keeps every link until its Done, over another invite and another page", async () => {
    await show("owner");
    await add("octocat");
    await add("hubot");

    await settledStep(() => {
      root?.unmount();
    });
    root = null;
    await show("owner");

    expect(rows()[0]).toContain(`${LINK}2`);
    expect(rows()[1]).toContain(`${LINK}1`);

    await press("Done with the link for octocat");

    expect(document.body.textContent).not.toContain(`${LINK}1`);
    expect(document.body.textContent).toContain(`${LINK}2`);
    expect(document.activeElement).toBe(
      button("Copy a new link for octocat") ?? null
    );
  });

  test("keeps no link in the browser or the address", async () => {
    await show("owner");
    await add("octocat");

    expect([localStorage.length, sessionStorage.length]).toEqual([0, 0]);
    expect(window.location.href).toBe("https://hub.example.com/");
  });

  test("a new link takes the old one's place, and focus goes to its copy", async () => {
    invites = [FRIEND];
    await show("owner");
    await press("Copy a new link for friend@example.com");

    expect(changes).toEqual([]);
    expect(question()?.textContent).toContain(
      "The link made for friend@example.com before stops working."
    );

    await agree();

    expect(changes).toEqual([
      'POST /api/invites {"for":"friend@example.com","role":"member"}',
    ]);
    expect(await copied()).toBe(`${LINK}1`);
    expect(rows().filter((row) => row.includes("Invited"))).toHaveLength(1);
    expect(document.activeElement).toBe(
      button("Copy the link for friend@example.com") ?? null
    );
    expect(button("Copy a new link for friend@example.com")).toBeUndefined();

    await press("Done with the link for friend@example.com");
    await press("Copy a new link for friend@example.com");
    await agree();

    expect(madeInvitesStore.getState().map(({ link }) => link)).toEqual([
      `${LINK}2`,
    ]);
  });

  test("an invite that ran out says so, shows no link, and gives a new one without a question", async () => {
    await show("owner");
    await add("octocat");
    const expiresAt = new Date(Date.now() - 3_600_000).toISOString();
    invites = invites.map((each) => ({ ...each, expiresAt }));

    await settledStep(() => {
      for (const each of madeInvitesStore.getState()) {
        madeInvitesStore.begin()({ ...each, expiresAt }, true);
      }
    });

    await add("hubot");

    expect(rows()[1]).toContain("Invited · ran out");
    expect(rows()[1]).not.toContain(LINK);

    changes = [];
    await press("Copy a new link for octocat");

    expect(changes).toEqual([
      'POST /api/invites {"for":"octocat","role":"viewer"}',
    ]);
  });

  test("says so when the browser copies nothing, and leaves the link selected", async () => {
    setClipboard("denied");
    await show("owner");
    await add("octocat");

    expect(rows()[0]).toContain("Your browser did not copy it.");
    expect(rows()[0]).not.toContain("Copied");
    expect(document.querySelector("form")?.textContent).toContain(
      "your browser did not copy the link"
    );
    expect(getSelection()?.toString()).toBe(`${LINK}1`);
    expect(document.activeElement).toBe(
      button("Copy the link for octocat") ?? null
    );

    getSelection()?.removeAllRanges();
    await press("Copy the link for octocat");

    expect(getSelection()?.toString()).toBe(`${LINK}1`);
  });

  test("says Copied of the last copied link alone", async () => {
    await show("owner");
    await add("octocat");
    await add("hubot");

    expect(rows()[0]).toContain("Copied. Only hubot");
    expect(rows()[1]).not.toContain("Copied.");

    setClipboard("denied");
    await press("Copy the link for octocat");

    expect(rows()[1]).toContain("Your browser did not copy it. Only octocat");

    setClipboard("granted");
    await press("Copy the link for octocat");

    expect(rows()[1]).toContain("Copied. Only octocat");
    expect(rows()[0]).not.toContain("Copied.");
    expect(document.querySelector("form")?.textContent).toContain(
      "hubot is invited. The link is below."
    );
  });

  test("shows the link of an invite though the list cannot be read after it", async () => {
    await show("owner");
    unread = "Its disk is full.";
    await add("octocat");

    expect(rows()[0]).toContain(`${LINK}1`);
  });

  test("tells an owner named by email to use their login, and asks the hub nothing", async () => {
    await show("owner");
    await settledStep(() => {
      document.querySelector<HTMLElement>("form [role=combobox]")?.click();
    });
    await settledStep(() => {
      [...document.querySelectorAll<HTMLElement>("[role=option]")]
        .find(({ textContent }) => textContent.startsWith("Owner"))
        ?.click();
    });
    await add("friend@example.com");

    expect(changes).toEqual([]);
    expect(document.querySelector("form")?.textContent).toContain(
      "Name an owner by their GitHub login."
    );
  });

  test("does not end a link somebody has when the same person is typed again", async () => {
    await show("owner");
    await add("octocat");
    changes = [];
    await add("OctoCat");

    expect(changes).toEqual([]);
    expect(field()?.value).toBe("OctoCat");
    expect(document.querySelector("form")?.textContent).toContain(
      "OctoCat is invited already."
    );
    expect(rows()[0]).toContain(`${LINK}1`);
  });

  test("shows no link once another owner made one in its place", async () => {
    await show("owner");
    await add("octocat");
    invites = invites.map((each) => ({
      ...each,
      expiresAt: new Date(Date.now() + 73 * 3_600_000).toISOString(),
    }));
    await add("hubot");

    expect(rows()[1]).toContain("octocat");
    expect(rows()[1]).not.toContain(LINK);
    expect(rows()[0]).toContain(`${LINK}2`);
  });

  test("withdraws after a question, and takes the link off the page", async () => {
    await show("owner");
    await add("octocat");
    changes = [];
    await press("Withdraw the invite for octocat");

    expect(changes).toEqual([]);
    expect(question()?.textContent).toContain(
      "The link for octocat stops working."
    );

    await agree();

    expect(changes).toEqual(["DELETE /api/invites/101"]);
    expect(document.body.textContent).not.toContain(LINK);
    expect(madeInvitesStore.getState()).toEqual([]);
    expect(rows()).toHaveLength(3);
    expect(document.activeElement?.getAttribute("aria-label")).toBe(
      "Who may use this hub"
    );
  });

  test("asks the hub nothing for a line that names nobody", async () => {
    await show("owner");
    await add("mona lisa");

    expect(changes).toEqual([]);
    expect(document.body.textContent).toContain(
      "Type a GitHub login, such as octocat, or an email."
    );
    expect(document.activeElement).toBe(field());
  });

  test.each([
    { error: "GitHub has no account named octocat.", status: 404 },
    {
      error: "octocat may use this hub already. Change their role instead.",
      status: 409,
    },
    {
      error:
        "This hub has 50 open invites, the most it keeps. Withdraw one first.",
      status: 409,
    },
  ])("keeps what was typed and says at the field: $error", async (refused) => {
    await show("owner");
    refusal = refused;
    await add("octocat");
    refusal = null;

    const form = document.querySelector("form");

    expect(field()?.value).toBe("octocat");
    expect(document.activeElement).toBe(field());
    expect(form?.textContent).toContain(refused.error);

    await add("");

    expect(form?.textContent).not.toContain(refused.error);
  });

  test("says on the invite's row why the hub refused it", async () => {
    invites = [FRIEND];
    await show("owner");
    refusal = { error: REFUSED, status: 403 };
    await press("Copy a new link for friend@example.com");
    await agree();

    expect(rows()[0]).toContain(REFUSED);
    expect(rows()[0]).not.toContain(LINK);
  });
});

const lookAgain = async () => {
  await settledStep(() => {
    document.dispatchEvent(new Event("visibilitychange"));
  });
  await settledStep();
};

const aWhile = async () => {
  await settledStep(() => {
    jest.advanceTimersByTime(15_000);
  });
  await settledStep();
};

const point = async (target: Element | null | undefined) => {
  await settledStep(() => {
    target?.dispatchEvent(
      new PointerEvent("pointerover", { bubbles: true, pointerType: "mouse" })
    );
    jest.advanceTimersByTime(1);
  });
  await settledStep();
};

const OTHERS = { ...FRIEND, for: "another@example.com", id: "2" };

test("a new link the browser did not copy leaves the keyboard in the name somebody types meanwhile", async () => {
  const { promise, resolve } = Promise.withResolvers<null>();

  setClipboard("denied");
  invites = [FRIEND];
  await show("owner");
  await press("Copy a new link for friend@example.com");
  held = promise;
  await agree();
  await settledStep(() => {
    field()?.focus();
  });
  await settledStep(() => {
    resolve(null);
  });
  await settledStep();

  expect(document.body.textContent).toContain("Your browser did not copy it.");
  expect(document.activeElement).toBe(field());
});

test("a second click on the button that makes the invite leaves focus on the list it fell to", async () => {
  const { promise, resolve } = Promise.withResolvers<null>();

  held = promise;
  await show("owner");
  await add("octocat");
  expect(button("Making it…")?.disabled).toBe(true);

  const list = document.querySelector<HTMLElement>(
    '[aria-label="Who may use this hub"]'
  );

  await settledStep(() => {
    list?.focus();
  });
  await settledStep(() => {
    resolve(null);
  });
  await settledStep();

  expect(rows()[0]).toContain("Invited");
  expect(list).not.toBeNull();
  expect(document.activeElement).toBe(list);
});

describe("what others change meanwhile", () => {
  test("comes by itself in 15 seconds, and waits while a pointer is on a row", async () => {
    jest.useFakeTimers();
    invites = [FRIEND];
    await show("owner");
    invites = [FRIEND, OTHERS];
    await point(document.querySelectorAll("li").item(2));
    await aWhile();

    expect(rows()).toHaveLength(4);

    await point(field());

    expect(rows()).toHaveLength(5);

    invites = [FRIEND];
    await aWhile();

    expect(rows()).toHaveLength(4);
  });

  test("waits while a row has the focus, and catches up once it leaves", async () => {
    jest.useFakeTimers();
    invites = [FRIEND];
    await show("owner");
    button("Withdraw the invite for friend@example.com")?.focus();
    invites = [];
    await aWhile();

    expect(rows()).toHaveLength(4);

    await settledStep(() => {
      field()?.focus();
      jest.advanceTimersByTime(1);
    });
    await settledStep();

    expect(rows()).toHaveLength(3);
    expect(document.activeElement).toBe(field());
  });

  test("gives the focus to the list when its row went while the person was away", async () => {
    invites = [FRIEND];
    await show("owner");
    button("Withdraw the invite for friend@example.com")?.focus();
    invites = [];
    await lookAgain();

    expect(rows()).toHaveLength(3);
    expect(document.activeElement?.getAttribute("aria-label")).toBe(
      "Who may use this hub"
    );
  });

  test("leaves a question where it is until it is answered", async () => {
    invites = [FRIEND];
    await show("owner");
    await press("Withdraw the invite for friend@example.com");
    invites = [];
    await lookAgain();

    expect(question()?.textContent).toContain("stops working");
    expect(rows()).toHaveLength(4);

    refusal = {
      error: "No open invite on this hub has that id.",
      status: 404,
    };
    await agree();

    expect(rows()).toHaveLength(3);
    expect(document.querySelector("form")?.textContent).toContain(
      "No open invite on this hub has that id."
    );
    expect(document.activeElement?.getAttribute("aria-label")).toBe(
      "Who may use this hub"
    );
  });

  test("a read that fails is said under the rows, which stay where they are", async () => {
    invites = [FRIEND];
    await show("owner");
    const [first] = document.body.children;
    const before = first?.firstElementChild;
    unread = "Its disk is full.";
    await lookAgain();

    expect(rows()).toHaveLength(4);
    expect(alerts()).toEqual([]);
    expect(first?.firstElementChild).toBe(before ?? null);
    expect(document.querySelector("ul ~ div output")?.textContent).toBe(
      "Its disk is full."
    );

    unread = null;
    await press("Try again");

    expect(document.body.textContent).not.toContain("Its disk is full.");
  });

  test("somebody who takes their invite moves to the people, once the page is looked at again", async () => {
    invites = [FRIEND];
    await show("owner");

    expect(rows()[0]).toContain("Invited");

    invites = [];
    people = [...PEOPLE, { id: "8181", login: "a-friend", role: "member" }];
    await settledStep(() => {
      document.dispatchEvent(new Event("visibilitychange"));
    });
    await settledStep();

    expect(rows()).toHaveLength(4);
    expect(rows().join(" ")).not.toContain("Invited");
    expect(rows().at(-1)).toContain("a-friend");
  });

  test.each(["viewer", "member"] as const)(
    "a %s sees who is in, and the page asks for no invites",
    async (role) => {
      invites = [FRIEND];
      await show(role);
      await settledStep(() => {
        document.dispatchEvent(new Event("visibilitychange"));
      });

      expect(rows()).toHaveLength(3);
      expect(document.querySelector("form")).toBeNull();
      expect(reads).not.toContain("/api/invites");
    }
  );
});

describe("taking a person out", () => {
  test("offers no second role while one is being given, and keeps the keyboard", async () => {
    const { promise, resolve } = Promise.withResolvers<null>();

    held = promise;
    await show("owner");
    picker()?.focus();
    await settledStep(() => {
      picker()?.click();
    });
    await settledStep(() => {
      [...document.querySelectorAll<HTMLElement>("[role=option]")]
        .find(({ textContent }) => textContent === "Viewer")
        ?.click();
    });

    expect(changes).toEqual(['PUT /api/people/5151 {"role":"viewer"}']);
    expect(picker()?.disabled).toBe(true);

    await settledStep(() => {
      resolve(null);
    });
    await settledStep();

    expect(picker()?.disabled).toBe(false);
    expect(document.activeElement).toBe(picker() ?? null);
  });

  test("leaves the keyboard in the invite somebody types meanwhile", async () => {
    const { promise, resolve } = Promise.withResolvers<null>();

    held = promise;
    await show("owner");
    await press("Remove example-dev");
    await agree();
    await settledStep(() => {
      field()?.focus();
    });
    people = PEOPLE.slice(0, 2);
    await settledStep(() => {
      resolve(null);
    });
    await settledStep();

    expect(changes).toEqual(["DELETE /api/people/5151"]);
    expect(rows()).toHaveLength(2);
    expect(document.activeElement).toBe(field());
  });

  test("says on the last owner's row why the hub keeps them", async () => {
    refusal = { error: ONLY_OWNER, status: 409 };
    await show("owner");
    await press("Remove GitHub id 6262");
    await agree();

    expect(changes).toEqual(["DELETE /api/people/6262"]);
    expect(rows()[0]).toContain(ONLY_OWNER);
    expect(rows()).toHaveLength(3);
  });

  test("asks first, and says what a removal does not undo", async () => {
    await show("owner");
    await press("Remove example-dev");

    expect(changes).toEqual([]);
    expect(question()?.textContent).toContain(
      "A one-time code already made still works for its 10 minutes, and a device paired with T3 Code stays paired."
    );

    people = PEOPLE.slice(0, 2);
    await agree();

    expect(changes).toEqual(["DELETE /api/people/5151"]);
    expect(rows()).toHaveLength(2);
    expect(document.activeElement?.getAttribute("aria-label")).toBe(
      "Who may use this hub"
    );
  });

  test("says on the person's row why the hub refused, as when a role changed meanwhile", async () => {
    refusal = { error: REFUSED, status: 403 };
    await show("owner");
    await press("Remove example-dev");
    await agree();

    expect(rows()[2]).toContain(REFUSED);
    expect(rows()[1]).not.toContain(REFUSED);

    await show("viewer");

    expect(rows()[2]).toContain(REFUSED);
    expect(button("Remove example-dev")).toBeUndefined();
  });

  test("keeps the keyboard on the list when the form goes with the role", async () => {
    refusal = { error: REFUSED, status: 403 };
    await render(
      <SignedInRole>
        <People
          note="Where the settings are."
          user={{ ...YOU, role: "owner" }}
        />
      </SignedInRole>
    );
    lowered = true;
    await add("octocat");

    expect(document.querySelector("form")).toBeNull();
    expect(document.body.textContent).toContain(REFUSED);
    expect(document.activeElement?.getAttribute("aria-label")).toBe(
      "Who may use this hub"
    );
  });
});

const leave = async () => {
  await settledStep(() => {
    root?.unmount();
  });
  root = null;
  document.body.replaceChildren();
};

describe("a login that was typed, on the way back", () => {
  test("is there while the hub has not taken it", async () => {
    visit("typed");
    await show("owner");
    refusal = { error: "GitHub has no account named octocat.", status: 404 };
    await add("octocat");
    refusal = null;
    await leave();
    await show("owner");

    expect(document.querySelector("input")?.value).toBe("octocat");
  });

  test("is gone once it took it, though the person went elsewhere first", async () => {
    const answer = Promise.withResolvers<null>();

    visit("sent");
    held = answer.promise;
    await show("owner");
    await add("octocat");
    await leave();
    await settledStep(() => {
      answer.resolve(null);
    });
    await settledStep();
    await show("owner");

    expect(changes).toHaveLength(1);
    expect(document.querySelector("input")?.value).toBe("");
  });
});
