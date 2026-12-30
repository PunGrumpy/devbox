import { afterAll, describe, expect, test } from "bun:test";

import { GlobalRegistrator } from "@happy-dom/global-registrator";
import { renderToStaticMarkup } from "react-dom/server";

import { LoginGate, SignIn } from "@/components/login";

import { settle, settledStep } from "./support/step";

let answer = Promise.withResolvers<number>();

GlobalRegistrator.register({
  settings: {
    fetch: {
      interceptor: {
        beforeAsyncRequest: async ({ window }) =>
          new window.Response(JSON.stringify({ signIn: "ready", user: null }), {
            headers: { "content-type": "application/json" },
            status: await answer.promise,
          }),
      },
    },
  },
  url: "https://hub.example.com/",
});

Object.assign(globalThis, { IS_REACT_ACT_ENVIRONMENT: true });

const { createRoot } = await import("react-dom/client");
const { unwrittenStore } = await import("@/lib/unwritten");

afterAll(async () => {
  await GlobalRegistrator.unregister();
});

const notSetUp = async () => {
  const root = createRoot(document.body);

  await settledStep(() => {
    root.render(
      <SignIn
        onAgain={async () => {
          await Promise.resolve();
        }}
        origin="https://hub.example.com"
        refused={null}
        way={{ signIn: "not-set-up" }}
      />
    );
  });
  await settle();

  const text = document.body.textContent;

  await settledStep(() => {
    root.unmount();
  });

  return text;
};

describe("the sign-in gate", () => {
  test("says which secrets a new project went without when the session ended", async () => {
    answer = Promise.withResolvers();
    answer.resolve(200);
    unwrittenStore.add({
      machine: "edge-7",
      listed: true,
      name: "blog",
      secrets: ["DATABASE_URL"],
      why: "Your session ended. Sign in again.",
    });

    const root = createRoot(document.body);

    await settledStep(() => {
      root.render(<LoginGate />);
    });

    expect(document.querySelector('[role="alert"]')?.textContent).toStartWith(
      "blog deploys without DATABASE_URL. Your session ended. Sign in again. Its Settings tab takes them once you are in."
    );
    expect(document.querySelector("a")).toBeNull();

    await settledStep(() => {
      unwrittenStore.drop({ machine: "edge-7", name: "blog" });
    });

    expect(document.querySelector('[role="alert"]')).toBeNull();

    await settledStep(() => {
      root.unmount();
    });
  });

  test.each([
    ["ready", 200],
    ["failing", 500],
  ])(
    "on a %s hub, keeps the loading page until the hub says how to sign in",
    async (_, status) => {
      answer = Promise.withResolvers();

      const root = createRoot(document.body);

      await settledStep(() => {
        root.render(<LoginGate />);
      });

      expect(document.querySelector('[aria-busy="true"]')).not.toBeNull();
      expect(document.body.textContent).not.toContain("Sign in");

      await settledStep(() => {
        answer.resolve(status);
      });

      expect(document.querySelector('[aria-busy="true"]')).toBeNull();
      expect(document.querySelector("button")?.textContent).toBe(
        "Sign in with GitHub"
      );

      await settledStep(() => {
        root.unmount();
      });
    }
  );

  test("takes the answer the page asked for before its own code was here", async () => {
    answer = Promise.withResolvers();
    globalThis.devboxEarly = {
      answers: new Map([
        [
          "/api/login",
          Promise.resolve(Response.json({ signIn: "ready", user: null })),
        ],
      ]),
      at: Date.now(),
    };

    const root = createRoot(document.body);

    await settledStep(() => {
      root.render(<LoginGate />);
    });

    expect(document.querySelector("button")?.textContent).toBe(
      "Sign in with GitHub"
    );

    await settledStep(() => {
      root.unmount();
    });
  });

  test("on a hub that is ready, offers only Sign in with GitHub", () => {
    const html = renderToStaticMarkup(
      <SignIn
        onAgain={async () => {
          await Promise.resolve();
        }}
        origin="https://hub.example.com"
        refused={null}
        way={{ signIn: "ready", user: null }}
      />
    );

    expect(html.match(/<button/gu)).toHaveLength(1);
    expect(html).toContain("Sign in with GitHub");
    expect(html).not.toContain("<input");
    expect(html).not.toContain('role="alert"');
    expect(html.toLowerCase()).not.toContain("token");
  });

  test("says when GitHub sent back an account the hub does not let in", () => {
    const html = renderToStaticMarkup(
      <SignIn
        onAgain={async () => {
          await Promise.resolve();
        }}
        origin="https://hub.example.com"
        refused="not_allowed"
        way={{ signIn: "ready", user: null }}
      />
    );

    expect(html).toContain(
      '<p aria-live="polite" class="text-fg text-sm" role="alert">That GitHub account may not use this hub.</p>'
    );
  });

  test("on a hub without GitHub sign-in, says nobody can sign in, and offers no button that signs in", async () => {
    const text = await notSetUp();

    expect(text).toContain("GitHub sign-in is not set up");
    expect(text).not.toContain("Sign in with GitHub");
    expect(text.toLowerCase()).not.toContain("token");
  });

  test("on a hub without GitHub sign-in, shows the callback URL and the settings for this page's address", async () => {
    const text = await notSetUp();

    expect(text).toContain("https://hub.example.com/api/auth/callback/github");
    expect(text).toContain("HUB_URL=https://hub.example.com");

    for (const name of [
      "GITHUB_CLIENT_ID",
      "GITHUB_CLIENT_SECRET",
      "HUB_GITHUB_USERS",
    ]) {
      expect(text).toContain(`${name}=`);
    }

    expect(text).toContain("gh api user --jq .id");
    expect(text).toContain("~/.config/devbox/hub/env");
    expect(text).toContain("devbox-hub.service");
    expect(text).toContain("npx wrangler secret put NAME");
  });
});
