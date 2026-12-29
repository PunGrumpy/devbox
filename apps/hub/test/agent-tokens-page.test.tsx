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

import type { AgentToken } from "@/lib/agent-tokens";
import { RoleContext } from "@/lib/my-role";
import type { Role } from "@/lib/roles";

import { agree, button, press, point } from "./support/buttons";
import { createDrawing } from "./support/drawing";
import { loseFocus } from "./support/focus";
import { machine } from "./support/machine";
import { project } from "./support/projects";
import { settledStep } from "./support/step";
import { typeIn } from "./support/type-in";

const LASTING = {
  ended: false,
  endsAt: null,
  machines: "all",
  madeAt: "2026-12-02T12:00:00.000Z",
  madeBy: "octocat",
  usedAt: null,
} as const;

const TOKENS: readonly AgentToken[] = [
  {
    ...LASTING,
    deploys: [
      { machine: "edge-7", project: "web" },
      { machine: "edge-7", project: "old-shop" },
    ],
    id: "3",
    name: "Codex on edge-7",
  },
  {
    ...LASTING,
    deploys: [],
    ended: true,
    endsAt: "2026-12-20T12:00:00.000Z",
    id: "4",
    machines: ["edge-7", "old-box"],
    madeAt: null,
    madeBy: null,
    name: "Reader",
  },
];

const SECRET = "devbox_made-up-token-that-is-shown-once";

let tokens = TOKENS;
let projects = [project("web"), project("api")];
let refusal: { readonly error: string; readonly status: number } | null = null;
let changes: string[] = [];
let lowered = false;
let held: Promise<null> | null = null;

const answerTo = ({ method, url }: { method: string; url: string }) => {
  const { pathname } = new URL(url);

  if (pathname === "/api/machines") {
    return {
      body: {
        cloudflare: null,
        generatedAt: "2026-12-02T12:00:00Z",
        history: {
          sampleSeconds: 60,
          startedAt: "2026-12-02T12:00:00Z",
          states: {},
        },
        machines: ["edge-7", "core-4"].map((name) => machine(name)),
        tailscale: false,
      },
      status: 200,
    };
  }

  if (pathname === "/api/projects") {
    return { body: { projects }, status: 200 };
  }

  if (pathname === "/api/login" && lowered) {
    return {
      body: {
        signIn: "ready",
        user: {
          id: "4242",
          image: null,
          login: "me",
          name: "Me",
          role: "viewer",
        },
      },
      status: 200,
    };
  }

  if (pathname.startsWith("/api/auth")) {
    return { body: {}, status: 503 };
  }

  if (refusal !== null && (method !== "GET" || refusal.status === 503)) {
    return { body: { error: refusal.error }, status: refusal.status };
  }

  return method === "POST"
    ? {
        body: { ...TOKENS[1], token: SECRET },
        status: pathname.endsWith("/replace") ? 200 : 201,
      }
    : { body: { tokens }, status: 200 };
};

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

          if (request.method !== "GET") {
            await held;
          }

          const { body, status } = answerTo(request);

          return new window.Response(JSON.stringify(body), { status });
        },
      },
    },
  },
  url: "https://hub.example.com/#/settings/agents",
});

Object.assign(globalThis, { IS_REACT_ACT_ENVIRONMENT: true });

const { AgentTokens } = await import("@/components/agent-tokens");
const { agentTokensStore } = await import("@/lib/agent-tokens-store");
const { SignedInRole } = await import("./support/signed-in");

const { draw, leave } = createDrawing();

const show = async (role: Role) => {
  await draw(
    <RoleContext value={role}>
      <AgentTokens />
    </RoleContext>
  );
};

beforeEach(() => {
  tokens = TOKENS;
  projects = [project("web"), project("api")];
  refusal = null;
  held = null;
  changes = [];
});

afterEach(async () => {
  jest.useRealTimers();
  await leave();
});

afterAll(async () => {
  await GlobalRegistrator.unregister();
});

const text = () => document.body.textContent;

const menuOf = (name: string) => `More actions for the token of ${name}`;

const items = () => [
  ...document.querySelectorAll<HTMLElement>("[role=menuitem]"),
];

const actOn = async (name: string, label: string) => {
  await press(menuOf(name));
  await settledStep(() => {
    items()
      .find(({ textContent }) => textContent === label)
      ?.click();
  });
  await settledStep();
};

const choice = (named: string) =>
  [...document.querySelectorAll<HTMLButtonElement>("[aria-pressed]")].find(
    ({ textContent }) => textContent.startsWith(named)
  );

const choose = async (named: string) => {
  await settledStep(() => {
    choice(named)?.click();
  });
};

const pick = async (option: string) => {
  await settledStep(() => {
    document.querySelector<HTMLElement>("form [role=combobox]")?.click();
  });
  await settledStep(() => {
    [...document.querySelectorAll<HTMLElement>("[role=option]")]
      .find(({ textContent }) => textContent.startsWith(option))
      ?.click();
  });
};

const type = async (typed: string, field = document.querySelector("input")) => {
  await settledStep(() => {
    typeIn(field, typed);
  });
};

const sendAndWait = async (name: string) => {
  const { promise, resolve } = Promise.withResolvers<null>();

  held = promise;
  await settledStep(() => {
    button(name)?.focus();
    document.querySelector("form")?.requestSubmit();
  });
  await settledStep(loseFocus);
  await settledStep(() => {
    resolve(null);
  });
  await settledStep();
};

const send = async () => {
  await settledStep(() => {
    document.querySelector("form")?.requestSubmit();
  });
  await settledStep();
};

describe("which agents have a token", () => {
  test.each(["viewer", "member"] as const)(
    "shows a %s each token and what it may deploy, and nothing to change",
    async (role) => {
      await show(role);

      const [codex, reader] = [...document.querySelectorAll("li")].map(
        ({ textContent }) => textContent
      );

      expect(codex).toBe(
        "Codex on edge-7Reads all machines. May deploy old-shop on edge-7 (gone), web on edge-7.Made by octocat on Dec 2, 2026. It has no end date. No use seen yet."
      );
      expect(reader).toBe(
        "ReaderIt ended on Dec 20, 2026 and opens nothing.Reads old-box (gone), edge-7. Deploys nothing.Its maker is not known. No use seen yet."
      );
      expect(document.querySelectorAll("button, input")).toHaveLength(0);
      expect(text()).toContain(
        `Giving an agent a token takes the role of owner, and yours is ${role}.`
      );
    }
  );

  test("says what the hub says when it cannot read them, and asks again", async () => {
    refusal = { error: "Its disk may be full.", status: 503 };
    await show("owner");

    expect(text()).toContain("Its disk may be full.");

    refusal = null;
    await press("Try again");

    expect(text()).not.toContain("Its disk may be full.");
    expect(text()).toContain("Codex on edge-7");
  });
});

test("the rows stay under a pointer while others change them, and catch up after", async () => {
  jest.useFakeTimers();
  await show("owner");

  await point(button(menuOf("Codex on edge-7")));
  tokens = TOKENS.slice(1);
  await settledStep(() => {
    jest.advanceTimersByTime(15_000);
  });
  await settledStep();

  expect(document.querySelectorAll("li")).toHaveLength(2);

  await point(document.querySelector("[aria-label='Agents with a token']"));

  expect(document.querySelectorAll("li")).toHaveLength(1);
});

describe("making a token", () => {
  test("shows it once, with where it goes, and forgets it", async () => {
    await show("owner");
    await press("New token");
    await type(" Claude on core-4 ");
    await choose("web");
    await send();

    expect(changes).toEqual([
      'POST /api/agent-tokens {"days":90,"deploys":[{"machine":"edge-7","project":"web"}],"machines":"all","name":"Claude on core-4"}',
    ]);
    expect(text()).toContain(SECRET);
    expect(text()).toContain("The hub will not show it again.");
    expect(text()).toContain(
      "claude mcp add --scope user --transport http devbox https://hub.example.com/mcp"
    );
    expect(button("Copy token")).toBeDefined();
    expect(button("New token")).toBeUndefined();

    const kept = [
      JSON.stringify(agentTokensStore.getState()),
      JSON.stringify(Object.entries(localStorage)),
      JSON.stringify(Object.entries(sessionStorage)),
      JSON.stringify(history.state),
      location.href,
    ];

    for (const place of kept) {
      expect(place).not.toContain(SECRET);
    }

    await press("Done");

    expect(document.documentElement.outerHTML).not.toContain(SECRET);
    expect(document.activeElement).toBe(button("New token") ?? null);
  });

  test("leaves the keyboard where the person went while it was made", async () => {
    const { promise, resolve } = Promise.withResolvers<null>();

    held = promise;
    await show("owner");
    await press("New token");
    await type("Codex");
    await send();
    await settledStep(() => {
      button(menuOf("Reader"))?.focus();
    });
    await settledStep(() => {
      resolve(null);
    });
    await settledStep();

    expect(text()).toContain(SECRET);
    expect(document.activeElement).toBe(button(menuOf("Reader")) ?? null);
  });

  test("sends the machines and the end somebody chose, and no project on another machine", async () => {
    await show("owner");
    await press("New token");
    await type("Codex");
    await choose("web");
    await choose("core-4");

    expect(choice("web")).toBeUndefined();
    expect(choice("All machines")?.getAttribute("aria-pressed")).toBe("false");

    await choose("edge-7");
    await pick("Never ends");
    await choose("core-4");
    await send();

    expect(changes).toEqual([
      'POST /api/agent-tokens {"days":null,"deploys":[{"machine":"edge-7","project":"web"}],"machines":["edge-7"],"name":"Codex"}',
    ]);
  });

  test("makes nothing while no machine is chosen", async () => {
    await show("owner");
    await press("New token");
    await type("Codex");
    await choose("core-4");
    await choose("core-4");

    expect(text()).toContain("Choose a machine for it to read.");
    expect(button("Make token")?.disabled).toBe(true);

    await choose("All machines");

    expect(button("Make token")?.disabled).toBe(false);
  });

  test("asks the hub nothing for a name it would not take", async () => {
    await show("owner");
    await press("New token");
    await type("codex!");
    await send();

    expect(changes).toEqual([]);
    expect(text()).toContain("A name takes up to 40 letters");
  });

  test("keeps what was typed and chosen when the name is taken", async () => {
    refusal = { error: "This hub has a token named Reader.", status: 409 };
    await show("owner");
    await press("New token");
    await type("Reader");
    await choose("web");
    await send();

    expect(text()).toContain("This hub has a token named Reader.");
    expect(document.querySelector("input")?.value).toBe("Reader");
    expect(choice("web")?.getAttribute("aria-pressed")).toBe("true");
  });

  test("gives the keyboard back to the button the hub refused", async () => {
    refusal = { error: "Not now.", status: 409 };
    await show("owner");
    await press("New token");
    await type("Reader");
    await sendAndWait("Make token");

    expect(document.activeElement).toBe(button("Make token") ?? null);

    await press("Cancel");
    await actOn("Reader", "Change");
    await sendAndWait("Save");

    expect(document.activeElement).toBe(button("Save") ?? null);
  });

  test("stops at the 50 projects the hub takes, and Enter in the search makes nothing", async () => {
    projects = Array.from({ length: 52 }, (_, index) =>
      project(`site-${String(index).padStart(2, "0")}`)
    );
    await show("owner");
    await press("New token");

    await settledStep(() => {
      for (const { name } of projects.slice(0, 50)) {
        choice(name)?.click();
      }
    });

    expect(choice("site-49")?.disabled).toBe(false);
    expect(choice("site-50")?.disabled).toBe(true);
    expect(text()).toContain("50 projects chosen, the most a token can have.");

    await type("site-51", document.querySelector("[type=search]"));

    const enter = new KeyboardEvent("keydown", {
      bubbles: true,
      cancelable: true,
      key: "Enter",
    });

    document.querySelector("[type=search]")?.dispatchEvent(enter);

    expect(enter.defaultPrevented).toBe(true);
    expect(choice("site-51")).toBeDefined();
    expect(choice("site-50")).toBeUndefined();
  });
});

describe("replacing a token", () => {
  test("shows the new one once, and closes its form", async () => {
    await show("owner");
    await press("Replace the token of Reader");

    expect(changes).toEqual([]);
    expect(text()).toContain("the one before opens nothing from then on");

    await pick("Ends in a year");
    await send();

    expect(changes).toEqual(['POST /api/agent-tokens/4/replace {"days":365}']);
    expect(text()).toContain(SECRET);
    expect(document.querySelector("form")).toBeNull();
    expect(JSON.stringify(agentTokensStore.getState())).not.toContain(SECRET);

    await press("Done");

    expect(document.documentElement.outerHTML).not.toContain(SECRET);
  });

  test("says why the hub refused on that row", async () => {
    refusal = { error: "Its disk may be full.", status: 500 };
    await show("owner");
    await press("Replace the token of Reader");
    await sendAndWait("Replace token");

    expect(document.querySelectorAll("li")[1]?.textContent).toContain(
      "Its disk may be full."
    );
    expect(document.activeElement).toBe(button("Replace token") ?? null);
  });
});

describe("changing and removing a token", () => {
  test("has one menu on each row, and beside it the one act that mends a token that ended", async () => {
    await show("owner");

    const buttons = [...document.querySelectorAll("li")].map((row) =>
      [...row.querySelectorAll("button")].map(
        (each) => each.getAttribute("aria-label") ?? each.textContent
      )
    );

    expect(buttons).toEqual([
      [menuOf("Codex on edge-7")],
      ["Replace the token of Reader", menuOf("Reader")],
    ]);

    await press(menuOf("Codex on edge-7"));
    expect(items().map(({ textContent }) => textContent)).toEqual([
      "Change",
      "Replace",
      "Remove",
    ]);

    await press(menuOf("Codex on edge-7"));
    await press(menuOf("Reader"));
    expect(items().map(({ textContent }) => textContent)).toEqual([
      "Change",
      "Remove",
    ]);
  });

  test("lets an owner take out a project that is gone", async () => {
    await show("owner");
    await actOn("Codex on edge-7", "Change");

    expect(choice("old-shop")?.textContent).toContain("not on the hub now");

    await choose("old-shop");
    await choose("api");
    await send();

    expect(changes).toEqual([
      'PUT /api/agent-tokens/3 {"deploys":[{"machine":"edge-7","project":"web"},{"machine":"edge-7","project":"api"}],"machines":"all"}',
    ]);
    expect(document.querySelector("form")).toBeNull();
    expect(document.activeElement).toBe(
      button(menuOf("Codex on edge-7")) ?? null
    );
  });

  test("asks before it removes one, and says why the hub refused on that row", async () => {
    refusal = { error: "Its disk may be full.", status: 500 };
    await show("owner");
    await actOn("Reader", "Remove");

    expect(changes).toEqual([]);

    await agree();

    expect(changes).toEqual(["DELETE /api/agent-tokens/4"]);
    expect(document.querySelectorAll("li")[1]?.textContent).toContain(
      "Its disk may be full."
    );

    refusal = null;
    tokens = TOKENS.slice(0, 1);
    await actOn("Reader", "Remove");
    await agree();

    expect(document.querySelectorAll("li")).toHaveLength(1);
    expect(document.activeElement?.getAttribute("aria-label")).toBe(
      "Agents with a token"
    );
  });

  test("leaves the keyboard in the name somebody types meanwhile", async () => {
    const { promise, resolve } = Promise.withResolvers<null>();

    held = promise;
    await show("owner");
    await actOn("Reader", "Remove");
    await agree();
    await press("New token");
    await settledStep(() => {
      document.querySelector("input")?.focus();
    });
    tokens = TOKENS.slice(0, 1);
    await settledStep(() => {
      resolve(null);
    });
    await settledStep();

    expect(changes).toEqual(["DELETE /api/agent-tokens/4"]);
    expect(text()).not.toContain("Reader");
    expect(document.activeElement).toBe(document.querySelector("input"));
  });

  test("keeps the keyboard on the list when its buttons go with the role", async () => {
    refusal = { error: "Yours is viewer.", status: 403 };
    await draw(
      <SignedInRole>
        <AgentTokens />
      </SignedInRole>
    );
    lowered = true;
    await actOn("Reader", "Remove");
    await agree();

    expect(button(menuOf("Reader"))).toBeUndefined();
    expect(text()).toContain("Yours is viewer.");
    expect(document.activeElement?.getAttribute("aria-label")).toBe(
      "Agents with a token"
    );
  });
});
