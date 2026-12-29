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

import type { Access, Allowed } from "@/lib/access";
import type { AgentToken } from "@/lib/agent-tokens";
import type { Invite } from "@/lib/invites";
import { RoleContext } from "@/lib/my-role";
import type { Person } from "@/lib/people";

import { agree, button, press } from "./support/buttons";
import { createDrawing } from "./support/drawing";
import { settledStep } from "./support/step";

const YOU = {
  id: "4242",
  image: null,
  login: "made-up-user",
  name: "Made Up",
  role: "owner",
} as const;

const numbered = <Row,>(count: number, make: (at: number) => Row) =>
  Array.from({ length: count }, (_, at) => make(at + 1));

const person = (at: number) =>
  ({ id: `${7000 + at}`, login: `row-${at}`, role: "member" }) satisfies Person;

const invite = (at: number) =>
  ({
    expiresAt: "2099-01-01T00:00:00.000Z",
    for: `row-${at}`,
    id: `${at}`,
    role: "member",
  }) satisfies Invite;

const allowed = (at: number) =>
  ({
    for: `row-${at}`,
    id: `${at}`,
    kind: "account",
    people: 0,
    role: "member",
  }) satisfies Allowed;

const token = (at: number) =>
  ({
    deploys: [],
    ended: false,
    endsAt: null,
    id: `${at}`,
    machines: "all",
    madeAt: null,
    madeBy: null,
    name: `row-${at}`,
    usedAt: null,
  }) satisfies AgentToken;

let people: readonly Person[] = [];
let invites: readonly Invite[] = [];
let access: Access = { allowed: [], door: "invited", requests: [] };
let tokens: readonly AgentToken[] = [];
let refusal: string | null = null;

const without = <Row extends { readonly id: string }>(
  rows: readonly Row[],
  pathname: string
) => rows.filter(({ id }) => !pathname.endsWith(`/${id}`));

const drop = (pathname: string) => {
  if (pathname.startsWith("/api/invites")) {
    invites = without(invites, pathname);
  } else if (pathname.startsWith("/api/agent-tokens")) {
    tokens = without(tokens, pathname);
  } else if (pathname.startsWith("/api/access/requests")) {
    access = { ...access, requests: without(access.requests, pathname) };
  } else if (pathname.startsWith("/api/access")) {
    access = { ...access, allowed: without(access.allowed, pathname) };
  } else {
    people = without(people, pathname);
  }
};

const add = (pathname: string) => {
  if (pathname === "/api/access/allowed") {
    const added = allowed(access.allowed.length + 1);

    access = { ...access, allowed: [...access.allowed, added] };

    return added;
  }

  drop(pathname);
  people = [...people, person(people.length + 1)];

  return {};
};

const read = (pathname: string) => {
  switch (pathname) {
    case "/api/invites": {
      return { invites };
    }

    case "/api/access": {
      return access;
    }

    case "/api/login": {
      return { signIn: "ready", user: YOU };
    }

    case "/api/agent-tokens": {
      return { tokens };
    }

    case "/api/projects": {
      return { projects: [] };
    }

    default: {
      return { people };
    }
  }
};

const answerTo = (method: string, pathname: string) => {
  if (method === "GET") {
    return { body: read(pathname), status: 200 };
  }

  if (refusal !== null) {
    return { body: { error: refusal }, status: 409 };
  }

  if (method === "POST" || pathname.startsWith("/api/access/requests")) {
    return { body: add(pathname), status: method === "POST" ? 201 : 200 };
  }

  drop(pathname);

  return { body: {}, status: 200 };
};

GlobalRegistrator.register({
  settings: {
    fetch: {
      interceptor: {
        beforeAsyncRequest: async ({ request, window }) => {
          await request.text();

          const { body, status } = answerTo(
            request.method,
            new URL(request.url).pathname
          );

          return new window.Response(JSON.stringify(body), { status });
        },
      },
    },
  },
  url: "https://hub.example.com/#/settings/people",
});

Object.assign(globalThis, { IS_REACT_ACT_ENVIRONMENT: true });

const { AgentTokens } = await import("@/components/agent-tokens");
const { People } = await import("@/components/people");
const { accessStore } = await import("@/lib/access-store");
const { agentTokensStore } = await import("@/lib/agent-tokens-store");
const { invitesStore } = await import("@/lib/invites-store");
const { peopleStore } = await import("@/lib/people-store");

const { draw, leave } = createDrawing();

beforeEach(() => {
  people = [];
  invites = [];
  access = { allowed: [], door: "invited", requests: [] };
  tokens = [];
  refusal = null;
});

afterEach(async () => {
  jest.restoreAllMocks();
  await leave();
});

afterAll(async () => {
  await GlobalRegistrator.unregister();
});

const LISTS = {
  "agent tokens": {
    fill: (count: number) => {
      tokens = numbered(count, token);
    },
    page: <AgentTokens />,
    refresh: agentTokensStore.refresh,
    stay: 20,
    what: "tokens",
  },
  "allow list": {
    fill: (count: number) => {
      access = { ...access, allowed: numbered(count, allowed) };
    },
    page: <People note="A note." user={YOU} />,
    refresh: accessStore.refresh,
    stay: 19,
    what: "on the list",
  },
  invites: {
    fill: (count: number) => {
      invites = numbered(count, invite);
    },
    page: <People note="A note." user={YOU} />,
    refresh: invitesStore.refresh,
    stay: 19,
    what: "invites",
  },
  people: {
    fill: (count: number) => {
      people = numbered(count, person);
    },
    page: <People note="A note." user={YOU} />,
    refresh: peopleStore.refresh,
    stay: 20,
    what: "people",
  },
};

const NAMES = ["agent tokens", "allow list", "invites", "people"] as const;

const show = async (list: (typeof NAMES)[number], count: number) => {
  const { fill, page } = LISTS[list];

  fill(count);
  await draw(<RoleContext value="owner">{page}</RoleContext>);
};

const readAgain = async (list: (typeof NAMES)[number], count: number) => {
  const { fill, refresh } = LISTS[list];

  fill(count);
  await settledStep(() => {
    void refresh();
  });
  await settledStep();
};

const rows = () =>
  [...document.querySelectorAll("li")].filter(({ textContent }) =>
    /row-\d/u.test(textContent)
  );

const nameIn = (row: Element | null | undefined) =>
  /row-\d+/u.exec(row?.textContent ?? "")?.[0];

const names = () => rows().map(nameIn);

const more = () =>
  [...document.querySelectorAll("button")].flatMap(({ textContent }) =>
    /^Show (?:all|fewer)/u.test(textContent) ? [textContent] : []
  );

const heard = () =>
  [...document.querySelectorAll("output")]
    .map(({ textContent }) => textContent)
    .join("");

describe.each(NAMES)("the list of %s", (list) => {
  const { stay, what } = LISTS[list];

  test.each([0, 1, 20])("shows all of %i with no button", async (count) => {
    await show(list, count);

    expect(rows()).toHaveLength(count);
    expect(more()).toEqual([]);
  });

  test.each([21, 200])("shows 20 of %i until asked for all", async (count) => {
    await show(list, count);
    const first = names();

    expect(first).toHaveLength(20);
    expect(more()).toEqual([`Show all ${count} ${what}`]);

    await press(`Show all ${count} ${what}`);

    expect(rows()).toHaveLength(count);
    expect(names().slice(0, 20)).toEqual(first);
    expect(more()).toEqual([`Show fewer ${what}`]);
    expect(document.activeElement).toBe(rows()[20] ?? null);
    expect(heard()).toBe(`Showing all ${count} ${what}.`);

    await press(`Show fewer ${what}`);

    expect(names()).toEqual(first);
    expect(document.activeElement).toBe(
      button(`Show all ${count} ${what}`) ?? null
    );
    expect(heard()).toBe(`Showing 20 of ${count} ${what}.`);
  });

  test("stays whole while rows come and go, down to where no button is left", async () => {
    await show(list, 30);
    await press(`Show all 30 ${what}`);

    await readAgain(list, 29);
    expect(rows()).toHaveLength(29);

    await readAgain(list, 45);
    expect(rows()).toHaveLength(45);

    await readAgain(list, 18);
    expect(rows()).toHaveLength(18);

    await readAgain(list, 40);
    expect(rows()).toHaveLength(40);
  });

  test("shows a row that came after the page was read, wherever it stands", async () => {
    await show(list, 25);
    const first = names();
    await readAgain(list, 26);

    expect(names()).toContain("row-26");
    expect(names().filter((name) => name !== "row-26")).toEqual(
      first.slice(0, stay)
    );
    expect(more()).toEqual([`Show all 26 ${what}`]);
  });
});

test("each list on the page of people has its own button", async () => {
  invites = numbered(23, invite);
  people = numbered(21, person);
  access = { ...access, allowed: numbered(40, allowed) };
  await draw(<RoleContext value="owner">{LISTS.people.page}</RoleContext>);

  expect(more()).toEqual([
    "Show all 23 invites",
    "Show all 21 people",
    "Show all 40 on the list",
  ]);

  await press("Show all 21 people");

  expect(more()).toEqual([
    "Show all 23 invites",
    "Show fewer people",
    "Show all 40 on the list",
  ]);
  expect(document.activeElement?.textContent).toContain("row-21");
});

test("a person an owner accepts is seen as number 21", async () => {
  people = numbered(20, person);
  access = {
    ...access,
    requests: [
      {
        askedAt: "2026-12-02T12:00:00.000Z",
        expiresAt: "2099-01-01T00:00:00.000Z",
        id: "7021",
        login: "sample-guest",
        note: "",
      },
    ],
  };
  await draw(<RoleContext value="owner">{LISTS.people.page}</RoleContext>);
  await press("Accept sample-guest");

  expect(names()).toHaveLength(21);
  expect(names()).toContain("row-21");
});

test("a removal while all are shown keeps them shown, with the keyboard in the list", async () => {
  await show("people", 30);
  await press("Show all 30 people");
  await press("Remove row-25");
  await agree();

  expect(rows()).toHaveLength(29);
  expect(names()).not.toContain("row-25");
  expect(document.activeElement).not.toBe(document.body);
});

test("a row the hub refused to change keeps its reason in sight", async () => {
  await show("people", 30);
  await press("Show all 30 people");
  refusal = "The hub said no.";
  await press("Remove row-25");
  await agree();
  await press("Show fewer people");

  expect(names()).toHaveLength(21);
  expect(rows().at(-1)?.textContent).toContain("The hub said no.");
});

const chosen = () =>
  [...document.querySelectorAll("form [aria-pressed]")].map((each) =>
    each.getAttribute("aria-pressed")
  );

test("a token whose form is open keeps the form and what was chosen in it", async () => {
  tokens = numbered(30, (at) => ({
    ...token(at),
    machines: ["old-box", "older-box"],
  }));
  await draw(
    <RoleContext value="owner">{LISTS["agent tokens"].page}</RoleContext>
  );
  await press("Show all 30 tokens");
  await press("More actions for the token of row-25");
  await settledStep(() => {
    [...document.querySelectorAll<HTMLElement>("[role=menuitem]")]
      .find(({ textContent }) => textContent === "Change")
      ?.click();
  });
  const before = chosen();
  await settledStep(() => {
    [...document.querySelectorAll<HTMLElement>("form [aria-pressed]")]
      .at(-1)
      ?.click();
  });
  const after = chosen();
  await press("Show fewer tokens");

  expect(after).not.toEqual(before);
  expect(chosen()).toEqual(after);
  expect(rows()).toHaveLength(21);
});

test("a list that is shown whole takes news while nobody is on a row", async () => {
  jest.useFakeTimers();
  await show("people", 30);
  await press("Show all 30 people");
  await settledStep(() => {
    document.querySelector("input")?.focus();
  });
  people = numbered(31, person);
  await settledStep(() => {
    jest.advanceTimersByTime(15_000);
  });
  await settledStep();
  jest.useRealTimers();

  expect(rows()).toHaveLength(31);
});
