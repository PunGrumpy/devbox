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
import type { z } from "zod";

import type { Guest } from "@/lib/auth";

import { button, press } from "./support/buttons";
import { createDrawing } from "./support/drawing";
import { settledStep } from "./support/step";
import { typeIn } from "./support/type-in";

const GUEST = {
  id: "7",
  image: null,
  login: "made-up-friend",
  name: "Made Up",
};

let request: Guest["request"] = "open";
let isIn = false;
let isAway = false;
let refusal: { readonly error: string; readonly status: number } | null = null;
let sent: string[] = [];
let reads = 0;
let others: string[] = [];

type Said = z.infer<ReturnType<typeof z.json>>;

GlobalRegistrator.register({
  settings: {
    fetch: {
      interceptor: {
        beforeAsyncRequest: async ({ request: asked, window }) => {
          const { pathname } = new URL(asked.url);

          const says = (body: Said, status = 200) =>
            new window.Response(JSON.stringify(body), {
              headers: { "content-type": "application/json" },
              status,
            });

          if (pathname === "/api/access/ask") {
            sent.push(await asked.text());

            if (refusal !== null) {
              return says({ error: refusal.error }, refusal.status);
            }

            request = "sent";

            return says({ request }, 201);
          }

          if (pathname !== "/api/login") {
            others.push(pathname);

            return says({ error: "Nothing here." }, 404);
          }

          reads += 1;

          if (isAway) {
            return says({ error: "The hub is away." }, 503);
          }

          return says(
            isIn
              ? {
                  guest: null,
                  signIn: "ready",
                  user: { ...GUEST, role: "viewer" },
                }
              : { guest: { ...GUEST, request }, signIn: "ready", user: null }
          );
        },
      },
    },
  },
  url: "https://hub.example.com/",
});

Object.assign(globalThis, { IS_REACT_ACT_ENVIRONMENT: true });

const { LoginGate } = await import("@/components/login");

const { draw, leave } = createDrawing();

const show = async (as: Guest["request"]) => {
  request = as;
  await draw(<LoginGate />);
  await settledStep();
};

const title = () => document.querySelector("h1")?.textContent;
const field = () => document.querySelector("input");

const names = () =>
  [...document.querySelectorAll("button")].map(
    ({ textContent }) => textContent
  );

const POLL_MS = 15_000;

const pass = async (ms: number) => {
  await settledStep(() => {
    jest.advanceTimersByTime(ms);
  });
  await settledStep();
};

beforeEach(() => {
  jest.useFakeTimers();
  isIn = false;
  isAway = false;
  refusal = null;
  sent = [];
  reads = 0;
  others = [];
});

afterEach(async () => {
  await leave();
  jest.useRealTimers();
});

afterAll(async () => {
  await GlobalRegistrator.unregister();
});

describe("somebody the hub does not let in", () => {
  test("may ask with one field and one button, and is told that it was sent", async () => {
    await show("open");

    expect(title()).toBe("Ask to join this hub");
    expect(document.querySelectorAll("input")).toHaveLength(1);
    expect(field()?.labels?.[0]?.textContent).toBe(
      "Note to the owner, if you like"
    );

    await settledStep(() => {
      typeIn(field(), " Jo from the web team ");
    });
    await press("Ask to join");

    expect(sent).toEqual(['{"note":"Jo from the web team"}']);
    expect(title()).toBe("You asked to join");
    expect(field()).toBeNull();
    expect(document.activeElement).toBe(document.querySelector("h1"));
  });

  test("may ask without a note", async () => {
    await show("open");
    await press("Ask to join");

    expect(sent).toEqual(['{"note":""}']);
    expect(title()).toBe("You asked to join");
  });

  test.each([
    ["sent", "You asked to join", ["Sign out"]],
    ["refused", "An owner said no", ["Use another account", "Sign out"]],
    [
      "closed",
      "made-up-friend may not use this hub",
      ["Use another account", "Sign out"],
    ],
  ] as const)(
    "is told how a %s request stands, with a way to sign out",
    async (as, said, buttons) => {
      await show(as);

      expect(title()).toBe(said);
      expect(names()).toEqual([...buttons]);
      expect(field()).toBeNull();
    }
  );

  test("keeps the note when the hub does not take it, with what the hub says", async () => {
    refusal = { error: "Too many people wait for an answer.", status: 503 };
    await show("open");
    await settledStep(() => {
      typeIn(field(), "Jo");
    });
    await press("Ask to join");

    expect(document.querySelector("[role=alert]")?.textContent).toBe(
      "Too many people wait for an answer."
    );
    expect(field()?.value).toBe("Jo");
    expect(button("Ask to join")?.disabled).toBe(false);
  });

  test("sees that the hub takes no more requests when it closed meanwhile", async () => {
    refusal = { error: "This hub takes no requests to join.", status: 403 };
    await show("open");
    request = "closed";
    await press("Ask to join");

    expect(title()).toBe("made-up-friend may not use this hub");
  });

  test("is told no while the page is open", async () => {
    await show("sent");
    const before = reads;

    request = "refused";
    await pass(POLL_MS);

    expect(reads).toBe(before + 1);
    expect(title()).toBe("An owner said no");
  });

  test("is let in while the page is open, which then reads the hub", async () => {
    await show("sent");

    expect(others).toEqual(["/bones/overview.txt"]);

    isIn = true;
    await pass(POLL_MS);

    expect(others).toContain("/api/machines");
  });

  test("keeps the words while the hub is away", async () => {
    await show("sent");
    isAway = true;
    await pass(POLL_MS);

    expect(title()).toBe("You asked to join");
  });

  test("asks the hub again by itself only while a request waits", async () => {
    await show("refused");
    const before = reads;
    await pass(4 * POLL_MS);

    expect(reads).toBe(before);
  });
});
