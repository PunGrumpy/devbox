import {
  afterAll,
  afterEach,
  beforeEach,
  describe,
  expect,
  test,
} from "bun:test";

import { GlobalRegistrator } from "@happy-dom/global-registrator";
import type { Root } from "react-dom/client";

import { RoleContext } from "@/lib/my-role";
import type { Person } from "@/lib/people";
import type { Role } from "@/lib/roles";

import { settledStep } from "./support/step";

const YOU = {
  id: "4242",
  image: null,
  login: "made-up-user",
  name: "Made Up",
};

const PEOPLE: readonly Person[] = [
  { id: "6262", isFixed: true, login: null, role: "owner" },
  { id: "4242", isFixed: false, login: "made-up-user", role: "owner" },
  { id: "5151", isFixed: false, login: "example-dev", role: "member" },
];

const REFUSED =
  "This takes the role of owner, and yours is viewer. An owner of this hub can change it.";

let people = PEOPLE;
let refusal: { readonly error: string; readonly status: number } | null = null;
let changes: string[] = [];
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

let root: Root | null = null;

const show = async (role: Role) => {
  if (root === null) {
    const host = document.createElement("div");

    document.body.append(host);
    root = createRoot(host);
  }

  const shown = root;

  await settledStep(() => {
    shown.render(
      <RoleContext value={role}>
        <People note="Where the settings are." user={{ ...YOU, role }} />
      </RoleContext>
    );
  });
  await settledStep();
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
  test("shows each person with what they may do, and an owner from the settings by id alone", async () => {
    await show("viewer");

    const [fixed, you, other] = rows();

    expect(fixed).toContain("GitHub id 6262");
    expect(fixed).toContain("Named in the hub’s settings");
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

  test("gives an owner nothing to change on an owner the settings name", async () => {
    await show("owner");

    expect(button("Remove GitHub id 6262")).toBeUndefined();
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
    people = [
      ...PEOPLE,
      { id: "7171", isFixed: false, login: "octocat", role: "viewer" },
    ];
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
});
