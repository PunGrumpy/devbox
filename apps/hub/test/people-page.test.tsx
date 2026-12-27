import {
  afterAll,
  afterEach,
  beforeEach,
  describe,
  expect,
  test,
} from "bun:test";

import { GlobalRegistrator } from "@happy-dom/global-registrator";
import type { ReactNode } from "react";
import type { Root } from "react-dom/client";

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

let people = PEOPLE;
let refusal: { readonly error: string; readonly status: number } | null = null;
let changes: string[] = [];
let lowered = false;
let held: Promise<null> | null = null;

GlobalRegistrator.register({
  settings: {
    fetch: {
      interceptor: {
        beforeAsyncRequest: async ({ request, window }) => {
          const { pathname } = new URL(request.url);

          if (request.method !== "GET") {
            changes.push(
              `${request.method} ${pathname} ${await request.text()}`.trim()
            );
          }

          if (pathname === "/api/login" && lowered) {
            return new window.Response(
              JSON.stringify({
                signIn: "ready",
                user: { ...YOU, role: "viewer" },
              })
            );
          }

          if (request.method === "POST") {
            await held;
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

          return new window.Response(JSON.stringify({ people }), {
            status: request.method === "POST" ? 201 : 200,
          });
        },
      },
    },
  },
  url: "https://hub.example.com/",
});

Object.assign(globalThis, { IS_REACT_ACT_ENVIRONMENT: true });

const { createRoot } = await import("react-dom/client");
const { People } = await import("@/components/people");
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
  refusal = null;
  changes = [];
  held = null;
});

afterEach(async () => {
  await settledStep(() => {
    root?.unmount();
  });
  root = null;
  document.body.replaceChildren();
  endVisits();
});

afterAll(async () => {
  await GlobalRegistrator.unregister();
});

const rows = () =>
  [...document.querySelectorAll("li")].map(({ textContent }) => textContent);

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

    expect(alerts()).toEqual(["Its disk may be full.Try again"]);
    expect(rows()).toHaveLength(3);
  });
});

describe("letting people in", () => {
  test("adds a login as a viewer unless another role is chosen, and empties the field", async () => {
    await show("owner");
    await add("@octocat");

    expect(changes).toEqual([
      'POST /api/people {"login":"octocat","role":"viewer"}',
    ]);
    expect(document.body.textContent).toContain(
      "octocat may use this hub now. They sign in with GitHub."
    );
    expect(document.querySelector("input")?.value).toBe("");
  });

  test("asks the hub nothing for what cannot be a login", async () => {
    await show("owner");
    await add("mona lisa");

    expect(changes).toEqual([]);
    expect(alerts()[0]).toContain("A GitHub login has letters");
    expect(document.activeElement).toBe(document.querySelector("input"));
  });

  test("keeps what was typed when the hub refuses, says the hub's sentence, and drops it at the next key", async () => {
    await show("owner");
    refusal = { error: "GitHub has no account named octocat.", status: 404 };
    await add("octocat");
    refusal = null;

    expect(document.querySelector("input")?.value).toBe("octocat");
    expect(document.body.textContent).toContain(
      "GitHub has no account named octocat."
    );

    await add("");

    expect(document.body.textContent).not.toContain("GitHub has no account");
  });
});

describe("taking a person out", () => {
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
