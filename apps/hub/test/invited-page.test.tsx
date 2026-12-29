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

import { settledStep } from "./support/step";

declare global {
  interface Window {
    readonly happyDOM: {
      readonly setURL: (url: string) => void;
      readonly settings: {
        readonly device: { prefersReducedMotion: string };
      };
    };
  }
}

const TOKEN = "t".repeat(43);
const OTHER = "o".repeat(43);

const account = (login: string) => ({ login, id: "1", image: null, name: "" });

const LOOK = {
  by: "hub-owner",
  expiresAt: "2026-07-31T00:00:00.000Z",
  login: "octocat",
  role: "member",
};

const ANYBODYS = { ...LOOK, by: null, login: null };

const GITHUB = "https://github.example.com/login/oauth/authorize?state=s";

let guest: ReturnType<typeof account> | null = null;

let user: (ReturnType<typeof account> & { readonly role: string }) | null =
  null;

interface LookAnswer {
  readonly body: typeof LOOK | typeof ANYBODYS | { readonly error: string };
  readonly status: number;
}

const OPEN = { body: LOOK, status: 200 } satisfies LookAnswer;

let look: LookAnswer = OPEN;
let slowLook: Promise<undefined> | null = null;
let isLogoutDown = false;
let takeStatus = 200;
let asked: string[] = [];

GlobalRegistrator.register({
  settings: {
    fetch: {
      interceptor: {
        beforeAsyncRequest: async ({ request, window }) => {
          const { pathname, search } = new URL(request.url);
          asked.push(`${request.method} ${pathname}${search}`);

          const reply = (body: string, status = 200) =>
            new window.Response(body, { status });

          await Promise.resolve();

          switch (pathname) {
            case "/api/login": {
              return reply(JSON.stringify({ guest, user, signIn: "ready" }));
            }

            case "/api/invites/look": {
              const { body, status } = look;
              const slow = slowLook;
              slowLook = null;
              await slow;

              return reply(JSON.stringify(body), status);
            }

            case "/api/invites/take": {
              if (takeStatus === 200) {
                guest = null;
              }

              return reply(JSON.stringify({ role: "member" }), takeStatus);
            }

            case "/api/auth/sign-in/social": {
              return reply(JSON.stringify({ url: GITHUB }));
            }

            case "/api/logout": {
              if (isLogoutDown) {
                return reply(JSON.stringify({}), 503);
              }

              guest = null;
              user = null;

              return reply(JSON.stringify({}));
            }

            default: {
              return reply(JSON.stringify({}), 401);
            }
          }
        },
      },
    },
    navigation: { disableMainFrameNavigation: true },
  },
  url: "https://hub.example.com/",
});

Object.assign(globalThis, { IS_REACT_ACT_ENVIRONMENT: true });

const { createRoot } = await import("react-dom/client");
const { Hub } = await import("@/components/hub");
const { inviteLink } = await import("@/lib/invite-link");

let root: Root | null = null;

const open = async (address = `/#/invite/${TOKEN}`) => {
  window.happyDOM.setURL(new URL(address, "https://hub.example.com").href);
  const host = document.createElement("div");
  document.body.append(host);
  root = createRoot(host);
  const shown = root;

  await settledStep(() => {
    shown.render(<Hub />);
  });
  await settledStep();
  await settledStep();
};

const close = async () => {
  await settledStep(() => {
    root?.unmount();
  });
  root = null;
  document.body.replaceChildren();
};

beforeEach(() => {
  guest = null;
  user = null;
  look = OPEN;
  slowLook = null;
  isLogoutDown = false;
  takeStatus = 200;
  asked = [];
});

afterEach(async () => {
  await close();
  sessionStorage.clear();
  inviteLink.drop(TOKEN);
  inviteLink.drop(OTHER);
});

afterAll(async () => {
  await GlobalRegistrator.unregister();
});

const text = () => document.body.textContent;

const buttons = () =>
  [...document.querySelectorAll("button")].map(
    ({ textContent }) => textContent
  );

const press = async (name: string) => {
  await settledStep(() => {
    [...document.querySelectorAll("button")]
      .find(({ textContent }) => textContent === name)
      ?.click();
  });
  await settledStep();
};

const took = () => asked.includes("POST /api/invites/take");

describe("a link opened signed out", () => {
  test("says who may do what on which hub, with one button", async () => {
    await open();

    expect(text()).toContain("hub-owner invited you to hub.example.com");
    expect(text()).toContain("As a Member you see its machines");
    expect(text()).toContain("Sign in as octocat.");
    expect(buttons()).toEqual(["Sign in with GitHub"]);
  });

  test("names no account for an email's invite", async () => {
    look = { body: ANYBODYS, status: 200 };
    await open();

    expect(text()).not.toContain("Sign in as");
    expect(text()).toContain("An owner invited you to hub.example.com");
  });

  test("the token leaves the address and reaches no request's address", async () => {
    await open();

    expect(window.location.href).toBe("https://hub.example.com/#/");

    await press("Sign in with GitHub");

    expect(window.location.href).toBe(GITHUB);
    expect(asked.join(" ")).not.toContain(TOKEN);
    expect(took()).toBe(false);
  });

  test("after GitHub it is taken by itself, and the tab forgets it", async () => {
    await open();
    await press("Sign in with GitHub");
    await close();
    guest = account("octocat");
    await open("/");

    expect(took()).toBe(true);
    expect(sessionStorage).toHaveLength(0);
    expect(text()).not.toContain("invite");
  });

  test("says when GitHub came back as an account it is not for", async () => {
    await open();
    await press("Sign in with GitHub");
    await close();
    await open("/?error=not_allowed");

    expect(document.querySelector("[role=alert]")?.textContent).toBe(
      "GitHub signed you in as another account. This invite is for octocat."
    );
    expect(window.location.search).toBe("");

    await press("Sign in with GitHub");

    expect(window.location.search).toContain("prompt=select_account");
  });
});

describe("a link opened by somebody signed in", () => {
  test("waits for a press before it is taken", async () => {
    guest = account("octocat");
    await open();

    expect(took()).toBe(false);

    await press("Accept the invite");

    expect(took()).toBe(true);
    expect(sessionStorage).toHaveLength(0);
  });

  test("as another account says which it is for, and signs this one out to switch", async () => {
    guest = account("hubot");
    await open();

    expect(text()).toContain("This invite is for octocat");
    expect(text()).toContain("You are signed in as hubot.");
    expect(buttons()).toEqual(["Use another account"]);

    await press("Use another account");

    expect(
      asked.filter((each) => each.startsWith("POST /api/")).slice(1)
    ).toEqual(["POST /api/logout", "POST /api/auth/sign-in/social"]);
    expect(window.location.href).toBe(
      `${GITHUB}&prompt=select_account&login=octocat`
    );
  });

  test("the account it is for has it taken once GitHub sends them back", async () => {
    guest = account("hubot");
    await open();
    await press("Use another account");
    await close();
    guest = account("octocat");
    await open("/");

    expect(took()).toBe(true);
  });

  test("a sign-out that fails goes nowhere, and the account they were leaving never takes it", async () => {
    look = { body: ANYBODYS, status: 200 };
    guest = account("hubot");
    isLogoutDown = true;
    await open();
    await press("Use another account");

    expect(document.querySelector("[role=alert]")?.textContent).toBe(
      "The hub did not sign this account out. Try again."
    );
    expect(asked).not.toContain("POST /api/auth/sign-in/social");
    expect(window.location.href).toBe("https://hub.example.com/#/");

    await close();
    await open("/");

    expect(took()).toBe(false);
    expect(buttons()).toEqual(["Accept the invite", "Use another account"]);
  });

  test("an invite that died before the press says so where the focus is", async () => {
    guest = account("octocat");
    await open();
    takeStatus = 404;
    await press("Accept the invite");

    expect(document.activeElement?.tagName).toBe("H1");
    expect(document.activeElement?.textContent).toBe(
      "This invite cannot be used"
    );
  });

  test("a second link opened meanwhile is the one that shows", async () => {
    const slow = Promise.withResolvers<undefined>();
    slowLook = slow.promise;
    look = { body: { ...LOOK, by: "first-owner" }, status: 200 };
    await open();
    look = { body: { ...LOOK, by: "second-owner" }, status: 200 };
    await settledStep(() => {
      window.happyDOM.setURL(`https://hub.example.com/#/invite/${OTHER}`);
      window.dispatchEvent(new Event("hashchange"));
    });
    await settledStep();
    await settledStep(() => {
      slow.resolve(undefined);
    });
    await settledStep();

    expect(text()).toContain("second-owner invited you");
    expect(text()).not.toContain("first-owner");
  });

  test("somebody who has a role hears so, and the way to the hub is theirs", async () => {
    user = { ...account("octocat"), role: "viewer" };
    await open();

    expect(text()).toContain("You may use this hub already");
    expect(text()).toContain("with the role of Viewer.");
    expect(took()).toBe(false);

    await press("Open the hub");

    expect(sessionStorage).toHaveLength(0);
  });
});

describe("a link that opens nothing", () => {
  test("says one plain thing", async () => {
    look = { body: { error: "Gone." }, status: 404 };
    await open();

    expect(document.querySelector("h1")?.textContent).toBe(
      "This invite cannot be used"
    );
    expect(buttons()).toEqual(["Open the hub"]);
  });

  test("a hub that does not answer is asked again, and the invite is kept", async () => {
    look = { body: { error: "Its disk may be full." }, status: 503 };
    await open();

    expect(text()).toContain("Its disk may be full.");
    expect(sessionStorage).toHaveLength(1);

    look = OPEN;
    await press("Try again");

    expect(text()).toContain("hub-owner invited you to hub.example.com");
  });
});

describe("a guest with no link", () => {
  test("hears that they may not use the hub, and can sign out", async () => {
    guest = account("hubot");
    await open("/");

    expect(text()).toContain("hubot may not use this hub");
    expect(buttons()).toEqual(["Use another account", "Sign out"]);

    await press("Sign out");

    expect(asked).toContain("POST /api/logout");
    expect(buttons()).toEqual(["Sign in with GitHub"]);
  });
});
