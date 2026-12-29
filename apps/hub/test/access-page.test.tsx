import {
  afterAll,
  afterEach,
  beforeEach,
  describe,
  expect,
  test,
} from "bun:test";

import { GlobalRegistrator } from "@happy-dom/global-registrator";
import { z } from "zod";

import type { Access, Allowed, Waiting } from "@/lib/access";
import { RoleContext } from "@/lib/my-role";
import type { Role } from "@/lib/roles";

import { agree, press, question } from "./support/buttons";
import { createDrawing } from "./support/drawing";
import { loseFocus } from "./support/focus";
import { settledStep } from "./support/step";
import { typeIn } from "./support/type-in";

const YOU = {
  id: "4242",
  image: null,
  login: "made-up-user",
  name: "Made Up",
};

const waiting = (id: string, login: string, note: string) =>
  ({
    askedAt: new Date(Date.now() - 2 * 3_600_000).toISOString(),
    expiresAt: new Date(Date.now() + 300 * 3_600_000).toISOString(),
    id,
    login,
    note,
  }) satisfies Waiting;

const JO = waiting("81", "octo-friend", "Jo from the web team");
const SAM = waiting("82", "sample-guest", "");

const row = (id: string, kind: Allowed["kind"], named: string) =>
  ({ id, kind, for: named, people: 1, role: "member" }) satisfies Allowed;

const NOBODY: Access = { allowed: [], door: "invited", requests: [] };

let access = NOBODY;
let refusal: { readonly error: string; readonly status: number } | null = null;
let isUnread = false;
let isLowered = false;
let held: Promise<null> | null = null;
let changes: string[] = [];
let reads: string[] = [];

const allowSchema = z.object({
  for: z.string(),
  role: z.enum(["viewer", "member", "owner"]),
});

const doorSchema = z.object({ door: z.enum(["invited", "requests"]) });

const kindOf = (named: string) => {
  if (named.includes("@")) {
    return "email";
  }

  return named.includes(".") ? "domain" : "account";
};

const change = (method: string, pathname: string, body: string) => {
  const id = pathname.split("/").at(-1) ?? "";

  if (pathname === "/api/access") {
    const { door } = doorSchema.parse(JSON.parse(body));

    access = { ...access, door };

    return JSON.stringify({ door });
  }

  if (method === "POST") {
    const { for: named, role } = allowSchema.parse(JSON.parse(body));

    const added = {
      role,
      for: named,
      id: String(90 + access.allowed.length),
      kind: kindOf(named),
      people: 0,
    } satisfies Allowed;

    access = { ...access, allowed: [...access.allowed, added] };

    return JSON.stringify(added);
  }

  access = {
    ...access,
    allowed: access.allowed.filter((each) => each.id !== id),
    requests: access.requests.filter((each) => each.id !== id),
  };

  return JSON.stringify({ id });
};

type Said = z.infer<ReturnType<typeof z.json>>;

GlobalRegistrator.register({
  settings: {
    fetch: {
      interceptor: {
        beforeAsyncRequest: async ({ request, window }) => {
          const { pathname } = new URL(request.url);

          const says = (body: Said, status = 200) =>
            new window.Response(JSON.stringify(body), { status });

          if (request.method !== "GET") {
            const text = await request.text();

            changes.push(`${request.method} ${pathname} ${text}`.trim());

            await held;

            if (refusal !== null) {
              return says({ error: refusal.error }, refusal.status);
            }

            return new window.Response(change(request.method, pathname, text), {
              status: request.method === "POST" ? 201 : 200,
            });
          }

          reads.push(pathname);

          switch (pathname) {
            case "/api/access": {
              return isUnread
                ? says({ error: "Its disk may be full." }, 503)
                : new window.Response(JSON.stringify(access));
            }

            case "/api/invites": {
              return says({ invites: [] });
            }

            case "/api/login": {
              return says({
                signIn: "ready",
                user: { ...YOU, role: isLowered ? "viewer" : "owner" },
              });
            }

            default: {
              return says({
                people: [{ id: YOU.id, login: YOU.login, role: "owner" }],
              });
            }
          }
        },
      },
    },
  },
  url: "https://hub.example.com/",
});

Object.assign(globalThis, { IS_REACT_ACT_ENVIRONMENT: true });

const { People } = await import("@/components/people");
const { SignedInRole } = await import("./support/signed-in");

const { draw, leave } = createDrawing();

const show = async (over: Partial<Access> = {}, role: Role = "owner") => {
  access = { ...NOBODY, ...over };
  await draw(
    <RoleContext value={role}>
      <People note="A note." user={{ ...YOU, role }} />
    </RoleContext>
  );
};

beforeEach(() => {
  refusal = null;
  isUnread = false;
  isLowered = false;
  held = null;
  changes = [];
  reads = [];
});

afterEach(async () => {
  await leave();
});

afterAll(async () => {
  await GlobalRegistrator.unregister();
});

const text = () => document.body.textContent;

const titles = () =>
  [...document.querySelectorAll("h2")].map(({ textContent }) => textContent);

const rowOf = (name: string) =>
  [...document.querySelectorAll("li")].find(
    (each) =>
      each.querySelector("form") === null && each.textContent.includes(name)
  );

const form = () =>
  document.querySelector<HTMLFormElement>(
    "form[aria-label='Add to the allow list']"
  );

const field = () => form()?.querySelector("input");

const labelOf = (each: Element) =>
  each.getAttribute("aria-label") ??
  (each.getAttribute("aria-labelledby") ?? "")
    .split(" ")
    .map((id) => document.querySelector(`#${CSS.escape(id)}`)?.textContent)
    .join(" ");

const picker = (label: string) =>
  [
    ...document.querySelectorAll<HTMLButtonElement>(
      "button[aria-haspopup=listbox]"
    ),
  ].find((each) => labelOf(each).startsWith(label));

const choose = async (label: string, option: string) => {
  await settledStep(() => {
    picker(label)?.focus();
    picker(label)?.click();
  });
  await settledStep();
  await settledStep(() => {
    [...document.querySelectorAll<HTMLElement>("[role=option]")]
      .find(({ textContent }) => textContent === option)
      ?.click();
  });
  await settledStep();
};

const add = async (named: string) => {
  await settledStep(() => {
    typeIn(field(), named);
  });
  await settledStep(() => {
    form()?.requestSubmit();
  });
  await settledStep();
};

const alerts = () =>
  [...document.querySelectorAll("[role=alert]")].map(
    ({ textContent }) => textContent
  );

describe("people who asked to join", () => {
  test("stand first, with their note, a role, Accept and Say no", async () => {
    await show({ door: "requests", requests: [JO, SAM] });

    expect(titles()).toEqual(["Asked to join2", "Without a link"]);
    expect(document.querySelector("li")?.textContent).toContain(
      "Jo from the web team"
    );
    expect(
      [...(rowOf("octo-friend")?.querySelectorAll("button") ?? [])].map(
        (each) => each.getAttribute("aria-label") ?? each.textContent
      )
    ).toEqual(["Viewer", "Accept octo-friend", "Say no to octo-friend"]);
    expect(picker("What octo-friend may do once in")).toBeDefined();
  });

  test("have no section when nobody asked", async () => {
    await show({ door: "requests" });

    expect(titles()).toEqual(["Without a link"]);
    expect(text()).not.toContain("Asked to join");
  });

  test("come in with the role the owner chose, and focus stays in the list", async () => {
    await show({ requests: [JO, SAM] });
    await choose("What octo-friend may do once in", "Member");
    await press("Accept octo-friend");

    expect(changes).toEqual(['PUT /api/access/requests/81 {"role":"member"}']);
    expect(rowOf("octo-friend")).toBeUndefined();
    expect(document.activeElement).not.toBe(document.body);
  });

  test("are viewers unless the owner says otherwise", async () => {
    await show({ requests: [JO] });
    await press("Accept octo-friend");

    expect(changes).toEqual(['PUT /api/access/requests/81 {"role":"viewer"}']);
    expect(titles()).toEqual(["Without a link"]);
    expect(document.activeElement).not.toBe(document.body);
  });

  test("get a no only after a question that says it lasts", async () => {
    await show({ requests: [JO, SAM] });
    await press("Say no to octo-friend");

    expect(changes).toEqual([]);
    expect(question()?.textContent).toContain("They cannot ask again");

    await agree();

    expect(changes).toEqual(["DELETE /api/access/requests/81"]);
    expect(rowOf("octo-friend")).toBeUndefined();
    expect(rowOf("sample-guest")).toBeDefined();
  });

  test("another owner answered meanwhile are gone, with what the hub says", async () => {
    await show({ requests: [JO, SAM] });
    refusal = { error: "Nobody with that id waits.", status: 404 };
    access = { ...access, requests: [SAM] };
    await press("Accept octo-friend");

    expect(rowOf("octo-friend")).toBeUndefined();
    expect(alerts()).toEqual(["Nobody with that id waits."]);
  });

  test("beyond five wait behind a button, so strangers cannot fill the page", async () => {
    await show({
      requests: Array.from({ length: 50 }, (_, index) =>
        waiting(String(100 + index), `stranger-${index}`, "Let me in")
      ),
    });

    expect(rowOf("stranger-4")).toBeDefined();
    expect(rowOf("stranger-5")).toBeUndefined();

    await press("Show all 50");

    expect(document.activeElement).toBe(rowOf("stranger-5") ?? null);
    expect(rowOf("stranger-49")).toBeDefined();
  });

  test("cannot put markup on the page by a note", async () => {
    await show({
      requests: [waiting("8", "j", "<img src=x onerror=alert(1)>")],
    });

    expect(document.querySelector("img[src=x]")).toBeNull();
    expect(text()).toContain("<img src=x onerror=alert(1)>");
  });
});

describe("the switch", () => {
  test("says what a stranger can do in each state, and changes it", async () => {
    await show();

    expect(text()).toContain("A stranger is turned away, and cannot ask");

    await choose("Who may sign in", "Invited people and requests");

    expect(changes).toEqual(['PUT /api/access {"door":"requests"}']);
    expect(text()).toContain("A stranger can sign in with GitHub and ask");
  });

  test("waits for the hub, and gives the keyboard back", async () => {
    const { promise, resolve } = Promise.withResolvers<null>();

    held = promise;
    await show();
    await choose("Who may sign in", "Invited people and requests");

    expect(picker("Who may sign in")?.disabled).toBe(true);

    await settledStep(loseFocus);
    await settledStep(() => {
      resolve(null);
    });
    await settledStep();

    expect(document.activeElement).toBe(picker("Who may sign in") ?? null);
  });

  test("goes back when the hub refuses, and says why", async () => {
    await show();
    refusal = { error: "The hub could not save it.", status: 503 };
    await choose("Who may sign in", "Invited people and requests");

    expect(alerts()).toEqual(["The hub could not save it."]);
    expect(text()).toContain("A stranger is turned away, and cannot ask");
  });
});

describe("an owner who is one no longer", () => {
  test("is told why the switch did not change", async () => {
    await draw(
      <SignedInRole>
        <People note="A note." user={{ ...YOU, role: "owner" }} />
      </SignedInRole>
    );
    isLowered = true;
    refusal = { error: "You are no longer an owner of this hub.", status: 403 };
    await choose("Who may sign in", "Invited people and requests");

    expect(titles()).toEqual([]);
    expect(alerts()).toEqual(["You are no longer an owner of this hub."]);
  });
});

describe("the allow list", () => {
  test("adds a login and an email at one press", async () => {
    await show();
    await add("@octocat");
    await add("A Friend <friend@example.com>");

    expect(changes).toEqual([
      'POST /api/access/allowed {"for":"octocat","role":"viewer"}',
      'POST /api/access/allowed {"for":"friend@example.com","role":"viewer"}',
    ]);
    expect(question()).toBeNull();
    expect(field()?.value).toBe("");
    expect(form()?.textContent).toContain(
      "friend@example.com comes in as Viewer at their next sign-in."
    );
  });

  test("asks before a domain, and names a public mail service", async () => {
    await show();
    await add("@Example.com");

    expect(changes).toEqual([]);
    expect(question()?.textContent).toContain(
      "everybody with a verified address at example.com, as Viewer"
    );
    expect(question()?.textContent).toContain("public mail service");

    await press("Cancel");

    expect(changes).toEqual([]);
    expect(field()?.value).toBe("@Example.com");

    await add("@Example.com");
    await agree();

    expect(changes).toEqual([
      'POST /api/access/allowed {"for":"example.com","role":"viewer"}',
    ]);
    expect(document.activeElement).toBe(field() ?? null);
  });

  test("a second press closes the question of a domain", async () => {
    await show();
    await add("example.com");
    await press("Add to list");

    expect(question()).toBeNull();
    expect(changes).toEqual([]);
  });

  test("closes the question of a domain when the name under it changes", async () => {
    await show();
    await add("example.com");
    await settledStep(() => {
      typeIn(field(), "example.org");
    });

    expect(question()).toBeNull();
    expect(changes).toEqual([]);
  });

  test.each([
    ["no body", "Type a GitHub login, an email or a domain"],
    ["Friend@Example.com", "is on the list already"],
  ])("sends nothing for %j, and says why", async (named, said) => {
    await show({ allowed: [row("2", "email", "friend@example.com")] });
    await add(named);

    expect(changes).toEqual([]);
    expect(alerts().join(" ")).toContain(said);
    expect(document.activeElement).toBe(field() ?? null);
  });

  test("makes no owner by a domain", async () => {
    await show();
    await choose("What they may do once in", "Owner");
    await add("example.com");

    expect(question()).toBeNull();
    expect(changes).toEqual([]);
    expect(alerts().join(" ")).toContain("Name an owner by their GitHub login");
  });

  test("keeps what was typed when the hub refuses it", async () => {
    await show();
    refusal = { error: "GitHub has no account named octocat.", status: 404 };
    await add("octocat");

    expect(alerts()).toEqual(["GitHub has no account named octocat."]);
    expect(field()?.value).toBe("octocat");
  });

  test("takes a row off after a question that says who loses the hub", async () => {
    await show({
      allowed: [
        row("1", "account", "Made-Up-User"),
        { ...row("3", "domain", "example.com"), people: 3 },
      ],
    });
    await press("Take Made-Up-User off the list");

    expect(question()?.textContent).toContain("takes you out of this hub");

    await press("Cancel");
    await press("Take example.com off the list");

    expect(question()?.textContent).toContain("3 people are in by it");

    await agree();

    expect(changes).toEqual(["DELETE /api/access/allowed/3"]);
    expect(rowOf("example.com")).toBeUndefined();
    expect(document.activeElement).not.toBe(document.body);
  });
});

describe("somebody who may not answer", () => {
  test.each(["viewer", "member"] as const)(
    "a %s sees no request, no list and no switch, and the page asks for none",
    async (role) => {
      await show({ door: "requests", requests: [JO] }, role);

      expect(titles()).toEqual([]);
      expect(text()).not.toContain("octo-friend");
      expect(reads).not.toContain("/api/access");
    }
  );
});

test("the people stay on the page when the hub cannot say who may come in", async () => {
  isUnread = true;
  await show();

  expect(rowOf("Made Up")).toBeDefined();
  expect(text()).toContain("Its disk may be full.");
});
