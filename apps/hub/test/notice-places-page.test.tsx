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

import type { IntegrationId } from "@/lib/integrations";
import { RoleContext } from "@/lib/my-role";
import type { Role } from "@/lib/roles";

import { brokenPlace, placeOf } from "./support/places";
import { settledStep } from "./support/step";

const ADDRESS = "https://hooks.slack.com/services/made-up/address";

const GONE =
  "Slack does not take notices at this address (404). Make a new webhook there and put its address here.";

const SETTINGS = {
  address: "https://hub.example.com",
  people: [],
  problems: { notices: [], tokens: [] },
  runsOn: "cloudflare",
  tokens: { deploy: false, read: false },
};

interface Reply {
  readonly body: unknown;
  readonly status: number;
}

interface Ability {
  readonly canSave?: boolean;
}

let places: readonly object[] = [];
let ability: Ability = { canSave: true };
let notices: { host: string; programs: boolean; signed: boolean } | null = null;
let reply: Reply | Promise<Reply> = { body: null, status: 200 };
let sent: string[] = [];
let leftAfter: readonly object[] | null = null;

GlobalRegistrator.register({
  settings: {
    fetch: {
      interceptor: {
        beforeAsyncRequest: async ({ request, window }) => {
          const { pathname } = new URL(request.url);

          if (request.method === "GET") {
            return new window.Response(
              JSON.stringify(
                pathname === "/api/settings"
                  ? { ...SETTINGS, notices }
                  : { ...ability, places }
              )
            );
          }

          sent.push(
            `${request.method} ${pathname} ${await request.text()}`.trim()
          );

          places = leftAfter ?? places;

          const { body, status } = await reply;

          return new window.Response(JSON.stringify(body), { status });
        },
      },
    },
  },
  url: "https://hub.example.com/",
});

Object.assign(globalThis, { IS_REACT_ACT_ENVIRONMENT: true });

const { createRoot } = await import("react-dom/client");
const { IntegrationsPart } = await import("@/components/integrations");

let root: Root | null = null;

const show = async (id: IntegrationId, role: Role = "owner") => {
  if (root === null) {
    const host = document.createElement("div");

    document.body.append(host);
    root = createRoot(host);
  }

  const shown = root;

  await settledStep(() => {
    shown.render(
      <RoleContext value={role}>
        <IntegrationsPart
          id={id}
          snapshot={{ cloudflare: null, generatedAt: "2026-12-02T10:00:00Z" }}
        />
      </RoleContext>
    );
  });
  await settledStep();
};

beforeEach(() => {
  places = [];
  ability = { canSave: true };
  notices = null;
  reply = { body: null, status: 200 };
  sent = [];
  leftAfter = null;
  location.hash = "";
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

const text = () => document.body.textContent ?? "";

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

const field = (label: string) => {
  const id = [...document.querySelectorAll("label")].find(
    ({ textContent }) => textContent === label
  )?.htmlFor;

  const found = document.querySelector<HTMLInputElement>(
    `#${CSS.escape(id ?? "")}`
  );

  if (found === null) {
    throw new Error(`no ${label} field`);
  }

  return found;
};

const type = async (label: string, typed: string) => {
  const input = field(label);

  await settledStep(() => {
    input.focus();
    Object.getOwnPropertyDescriptor(
      HTMLInputElement.prototype,
      "value"
    )?.set?.call(input, typed);
    input.dispatchEvent(new Event("input", { bubbles: true }));
  });
};

const submit = async () => {
  await settledStep(() => {
    document.querySelector("form")?.requestSubmit();
  });
  await settledStep();
};

const focused = () => document.activeElement?.getAttribute("aria-label");

const question = () => document.querySelector("[role=dialog]");

const agree = async () => {
  await settledStep(() => {
    [...(question()?.querySelectorAll("button") ?? [])].at(-1)?.click();
  });
  await settledStep();
};

const news = () =>
  document.querySelector("section > [aria-live=polite]")?.textContent;

const rows = () =>
  [...document.querySelectorAll("li")].map(({ textContent }) => textContent);

const ALL_BUT_PROGRAMS = [
  "machines",
  "projects",
  "backups",
  "usage",
  "services",
];

const added = placeOf("1", { name: "Slack" });

describe("connecting a service", () => {
  test("starts with the form, says what is kept before the button, and what the hub does under it", async () => {
    await show("slack");

    const said = [
      "Webhook address",
      "The hub keeps the address, and no page shows it again.",
      "Send a test and save",
      "Reads",
    ].map((words) => text().indexOf(words));

    expect(said).not.toContain(-1);
    expect(said).toEqual(said.toSorted((one, other) => one - other));
    expect(text()).toContain("Add an incoming webhook to a channel");
    expect(
      document.querySelector('form a[href^="https://docs.slack.dev/"]')
    ).not.toBeNull();
    expect(field("Webhook address").type).toBe("password");
  });

  test("sends a test and saves with the address, a free name and every kind but Rex terminals", async () => {
    await show("slack");
    await type("Webhook address", ` ${ADDRESS} `);
    reply = { body: added, status: 200 };
    places = [added];
    await submit();

    expect(sent).toEqual([
      `POST /api/notice-places ${JSON.stringify({ kinds: ALL_BUT_PROGRAMS, name: "Slack", address: ADDRESS })}`,
    ]);
    expect(rows()[0]).toStartWith("Slackhooks.slack.com, added by octocat.");
    expect(document.querySelector("form")).toBeNull();
    expect(focused()).toBe("Notices on Slack");
  });

  test("leaves the address nowhere once it is saved, and empties the field for the next", async () => {
    await show("slack");
    await type("Webhook address", ADDRESS);
    reply = { body: added, status: 200 };
    places = [added];
    await submit();
    await press("Add another");

    expect(document.activeElement).toBe(field("Webhook address"));
    expect(field("Webhook address").value).toBe("");
    expect(field("Name").value).toBe("Slack 2");
    expect(document.documentElement.outerHTML).not.toContain(ADDRESS);
    expect(location.href).toBe("https://hub.example.com/");
    expect([localStorage.length, sessionStorage.length]).toEqual([0, 0]);
  });

  test("says that it waits while the test is on its way, and takes no second press", async () => {
    const { promise, resolve } = Promise.withResolvers<Reply>();

    await show("slack");
    await type("Webhook address", ADDRESS);
    reply = promise;
    await submit();
    await submit();

    expect(sent).toHaveLength(1);
    expect(button("Sending a test…")?.disabled ?? text()).toBe(true);
    expect(text()).toContain(
      "Waiting for Slack to take a test. It has 10 seconds."
    );

    resolve({ body: added, status: 200 });
    await settledStep();
  });

  test("puts why the test did not arrive beside the address, keeps what was typed, and drops it at the next key", async () => {
    await show("slack");
    await type("Webhook address", ADDRESS);
    reply = { body: { error: `${GONE} Nothing was saved.` }, status: 422 };
    await submit();

    const input = field("Webhook address");
    const note = input.getAttribute("aria-describedby");

    expect(
      document.querySelector(`#${CSS.escape(note ?? "")}`)?.textContent
    ).toBe(`${GONE} Nothing was saved.`);
    expect(input.getAttribute("aria-invalid")).toBe("true");
    expect(document.activeElement).toBe(input);
    expect(input.value).toBe(ADDRESS);

    await type("Webhook address", `${ADDRESS}2`);

    expect(text()).not.toContain(GONE);
  });

  test("leaves the keyboard in the form somebody types in when the test of another is refused", async () => {
    const { promise, resolve } = Promise.withResolvers<Reply>();

    places = [placeOf("1")];
    await show("slack");
    await press("Change Team chat");
    await type("New address", ADDRESS);
    reply = promise;
    await submit();
    await press("Add another");
    await type("Webhook address", `${ADDRESS}2`);
    resolve({ body: { error: GONE }, status: 422 });
    await settledStep();

    expect(text()).toContain(GONE);
    expect(document.activeElement).toBe(field("Webhook address"));
  });

  test("forgets a typed address at Cancel", async () => {
    places = [placeOf("1")];
    await show("slack");
    await press("Add another");
    await type("Webhook address", ADDRESS);
    await press("Cancel");
    leftAfter = [];
    await press("Remove Team chat");
    await agree();

    expect(rows()).toEqual([]);
    expect(field("Webhook address").value).toBe("");
  });

  test("says why the hub refused a name or a place too many at the form's foot", async () => {
    await show("slack");
    await type("Webhook address", ADDRESS);
    reply = { body: { error: "Pick another name." }, status: 409 };
    await settledStep(() => {
      button("Send a test and save")?.focus();
    });
    await submit();

    expect(document.querySelector("[role=alert]")?.textContent).toBe(
      "Pick another name."
    );
    expect(field("Webhook address").getAttribute("aria-invalid")).toBe("false");
    expect(document.activeElement).toBe(button("Send a test and save") ?? null);
  });

  test.each([
    ["", "An address starts with https:// or http://."],
    [
      "https://discord.com/api/webhooks/1/made-up",
      "A Slack webhook starts with https://hooks.slack.com/.",
    ],
    [
      "https://me:made-up@hooks.slack.com/services/1",
      "Take the login out of the address.",
    ],
    [
      `https://hooks.slack.com/${"x".repeat(2025)}`,
      "An address takes up to 2,048 characters. This one has 2,049.",
    ],
  ])("asks the hub nothing for the address %p", async (typed, why) => {
    await show("slack");
    await type("Webhook address", typed);
    await submit();

    expect(sent).toEqual([]);
    expect(text()).toContain(why);
    expect(document.activeElement).toBe(field("Webhook address"));
  });

  test("shows how to set the store key in place of the form when the hub has none", async () => {
    await show("slack");
    await type("Webhook address", ADDRESS);
    reply = {
      body: { error: "Set the HUB_STORE_KEY secret on the Worker." },
      status: 503,
    };
    await submit();

    expect(document.querySelector("form")).toBeNull();
    expect(document.querySelector("pre")?.textContent).toContain(
      "openssl rand -base64 32 | npx wrangler secret put HUB_STORE_KEY"
    );

    await press("Check again");

    expect(field("Webhook address").value).toBe(ADDRESS);
  });

  test("shows that command from the start when the hub says it cannot save, until it can", async () => {
    ability = { canSave: false };
    await show("slack");

    expect(document.querySelector("form")).toBeNull();
    expect(document.querySelector("pre")?.textContent).toContain(
      "npx wrangler secret put HUB_STORE_KEY"
    );

    ability = { canSave: true };
    await press("Check again");

    expect(document.querySelector("pre")).toBeNull();
    expect(field("Webhook address").value).toBe("");
  });

  test("offers the form on a hub too old to say whether it can save", async () => {
    ability = {};
    await show("slack");

    expect(document.querySelector("form")).not.toBeNull();
  });

  test("keeps the form for a 503 that is not about the key", async () => {
    await show("slack");
    await type("Webhook address", ADDRESS);
    reply = { body: { error: "Its disk may be full." }, status: 503 };
    await submit();

    expect(document.querySelector("form")).not.toBeNull();
    expect(text()).toContain("Its disk may be full.");
  });

  test("goes to the page of the service the address turned out to be", async () => {
    const elsewhere = placeOf("1", { name: "Hook", service: "discord" });

    await show("webhook");
    await type("Webhook address", "https://discord.com/api/webhooks/1/made-up");
    reply = { body: elsewhere, status: 200 };
    places = [elsewhere];
    await submit();

    expect(location.hash).toBe("#/integrations/discord");
  });

  test("offers no form once the hub has its 20 places", async () => {
    places = Array.from({ length: 20 }, (_, index) =>
      placeOf(String(index + 1), { name: `Channel ${index + 1}` })
    );
    await show("discord");

    expect(document.querySelector("form")).toBeNull();
    expect(text()).toContain("20 places, the most it takes");
  });

  test.each(["viewer", "member"] as const)(
    "gives a %s nothing to change, and says why",
    async (role) => {
      places = [added];
      await show("slack", role);

      expect(document.querySelectorAll("button, input, form")).toHaveLength(0);
      expect(rows()).toHaveLength(1);
      expect(text()).toContain(
        `Connecting Slack takes the role of owner, and yours is ${role}.`
      );
    }
  );
});

describe("a place the hub sends notices", () => {
  test("shows what it hears about and how its last send went, a broken one first", async () => {
    places = [
      placeOf("1"),
      placeOf("2", { last: null, name: "Quiet" }),
      brokenPlace("3", GONE, { name: "Ops" }),
    ];
    await show("slack");

    expect(rows()[0]).toContain(`${GONE} That was `);
    expect(rows()[1]).toContain("Hears about machines and projects.");
    expect(rows()[1]).toContain("The last notice arrived ");
    expect(rows()[2]).toContain("No notice has gone there yet.");
  });

  test("Test says that it arrived, and shows the hub's reason when it did not", async () => {
    places = [placeOf("1")];
    await show("slack");
    reply = { body: placeOf("1"), status: 200 };
    await press("Send a test to Team chat");

    expect(sent).toEqual(["POST /api/notice-places/1/test"]);
    expect(rows()[0]).toContain("The test arrived.");

    places = [brokenPlace("1", GONE)];
    reply = { body: places[0], status: 200 };
    await press("Send a test to Team chat");

    expect(rows()[0]).toContain(GONE);
    expect(rows()[0]).not.toContain("The test arrived.");
  });

  test("Change sends no address when none was typed, so the place keeps the one it has", async () => {
    places = [placeOf("1")];
    await show("slack");
    await press("Change Team chat");

    expect(text()).toContain("Leave it empty to keep the address it has.");
    expect(document.activeElement).toBe(field("New address"));

    await press("Cancel");

    expect(focused()).toBe("Change Team chat");

    await press("Change Team chat");

    await type("Name", "Ops chat");

    const programs = [...document.querySelectorAll("button")].find(
      ({ textContent }) => textContent?.startsWith("Rex terminals")
    );

    await settledStep(() => {
      programs?.click();
    });
    places = [placeOf("1", { name: "Ops chat" })];
    reply = { body: places[0], status: 200 };
    await submit();

    expect(sent).toEqual([
      `PUT /api/notice-places/1 ${JSON.stringify({ kinds: ["machines", "projects", "programs"], name: "Ops chat" })}`,
    ]);
    expect(rows()[0]).toStartWith("Ops chat");
  });

  test("a broken place offers another address first, and Remove last", async () => {
    places = [brokenPlace("1", GONE)];
    await show("slack");

    expect(
      [...document.querySelectorAll("li button")].map((each) =>
        each.getAttribute("aria-label")
      )
    ).toEqual([
      "Replace the address of Team chat",
      "Send a test to Team chat",
      "Remove Team chat",
    ]);

    await press("Replace the address of Team chat");

    expect(document.activeElement).toBe(field("New address"));
    expect(text()).toContain("Add an incoming webhook to a channel");
  });

  test("offers no other address on a hub that cannot save one, but still its name and kinds", async () => {
    ability = { canSave: false };
    places = [brokenPlace("1", "Put its address in again.")];
    await show("slack");
    await press("Change Team chat");

    expect(document.querySelector("input[type=password]")).toBeNull();
    expect(field("Name").value).toBe("Team chat");
  });

  test("Remove says which kinds would then reach nobody, and takes one more press", async () => {
    places = [
      placeOf("1"),
      placeOf("2", { kinds: ["machines"], name: "Phone", service: "ntfy" }),
    ];
    await show("slack");
    await press("Remove Team chat");

    expect(sent).toEqual([]);
    expect(question()?.textContent).toContain(
      "Remove Team chat? Notices about projects then reach nobody."
    );

    reply = { body: places[0], status: 200 };
    places = places.slice(1);
    await agree();

    expect(sent).toEqual(["DELETE /api/notice-places/1"]);
    expect(rows()).toEqual([]);
    expect(document.querySelector("form")).not.toBeNull();
    expect(focused()).toBe("Notices on Slack");
  });

  test("Remove counts what the webhook of the hub's settings hears", async () => {
    places = [placeOf("1")];
    notices = { host: "hooks.example.com", programs: false, signed: false };
    await show("slack");
    await press("Remove Team chat");

    expect(question()?.textContent).toContain(
      "Remove Team chat? Other places still hear all it does."
    );
  });

  test.each([
    [
      "Send a test to Phone",
      async () => {
        await settledStep();
      },
    ],
    ["Remove Phone", agree],
    [
      "Change Phone",
      async () => {
        await type("Name", "My phone");
        await submit();
      },
    ],
  ] as const)(
    "%s says once, on the section, that someone else removed the place",
    async (ask, goOn) => {
      const other = placeOf("1");

      places = [other, placeOf("2", { name: "Phone" })];
      await show("slack");
      reply = {
        body: { error: "This hub sends notices to no place with that id." },
        status: 404,
      };
      leftAfter = [other];
      await press(ask);
      await goOn();

      expect(rows()).toHaveLength(1);
      expect(text().split("Phone is no longer on this hub.")).toHaveLength(2);
      expect(news()).toBe(
        "Phone is no longer on this hub. It was removed while this page was open."
      );
      expect(focused()).toBe("Notices on Slack");

      reply = { body: other, status: 200 };
      await press("Send a test to Team chat");

      expect(text()).not.toContain("Phone is no longer");
    }
  );

  test("a screen reader hears that a place was saved, changed or removed", async () => {
    await show("slack");

    const region = document.querySelector("section > [aria-live=polite]");

    expect(region?.textContent).toBe("");

    await type("Webhook address", ADDRESS);
    reply = { body: added, status: 200 };
    places = [added];
    await submit();

    expect(region?.isConnected).toBe(true);
    expect(news()).toBe("Saved Slack.");

    const changed = placeOf("1", { name: "Ops chat" });

    await press("Change Slack");
    await type("Name", "Ops chat");
    reply = { body: changed, status: 200 };
    places = [changed];
    await submit();

    expect(news()).toBe("Saved Ops chat.");

    await press("Remove Ops chat");
    places = [];
    await agree();

    expect(region?.isConnected).toBe(true);
    expect(news()).toBe("Removed Ops chat.");
  });

  test("of a service and with a kind this page does not know is on Other webhook, and loses neither", async () => {
    places = [
      placeOf("1"),
      {
        ...placeOf("2", { name: "Room" }),
        host: "teams.example.com",
        kinds: ["machines", "certificates"],
        service: "teams",
      },
      { id: "3" },
    ];
    await show("slack");

    expect(rows()).toHaveLength(1);

    await show("webhook");

    expect(rows()).toHaveLength(1);
    expect(rows()[0]).toContain(
      "teams.example.com, added by octocat. Hears about machines."
    );
    expect(button("Remove Room")).toBeDefined();

    await press("Change Room");
    await type("Name", "Big room");
    reply = {
      body: { ...places[1], name: "Big room" },
      status: 200,
    };
    await submit();

    expect(sent).toEqual([
      `PUT /api/notice-places/2 ${JSON.stringify({ kinds: ["machines", "certificates"], name: "Big room" })}`,
    ]);
    expect(news()).toBe("Saved Big room.");
  });

  test("says on its row why the hub did not remove it", async () => {
    places = [placeOf("1")];
    await show("slack");
    await press("Remove Team chat");
    reply = { body: { error: "Its disk may be full." }, status: 503 };
    await agree();

    expect(rows()[0]).toContain("Its disk may be full.");
  });
});

describe("the webhook of the hub's settings", () => {
  test("shows under the service at its host as one the page cannot change", async () => {
    notices = { host: "ntfy.sh", programs: true, signed: false };
    await show("ntfy");

    expect(rows()).toHaveLength(1);
    expect(rows()[0]).toContain("The webhook in the hub’s settings");
    expect(rows()[0]).toContain("DEVBOX_HUB_NOTIFY");
    expect(document.querySelectorAll("li button")).toHaveLength(0);
    expect(button("Add another")).toBeDefined();
  });
});
